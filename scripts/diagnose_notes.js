// scripts/diagnose_notes.js
require("dotenv").config();
const { db } = require("../src/firebase");

const cleanStr = (x) => (x ?? "").toString().trim();

async function diagnoseNotes() {
  // Paramètres adaptés à la classe GRH - LICENCE3
  const academicYear = "2025-2026";
  const classId = "Filières de gestion__GRH____LICENCE__3"; // à vérifier avec /classes
  const semester = "S5"; // semestre absolu pour L3 (premier semestre)
  const examType = "CC"; // ou "SN" selon l'examen utilisé

  console.log("🔍 Diagnostic des notes pour :", { academicYear, classId, semester, examType });

  // 1) Récupérer toutes les notes de la collection `notes`
  const notesSnap = await db.collection("notes")
    .where("academicYear", "==", academicYear)
    .where("classId", "==", classId)
    .where("semester", "==", semester)
    .where("exam", "==", examType)
    .limit(5000)
    .get();

  console.log(`\n📌 Notes individuelles : ${notesSnap.size} documents`);

  const notesBySubject = {};
  notesSnap.forEach(doc => {
    const data = doc.data();
    const subjectCode = cleanStr(data.subjectCode);
    if (!subjectCode) return;
    if (!notesBySubject[subjectCode]) notesBySubject[subjectCode] = [];
    notesBySubject[subjectCode].push({
      studentId: data.studentId,
      value: data.value,
      session: data.session,
    });
  });

  console.log("   Répartition par ECUE (code) :");
  for (const [code, notes] of Object.entries(notesBySubject)) {
    console.log(`     - ${code} : ${notes.length} notes`);
  }

  // 2) Vérifier la fiche `note_sheets` correspondante
  // Construire l'ID de la fiche comme dans le backend (buildSheetId)
  const sheetId = [cleanStr(academicYear), cleanStr(classId), cleanStr(semester), cleanStr(examType), ""].join("__") + "__";
  // En réalité buildSheetId utilise subjectId, mais on va chercher toutes les fiches correspondant aux critères
  const sheetQuery = await db.collection("note_sheets")
    .where("academicYear", "==", academicYear)
    .where("classId", "==", classId)
    .where("semester", "==", semester)
    .where("examType", "==", examType)
    .limit(100)
    .get();

  console.log(`\n📘 Fiches note_sheets correspondantes : ${sheetQuery.size}`);

  const entriesBySheet = {};
  sheetQuery.forEach(doc => {
    const data = doc.data();
    const subjectId = data.subjectId;
    const subjectCode = data.subjectCode;
    const entriesCount = Object.keys(data.entries || {}).length;
    console.log(`   - ${doc.id} (subjectCode=${subjectCode}) : ${entriesCount} entrées`);
    entriesBySheet[doc.id] = data.entries || {};
  });

  // 3) Comparer avec le catalogue des ECUE de cette classe
  // Pour cela, on récupère les sujets correspondant à la classe via la route /subjects (en backend)
  // Ici on simule une requête directe Firestore
  const subjectsSnap = await db.collection("subjects")
    .where("academicYear", "==", academicYear)
    .where("classId", "==", classId)
    .where("semesterMode", "==", semester)
    .limit(5000)
    .get();

  const catalogCodes = new Set();
  subjectsSnap.forEach(doc => {
    const data = doc.data();
    const code = cleanStr(data.code || data.subjectCode);
    if (code) catalogCodes.add(code);
  });

  console.log(`\n📚 Catalogue ECUE pour cette classe : ${catalogCodes.size} codes`);
  console.log("   Liste :", Array.from(catalogCodes));

  // 4) Identifier les ECUE qui ont des notes mais pas de fiche, ou inversement
  const codesWithNotes = new Set(Object.keys(notesBySubject));
  const codesInSheets = new Set();
  for (const entries of Object.values(entriesBySheet)) {
    for (const entry of Object.values(entries)) {
      const code = cleanStr(entry.subjectCode);
      if (code) codesInSheets.add(code);
    }
  }

  console.log("\n⚠️ Écarts :");
  const missingInSheets = [...codesWithNotes].filter(code => !codesInSheets.has(code));
  if (missingInSheets.length) {
    console.log(`   - ECUE avec notes mais absents des fiches : ${missingInSheets.join(", ")}`);
  } else {
    console.log("   ✅ Tous les ECUE avec notes sont présents dans les fiches.");
  }

  const missingInNotes = [...catalogCodes].filter(code => !codesWithNotes.has(code));
  if (missingInNotes.length) {
    console.log(`   - ECUE du catalogue sans aucune note : ${missingInNotes.join(", ")}`);
  } else {
    console.log("   ✅ Tous les ECUE du catalogue ont au moins une note.");
  }

  // 5) Vérifier la cohérence des codes ECUE dans les notes individuelles
  // Certaines notes pourraient avoir des subjectCode différents (ex: avec des espaces, casse)
  const allCodes = new Set();
  notesSnap.forEach(doc => {
    const data = doc.data();
    const code = cleanStr(data.subjectCode);
    if (code) allCodes.add(code);
  });
  console.log("\n🔎 Codes ECUE trouvés dans notes :", Array.from(allCodes));
  console.log("   (à comparer avec les codes du catalogue)");

  // 6) Vérifier les ECUE qui apparaissent dans le PV mais pas dans les notes ?
  // Pour cela, il faudrait avoir la liste des ECUE affichés dans le PV (LPGRHS1, LPGRHS2...)
  // On peut les ajouter manuellement si besoin
  const pvCodes = ["LPGRHS1", "LPGRHS2", "LPGRHS3", "LPGRHS4", "LPGRHS5"]; // à adapter
  const missingInPv = pvCodes.filter(code => !codesWithNotes.has(code));
  if (missingInPv.length) {
    console.log(`\n❌ ECUE attendus dans le PV mais sans notes : ${missingInPv.join(", ")}`);
  } else {
    console.log("\n✅ Tous les ECUE du PV ont des notes enregistrées.");
  }
}

diagnoseNotes().catch(console.error);