// // routes/classReports.js
// const express = require("express");
// const router = express.Router();
// const { db } = require("../src/firebase");

// // ------------------ helpers ------------------
// function cleanStr(x) {
//   return (x ?? "").toString().trim();
// }

// function normalizeKey(str) {
//   return cleanStr(str)
//     .toLowerCase()
//     .normalize("NFD")
//     .replace(/[\u0300-\u036f]/g, "");
// }

// // ✅ Normalise “2025/2026”, “2025 – 2026”, etc. => “2025-2026”
// function normalizeAcademicYear(y) {
//   const s = cleanStr(y);
//   if (!s) return "";
//   return s
//     .replace(/[–—]/g, "-")
//     .replace(/\s*\/\s*/g, "-")
//     .replace(/\s*-\s*/g, "-");
// }

// function pickNoteValue(d) {
//   const v =
//     d.value ??
//     d.note ??
//     d.score ??
//     d.mark ??
//     d.cc ??
//     d.sn ??
//     d.points ??
//     null;

//   if (v === null || v === undefined) return "";
//   if (typeof v === "number") return String(v);
//   return cleanStr(v);
// }

// function getFullName(s) {
//   const last = cleanStr(s.lastName || "").toUpperCase();
//   const first = cleanStr(s.firstName || "");
//   return cleanStr(`${last} ${first}`);
// }

// // ✅ Parse le classId composite venant de /classes.js
// // format: academicYear|filiere|specialiteCode|optionCode|cycle|studyYear
// function parseCompositeClassId(classId) {
//   const raw = cleanStr(classId);
//   if (!raw) return null;

//   const parts = raw.split("|");
//   if (parts.length < 6) return null;

//   const [academicYear, filiere, specialiteCode, optionCode, cycle, studyYear] =
//     parts;

//   return {
//     academicYear: normalizeAcademicYear(academicYear),
//     filiere: cleanStr(filiere),
//     specialiteCode: cleanStr(specialiteCode),
//     optionCode: cleanStr(optionCode),
//     cycle: cleanStr(cycle),
//     studyYear: cleanStr(studyYear),
//   };
// }

// // ------------------ fetch helpers (robust) ------------------
// async function queryStudentsByCompositeClass({
//   academicYear,
//   filiere,
//   specialiteCode,
//   optionCode,
//   cycle,
//   studyYear,
// }) {
//   const limit = 5000;

//   let snap;
//   try {
//     snap = await db
//       .collection("students")
//       .where("academicYear", "==", academicYear)
//       .limit(limit)
//       .get();
//   } catch (e) {
//     snap = await db.collection("students").limit(limit).get();
//   }

//   const out = [];
//   snap.forEach((d) => {
//     const x = d.data() || {};

//     const ay = normalizeAcademicYear(x.academicYear);
//     if (academicYear && ay !== academicYear) return;

//     const sf = cleanStr(x.filiere);
//     if (filiere && sf !== filiere) return;

//     const sSpec = cleanStr(x.specialiteCode);
//     const sOpt = cleanStr(x.optionCode);

//     const refKey = optionCode || specialiteCode || "";
//     const stRefKey = sOpt || sSpec || "";
//     if (refKey && stRefKey !== refKey) return;

//     const sc = cleanStr(x.cycle);
//     if (cycle && sc !== cycle) return;

//     const sy = cleanStr(x.studyYear);
//     if (studyYear && sy !== studyYear) return;

//     out.push({
//       id: d.id,
//       firstName: x.firstName ?? "",
//       lastName: x.lastName ?? "",
//       matricule: x.matricule ?? "",
//     });
//   });

//   return out;
// }

// async function safeQueryStudents({ classId, academicYear }) {
//   const classKey = parseCompositeClassId(classId);

//   if (classKey && classKey.academicYear) {
//     return queryStudentsByCompositeClass(classKey);
//   }

//   const limit = 5000;

//   try {
//     const snap = await db
//       .collection("students")
//       .where("classId", "==", classId)
//       .limit(limit)
//       .get();

//     const out = [];
//     snap.forEach((d) => {
//       const x = d.data() || {};
//       out.push({
//         id: d.id,
//         firstName: x.firstName ?? "",
//         lastName: x.lastName ?? "",
//         matricule: x.matricule ?? "",
//       });
//     });

//     if (out.length) return out;
//   } catch (_) {}

