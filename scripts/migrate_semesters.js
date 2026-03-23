// scripts/migrate_semesters.js
// ✅ Migration : corrige les semestres "S1"/"S2" legacy
//    en semestres absolus selon le studyYear de chaque document
//
// Collections concernées : subjects, notes, note_sheets
//
// Usage :
//   DRY_RUN=1 node scripts/migrate_semesters.js    ← aperçu
//   node scripts/migrate_semesters.js               ← migration réelle

require("dotenv").config();
const { db, FieldValue } = require("../src/firebase");
const { normalizeSemesterCode, semesterMatchesStudyYear } = require("../utils/semesters");

const DRY_RUN = process.env.DRY_RUN === "1" || process.env.DRY_RUN === "true";
const COLLECTION = process.env.COLLECTION || "all"; // "subjects" | "notes" | "note_sheets" | "all"

function cleanStr(x) { return (x ?? "").toString().trim(); }

/* ─────────────────────────────────────────────
   Migration subjects
───────────────────────────────────────────── */
async function migrateSubjects() {
  console.log("\n--- Migration: subjects ---");
  const snap = await db.collection("subjects").limit(10000).get();
  console.log(`Documents: ${snap.size}`);

  let patched = 0, skipped = 0;
  const CHUNK = 400;
  let batch = db.batch();
  let ops = 0;

  for (const doc of snap.docs) {
    const d = doc.data() || {};
    const studyYear = d.studyYear;
    const rawSemester = cleanStr(d.semesterMode || d.semester || "S1");

    // Si pas de studyYear → on ne peut pas normaliser
    if (studyYear === null || studyYear === undefined || studyYear === "") {
      skipped++;
      continue;
    }

    const normalized = normalizeSemesterCode(rawSemester, studyYear);

    // Déjà correct
    if (normalized === rawSemester && !d.semester) { skipped++; continue; }

    const patch = {
      semesterMode: normalized,
      updatedAt: new Date(),
    };
    // Supprimer l'ancien champ "semester" si présent (unification → semesterMode)
    if (d.semester !== undefined) patch.semester = FieldValue.delete();

    if (DRY_RUN) {
      console.log(`  [DRY] ${doc.id}: "${rawSemester}" → "${normalized}" (year=${studyYear})`);
      patched++;
      continue;
    }

    batch.set(doc.ref, patch, { merge: true });
    ops++;
    patched++;

    if (ops >= CHUNK) {
      await batch.commit();
      batch = db.batch();
      ops = 0;
      console.log(`  Progress: ${patched}/${snap.size}`);
    }
  }

  if (!DRY_RUN && ops > 0) await batch.commit();
  console.log(`✅ subjects: ${patched} modifiés, ${skipped} ignorés`);
}

/* ─────────────────────────────────────────────
   Migration notes
───────────────────────────────────────────── */
async function migrateNotes() {
  console.log("\n--- Migration: notes ---");

  // Pour les notes, le studyYear est sur l'étudiant → on charge d'abord
  // le mapping studentId → studyYear depuis students
  const studentsSnap = await db.collection("students").limit(10000).get();
  const studyYearByStudent = new Map();
  studentsSnap.forEach((doc) => {
    const s = doc.data() || {};
    if (s.studyYear !== undefined && s.studyYear !== null) {
      studyYearByStudent.set(doc.id, Number(s.studyYear));
    }
  });
  console.log(`Mapping étudiants: ${studyYearByStudent.size}`);

  const snap = await db.collection("notes").limit(50000).get();
  console.log(`Documents notes: ${snap.size}`);

  let patched = 0, skipped = 0;
  const CHUNK = 400;
  let batch = db.batch();
  let ops = 0;

  for (const doc of snap.docs) {
    const d = doc.data() || {};
    const rawSemester = cleanStr(d.semester || "");
    if (!rawSemester) { skipped++; continue; }

    const studentId = cleanStr(d.studentId || "");
    const studyYear = studyYearByStudent.get(studentId);

    if (!studyYear) { skipped++; continue; }

    const normalized = normalizeSemesterCode(rawSemester, studyYear);
    if (normalized === rawSemester) { skipped++; continue; }

    if (DRY_RUN) {
      console.log(`  [DRY] note ${doc.id}: "${rawSemester}" → "${normalized}" (student=${studentId}, year=${studyYear})`);
      patched++;
      continue;
    }

    batch.set(doc.ref, { semester: normalized, updatedAt: new Date() }, { merge: true });
    ops++;
    patched++;

    if (ops >= CHUNK) {
      await batch.commit();
      batch = db.batch();
      ops = 0;
      console.log(`  Progress: ${patched}`);
    }
  }

  if (!DRY_RUN && ops > 0) await batch.commit();
  console.log(`✅ notes: ${patched} modifiées, ${skipped} ignorées`);
}

