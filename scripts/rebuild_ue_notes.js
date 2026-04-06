// scripts/rebuild_ue_notes.js
require("dotenv").config();
const { db, FieldValue } = require("../src/firebase");

const cleanStr = (x) => (x ?? "").toString().trim();

async function rebuildUeNotes() {
  // Paramètres : adaptez selon votre année académique et votre classe
  const academicYear = "2025-2026";
  const classId = "Filières de gestion__GRH____LICENCE__3";
  const semester = "S5";
  const examType = "CC";
  const session = "Principale"; // ou "Rattrapage"

  // 1) Récupérer tous les ECUE avec leurs moduleCode
  const subjectsSnap = await db.collection("subjects")
    .where("academicYear", "==", academicYear)
    .where("classId", "==", classId)
    .where("semesterMode", "==", semester)
    .get();

  const ecueByModule = new Map(); // moduleCode -> [{ecueCode, ecueId, coefficient?}]
  subjectsSnap.forEach(doc => {
    const data = doc.data();
    const ecueCode = cleanStr(data.code || data.subjectCode);
    const moduleCode = cleanStr(data.moduleCode);
    if (!ecueCode || !moduleCode) return;
    if (!ecueByModule.has(moduleCode)) ecueByModule.set(moduleCode, []);
    ecueByModule.get(moduleCode).push({
      ecueCode,
      ecueId: doc.id,
      coefficient: data.coefficient || 1,
    });
  });

  // 2) Récupérer toutes les notes pour cette classe (individuelles)
  const notesSnap = await db.collection("notes")
    .where("academicYear", "==", academicYear)
    .where("classId", "==", classId)
    .where("semester", "==", semester)
    .where("exam", "==", examType)
    .get();

  // Organiser les notes par ECUE puis par étudiant
  const notesByEcue = new Map(); // ecueCode -> Map<studentId, value>
  notesSnap.forEach(doc => {
    const data = doc.data();
    const ecueCode = cleanStr(data.subjectCode);
    const studentId = cleanStr(data.studentId);
    const value = data.value;
    if (!ecueCode || !studentId || value === null) return;

    if (!notesByEcue.has(ecueCode)) notesByEcue.set(ecueCode, new Map());
    notesByEcue.get(ecueCode).set(studentId, value);
  });

  // 3) Pour chaque UE, calculer la moyenne pour chaque étudiant
  const ueNotes = new Map(); // moduleCode -> Map<studentId, { sum, count, value }>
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

  // 4) Enregistrer les notes des UE dans la collection `ue_notes`
  const batch = db.batch();
  let ops = 0;

  for (const [moduleCode, studentMap] of ueNotes.entries()) {
    for (const [studentId, { final }] of studentMap.entries()) {
      if (final === null) continue;
      const docId = `${academicYear}__${classId}__${semester}__${examType}__${moduleCode}__${studentId}`;
      const ref = db.collection("ue_notes").doc(docId);
      const ueNoteDoc = {
        academicYear,
        classId,
        semester,
        examType,
        moduleCode,
        studentId,
        value: final,
        updatedAt: FieldValue.serverTimestamp(),
        source: "aggregated from ecue notes",
      };
      batch.set(ref, ueNoteDoc, { merge: true });
      ops++;
      if (ops >= 450) {
        await batch.commit();
        batch = db.batch();
        ops = 0;
      }
    }
  }
  if (ops > 0) await batch.commit();

  console.log(`✅ Terminé : ${ueNotes.size} UE traitées, ${ops} notes enregistrées.`);
}

rebuildUeNotes().catch(console.error);