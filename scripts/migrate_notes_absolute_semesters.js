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

// Même fonction que dans classes.js pour construire l’ID stable
function buildClassDocId({ filiere, specialiteCode, optionCode, cycle, studyYear }) {
  return [
    cleanStr(filiere),
    cleanStr(specialiteCode),
    cleanStr(optionCode || ""),
    cleanStr(cycle),
    cleanStr(studyYear ?? ""),
  ].join("__").replace(/[\/\\]/g, "_");
}

// Fonction pour extraire les infos d’un classId au format | ou __
function parseClassId(classId) {
  const parts = classId.split("__");
  if (parts.length >= 5) {
    const [filiere, specialiteCode, optionCode, cycle, studyYear] = parts;
    return { filiere, specialiteCode, optionCode, cycle, studyYear };
  }
  // format pipe : academicYear|filiere|specialiteCode|optionCode|cycle|studyYear
  const partsPipe = classId.split("|");
  if (partsPipe.length >= 6) {
    const [, filiere, specialiteCode, optionCode, cycle, studyYear] = partsPipe;
    return { filiere, specialiteCode, optionCode, cycle, studyYear };
  }
  return null;
}

// Construit le nouvel ID de note_sheet (identique à notes.js)
function buildSheetId({ academicYear, classId, semester, examType, subjectId }) {
  const ay = normalizeAcademicYear(academicYear);
  const cid = cleanStr(classId);
  const sem = normalizeSemester(semester);
  const et = cleanStr(examType);
  const sid = cleanStr(subjectId);
  return `${ay}__${cid}__${sem}__${et}__${sid}`;
}

// Calcule le semestre absolu à partir d’un semestre relatif (S1, S2) et du studyYear
function relativeToAbsolute(relativeSemester, studyYear) {
  const y = Number(studyYear);
  if (isNaN(y)) return relativeSemester;
  const base = (y - 1) * 2;
  if (relativeSemester === "S1") return `S${base + 1}`;
  if (relativeSemester === "S2") return `S${base + 2}`;
  return relativeSemester;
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

    // Récupération des infos existantes
    const academicYear = data.academicYear;
    const oldClassId = data.classId;
    const semesterRel = data.semester; // "S1" ou "S2"
    const examType = data.examType;
    const subjectId = data.subjectId;
    const subjectCode = data.subjectCode;

    if (!academicYear || !oldClassId || !semesterRel || !examType || !subjectId) {
      console.warn(`⚠️ Document ${oldId} incomplet (champs manquants), ignoré.`);
      skipped++;
      continue;
    }

    // Déduire studyYear depuis classId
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

    // Calcul du semestre absolu
    const absoluteSemester = relativeToAbsolute(semesterRel, studyYear);
    if (absoluteSemester === semesterRel) {
      console.log(`⏩ Pas de changement pour ${oldId} (semestre déjà absolu).`);
      skipped++;
      continue;
    }

    // Construction du nouveau classId au format __
    const newClassId = buildClassDocId({
      filiere: parsed.filiere,
      specialiteCode: parsed.specialiteCode,
      optionCode: parsed.optionCode,
      cycle: parsed.cycle,
      studyYear: parsed.studyYear,
    });

    // Nouvel ID du document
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
        // Copier le document avec les nouvelles valeurs
        const newRef = db.collection("note_sheets").doc(newId);
        const newData = {
          ...data,
          classId: newClassId,
          semester: absoluteSemester,
          updatedAt: new Date(),
          migratedFrom: oldId,
        };
        await newRef.set(newData);
        // Supprimer l’ancien
        await doc.ref.delete();
        patched++;
      } catch (err) {
        console.error(`❌ Erreur lors de la migration de ${oldId} :`, err.message);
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
    if (absoluteSemester === semesterRel) {
      console.log(`⏩ Pas de changement pour ${oldId} (semestre déjà absolu).`);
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

    // L’ID d’un document notes est construit avec les mêmes composants que buildSheetId
    // mais avec studentId en plus. Dans notes.js, la fonction buildNoteDocId suit le format :
    // academicYear__classId__semester__exam__session__ecueCode__studentId
    // Ici on va recréer l’ID avec les nouvelles valeurs.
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
        console.error(`❌ Erreur lors de la migration de ${oldId} :`, err.message);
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
  console.log("Migration des notes (note_sheets, notes) vers semestres absolus");
  console.log(`Mode : ${DRY_RUN ? "DRY RUN" : "PRODUCTION"}`);
  console.log("====================================================");

  await migrateNoteSheets();
  await migrateNotes();

  console.log("\n✅ Migration terminée.");
  if (DRY_RUN) console.log("⚠️ Aucune donnée n’a été modifiée. Relancez sans DRY_RUN=1 pour appliquer.");
}

main().catch(console.error);