//   const snap2 = await db.collection("students").limit(limit).get();
//   const out2 = [];
//   snap2.forEach((d) => {
//     const x = d.data() || {};
//     if (cleanStr(x.classId) !== cleanStr(classId)) return;
//     out2.push({
//       id: d.id,
//       firstName: x.firstName ?? "",
//       lastName: x.lastName ?? "",
//       matricule: x.matricule ?? "",
//     });
//   });
//   return out2;
// }

// async function safeQuerySubjectsForMatrix({ classId, academicYear, semester }) {
//   const limit = 5000;
//   const classKey = parseCompositeClassId(classId);
//   const ay = normalizeAcademicYear(academicYear);

//   if (classKey) {
//     const snap = await db.collection("subjects").limit(limit).get();

//     const out = [];
//     snap.forEach((d) => {
//       const x = d.data() || {};

//       const sAy = normalizeAcademicYear(x.academicYear);
//       if (ay && sAy && sAy !== ay) return;

//       if (
//         semester &&
//         cleanStr(x.semester) &&
//         cleanStr(x.semester) !== cleanStr(semester)
//       )
//         return;

//       if (classKey.filiere && cleanStr(x.filiere) !== classKey.filiere) return;

//       const refKey = classKey.optionCode || classKey.specialiteCode || "";
//       const sRefKey = cleanStr(x.optionCode) || cleanStr(x.specialiteCode) || "";
//       if (refKey && sRefKey !== refKey) return;

//       if (classKey.cycle && cleanStr(x.cycle) !== classKey.cycle) return;
//       if (classKey.studyYear && cleanStr(x.studyYear) !== classKey.studyYear)
//         return;

//       const label = cleanStr(x.ueLabel || x.label || x.name || "");
//       if (!label) return;

//       out.push({
//         id: d.id,
//         label,
//         academicYear: x.academicYear ?? null,
//         semester: x.semester ?? null,
//         cycle: x.cycle ?? null,
//         studyYear: x.studyYear ?? null,
//       });
//     });

//     return out;
//   }

//   // fallback
//   let q = db.collection("subjects").where("classId", "==", classId);
//   if (semester) q = q.where("semester", "==", semester);

//   const snap = await q.limit(limit).get();
//   let out = [];
//   snap.forEach((d) => {
//     const x = d.data() || {};
//     const label = cleanStr(x.ueLabel || x.label || x.name || "");
//     if (!label) return;
//     out.push({
//       id: d.id,
//       label,
//       academicYear: x.academicYear ?? null,
//       semester: x.semester ?? null,
//       cycle: x.cycle ?? null,
//       studyYear: x.studyYear ?? null,
//     });
//   });

//   if (ay) out = out.filter((s) => normalizeAcademicYear(s.academicYear) === ay);
//   return out;
// }

// async function loadCatalogMap({ studyYear, cycle }) {
//   const snap = await db
//     .collection("subjects_catalog")
//     .orderBy("updatedAt", "desc")
//     .limit(5000)
//     .get();

//   const map = new Map();
//   snap.forEach((d) => {
//     const x = d.data() || {};
//     const label = cleanStr(x.label);
//     const code = cleanStr(x.code);
//     const y = Number(x.studyYear);
//     const cyc = x.cycle ? cleanStr(x.cycle) : null;

//     if (!label || !code || Number.isNaN(y)) return;

//     const key = `${normalizeKey(label)}__${y}__${normalizeKey(cyc || "ANY")}`;
//     map.set(key, code);
//   });

//   const resolveCode = (label) => {
//     const labK = normalizeKey(label);
//     const y = Number(studyYear);
//     if (!labK || Number.isNaN(y) || y <= 0) return "";

//     if (cycle) {
//       const kExact = `${labK}__${y}__${normalizeKey(cycle)}`;
//       if (map.get(kExact)) return map.get(kExact);
//     }
//     const kAny = `${labK}__${y}__${normalizeKey("ANY")}`;
//     return map.get(kAny) || "";
//   };

//   return resolveCode;
// }

// async function safeQueryNotesForMatrix({
//   classId,
//   academicYear,
//   semester,
//   exam,
//   session,
// }) {
//   const limit = 10000;
//   const ay = normalizeAcademicYear(academicYear);

//   let snap;
//   try {
//     let q = db.collection("notes").where("classId", "==", classId);
//     if (ay) q = q.where("academicYear", "==", ay);
//     snap = await q.limit(limit).get();
//   } catch (_) {
//     snap = await db.collection("notes").limit(limit).get();
//   }

