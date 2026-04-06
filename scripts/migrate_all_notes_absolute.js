// scripts/migrate_all_notes_absolute.js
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

// Idem que classes.js
function buildClassDocId({ filiere, specialiteCode, optionCode, cycle, studyYear }) {
  return [
    cleanStr(filiere),
    cleanStr(specialiteCode),
    cleanStr(optionCode || ""),
    cleanStr(cycle),
    cleanStr(studyYear ?? ""),
  ].join("__").replace(/[\/\\]/g, "_");
}

// Parse classId en composants (pipe ou __)
function parseClassId(classId) {
  const parts = classId.split("__");
  if (parts.length >= 5) {
    const [filiere, specialiteCode, optionCode, cycle, studyYear] = parts;
    return { filiere, specialiteCode, optionCode, cycle, studyYear };
  }
  const partsPipe = classId.split("|");
  if (partsPipe.length >= 6) {
    const [, filiere, specialiteCode, optionCode, cycle, studyYear] = partsPipe;
    return { filiere, specialiteCode, optionCode, cycle, studyYear };
  }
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

// ✅ Version corrigée : accepte un objet
function buildSheetId({ academicYear, classId, semester, examType, subjectId }) {
  return `${normalizeAcademicYear(academicYear)}__${classId}__${normalizeSemester(semester)}__${cleanStr(examType)}__${cleanStr(subjectId)}`;
}

// ------------------------------
// 1. Migration des note_sheets
// ------------------------------
async function migrateNoteSheets() {
  console.log("\n--- Migration note_sheets ---");
  const snap = await db.collection("note_sheets").get();
  console.log(`Documents trouvés : ${snap.size}`);

  let patched = 0, skipped = 0, errors = 0;

  for (const doc of snap.docs) {
    const data = doc.data();
    const oldId = doc.id;

    const academicYear = data.academicYear;
    const oldClassId = data.classId;
    const semesterRel = data.semester;
    const examType = data.examType;
    const subjectId = data.subjectId;

    if (!academicYear || !oldClassId || !semesterRel || !examType || !subjectId) {
      console.warn(`⚠️ Document ${oldId} incomplet, ignoré.`);
      skipped++;
      continue;
    }

    const parsed = parseClassId(oldClassId);
    if (!parsed) {
      console.warn(`⚠️ Impossible de parser classId "${oldClassId}" pour ${oldId}, ignoré.`);
      skipped++;
      continue;
    }
    const studyYear = parsed.studyYear;
    if (!studyYear) {
      console.warn(`⚠️ studyYear manquant pour ${oldId}, ignoré.`);
      skipped++;
      continue;
    }

    const absoluteSemester = relativeToAbsolute(semesterRel, studyYear);
    if (absoluteSemester === semesterRel && !oldClassId.includes("|")) {
      // déjà au bon format
      skipped++;
      continue;
    }

    const newClassId = buildClassDocId({
      filiere: parsed.filiere,
      specialiteCode: parsed.specialiteCode,
      optionCode: parsed.optionCode,
      cycle: parsed.cycle,
      studyYear: parsed.studyYear,
    });

    const newId = buildSheetId({
      academicYear,
      classId: newClassId,
      semester: absoluteSemester,
      examType,
      subjectId,
    });

    console.log(`🔁 ${oldId} → ${newId}`);
    console.log(`   classId: ${oldClassId} → ${newClassId}`);
    console.log(`   semester: ${semesterRel} → ${absoluteSemester}`);

    if (!DRY_RUN) {
      try {
        const newRef = db.collection("note_sheets").doc(newId);
        const newData = {
          ...data,
          classId: newClassId,
          semester: absoluteSemester,
          updatedAt: new Date(),
          migratedFrom: oldId,
        };
        await newRef.set(newData);
        await doc.ref.delete();
        patched++;
      } catch (err) {
        console.error(`❌ Erreur migration ${oldId} :`, err.message);
        errors++;
      }
    } else {
      patched++;
    }
  }

  console.log(`Résultat note_sheets : ${patched} migré(s), ${skipped} ignoré(s), ${errors} erreur(s).`);
}

// ------------------------------
// 2. Migration des notes individuelles
// ------------------------------
async function migrateNotes() {
  console.log("\n--- Migration notes ---");
  const snap = await db.collection("notes").get();
  console.log(`Documents trouvés : ${snap.size}`);

  let patched = 0, skipped = 0, errors = 0;

  for (const doc of snap.docs) {
    const data = doc.data();
    const oldId = doc.id;

    const academicYear = data.academicYear;
    const oldClassId = data.classId;
    const semesterRel = data.semester;
    const exam = data.exam;
    const session = data.session;
    const subjectCode = data.subjectCode;
    const studentId = data.studentId;

    if (!academicYear || !oldClassId || !semesterRel || !exam || !session || !subjectCode || !studentId) {
      console.warn(`⚠️ Document ${oldId} incomplet, ignoré.`);
      skipped++;
      continue;
    }

    const parsed = parseClassId(oldClassId);
    if (!parsed) {
      console.warn(`⚠️ Impossible de parser classId "${oldClassId}" pour ${oldId}, ignoré.`);
      skipped++;
      continue;
    }
    const studyYear = parsed.studyYear;
    if (!studyYear) {
      console.warn(`⚠️ studyYear manquant pour ${oldId}, ignoré.`);
      skipped++;
      continue;
    }

    const absoluteSemester = relativeToAbsolute(semesterRel, studyYear);
    if (absoluteSemester === semesterRel && !oldClassId.includes("|")) {
      skipped++;
      continue;
    }

    const newClassId = buildClassDocId({
      filiere: parsed.filiere,
      specialiteCode: parsed.specialiteCode,
      optionCode: parsed.optionCode,
      cycle: parsed.cycle,
      studyYear: parsed.studyYear,
    });

    const newId = [
      normalizeAcademicYear(academicYear),
      newClassId,
      absoluteSemester,
      exam,
      session,
      subjectCode,
      studentId,
    ].join("__");

    console.log(`🔁 ${oldId} → ${newId}`);
    console.log(`   classId: ${oldClassId} → ${newClassId}`);
    console.log(`   semester: ${semesterRel} → ${absoluteSemester}`);

    if (!DRY_RUN) {
      try {
        const newRef = db.collection("notes").doc(newId);
        const newData = {
          ...data,
          classId: newClassId,
          semester: absoluteSemester,
          updatedAt: new Date(),
          migratedFrom: oldId,
        };
        await newRef.set(newData);
        await doc.ref.delete();
        patched++;
      } catch (err) {
        console.error(`❌ Erreur migration ${oldId} :`, err.message);
        errors++;
      }
    } else {
      patched++;
    }
  }

  console.log(`Résultat notes : ${patched} migré(s), ${skipped} ignoré(s), ${errors} erreur(s).`);
}

// ------------------------------
// Main
// ------------------------------
async function main() {
  console.log("====================================================");
  console.log("Migration complète des notes vers semestres absolus");
  console.log(`Mode : ${DRY_RUN ? "DRY RUN" : "PRODUCTION"}`);
  console.log("====================================================");

  await migrateNoteSheets();
  await migrateNotes();

  console.log("\n✅ Migration terminée.");
  if (DRY_RUN) console.log("⚠️ Mode DRY RUN : aucune écriture réelle.");
}

main().catch(console.error);