/* ─────────────────────────────────────────────
   Migration note_sheets
───────────────────────────────────────────── */
async function migrateNoteSheets() {
  console.log("\n--- Migration: note_sheets ---");

  // note_sheets ont classId composite → on extrait studyYear depuis l'ID
  const snap = await db.collection("note_sheets").limit(10000).get();
  console.log(`Documents note_sheets: ${snap.size}`);

  let patched = 0, skipped = 0;
  const CHUNK = 400;
  let batch = db.batch();
  let ops = 0;

  for (const doc of snap.docs) {
    const d = doc.data() || {};
    const rawSemester = cleanStr(d.semester || d.examType || "");

    // Le semestre dans note_sheets est "examType" pas "semester"
    // On ne touche pas examType (CC/SN) — seulement le champ semester si présent
    const semField = cleanStr(d.semester || "");
    if (!semField) { skipped++; continue; }

    // Extraire studyYear depuis classId composite
    const classId = cleanStr(d.classId || "");
    const parts = classId.split("|");
    const studyYear = parts.length >= 6 ? Number(cleanStr(parts[5])) : null;

    if (!studyYear || !Number.isFinite(studyYear)) { skipped++; continue; }

    const normalized = normalizeSemesterCode(semField, studyYear);
    if (normalized === semField) { skipped++; continue; }

    if (DRY_RUN) {
      console.log(`  [DRY] sheet ${doc.id}: "${semField}" → "${normalized}" (year=${studyYear})`);
      patched++;
      continue;
    }

    batch.set(doc.ref, { semester: normalized, updatedAt: new Date() }, { merge: true });
    ops++;
    patched++;

    if (ops >= CHUNK) {
      await batch.commit();
      batch = db.batch();
      ops = 0;
    }
  }

  if (!DRY_RUN && ops > 0) await batch.commit();
  console.log(`✅ note_sheets: ${patched} modifiées, ${skipped} ignorées`);
}

/* ─────────────────────────────────────────────
   Main
───────────────────────────────────────────── */
async function main() {
  console.log("====================================================");
  console.log("  Migration IPMBTPE — Semestres absolus");
  console.log(`  Mode : ${DRY_RUN ? "DRY RUN (aucune écriture)" : "PRODUCTION"}`);
  console.log(`  Collection : ${COLLECTION}`);
  console.log("====================================================");

  if (COLLECTION === "all" || COLLECTION === "subjects") await migrateSubjects();
  if (COLLECTION === "all" || COLLECTION === "notes") await migrateNotes();
  if (COLLECTION === "all" || COLLECTION === "note_sheets") await migrateNoteSheets();

  console.log("\n====================================================");
  console.log("  Migration semestres terminée !");
  if (DRY_RUN) {
    console.log("  ⚠️  Mode DRY RUN : rien n'a été écrit.");
    console.log("  Relance sans DRY_RUN=1 pour appliquer.");
  }
  console.log("====================================================");
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("❌ Erreur :", err);
    process.exit(1);
  });