//   const out = [];
//   snap.forEach((d) => {
//     const x = d.data() || {};

//     if (ay && normalizeAcademicYear(x.academicYear) !== ay) return;
//     if (semester && cleanStr(x.semester) !== cleanStr(semester)) return;

//     // ✅ IMPORTANT: compat "examType" / "sessionType" si certains docs ont ça
//     const ex = cleanStr(x.exam || x.examType || "");
//     const se = cleanStr(x.session || x.sessionType || "");
//     if (exam && ex !== cleanStr(exam)) return;
//     if (session && se !== cleanStr(session)) return;

//     out.push({
//       id: d.id,
//       studentId: x.studentId ?? x.etudiantId ?? null,
//       subjectId: x.subjectId ?? x.matiereId ?? null,
//       subjectLabel: x.subjectLabel ?? x.ueLabel ?? x.subjectName ?? null,
//       subjectCode: x.subjectCode ?? x.code ?? null,
//       value: pickNoteValue(x),
//     });
//   });

//   return out;
// }

// // ✅ NEW: lire les anciennes notes depuis note_sheets
// async function loadLegacySheetNotes({
//   classId,
//   academicYear,
//   semester,
//   exam,
//   subjectIdToCode,
// }) {
//   const limit = 5000;

//   const snap = await db
//     .collection("note_sheets")
//     .where("classId", "==", classId)
//     .where("academicYear", "==", academicYear)
//     .where("semester", "==", semester)
//     .where("examType", "==", exam)
//     .limit(limit)
//     .get();

//   const legacyValues = {};

//   snap.forEach((doc) => {
//     const sheet = doc.data() || {};
//     const subjectId = cleanStr(sheet.subjectId);
//     if (!subjectId) return;

//     const subjectCode = cleanStr(subjectIdToCode.get(subjectId) || "");
//     if (!subjectCode) return;

//     const entries = sheet.entries || {};
//     Object.values(entries).forEach((e) => {
//       const sid = cleanStr(e.studentId);
//       if (!sid) return;

//       const v = e.final ?? e.main ?? null;
//       if (!legacyValues[sid]) legacyValues[sid] = {};
//       legacyValues[sid][subjectCode] = v;
//     });
//   });

//   return legacyValues;
// }

// // ------------------------------------------------------------------
// // ✅ GET /class-reports/notes-matrix
// // ------------------------------------------------------------------
// router.get("/notes-matrix", async (req, res) => {
//   try {
//     let { academicYear, classId, semester, exam, session } = req.query;

//     classId = cleanStr(classId);
//     academicYear = normalizeAcademicYear(academicYear);
//     semester = cleanStr(semester);
//     exam = cleanStr(exam);
//     session = cleanStr(session);

//     if (!classId) return res.status(400).json({ error: "classId est requis." });
//     if (!academicYear)
//       return res.status(400).json({ error: "academicYear est requis." });
//     if (!semester)
//       return res.status(400).json({ error: "semester est requis (S1/S2)." });
//     if (!exam)
//       return res.status(400).json({ error: "exam est requis (CC/SN/...)." });
//     if (!session)
//       return res.status(400).json({
//         error: "session est requis (Principale/Rattrapage/...).",
//       });

//     // 1) students
//     const students = await safeQueryStudents({ classId, academicYear });
//     students.sort((a, b) => getFullName(a).localeCompare(getFullName(b)));

//     // 2) subjects
//     const subjects = await safeQuerySubjectsForMatrix({
//       classId,
//       academicYear,
//       semester,
//     });

//     // determine studyYear & cycle
//     const pickedStudyYear = (() => {
//       const v = subjects.find(
//         (s) => s.studyYear !== null && s.studyYear !== undefined
//       )?.studyYear;
//       const n = Number(v);
//       return Number.isNaN(n) ? null : n;
//     })();

//     const pickedCycle = (() => {
//       const v = subjects.find((s) => cleanStr(s.cycle))?.cycle;
//       return cleanStr(v) || "";
//     })();

//     // 3) resolve codes
//     const resolveCode = await loadCatalogMap({
//       studyYear: pickedStudyYear ?? 0,
//       cycle: pickedCycle || null,
//     });

//     let subjectCols = subjects.map((s) => {
//       const code = resolveCode(s.label) || "";
//       return { id: s.id, label: s.label, code: cleanStr(code) };
//     });

