// scripts/migrate_licence3_notes.js
require("dotenv").config();
const { db } = require("../src/firebase");

const DRY_RUN = process.env.DRY_RUN === "1" || process.env.DRY_RUN === "true";

function cleanStr(x) { return (x ?? "").toString().trim(); }

function normalizeAcademicYear(y) {
  const s = cleanStr(y);
  if (!s) return "";
  return s.replace(/[–—]/g, "-").replace(/\s*\/\s*/g, "-").replace(/\s*-\s*/g, "-");
}

function normalizeSemester(v) {
  const s = cleanStr(v).toUpperCase();
  if (s === "S1" || s === "S2") return s;
  if (s === "S1S2" || s === "S1&S2") return "S1S2";
  return "S1";
}

// Fonction de conversion pour les classId
function convertOldClassIdToNew(oldClassId, academicYear) {
  // Ancien format: "2025-2026/Filières_de_gestionIBA[LICENCE3]" ou "2025-2026|Filières de gestion|BFA||LICENCE|3"
  const raw = cleanStr(oldClassId);
  if (raw.includes("__")) return raw; // déjà nouveau

  if (raw.includes("|")) {
    const parts = raw.split("|");
    if (parts.length >= 6) {
      const [, filiere, specialiteCode, optionCode, cycle, studyYear] = parts;
      return [filiere, specialiteCode, optionCode || "", cycle, studyYear].join("__");
    }
  }

  // Format "2025-2026/Filières_de_gestionIBA[LICENCE3]" → extraire infos
  // Exemple: "2025-2026/Filières_de_gestionIBA[LICENCE3]"
  const match = raw.match(/(\d{4}-\d{4})\/(.+)\[(.+)(\d)\]/);
  if (match) {
    const [, ay, filiere, cycle, studyYear] = match;
    const specialiteCode = filiere.includes("gestion") ? "BFA" : "BAT"; // approximatif
    const optionCode = "";
    return [filiere, specialiteCode, optionCode, cycle, studyYear].join("__");
  }

  // Fallback: on utilise ce qu'on a
  console.warn(`Impossible de convertir classId: ${raw}`);
  return raw;
}

function getStudyYearFromClassKey(classKey) {
  const parts = classKey.split("::");
  if (parts.length >= 4) return parseInt(parts[2], 10);
  return null;
}

function relativeToAbsolute(relativeSemester, studyYear) {
  const y = Number(studyYear);
  if (isNaN(y)) return relativeSemester;
  const base = (y - 1) * 2;
  if (relativeSemester === "S1") return `S${base + 1}`;
  if (relativeSemester === "S2") return `S${base + 2}`;
  return relativeSemester;
}

function buildSheetId(academicYear, classId, semester, examType, subjectId) {
  return `${normalizeAcademicYear(academicYear)}__${classId}__${normalizeSemester(semester)}__${cleanStr(examType)}__${cleanStr(subjectId)}`;
}

