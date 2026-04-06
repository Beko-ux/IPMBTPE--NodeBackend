// routes/notes.js
// ✅ CORRECTIONS APPLIQUÉES :
//   - P3 : sessionName utilisé dans buildNoteDocId
//   - P4 : transaction atomique note_sheets + notes
//   - P5 : subjectId inclus dans buildNoteDocId (évite collision)
//   - P6 : conversion automatique des anciennes notes (semestre relatif -> absolu)
//   - P7 : recherche legacy avec semestre relatif si absolu ne donne rien
//   - P8 : normalisation du semestre reçu dans normalizeMeta (s'assure que c'est absolu)

const express = require("express");
const router = express.Router();
const { db } = require("../src/firebase");
const semesters = require("../utils/semesters"); // ✅ import du module de normalisation

/* ------------------ utils ------------------ */
function cleanStr(x) { return (x ?? "").toString().trim(); }

function normalizeAcademicYear(y) {
  const s = cleanStr(y);
  if (!s) return "";
  return s.replace(/[–—]/g, "-").replace(/\s*\/\s*/g, "-").replace(/\s*-\s*/g, "-");
}

function safePart(v) {
  return String(v || "").trim().replace(/[\/\\?#\[\]]/g, "_").replace(/\s+/g, "_");
}

// ✅ NOUVEAU FORMAT (avec subjectId)
function buildNoteDocId({ academicYear, classId, semester, exam, session, ecueCode, subjectId, studentId }) {
  return [
    safePart(academicYear),
    safePart(classId),
    safePart(semester),
    safePart(exam),
    safePart(session),
    safePart(ecueCode),
    safePart(subjectId || ""),
    safePart(studentId),
  ].join("__");
}

// ✅ ANCIEN FORMAT (sans subjectId)
function buildNoteDocIdLegacy({ academicYear, classId, semester, exam, session, ecueCode, studentId }) {
  return [
    safePart(academicYear),
    safePart(classId),
    safePart(semester),
    safePart(exam),
    safePart(session),
    safePart(ecueCode),
    safePart(studentId),
  ].join("__");
}

/**
 * Cherche la note d'un étudiant en essayant d'abord le nouveau format,
 * puis l'ancien.
 */
async function findNoteDoc({ academicYear, classId, semester, exam, session, ecueCode, subjectId, studentId }) {
  const newId = buildNoteDocId({ academicYear, classId, semester, exam, session, ecueCode, subjectId, studentId });
  const newSnap = await db.collection("notes").doc(newId).get();
  if (newSnap.exists) return { snap: newSnap, isLegacy: false, docId: newId };

  const legacyId = buildNoteDocIdLegacy({ academicYear, classId, semester, exam, session, ecueCode, studentId });
  const legacySnap = await db.collection("notes").doc(legacyId).get();
  if (legacySnap.exists) return { snap: legacySnap, isLegacy: true, docId: legacyId };

  return { snap: null, isLegacy: false, docId: newId };
}

/**
 * Récupère les entrées existantes de la collection notes pour une fiche donnée.
 * Cherche via une query sur classId + academicYear + semester + exam + subjectCode.
 * Couvre les deux formats sans avoir besoin de connaître chaque studentId à l'avance.
 * Retourne une Map<studentId, noteDoc>
 */
async function loadExistingNotesForSheet({ academicYear, classId, semester, examType, subjectCode, sessionLabel }) {
  const map = new Map();

  const snap = await db.collection("notes")
    .where("academicYear", "==", academicYear)
    .where("classId", "==", classId)
    .where("semester", "==", semester)
    .where("exam", "==", examType)
    .where("subjectCode", "==", subjectCode)
    .where("session", "==", sessionLabel)
    .limit(2000)
    .get();

  snap.forEach((d) => {
    const data = d.data() || {};
    const sid = cleanStr(data.studentId);
    if (!sid) return;
    const existing = map.get(sid);
    if (!existing || (data.updatedAt && (!existing.updatedAt || data.updatedAt > existing.updatedAt))) {
      map.set(sid, { ...data, _docId: d.id });
    }
  });

  return map;
}

function toSessionLabelFromMode(mode) { return mode === "retake" ? "Rattrapage" : "Principale"; }

function normalizeMode(raw) {
  const m = String(raw || "").trim().toLowerCase();
  if (m === "main" || m === "principale") return "main";
  if (m === "retake" || m === "rattrapage") return "retake";
  return "main";
}

function normalizeNumber(value, scaleMax = 20) {
  if (value === null || value === undefined || value === "") return null;
  const num = Number(value);
  if (Number.isNaN(num)) return null;
  if (num < 0 || num > Number(scaleMax)) return null;
  return num;
}

/* ------------------ anonymat helpers ------------------ */

async function loadEvaluation(evaluationId) {
  const id = cleanStr(evaluationId);
  if (!id) return null;
  const snap = await db.collection("evaluations").doc(id).get();
  if (!snap.exists) return null;
  return { id, ...(snap.data() || {}) };
}

async function loadAnonMapByExamId(examId) {
  const id = cleanStr(examId);
  const anonToStudent = new Map();
  const studentToAnon = new Map();
  if (!id) return { anonToStudent, studentToAnon };

  let snap = await db.collection("evaluation_session_anonymats").where("sessionId", "==", id).limit(8000).get();
  if (snap.empty) snap = await db.collection("evaluation_session_anonymats").where("examId", "==", id).limit(8000).get();

  snap.forEach((d) => {
    const x = d.data() || {};
    const anonCode = cleanStr(x.anonCode);
    const studentId = cleanStr(x.studentId);
    if (!anonCode || !studentId) return;
    anonToStudent.set(anonCode, studentId);
    studentToAnon.set(studentId, anonCode);
  });

  return { anonToStudent, studentToAnon };
}

function pickAnonCode(n) { return cleanStr(n?.anonCode || n?.anonymat || n?.code); }

/* ------------------------------------------------------------
 * 1) COMPAT: POST /notes
 * ------------------------------------------------------------ */

async function upsertSingleNote({
  studentId, classId, academicYear, semester, exam, session,
  ecueCode, ecueLabel, ecueId, moduleCode, moduleLabel, value,
  examId, anonCode,
}) {
  const ay = normalizeAcademicYear(academicYear);

  const docId = buildNoteDocId({
    academicYear: ay, classId, semester, exam, session,
    ecueCode, subjectId: ecueId || "", studentId,
  });

  const noteDoc = {
    studentId, classId, academicYear: ay, semester, exam, session,
    subjectCode: ecueCode, subjectLabel: ecueLabel || null, subjectId: ecueId || null,
    moduleCode: moduleCode || null, moduleLabel: moduleLabel || null,
    examId: examId || null,
    anonCode: anonCode || null,
    value: value === undefined ? null : value,
    updatedAt: new Date().toISOString(),
  };

  const ref = db.collection("notes").doc(docId);
  const snap = await ref.get();
  if (!snap.exists) noteDoc.createdAt = new Date().toISOString();
  await ref.set(noteDoc, { merge: true });
  return { id: docId };
}

router.post("/", async (req, res) => {
  try {
    const b = req.body || {};

    const studentId = cleanStr(b.studentId);
    const classId = cleanStr(b.classId);
    const academicYear = normalizeAcademicYear(b.academicYear);
    const semester = cleanStr(b.semester);
    const exam = cleanStr(b.exam);
    const session = cleanStr(b.session);

    const ecueCode = cleanStr(b.subjectCode || b.ecueCode);
    const ecueLabel = cleanStr(b.subjectLabel || b.ecueLabel) || null;
    const ecueId = cleanStr(b.subjectId || b.ecueId) || null;

    const moduleCode = cleanStr(b.moduleCode) || null;
    const moduleLabel = cleanStr(b.moduleLabel) || null;

    const value = b.value;

    if (!studentId || !classId || !academicYear || !semester || !exam || !session || !ecueCode) {
      return res.status(400).json({ error: "Champs requis manquants." });
    }

    const num = normalizeNumber(value, 20);

    await upsertSingleNote({
      studentId, classId, academicYear, semester, exam, session,
      ecueCode, ecueLabel, ecueId, moduleCode, moduleLabel,
      value: num,
    });

    return res.json({ success: true });
  } catch (err) {
    console.error("POST /notes error:", err);
    return res.status(500).json({ error: err.message });
  }
});

/* ------------------------------------------------------------
 * 2) SYSTEME FICHES: note_sheets
 * ------------------------------------------------------------ */

const SHEETS_COL = "note_sheets";

function buildSheetId({ academicYear, classId, semester, examType, subjectId, evaluationId, examId }) {
  const base = [safePart(academicYear), safePart(classId), safePart(semester), safePart(examType), safePart(subjectId)].join("__");
  if (examId) return `${base}__EXAM__${safePart(examId)}`;
  if (evaluationId) return `${base}__EVAL__${safePart(evaluationId)}`;
  return base;
}

function computeMention(noteFinal) {
  if (noteFinal === null || noteFinal === undefined) return "—";
  const n = Number(noteFinal);
  if (Number.isNaN(n)) return "—";
  if (n < 10) return "Ajourné";
  if (n < 12) return "Passable";
  if (n < 14) return "Assez bien";
  if (n < 16) return "Bien";
  return "Très bien";
}

function computeStatus(noteFinal) {
  if (noteFinal === null || noteFinal === undefined) return "—";
  const n = Number(noteFinal);
  if (Number.isNaN(n)) return "—";
  return n >= 10 ? "Validé" : "Non validé";
}

function bestOf(main, retake) {
  const a = main === null || main === undefined ? null : Number(main);
  const b = retake === null || retake === undefined ? null : Number(retake);
  if (a === null && b === null) return null;
  if (a === null) return Number.isNaN(b) ? null : b;
  if (b === null) return Number.isNaN(a) ? null : a;
  if (Number.isNaN(a) && Number.isNaN(b)) return null;
  if (Number.isNaN(a)) return b;
  if (Number.isNaN(b)) return a;
  return Math.max(a, b);
}

function extractStudyYearFromClassId(classId) {
  const raw = cleanStr(classId);
  if (!raw) return null;

  // Format __ : filiere__specialiteCode__optionCode__cycle__studyYear
  if (raw.includes("__")) {
    const parts = raw.split("__");
    if (parts.length >= 5) {
      const studyYear = parts[parts.length - 1];
      const num = Number(studyYear);
      return isNaN(num) ? null : num;
    }
  }

  // Format | : academicYear|filiere|specialiteCode|optionCode|cycle|studyYear
  if (raw.includes("|")) {
    const parts = raw.split("|");
    if (parts.length >= 6) {
      const studyYear = parts[parts.length - 1];
      const num = Number(studyYear);
      return isNaN(num) ? null : num;
    }
  }

  return null;
}

function normalizeMeta(q) {
  const academicYear = normalizeAcademicYear(q.academicYear);
  const classId = cleanStr(q.classId);
  let semester = cleanStr(q.semester);

  // ✅ Convertir le semestre reçu (S1/S2) en absolu selon le studyYear de la classe
  const studyYear = extractStudyYearFromClassId(classId);
  if (studyYear && semester) {
    semester = semesters.resolveAndNormalizeSemester(semester, studyYear);
  }

  const examType = cleanStr(q.examType);

  const subjectId = cleanStr(q.subjectId || q.ecueId);
  const subjectLabel = cleanStr(q.subjectLabel || q.ecueLabel);
  const subjectCode = cleanStr(q.subjectCode || q.ecueCode);

  const moduleCode = cleanStr(q.moduleCode);
  const moduleLabel = cleanStr(q.moduleLabel);

  const scaleMax = q.scaleMax !== undefined && q.scaleMax !== "" ? Number(q.scaleMax) : 20;

  const evaluationId = cleanStr(q.evaluationId);
  const examId = cleanStr(q.examId);

  const sessionName = cleanStr(q.sessionName) || "";

  return {
    academicYear, classId, semester, examType,
    subjectId, subjectLabel, subjectCode,
    moduleCode, moduleLabel,
    scaleMax: Number.isNaN(scaleMax) ? 20 : scaleMax,
    evaluationId: evaluationId || null,
    examId: examId || null,
    sessionName: sessionName || null,
  };
}

function validateMeta(meta) {
  if (!meta.academicYear) return "academicYear requis.";
  if (!meta.classId) return "classId requis.";
  if (!meta.semester || !["S1","S2","S3","S4","S5","S6","S7","S8","S9","S10"].includes(meta.semester)) return "semester invalide (S1 à S10).";
  if (!meta.examType || !["CC", "SN", "EXAMEN"].includes(meta.examType)) return "examType invalide (CC, SN ou EXAMEN).";
  if (!meta.subjectId) return "subjectId (ecueId) requis.";
  if (!meta.subjectCode) return "subjectCode (ecueCode) requis.";
  if (!meta.scaleMax || Number(meta.scaleMax) <= 0) return "scaleMax invalide.";
  return null;
}

function absoluteToRelative(absoluteSemester, studyYear) {
  const y = Number(studyYear);
  if (isNaN(y) || y < 1) return absoluteSemester;
  const base = (y - 1) * 2;
  if (absoluteSemester === `S${base + 1}`) return "S1";
  if (absoluteSemester === `S${base + 2}`) return "S2";
  return absoluteSemester;
}

/* GET /notes/sheet */
router.get("/sheet", async (req, res) => {
  try {
    const meta = normalizeMeta(req.query);
    const err = validateMeta(meta);
    if (err) return res.status(400).json({ error: err });

    const isAnonymousByExam = !!meta.examId;

    if (isAnonymousByExam) {
      const { anonToStudent } = await loadAnonMapByExamId(meta.examId);
      if (anonToStudent.size === 0) {
        return res.status(400).json({
          error: "Mode ANONYME: aucun anonymat trouvé pour cette session (examId). Va dans Anonymats → Générer anonymats.",
        });
      }
    }

    const evaluation = meta.evaluationId ? await loadEvaluation(meta.evaluationId) : null;
    const isAnonymousLegacy = !!evaluation?.isAnonymous;
    const isAnonymous = isAnonymousByExam || isAnonymousLegacy;

    const sheetId = buildSheetId({ ...meta, evaluationId: meta.evaluationId, examId: meta.examId });
    const ref = db.collection(SHEETS_COL).doc(sheetId);
    const snap = await ref.get();

    const studyYear = extractStudyYearFromClassId(meta.classId);
    const absoluteSemester = meta.semester;
    const relativeSemester = studyYear ? absoluteToRelative(absoluteSemester, studyYear) : absoluteSemester;

    if (!snap.exists) {
      const now = new Date();

      let legacyEntries = {};
      let hasLegacy = false;

      if (!isAnonymous) {
        const sessionLabelsToTry = ["Principale", meta.sessionName].filter(Boolean);
        const uniqueLabels = [...new Set(sessionLabelsToTry)];

        for (const sessionLabel of uniqueLabels) {
          let notesMap = await loadExistingNotesForSheet({
            academicYear: meta.academicYear,
            classId: meta.classId,
            semester: absoluteSemester,
            examType: meta.examType,
            subjectCode: meta.subjectCode,
            sessionLabel,
          });

          if (notesMap.size === 0 && relativeSemester !== absoluteSemester) {
            notesMap = await loadExistingNotesForSheet({
              academicYear: meta.academicYear,
              classId: meta.classId,
              semester: relativeSemester,
              examType: meta.examType,
              subjectCode: meta.subjectCode,
              sessionLabel,
            });
          }

          if (notesMap.size > 0) {
            notesMap.forEach((noteData, studentId) => {
              const val = noteData.value;
              const isMain = sessionLabel !== "Rattrapage";
              legacyEntries[studentId] = {
                studentId,
                matricule: noteData.matricule || null,
                fullName: noteData.fullName || null,
                anonCode: null,
                main: isMain ? (val ?? null) : null,
                retake: !isMain ? (val ?? null) : null,
                final: val ?? null,
                mention: computeMention(val),
                status: computeStatus(val),
                updatedAt: noteData.updatedAt || null,
                _fromLegacy: true,
              };
            });
            hasLegacy = true;
            break;
          }
        }
      }

      const doc = {
        ...meta, id: sheetId,
        evaluationId: meta.evaluationId || null,
        examId: meta.examId || null,
        isAnonymous, locked: false, lockedAt: null,
        createdAt: now, updatedAt: now,
        entries: legacyEntries,
      };

      if (!hasLegacy) {
        await ref.set(doc);
      }

      return res.json({ sheet: doc, _hasLegacyData: hasLegacy });
    }

    const data = snap.data() || {};
    const patch = {};

    if (meta.subjectLabel && data.subjectLabel !== meta.subjectLabel) { patch.subjectLabel = meta.subjectLabel; data.subjectLabel = meta.subjectLabel; }
    if (meta.subjectCode && data.subjectCode !== meta.subjectCode) { patch.subjectCode = meta.subjectCode; data.subjectCode = meta.subjectCode; }
    if (meta.moduleCode && data.moduleCode !== meta.moduleCode) { patch.moduleCode = meta.moduleCode; data.moduleCode = meta.moduleCode; }
    if (meta.moduleLabel && data.moduleLabel !== meta.moduleLabel) { patch.moduleLabel = meta.moduleLabel; data.moduleLabel = meta.moduleLabel; }
    if (data.isAnonymous !== isAnonymous) { patch.isAnonymous = isAnonymous; data.isAnonymous = isAnonymous; }
    if (meta.examId && data.examId !== meta.examId) { patch.examId = meta.examId; data.examId = meta.examId; }
    if (meta.evaluationId && data.evaluationId !== meta.evaluationId) { patch.evaluationId = meta.evaluationId; data.evaluationId = meta.evaluationId; }

    if (Object.keys(patch).length) {
      patch.updatedAt = new Date();
      await ref.update(patch);
    }

    const entries = data.entries || {};
    const entriesCount = Object.keys(entries).length;

    if (!data.isAnonymous && entriesCount === 0) {
      const sessionLabelsToTry = ["Principale", "Rattrapage", meta.sessionName].filter(Boolean);
      const uniqueLabels = [...new Set(sessionLabelsToTry)];

      for (const sessionLabel of uniqueLabels) {
        let notesMap = await loadExistingNotesForSheet({
          academicYear: meta.academicYear,
          classId: meta.classId,
          semester: absoluteSemester,
          examType: meta.examType,
          subjectCode: meta.subjectCode,
          sessionLabel,
        });

        if (notesMap.size === 0 && relativeSemester !== absoluteSemester) {
          notesMap = await loadExistingNotesForSheet({
            academicYear: meta.academicYear,
            classId: meta.classId,
            semester: relativeSemester,
            examType: meta.examType,
            subjectCode: meta.subjectCode,
            sessionLabel,
          });
        }

        if (notesMap.size > 0) {
          notesMap.forEach((noteData, studentId) => {
            const val = noteData.value;
            const isMain = sessionLabel !== "Rattrapage";
            entries[studentId] = {
              studentId,
              matricule: noteData.matricule || null,
              fullName: noteData.fullName || null,
              anonCode: null,
              main: isMain ? (val ?? null) : null,
              retake: !isMain ? (val ?? null) : null,
              final: val ?? null,
              mention: computeMention(val),
              status: computeStatus(val),
              updatedAt: noteData.updatedAt || null,
              _fromLegacy: true,
            };
          });
          data.entries = entries;
          data._hasLegacyData = true;
          break;
        }
      }
    }

    if (data.isAnonymous) {
      const safeEntries = {};
      Object.keys(entries).forEach((k) => {
        const e = entries[k] || {};
        safeEntries[k] = {
          anonCode: cleanStr(e.anonCode) || (k ? String(k) : null),
          studentId: cleanStr(e.studentId) || null,
          main: e.main ?? null, retake: e.retake ?? null, final: e.final ?? null,
          mention: e.mention ?? "—", status: e.status ?? "—", updatedAt: e.updatedAt ?? null,
        };
      });
      data.entries = safeEntries;
    }

    return res.json({ sheet: { id: sheetId, ...data } });
  } catch (e) {
    console.error("GET /notes/sheet error", e);
    return res.status(500).json({ error: "Erreur serveur." });
  }
});

/* POST /notes/sheet/save */
router.post("/sheet/save", async (req, res) => {
  try {
    const b = req.body || {};
    const meta = normalizeMeta(b);
    const err = validateMeta(meta);
    if (err) return res.status(400).json({ error: err });

    const mode = normalizeMode(b.mode || b.sessionType || "main");
    if (!["main", "retake"].includes(mode)) return res.status(400).json({ error: "mode invalide (main|retake)." });

    const notesArr = Array.isArray(b.notes) ? b.notes : [];
    if (notesArr.length === 0) return res.status(400).json({ error: "Aucune note fournie." });

    const isAnonymousByExam = !!meta.examId;
    const evaluation = meta.evaluationId ? await loadEvaluation(meta.evaluationId) : null;
    const isAnonymousLegacy = !!evaluation?.isAnonymous;
    const isAnonymous = isAnonymousByExam || isAnonymousLegacy;

    const { anonToStudent, studentToAnon } = isAnonymousByExam
      ? await loadAnonMapByExamId(meta.examId)
      : { anonToStudent: new Map(), studentToAnon: new Map() };

    if (isAnonymousByExam && anonToStudent.size === 0) {
      return res.status(400).json({ error: "Aucun anonymat trouvé pour cette session (examId). Génère d'abord les anonymats." });
    }

    const sheetId = buildSheetId({ ...meta, evaluationId: meta.evaluationId, examId: meta.examId });
    const ref = db.collection(SHEETS_COL).doc(sheetId);
    const snap = await ref.get();

    const now = new Date();
    let sheet = null;

    if (!snap.exists) {
      sheet = {
        ...meta, id: sheetId,
        evaluationId: meta.evaluationId || null, examId: meta.examId || null,
        isAnonymous, locked: false, lockedAt: null,
        createdAt: now, updatedAt: now, entries: {},
      };
    } else {
      sheet = snap.data() || {};
      sheet.id = sheetId;
    }

    if (sheet.locked && mode === "main") {
      return res.status(403).json({ error: "Fiche verrouillée : impossible de modifier les notes principales." });
    }

    const scaleMax = Number(meta.scaleMax) || 20;
    const entries = sheet.entries || {};

    const sessionLabel = meta.sessionName || toSessionLabelFromMode(mode);

    const noteDocs = [];

    for (const n of notesArr) {
      let studentId = cleanStr(n.studentId);
      const matricule = cleanStr(n.matricule);
      const fullName = cleanStr(n.fullName);
      const anonCode = pickAnonCode(n);
      let key = "";

      if (isAnonymousByExam) {
        if (!anonCode) continue;
        const sid = anonToStudent.get(anonCode);
        if (!sid) continue;
        studentId = sid;
        key = anonCode;
      } else {
        key = studentId || matricule;
      }

      if (!key) continue;

      let value = n.value;
      if (value === undefined) value = n.note;
      const num = normalizeNumber(value, scaleMax);

      const prev = entries[key] || {
        anonCode: isAnonymousByExam ? anonCode : null,
        studentId: studentId || null,
        matricule: isAnonymousByExam ? null : (matricule || null),
        fullName: isAnonymousByExam ? null : (fullName || null),
        main: null, retake: null, final: null,
        mention: "—", status: "—", updatedAt: now,
      };

      if (!prev.studentId && studentId) prev.studentId = studentId;

      if (!isAnonymousByExam) {
        if (!prev.matricule && matricule) prev.matricule = matricule;
        if (!prev.fullName && fullName) prev.fullName = fullName;
      } else {
        prev.matricule = null;
        prev.fullName = null;
        prev.anonCode = anonCode || prev.anonCode || null;
      }

      if (mode === "main") prev.main = num;
      else prev.retake = num;

      const finalNote = bestOf(prev.main, prev.retake);
      prev.final = finalNote;
      prev.mention = computeMention(finalNote);
      prev.status = computeStatus(finalNote);
      prev.updatedAt = now;

      entries[key] = prev;

      const newDocId = buildNoteDocId({
        academicYear: meta.academicYear,
        classId: meta.classId,
        semester: meta.semester,
        exam: meta.examType,
        session: sessionLabel,
        ecueCode: cleanStr(meta.subjectCode),
        subjectId: meta.subjectId || "",
        studentId,
      });

      const legacyDocId = buildNoteDocIdLegacy({
        academicYear: meta.academicYear,
        classId: meta.classId,
        semester: meta.semester,
        exam: meta.examType,
        session: sessionLabel,
        ecueCode: cleanStr(meta.subjectCode),
        studentId,
      });

      const noteDoc = {
        studentId,
        classId: meta.classId,
        academicYear: meta.academicYear,
        semester: meta.semester,
        exam: meta.examType,
        session: sessionLabel,
        subjectCode: cleanStr(meta.subjectCode),
        subjectLabel: meta.subjectLabel || null,
        subjectId: meta.subjectId || null,
        moduleCode: meta.moduleCode || null,
        moduleLabel: meta.moduleLabel || null,
        examId: meta.examId || null,
        anonCode: isAnonymousByExam ? (anonCode || studentToAnon.get(studentId) || null) : null,
        value: num,
        updatedAt: new Date().toISOString(),
      };

      noteDocs.push({ docId: newDocId, legacyDocId, noteDoc });
    }

    const sheetPayload = {
      ...sheet,
      evaluationId: meta.evaluationId || sheet.evaluationId || null,
      examId: meta.examId || sheet.examId || null,
      isAnonymous,
      subjectLabel: meta.subjectLabel || sheet.subjectLabel || "",
      subjectCode: meta.subjectCode || sheet.subjectCode || "",
      moduleCode: meta.moduleCode || sheet.moduleCode || null,
      moduleLabel: meta.moduleLabel || sheet.moduleLabel || null,
      scaleMax,
      entries,
      updatedAt: now,
    };

    await db.runTransaction(async (tx) => {
      if (!snap.exists) {
        tx.set(ref, sheetPayload);
      } else {
        tx.set(ref, sheetPayload, { merge: true });
      }
      for (const { docId, legacyDocId, noteDoc } of noteDocs) {
        tx.set(db.collection("notes").doc(docId), noteDoc, { merge: true });
        if (legacyDocId && legacyDocId !== docId) {
          tx.delete(db.collection("notes").doc(legacyDocId));
        }
      }
    });

    const fresh = await ref.get();
    const out = fresh.data() || {};
    return res.json({ sheet: { id: sheetId, ...out } });
  } catch (e) {
    console.error("POST /notes/sheet/save error", e);
    return res.status(500).json({ error: e.message || "Erreur serveur." });
  }
});

/* POST /notes/sheet/lock */
router.post("/sheet/lock", async (req, res) => {
  try {
    const meta = normalizeMeta(req.body || {});
    const err = validateMeta(meta);
    if (err) return res.status(400).json({ error: err });

    const isAnonymousByExam = !!meta.examId;
    const evaluation = meta.evaluationId ? await loadEvaluation(meta.evaluationId) : null;
    const isAnonymousLegacy = !!evaluation?.isAnonymous;
    const isAnonymous = isAnonymousByExam || isAnonymousLegacy;

    const sheetId = buildSheetId({ ...meta, evaluationId: meta.evaluationId, examId: meta.examId });
    const ref = db.collection(SHEETS_COL).doc(sheetId);
    const snap = await ref.get();
    const now = new Date();

    if (!snap.exists) {
      const doc = {
        ...meta, id: sheetId,
        evaluationId: meta.evaluationId || null, examId: meta.examId || null,
        isAnonymous, locked: true, lockedAt: now,
        createdAt: now, updatedAt: now, entries: {},
      };
      await ref.set(doc);
      return res.json({ sheet: doc });
    }

    const data = snap.data() || {};
    if (data.locked) return res.json({ sheet: { id: sheetId, ...data } });

    await ref.update({
      locked: true, lockedAt: now, updatedAt: now,
      evaluationId: meta.evaluationId || data.evaluationId || null,
      examId: meta.examId || data.examId || null,
      isAnonymous,
      subjectLabel: meta.subjectLabel || data.subjectLabel || "",
      subjectCode: meta.subjectCode || data.subjectCode || "",
      moduleCode: meta.moduleCode || data.moduleCode || null,
      moduleLabel: meta.moduleLabel || data.moduleLabel || null,
      scaleMax: Number(meta.scaleMax) || data.scaleMax || 20,
    });

    const fresh = await ref.get();
    return res.json({ sheet: { id: sheetId, ...(fresh.data() || {}) } });
  } catch (e) {
    console.error("POST /notes/sheet/lock error", e);
    return res.status(500).json({ error: e.message || "Erreur serveur." });
  }
});

/* POST /notes/sheet/unlock */
router.post("/sheet/unlock", async (req, res) => {
  try {
    const meta = normalizeMeta(req.body || {});
    const err = validateMeta(meta);
    if (err) return res.status(400).json({ error: err });

    const sheetId = buildSheetId({ ...meta, evaluationId: meta.evaluationId, examId: meta.examId });
    const ref = db.collection(SHEETS_COL).doc(sheetId);
    const snap = await ref.get();

    if (!snap.exists) {
      return res.status(404).json({ error: "Fiche introuvable. Aucune fiche ne correspond à ces paramètres." });
    }

    const data = snap.data() || {};

    if (!data.locked) {
      return res.json({ sheet: { id: sheetId, ...data }, message: "Fiche déjà déverrouillée." });
    }

    const now = new Date();
    await ref.update({
      locked: false,
      lockedAt: null,
      unlockedAt: now,
      updatedAt: now,
    });

    const fresh = await ref.get();
    return res.json({ sheet: { id: sheetId, ...(fresh.data() || {}) }, message: "Fiche déverrouillée avec succès." });
  } catch (e) {
    console.error("POST /notes/sheet/unlock error", e);
    return res.status(500).json({ error: e.message || "Erreur serveur." });
  }
});

/* Aliases compat */
router.post("/save", (req, res, next) => { req.url = "/sheet/save"; next(); });
router.post("/lock", (req, res, next) => { req.url = "/sheet/lock"; next(); });
router.post("/unlock", (req, res, next) => { req.url = "/sheet/unlock"; next(); });

module.exports = router;