//     subjectCols = subjectCols.filter((s) => cleanStr(s.label));

//     subjectCols.sort((a, b) => {
//       const ac = cleanStr(a.code);
//       const bc = cleanStr(b.code);
//       if (ac && bc) return ac.localeCompare(bc);
//       if (ac && !bc) return -1;
//       if (!ac && bc) return 1;
//       return cleanStr(a.label).localeCompare(cleanStr(b.label));
//     });

//     const subjectIdToCode = new Map();
//     subjectCols.forEach((s) => subjectIdToCode.set(s.id, cleanStr(s.code)));

//     const labelToCode = new Map();
//     subjectCols.forEach((s) =>
//       labelToCode.set(normalizeKey(s.label), cleanStr(s.code))
//     );

//     // 4) notes modernes
//     const notes = await safeQueryNotesForMatrix({
//       classId,
//       academicYear,
//       semester,
//       exam,
//       session,
//     });

//     const values = {};
//     for (const st of students) values[st.id] = {};

//     notes.forEach((n) => {
//       const sid = cleanStr(n.studentId);
//       if (!sid) return;

//       let code = cleanStr(n.subjectCode);
//       if (!code && n.subjectId)
//         code = cleanStr(subjectIdToCode.get(n.subjectId) || "");
//       if (!code && n.subjectLabel)
//         code = cleanStr(labelToCode.get(normalizeKey(n.subjectLabel)) || "");
//       if (!code) return;

//       if (!values[sid]) values[sid] = {};
//       values[sid][code] = n.value;
//     });

//     // ✅ 5) legacy notes (note_sheets) => fallback si note moderne absente
//     const legacyValues = await loadLegacySheetNotes({
//       classId,
//       academicYear,
//       semester,
//       exam, // examType dans note_sheets correspond à exam ici
//       subjectIdToCode,
//     });

//     for (const sid of Object.keys(legacyValues)) {
//       if (!values[sid]) values[sid] = {};
//       for (const code of Object.keys(legacyValues[sid])) {
//         if (values[sid][code] === undefined) {
//           values[sid][code] = legacyValues[sid][code];
//         }
//       }
//     }

//     // ------------------------------------------------------------
//     // ✅ NEW: masquer les colonnes UE où AUCUN étudiant n'a composé
//     // (c.-à-d. aucune valeur non vide pour ce code, pour ce filtre
//     //  academicYear/classId/semester/exam/session)
//     // ------------------------------------------------------------
//     const hasAnyValueForCode = (code) => {
//       const c = cleanStr(code);
//       if (!c) return false;
//       for (const sid of Object.keys(values)) {
//         const v = values?.[sid]?.[c];
//         if (v === undefined || v === null) continue;
//         const s = String(v).trim();
//         if (s !== "") return true;
//       }
//       return false;
//     };

//     const keptCodes = new Set();

//     // On garde uniquement les matières qui ont un code ET au moins une note
//     subjectCols = subjectCols.filter((s) => {
//       const code = cleanStr(s.code);
//       if (!code) return false;
//       const ok = hasAnyValueForCode(code);
//       if (ok) keptCodes.add(code);
//       return ok;
//     });

//     // On prune aussi values pour éviter d'envoyer des colonnes inutiles
//     for (const sid of Object.keys(values)) {
//       const row = values[sid] || {};
//       const pruned = {};
//       for (const code of Object.keys(row)) {
//         if (keptCodes.has(code)) pruned[code] = row[code];
//       }
//       values[sid] = pruned;
//     }

//     // ✅ debug counts: combien de notes au total (pour aider ton UI)
//     let notesCount = 0;
//     Object.keys(values).forEach((sid) => {
//       notesCount += Object.keys(values[sid] || {}).length;
//     });

//     return res.json({
//       meta: {
//         academicYear,
//         classId,
//         semester,
//         exam,
//         session,
//         cycle: pickedCycle || null,
//         studyYear: pickedStudyYear ?? null,
//       },
//       students,
//       subjects: subjectCols,
//       values,
//       stats: {
//         students: students.length,
//         subjects: subjectCols.length,
//         notes: notesCount,
//       },
//     });
//   } catch (err) {
//     console.error(err);
//     return res.status(500).json({ error: err.message || "Erreur serveur" });
//   }
// });

// module.exports = router;





// routes/classReports.js
const express = require("express");
const router = express.Router();
const { db } = require("../src/firebase");