async function migrateNoteSheets() {
  console.log("--- Migration des note_sheets de Licence 3 ---");
  const snap = await db.collection("note_sheets").get();
  console.log(`Documents trouvés: ${snap.size}`);

  let patched = 0, skipped = 0;
  for (const doc of snap.docs) {
    const data = doc.data();
    const oldId = doc.id;

    // Ne traiter que les documents concernant les classes de Licence 3
    const classId = data.classId;
    if (!classId || !(classId.includes("LICENCE3") || classId.includes("LICENCE3"))) {
      skipped++;
      continue;
    }

    const academicYear = data.academicYear;
    const oldSemester = data.semester;
    const examType = data.examType;
    const subjectId = data.subjectId;

    if (!academicYear || !oldSemester || !examType || !subjectId) {
      console.warn(`⚠️ Document ${oldId} incomplet, ignoré.`);
      skipped++;
      continue;
    }

    // Déterminer studyYear à partir du classId
    let studyYear = null;
    if (classId.includes("::")) {
      studyYear = getStudyYearFromClassKey(classId);
    } else {
      // Essayer d'extraire depuis le classId
      const match = classId.match(/LICENCE(\d)/);
      if (match) studyYear = parseInt(match[1], 10);
    }
    if (!studyYear) {
      console.warn(`⚠️ studyYear non trouvé pour ${oldId}, ignoré.`);
      skipped++;
      continue;
    }

    const absoluteSemester = relativeToAbsolute(oldSemester, studyYear);
    if (absoluteSemester === oldSemester) {
      console.log(`⏩ Pas de changement pour ${oldId} (semestre déjà absolu).`);
      skipped++;
      continue;
    }

    // Nouveau classId
    const newClassId = convertOldClassIdToNew(classId, academicYear);
    const newSheetId = buildSheetId(academicYear, newClassId, absoluteSemester, examType, subjectId);

    console.log(`🔁 ${oldId} → ${newSheetId}`);
    console.log(`   classId: ${classId} → ${newClassId}`);
    console.log(`   semester: ${oldSemester} → ${absoluteSemester}`);

    if (!DRY_RUN) {
      // Copier le document
      const newRef = db.collection("note_sheets").doc(newSheetId);
      await newRef.set({
        ...data,
        classId: newClassId,
        semester: absoluteSemester,
        updatedAt: new Date(),
        migratedFrom: oldId,
      });
      // Supprimer l'ancien
      await doc.ref.delete();
      patched++;
    } else {
      patched++;
    }
  }

  console.log(`Résultat note_sheets: ${patched} migré(s), ${skipped} ignoré(s).`);
}

async function migrateNotes() {
  console.log("\n--- Migration des notes individuelles de Licence 3 ---");
  const snap = await db.collection("notes").get();
  console.log(`Documents trouvés: ${snap.size}`);

  let patched = 0, skipped = 0;
  for (const doc of snap.docs) {
    const data = doc.data();
    const oldId = doc.id;

    const classId = data.classId;
    if (!classId || !(classId.includes("LICENCE3") || classId.includes("LICENCE3"))) {
      skipped++;
      continue;
    }

    const academicYear = data.academicYear;
    const oldSemester = data.semester;
    const exam = data.exam;
    const session = data.session;
    const subjectCode = data.subjectCode;
    const studentId = data.studentId;

    if (!academicYear || !oldSemester || !exam || !session || !subjectCode || !studentId) {
      console.warn(`⚠️ Document ${oldId} incomplet, ignoré.`);
      skipped++;
      continue;
    }

    let studyYear = null;
    if (classId.includes("::")) {
      studyYear = getStudyYearFromClassKey(classId);
    } else {
      const match = classId.match(/LICENCE(\d)/);
      if (match) studyYear = parseInt(match[1], 10);
    }
    if (!studyYear) {
      console.warn(`⚠️ studyYear non trouvé pour ${oldId}, ignoré.`);
      skipped++;
      continue;
    }

    const absoluteSemester = relativeToAbsolute(oldSemester, studyYear);
    if (absoluteSemester === oldSemester) {
      skipped++;
      continue;
    }

    const newClassId = convertOldClassIdToNew(classId, academicYear);
    const newDocId = [
      normalizeAcademicYear(academicYear),
      newClassId,
      absoluteSemester,
      exam,
      session,
      subjectCode,
      studentId,
    ].join("__");

    console.log(`🔁 ${oldId} → ${newDocId}`);

    if (!DRY_RUN) {
      const newRef = db.collection("notes").doc(newDocId);
      await newRef.set({
        ...data,
        classId: newClassId,
        semester: absoluteSemester,
        updatedAt: new Date(),
        migratedFrom: oldId,
      });
      await doc.ref.delete();
      patched++;
    } else {
      patched++;
    }
  }

  console.log(`Résultat notes: ${patched} migré(s), ${skipped} ignoré(s).`);
}

async function main() {
  console.log("====================================================");
  console.log("Migration des notes de Licence 3 vers semestres absolus");
  console.log(`Mode: ${DRY_RUN ? "DRY RUN" : "PRODUCTION"}`);
  console.log("====================================================");
  await migrateNoteSheets();
  await migrateNotes();
  console.log("\n✅ Migration terminée.");
  if (DRY_RUN) console.log("⚠️ Aucune donnée n'a été modifiée. Relancez sans DRY_RUN=1 pour appliquer.");
}

main().catch(console.error);