// scripts/check_ecue_in_pv.js
// Analyse les ECUE activés et leurs notes pour détecter ceux manquants dans le PV.

require("dotenv").config();
const { db } = require("../src/firebase");

const cleanStr = (x) => (x ?? "").toString().trim();

// Conversion semestre relatif -> absolu (identique à celle du backend)
function relativeToAbsolute(relativeSemester, studyYear) {
  const y = Number(studyYear);
  if (isNaN(y) || y < 1) return relativeSemester;
  const base = (y - 1) * 2;
  if (relativeSemester === "S1") return `S${base + 1}`;
  if (relativeSemester === "S2") return `S${base + 2}`;
  return relativeSemester;
}

function normalizeSubjectCode(code) {
  const s = cleanStr(code);
  if (!s) return "";
  return s.toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[\s\-_]+/g, "");
}

async function analyzeClasses() {
  const academicYear = "2025-2026";
  const cycle = "LICENCE";
  const studyYear = 3; // pour Licence 3, on vérifie les semestres absolus S5 et S6

  // Récupérer toutes les classes (étudiants) de L3
  const studentsSnap = await db.collection("students")
    .where("academicYear", "==", academicYear)
    .where("cycle", "==", cycle)
    .where("studyYear", "==", studyYear)
    .limit(5000)
    .get();

  const classMap = new Map(); // key = classId, value = { filiere, specialiteCode, optionCode, students: [...] }
  studentsSnap.forEach(doc => {
    const s = doc.data();
    const filiere = cleanStr(s.filiere);
    const specialiteCode = cleanStr(s.specialiteCode);
    const optionCode = cleanStr(s.optionCode);
    // Construire classId au format __ (comme dans classes.js)
    const classId = [filiere, specialiteCode, optionCode, cycle, studyYear].join("__");
    if (!classMap.has(classId)) {
      classMap.set(classId, {
        classId,
        filiere,
        specialiteCode,
        optionCode,
        students: [],
        subjectCodes: new Set(),   // pour collecter les ECUE activés
        notesByCode: new Map(),    // pour compter les notes par ECUE
      });
    }
    classMap.get(classId).students.push({ id: doc.id, ...s });
  });

  // Pour chaque classe, récupérer les ECUE activés (class_subjects)
  for (const [classId, cls] of classMap.entries()) {
    // Charger les class_subjects actifs pour cette classe
    const csSnap = await db.collection("class_subjects")
      .where("classId", "==", classId)
      .where("academicYear", "==", academicYear)
      .where("active", "==", true)
      .get();

    csSnap.forEach(doc => {
      const d = doc.data();
      const code = cleanStr(d.codeOverride || d.code);
      const sem = cleanStr(d.semesterMode || d.semester);
      const label = cleanStr(d.labelOverride || d.label);
      const moduleCode = cleanStr(d.moduleCode);
      if (!code) return;
      cls.subjectCodes.add(code);
      // On peut stocker des infos supplémentaires
      if (!cls.subjects) cls.subjects = [];
      cls.subjects.push({ code, label, sem, moduleCode });
    });

    // Récupérer les notes pour cette classe, tous ECUE confondus, pour le semestre absolu S5 et S6
    const absoluteS5 = relativeToAbsolute("S1", studyYear); // = S5
    const absoluteS6 = relativeToAbsolute("S2", studyYear); // = S6
    const absoluteSemesters = [absoluteS5, absoluteS6];

    for (const absSem of absoluteSemesters) {
      const notesSnap = await db.collection("notes")
        .where("academicYear", "==", academicYear)
        .where("classId", "==", classId)
        .where("semester", "==", absSem)
        .get();

      notesSnap.forEach(doc => {
        const n = doc.data();
        const code = cleanStr(n.subjectCode || n.ecueCode || n.code);
        if (!code) return;
        const count = cls.notesByCode.get(code) || 0;
        cls.notesByCode.set(code, count + 1);
      });
    }
  }

  // Afficher les résultats
  console.log("=== Analyse des ECUE pour les classes de Licence 3 ===\n");
  for (const [classId, cls] of classMap.entries()) {
    console.log(`Classe: ${classId}`);
    console.log(`  Filière: ${cls.filiere}, Spécialité: ${cls.specialiteCode}, Option: ${cls.optionCode}`);
    console.log(`  Étudiants: ${cls.students.length}`);

    if (!cls.subjects || cls.subjects.length === 0) {
      console.log("  ⚠️ Aucun ECUE activé pour cette classe dans class_subjects.");
    } else {
      console.log(`  ECUE activés (${cls.subjects.length}) :`);
      for (const subj of cls.subjects) {
        const hasNotes = cls.notesByCode.has(subj.code);
        const notesCount = cls.notesByCode.get(subj.code) || 0;
        const expectedNotes = cls.students.length;
        const status = hasNotes ? (notesCount === expectedNotes ? "✅" : `⚠️ ${notesCount}/${expectedNotes} notes`) : "❌ AUCUNE NOTE";
        console.log(`    - ${subj.code} (${subj.label}) [${subj.sem}] ${subj.moduleCode ? `UE: ${subj.moduleCode}` : "Sans UE"} → ${status}`);
      }
    }

    // ECUE avec notes mais non activés (éventuellement)
    const extraNotes = [];
    for (const [code, count] of cls.notesByCode.entries()) {
      if (!cls.subjectCodes.has(code)) {
        extraNotes.push(`${code} (${count} notes)`);
      }
    }
    if (extraNotes.length) {
      console.log(`  📝 ECUE avec notes mais non activés : ${extraNotes.join(", ")}`);
    }
    console.log("");
  }

  // Statistiques globales
  let totalClasses = classMap.size;
  let classesWithNoSubjects = 0;
  let totalSubjects = 0;
  let totalMissingNotes = 0;
  for (const cls of classMap.values()) {
    if (!cls.subjects || cls.subjects.length === 0) classesWithNoSubjects++;
    totalSubjects += cls.subjects?.length || 0;
    for (const subj of cls.subjects || []) {
      if (!cls.notesByCode.has(subj.code)) totalMissingNotes++;
    }
  }
  console.log("=== Résumé global ===");
  console.log(`Classes trouvées: ${totalClasses}`);
  console.log(`Classes sans ECUE activés: ${classesWithNoSubjects}`);
  console.log(`Total ECUE activés: ${totalSubjects}`);
  console.log(`ECUE sans aucune note: ${totalMissingNotes}`);
}

analyzeClasses().catch(console.error);