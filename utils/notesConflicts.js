// utils/notesConflicts.js
const { db } = require("../src/firebase");

/**
 * Détecte s'il existe déjà des notes saisies (nominatif ou anonyme)
 * pour un contexte (academicYear, classId, semester, examType, subjectId).
 *
 * Source principale: note_sheets (fiable car c’est ta “fiche”)
 * Fallback: notes (au cas où)
 */

function cleanStr(x) {
  return (x ?? "").toString().trim();
}

function normalizeAcademicYear(y) {
  const s = cleanStr(y);
  if (!s) return "";
  return s
    .replace(/[–—]/g, "-")
    .replace(/\s*\/\s*/g, "-")
    .replace(/\s*-\s*/g, "-");
}

function normalizeSemester(s) {
  const v = cleanStr(s).toUpperCase();
  return v === "S1" || v === "S2" ? v : "S1";
}

function normalizeExamType(s) {
  const v = cleanStr(s).toUpperCase();
  return ["CC", "SN", "EXAMEN"].includes(v) ? v : "SN";
}

function hasAnyValueInEntries(entries) {
  if (!entries || typeof entries !== "object") return false;

  // entries[key] = { main, retake, final, ... }
  for (const k of Object.keys(entries)) {
    const e = entries[k] || {};
    const main = e.main ?? null;
    const retake = e.retake ?? null;
    const final = e.final ?? null;

    // dès qu’une valeur est non-null => notes présentes
    if (main !== null && main !== undefined) return true;
    if (retake !== null && retake !== undefined) return true;
    if (final !== null && final !== undefined) return true;
  }
  return false;
}

/**
 * Check dans note_sheets:
 * - on filtre par meta (academicYear, classId, semester, examType, subjectId)
 * - on retourne true si au moins 1 sheet contient au moins 1 note (main/retake/final)
 */
async function hasNotesInSheets({ academicYear, classId, semester, examType, subjectId }) {
  const ay = normalizeAcademicYear(academicYear);
  const cid = cleanStr(classId);
  const sem = normalizeSemester(semester);
  const ex = normalizeExamType(examType);
  const sid = cleanStr(subjectId);

  if (!ay || !cid || !sem || !ex || !sid) return false;

  // note_sheets docs contiennent ces champs (dans ton routes/notes.js)
  const snap = await db
    .collection("note_sheets")
    .where("academicYear", "==", ay)
    .where("classId", "==", cid)
    .where("semester", "==", sem)
    .where("examType", "==", ex)
    .where("subjectId", "==", sid)
    .limit(20) // il peut y avoir 1 nominatif + plusieurs anonymes (examId différents)
    .get();

  if (snap.empty) return false;

  for (const doc of snap.docs) {
    const data = doc.data() || {};
    if (hasAnyValueInEntries(data.entries)) return true;
  }
  return false;
}

/**
 * Fallback dans collection "notes":
 * - on filtre sur meta (academicYear, classId, semester, exam, subjectId ou subjectCode)
 * - si au moins 1 doc => notes présentes
 */
async function hasNotesInNotesCollection({
  academicYear,
  classId,
  semester,
  examType,
  subjectId,
  subjectCode,
}) {
  const ay = normalizeAcademicYear(academicYear);
  const cid = cleanStr(classId);
  const sem = normalizeSemester(semester);
  const ex = normalizeExamType(examType);
  const sid = cleanStr(subjectId);
  const scode = cleanStr(subjectCode);

  if (!ay || !cid || !sem || !ex) return false;

  // On essaie avec subjectId (si tu le sauvegardes bien dans notes)
  if (sid) {
    const snap1 = await db
      .collection("notes")
      .where("academicYear", "==", ay)
      .where("classId", "==", cid)
      .where("semester", "==", sem)
      .where("exam", "==", ex)
      .where("subjectId", "==", sid)
      .limit(1)
      .get();

    if (!snap1.empty) return true;
  }

  // sinon fallback subjectCode
  if (scode) {
    const snap2 = await db
      .collection("notes")
      .where("academicYear", "==", ay)
      .where("classId", "==", cid)
      .where("semester", "==", sem)
      .where("exam", "==", ex)
      .where("subjectCode", "==", scode)
      .limit(1)
      .get();

    if (!snap2.empty) return true;
  }

  return false;
}

/**
 * API principale : renvoie { hasNotes, source }
 */
async function hasExistingNotesForContext(meta) {
  const inSheets = await hasNotesInSheets(meta);
  if (inSheets) return { hasNotes: true, source: "note_sheets" };

  const inNotes = await hasNotesInNotesCollection(meta);
  if (inNotes) return { hasNotes: true, source: "notes" };

  return { hasNotes: false, source: null };
}

module.exports = {
  cleanStr,
  normalizeAcademicYear,
  normalizeSemester,
  normalizeExamType,
  hasExistingNotesForContext,
};