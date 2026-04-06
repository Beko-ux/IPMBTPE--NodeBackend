// scripts/rebuild_ue_notes_from_sheets.js
require("dotenv").config();
const { db, FieldValue } = require("../src/firebase");

const cleanStr = (x) => (x ?? "").toString().trim();

async function rebuildUeNotesFromSheets() {
  const academicYear = "2025-2026";
  const classId = "Filières de gestion__GRH____LICENCE__3";
  const semester = "S5";
  const examType = "CC";
  const sessionLabel = "Principale"; // ou "Rattrapage" si besoin

  // 1) Récupérer tous les ECUE de la classe avec leur moduleCode (depuis class_subjects)
  const ecueSnap = await db.collection("class_subjects")
    .where("classId", "==", classId)
    .where("academicYear", "==", academicYear)
    .where("active", "==", true)
    .get();

  const ecueByModule = new Map(); // moduleCode -> [{ecueCode, ecueId}]
  ecueSnap.forEach(doc => {
    const data = doc.data();
    const ecueCode = cleanStr(data.code);
    const moduleCode = cleanStr(data.moduleCode);
    if (!ecueCode || !moduleCode) return;
    if (!ecueByModule.has(moduleCode)) ecueByModule.set(moduleCode, []);
    ecueByModule.get(moduleCode).push({ ecueCode, ecueId: doc.id });
  });

  if (ecueByModule.size === 0) {
    console.log("❌ Aucun ECUE associé à une UE. Veuillez d'abord affecter les ECUE aux UE dans la page Modules.");
    return;
  }

  console.log(`🔍 UE trouvées : ${ecueByModule.size}`);
  for (const [mod, ecues] of ecueByModule.entries()) {
    console.log(`   ${mod} → ${ecues.map(e => e.ecueCode).join(", ")}`);
  }

  // 2) Récupérer toutes les fiches note_sheets pour cette classe
  const sheetsSnap = await db.collection("note_sheets")
    .where("academicYear", "==", academicYear)
    .where("classId", "==", classId)
    .where("semester", "==", semester)
    .where("examType", "==", examType)
    .get();

  // Organiser les notes par ECUE
  const notesByEcue = new Map(); // ecueCode -> Map<studentId, noteValue>
  sheetsSnap.forEach(doc => {
    const data = doc.data();
    const subjectCode = cleanStr(data.subjectCode);
    if (!subjectCode) return;
    const entries = data.entries || {};
    for (const [key, entry] of Object.entries(entries)) {
      const studentId = cleanStr(entry.studentId);
      if (!studentId) continue;
      // Utiliser la note de la session principale (main)
      const note = entry.main !== undefined && entry.main !== null ? Number(entry.main) : null;
      if (note === null || isNaN(note)) continue;
      if (!notesByEcue.has(subjectCode)) notesByEcue.set(subjectCode, new Map());
      notesByEcue.get(subjectCode).set(studentId, note);
    }
  });

  console.log(`📊 Notes individuelles trouvées pour ${notesByEcue.size} ECUE`);

  // 3) Calculer la moyenne par UE pour chaque étudiant
  const ueNotes = new Map(); // moduleCode -> Map<studentId, { sum, count, final }>
  for (const [moduleCode, ecues] of ecueByModule.entries()) {
    for (const { ecueCode } of ecues) {
      const noteMap = notesByEcue.get(ecueCode);
      if (!noteMap) continue;
      for (const [studentId, note] of noteMap.entries()) {
        if (!ueNotes.has(moduleCode)) ueNotes.set(moduleCode, new Map());
        const studentMap = ueNotes.get(moduleCode);
        if (!studentMap.has(studentId)) studentMap.set(studentId, { sum: 0, count: 0, final: null });
        const entry = studentMap.get(studentId);
        entry.sum += note;
        entry.count += 1;
        entry.final = entry.sum / entry.count;
      }
    }
  }

  // 4) Enregistrer les notes d'UE dans la collection `ue_notes`
  const batch = db.batch();
  let ops = 0;
  let totalNotes = 0;
  for (const [moduleCode, studentMap] of ueNotes.entries()) {
    for (const [studentId, { final }] of studentMap.entries()) {
      if (final === null) continue;
      const docId = `${academicYear}__${classId}__${semester}__${examType}__${moduleCode}__${studentId}`;
      const ref = db.collection("ue_notes").doc(docId);
      batch.set(ref, {
        academicYear,
        classId,
        semester,
        examType,
        moduleCode,
        studentId,
        value: final,
        updatedAt: FieldValue.serverTimestamp(),
        source: "aggregated from note_sheets",
      }, { merge: true });
      ops++;
      totalNotes++;
      if (ops >= 450) {
        await batch.commit();
        batch = db.batch();
        ops = 0;
      }
    }
  }
  if (ops > 0) await batch.commit();

  console.log(`✅ Terminé : ${ueNotes.size} UE traitées, ${totalNotes} notes d'UE enregistrées.`);
}

rebuildUeNotesFromSheets().catch(console.error);