/**
 * ✅ Objectif (structure robuste PV ECUE):
 * - Colonnes = ECUE codes trouvés dans les NOTES (source de vérité)
 * - Labels = d'abord notes.subjectLabel, puis ecues.label (lookup), sinon code
 * - values[studentId][ECUE.code] = valeur
 *
 * ✅ Conserve fallback legacy depuis note_sheets (si notes manquantes)
 * ✅ Supporte session legacy: main/principale + retake/rattrapage
 */

// ------------------ helpers ------------------
function cleanStr(x) {
  return (x ?? "").toString().trim();
}

function normalizeKey(str) {
  return cleanStr(str)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

// ✅ Normalise “2025/2026”, “2025 – 2026”, etc. => “2025-2026”
function normalizeAcademicYear(y) {
  const s = cleanStr(y);
  if (!s) return "";
  return s
    .replace(/[–—]/g, "-")
    .replace(/\s*\/\s*/g, "-")
    .replace(/\s*-\s*/g, "-");
}

function pickNoteValue(d) {
  const v =
    d.value ??
    d.note ??
    d.score ??
    d.mark ??
    d.cc ??
    d.sn ??
    d.points ??
    null;

  if (v === null || v === undefined) return "";
  if (typeof v === "number") return String(v);
  return cleanStr(v);
}

function getFullName(s) {
  const last = cleanStr(s.lastName || "").toUpperCase();
  const first = cleanStr(s.firstName || "");
  return cleanStr(`${last} ${first}`);
}

// ✅ Parse le classId composite venant de /classes.js
// format: academicYear|filiere|specialiteCode|optionCode|cycle|studyYear
function parseCompositeClassId(classId) {
  const raw = cleanStr(classId);
  if (!raw) return null;

  const parts = raw.split("|");
  if (parts.length < 6) return null;

  const [academicYear, filiere, specialiteCode, optionCode, cycle, studyYear] =
    parts;

  return {
    academicYear: normalizeAcademicYear(academicYear),
    filiere: cleanStr(filiere),
    specialiteCode: cleanStr(specialiteCode),
    optionCode: cleanStr(optionCode),
    cycle: cleanStr(cycle),
    studyYear: cleanStr(studyYear),
  };
}

// ✅ normalise session: accepte "main/principale", "retake/rattrapage"
function normalizeSessionLabel(raw) {
  const s = cleanStr(raw).toLowerCase();
  if (!s) return "";
  if (s === "main" || s === "principale") return "Principale";
  if (s === "retake" || s === "rattrapage") return "Rattrapage";
  // sinon on garde tel quel mais on capitalise un peu
  // (ex: "Session1" => "Session1")
  return cleanStr(raw);
}

// ------------------ fetch helpers (students) ------------------
async function queryStudentsByCompositeClass({
  academicYear,
  filiere,
  specialiteCode,
  optionCode,
  cycle,
  studyYear,
}) {
  const limit = 5000;

  let snap;
  try {
    snap = await db
      .collection("students")
      .where("academicYear", "==", academicYear)
      .limit(limit)
      .get();
  } catch (e) {
    snap = await db.collection("students").limit(limit).get();
  }

  const out = [];
  snap.forEach((d) => {
    const x = d.data() || {};

    const ay = normalizeAcademicYear(x.academicYear);
    if (academicYear && ay !== academicYear) return;

    const sf = cleanStr(x.filiere);
    if (filiere && sf !== filiere) return;

    const sSpec = cleanStr(x.specialiteCode);
    const sOpt = cleanStr(x.optionCode);

    const refKey = optionCode || specialiteCode || "";
    const stRefKey = sOpt || sSpec || "";
    if (refKey && stRefKey !== refKey) return;

    const sc = cleanStr(x.cycle);
    if (cycle && sc !== cycle) return;

    const sy = cleanStr(x.studyYear);
    if (studyYear && sy !== studyYear) return;

    out.push({
      id: d.id,
      firstName: x.firstName ?? "",
      lastName: x.lastName ?? "",
      matricule: x.matricule ?? "",
    });
  });

  return out;
}

async function safeQueryStudents({ classId, academicYear }) {
  const classKey = parseCompositeClassId(classId);

  if (classKey && classKey.academicYear) {
    return queryStudentsByCompositeClass(classKey);
  }

  const limit = 5000;

  try {
    const snap = await db
      .collection("students")
      .where("classId", "==", classId)
      .limit(limit)
      .get();

    const out = [];
    snap.forEach((d) => {
      const x = d.data() || {};
      out.push({
        id: d.id,
        firstName: x.firstName ?? "",
        lastName: x.lastName ?? "",
        matricule: x.matricule ?? "",
      });
    });

    if (out.length) return out;
  } catch (_) {}

  const snap2 = await db.collection("students").limit(limit).get();
  const out2 = [];
  snap2.forEach((d) => {
    const x = d.data() || {};
    if (cleanStr(x.classId) !== cleanStr(classId)) return;
    out2.push({
      id: d.id,
      firstName: x.firstName ?? "",
      lastName: x.lastName ?? "",
      matricule: x.matricule ?? "",
    });
  });
  return out2;
}

// ------------------ notes helpers ------------------
async function safeQueryNotesForMatrix({
  classId,
  academicYear,
  semester,
  exam,
  session,
}) {
  const limit = 20000;
  const ay = normalizeAcademicYear(academicYear);
  const sessionNorm = normalizeSessionLabel(session);

  let snap;
  try {
    // ⚠️ on évite les combos where multiples (index) -> on filtre en JS comme ton style "robuste"
    let q = db.collection("notes").where("classId", "==", classId);
    if (ay) q = q.where("academicYear", "==", ay);
    snap = await q.limit(limit).get();
  } catch (_) {
    snap = await db.collection("notes").limit(limit).get();
  }

  const out = [];
  snap.forEach((d) => {
    const x = d.data() || {};

    if (cleanStr(x.classId) !== cleanStr(classId)) return;
    if (ay && normalizeAcademicYear(x.academicYear) !== ay) return;
    if (semester && cleanStr(x.semester) !== cleanStr(semester)) return;

    const ex = cleanStr(x.exam || x.examType || "");
    if (exam && ex !== cleanStr(exam)) return;

    const se = normalizeSessionLabel(x.session || x.sessionType || "");
    if (sessionNorm && se !== sessionNorm) return;

    const subjectCode = cleanStr(x.subjectCode || x.ecueCode || x.code || "");
    // ✅ si pas de code, on ignore (PV basé sur ECUE.code)
    if (!subjectCode) return;

    out.push({
      id: d.id,
      studentId: x.studentId ?? x.etudiantId ?? null,
      subjectId: x.subjectId ?? x.matiereId ?? null, // peut être ecue docId
      subjectLabel: cleanStr(x.subjectLabel ?? x.ecueLabel ?? x.ueLabel ?? x.subjectName ?? ""),
      subjectCode,
      value: pickNoteValue(x),
      moduleCode: cleanStr(x.moduleCode || ""),
      moduleLabel: cleanStr(x.moduleLabel || ""),
    });
  });

  return out;
}

/**
 * ✅ Lookup ECUE labels depuis collection "ecues"
 * - On ne s'en sert PAS pour déterminer les colonnes (colonnes = notes)
 * - On s'en sert seulement pour enrichir code->label si manquant
 */
async function loadEcueLookupByCodes({ codes, classId, academicYear, semester }) {
  const want = Array.isArray(codes) ? codes.map(cleanStr).filter(Boolean) : [];
  const wantSet = new Set(want);
  if (!wantSet.size) return { codeToLabel: new Map(), ecueByCode: new Map() };

  const limit = 20000;
  const classKey = parseCompositeClassId(classId);
  const ay = normalizeAcademicYear(academicYear);

  const snap = await db.collection("ecues").limit(limit).get();

  const codeToLabel = new Map();
  const ecueByCode = new Map();

  snap.forEach((d) => {
    const x = d.data() || {};
    const code = cleanStr(x.code || x.ecueCode || d.id);
    if (!code || !wantSet.has(code)) return;

    const label = cleanStr(x.label || x.name || x.title || x.ecueLabel || "");

    // petits filtres "soft" (ne bloque pas tout, mais évite gros mismatch)
    const sAy = normalizeAcademicYear(x.academicYear);
    if (ay && sAy && sAy !== ay) return;

    if (semester && cleanStr(x.semester) && cleanStr(x.semester) !== cleanStr(semester)) {
      return;
    }

    if (classKey) {
      if (classKey.filiere && cleanStr(x.filiere) && cleanStr(x.filiere) !== classKey.filiere) return;

      const refKey = classKey.optionCode || classKey.specialiteCode || "";
      const eRefKey = cleanStr(x.optionCode) || cleanStr(x.specialiteCode) || "";
      if (refKey && eRefKey && eRefKey !== refKey) return;

      if (classKey.cycle && cleanStr(x.cycle) && cleanStr(x.cycle) !== classKey.cycle) return;
      if (classKey.studyYear && cleanStr(x.studyYear) && cleanStr(x.studyYear) !== classKey.studyYear) return;
    }

    if (label && !codeToLabel.has(code)) codeToLabel.set(code, label);

    ecueByCode.set(code, {
      id: d.id,
      code,
      label: label || "",
      moduleCode: cleanStr(x.moduleCode || x.ueCode || x.moduleId || ""),
      moduleLabel: cleanStr(x.moduleLabel || x.ueLabel || ""),
      credit: x.credit ?? x.credits ?? null,
    });
  });

  return { codeToLabel, ecueByCode };
}

// ✅ fallback: lire les anciennes notes depuis note_sheets
async function loadLegacySheetNotes({
  classId,
  academicYear,
  semester,
  exam,
}) {
  const limit = 5000;

  const snap = await db
    .collection("note_sheets")
    .where("classId", "==", classId)
    .where("academicYear", "==", academicYear)
    .where("semester", "==", semester)
    .where("examType", "==", exam)
    .limit(limit)
    .get();

  // legacyValues[studentId][subjectCode] = value
  const legacyValues = {};
  // legacyLabelByCode[code] = label
  const legacyLabelByCode = new Map();

  snap.forEach((doc) => {
    const sheet = doc.data() || {};

    // ✅ note_sheets contient déjà subjectCode (tu l'as rendu obligatoire)
    const subjectCode = cleanStr(sheet.subjectCode || sheet.ecueCode || "");
    if (!subjectCode) return;

    const subjectLabel = cleanStr(sheet.subjectLabel || sheet.ecueLabel || "");
    if (subjectLabel && !legacyLabelByCode.has(subjectCode)) {
      legacyLabelByCode.set(subjectCode, subjectLabel);
    }

    const entries = sheet.entries || {};
    Object.values(entries).forEach((e) => {
      const sid = cleanStr(e.studentId);
      if (!sid) return;

      const v = e.final ?? e.main ?? null;

      if (!legacyValues[sid]) legacyValues[sid] = {};
      legacyValues[sid][subjectCode] = v;
    });
  });

  return { legacyValues, legacyLabelByCode };
}

// ------------------------------------------------------------------
// ✅ GET /class-reports/notes-matrix
// ------------------------------------------------------------------
router.get("/notes-matrix", async (req, res) => {
  try {
    let { academicYear, classId, semester, exam, session } = req.query;

    classId = cleanStr(classId);
    academicYear = normalizeAcademicYear(academicYear);
    semester = cleanStr(semester);
    exam = cleanStr(exam);
    session = normalizeSessionLabel(session);

    if (!classId) return res.status(400).json({ error: "classId est requis." });
    if (!academicYear) return res.status(400).json({ error: "academicYear est requis." });
    if (!semester) return res.status(400).json({ error: "semester est requis (S1/S2)." });
    if (!exam) return res.status(400).json({ error: "exam est requis (CC/SN/...)." });
    if (!session) return res.status(400).json({ error: "session est requis (Principale/Rattrapage/...)." });

    // 1) students
    const students = await safeQueryStudents({ classId, academicYear });
    students.sort((a, b) => getFullName(a).localeCompare(getFullName(b)));

    // 2) notes (source de vérité pour codes ECUE)
    const notes = await safeQueryNotesForMatrix({
      classId,
      academicYear,
      semester,
      exam,
      session,
    });

    // 3) fallback legacy note_sheets (pour compléter si certaines valeurs manquent)
    const { legacyValues, legacyLabelByCode } = await loadLegacySheetNotes({
      classId,
      academicYear,
      semester,
      exam,
    });

    // 4) codes présents (notes + legacy)
    const codeSet = new Set();
    const noteLabelByCode = new Map(); // label trouvé dans notes
    const moduleByCode = new Map(); // moduleCode/moduleLabel si présents dans notes

    for (const n of notes) {
      const code = cleanStr(n.subjectCode);
      if (!code) continue;
      codeSet.add(code);

      const lbl = cleanStr(n.subjectLabel);
      if (lbl && !noteLabelByCode.has(code)) noteLabelByCode.set(code, lbl);

      const mCode = cleanStr(n.moduleCode);
      const mLabel = cleanStr(n.moduleLabel);
      if ((mCode || mLabel) && !moduleByCode.has(code)) {
        moduleByCode.set(code, { moduleCode: mCode || null, moduleLabel: mLabel || null });
      }
    }

    for (const sid of Object.keys(legacyValues)) {
      const row = legacyValues[sid] || {};
      for (const code of Object.keys(row)) {
        const c = cleanStr(code);
        if (c) codeSet.add(c);
      }
    }

    // 5) lookup ECUE labels depuis collection ecues (si dispo)
    const codes = Array.from(codeSet).sort((a, b) => a.localeCompare(b));
    const { codeToLabel: ecueLabelByCode, ecueByCode } = await loadEcueLookupByCodes({
      codes,
      classId,
      academicYear,
      semester,
    });

    // 6) values matrix (on init pour tous les élèves)
    const values = {};
    for (const st of students) values[st.id] = {};

    // remplir depuis notes
    for (const n of notes) {
      const sid = cleanStr(n.studentId);
      const code = cleanStr(n.subjectCode);
      if (!sid || !code) continue;

      if (!values[sid]) values[sid] = {};
      values[sid][code] = n.value;
    }

    // compléter depuis legacy si vide
    for (const sid of Object.keys(legacyValues)) {
      if (!values[sid]) values[sid] = {};
      const row = legacyValues[sid] || {};
      for (const code of Object.keys(row)) {
        if (values[sid][code] === undefined) {
          values[sid][code] = row[code];
        }
      }
    }

    // ------------------------------------------------------------
    // ✅ Masquer les colonnes ECUE où AUCUN étudiant n'a une valeur
    // ------------------------------------------------------------
    const hasAnyValueForCode = (code) => {
      const c = cleanStr(code);
      if (!c) return false;
      for (const sid of Object.keys(values)) {
        const v = values?.[sid]?.[c];
        if (v === undefined || v === null) continue;
        const s = String(v).trim();
        if (s !== "") return true;
      }
      return false;
    };

    const keptCodes = new Set();
    for (const c of codes) {
      if (hasAnyValueForCode(c)) keptCodes.add(c);
    }

    // prune values
    for (const sid of Object.keys(values)) {
      const row = values[sid] || {};
      const pruned = {};
      for (const code of Object.keys(row)) {
        if (keptCodes.has(code)) pruned[code] = row[code];
      }
      values[sid] = pruned;
    }

    const finalCodes = codes.filter((c) => keptCodes.has(c));

    // stats
    let notesCount = 0;
    Object.keys(values).forEach((sid) => {
      notesCount += Object.keys(values[sid] || {}).length;
    });

    // meta cycle/studyYear (depuis classId composite si possible)
    const ck = parseCompositeClassId(classId);
    const pickedCycle = ck?.cycle ? cleanStr(ck.cycle) : null;
    const pickedStudyYear = ck?.studyYear ? Number(ck.studyYear) : null;
    const safeStudyYear = Number.isNaN(pickedStudyYear) ? null : pickedStudyYear;

    // subjects (compat UI): ici ce sont des ECUE
    const subjects = finalCodes.map((code) => {
      const fromNote = noteLabelByCode.get(code) || "";
      const fromLegacy = legacyLabelByCode.get(code) || "";
      const fromEcue = ecueLabelByCode.get(code) || "";

      const label = cleanStr(fromNote || fromLegacy || fromEcue || code);

      const ecueMeta = ecueByCode.get(code);
      const modMeta = moduleByCode.get(code);

      return {
        id: ecueMeta?.id || null, // firestore id ecues si trouvé
        code,
        label,
        moduleCode: cleanStr(ecueMeta?.moduleCode || modMeta?.moduleCode || "") || null,
        moduleLabel: cleanStr(ecueMeta?.moduleLabel || modMeta?.moduleLabel || "") || null,
        credit: ecueMeta?.credit ?? null,
      };
    });

    return res.json({
      meta: {
        academicYear,
        classId,
        semester,
        exam,
        session,
        cycle: pickedCycle || null,
        studyYear: safeStudyYear,
      },
      students,
      subjects,
      values,
      stats: {
        students: students.length,
        subjects: subjects.length,
        notes: notesCount,
      },
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: err.message || "Erreur serveur" });
  }
});

module.exports = router;
