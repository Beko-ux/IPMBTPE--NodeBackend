// routes/presencesExamens.js
const express = require("express");
const router = express.Router();
const { db } = require("../src/firebase");

/* ------------------ utils ------------------ */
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

function normalizeMode(raw) {
  const m = String(raw || "").trim().toLowerCase();
  if (m === "main" || m === "principale") return "main";
  if (m === "retake" || m === "rattrapage") return "retake";
  return "main";
}

function pickEntryValue(entry, mode) {
  if (!entry) return null;
  const v = mode === "retake" ? entry.retake : entry.main;
  return v === null || v === undefined ? null : v;
}

/* ------------------ anonymat helpers ------------------ */
async function loadAnonMapByExamId(examId) {
  const id = cleanStr(examId);
  const anonToStudent = new Map();
  const studentToAnon = new Map();
  if (!id) return { anonToStudent, studentToAnon };

  let snap = await db
    .collection("evaluation_session_anonymats")
    .where("sessionId", "==", id)
    .limit(8000)
    .get();

  if (snap.empty) {
    snap = await db
      .collection("evaluation_session_anonymats")
      .where("examId", "==", id)
      .limit(8000)
      .get();
  }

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

/* ------------------ main endpoint ------------------ */
/**
 * GET /presences-examens/sheet
 * Query:
 *  - academicYear, classId, semester (S1/S2), examType (CC/SN/EXAMEN), sessionName
 *  - subjectId, subjectCode, subjectLabel
 *  - mode: main|retake
 *  - examId (optionnel si ECUE anonyme)
 */
router.get("/sheet", async (req, res) => {
  try {
    const academicYear = normalizeAcademicYear(req.query.academicYear);
    const classId = cleanStr(req.query.classId);
    const semester = cleanStr(req.query.semester);
    const examType = cleanStr(req.query.examType);
    const sessionName = cleanStr(req.query.sessionName || "SESSION PRINCIPALE");

    const subjectId = cleanStr(req.query.subjectId);
    const subjectCode = cleanStr(req.query.subjectCode);
    const subjectLabel = cleanStr(req.query.subjectLabel);

    const mode = normalizeMode(req.query.mode || "main");
    const examId = cleanStr(req.query.examId || "");

    if (!academicYear || !classId || !semester || !examType || !subjectId || !subjectCode) {
      return res.status(400).json({ error: "Champs requis manquants." });
    }

    // 1) charger classe + étudiants
    const clsSnap = await db.collection("classes").doc(classId).get();
    if (!clsSnap.exists) return res.status(404).json({ error: "Classe introuvable." });
    const cls = clsSnap.data() || {};
    const students = Array.isArray(cls.students) ? cls.students : [];

    // index étudiants
    const byId = new Map();
    const byMatricule = new Map();
    students.forEach((s) => {
      const sid = cleanStr(s.id);
      const m = cleanStr(s.matricule);
      if (sid) byId.set(sid, s);
      if (m) byMatricule.set(m, sid);
    });

    // 2) sheetId (doit matcher notes.js)
    const safePart = (v) =>
      String(v || "")
        .trim()
        .replace(/[\/\\?#\[\]]/g, "_")
        .replace(/\s+/g, "_");

    const base = [
      safePart(academicYear),
      safePart(classId),
      safePart(semester),
      safePart(examType),
      safePart(subjectId),
    ].join("__");

    const sheetId = examId ? `${base}__EXAM__${safePart(examId)}` : base;

    const sheetSnap = await db.collection("note_sheets").doc(sheetId).get();
    const sheet = sheetSnap.exists ? sheetSnap.data() || {} : null;
    const entries = sheet?.entries || {};

    // 3) anonymat ?
    let anonToStudent = new Map();
    let studentToAnon = new Map();
    const isAnonymous = !!examId;

    if (isAnonymous) {
      const maps = await loadAnonMapByExamId(examId);
      anonToStudent = maps.anonToStudent;
      studentToAnon = maps.studentToAnon;

      if (anonToStudent.size === 0) {
        return res.status(400).json({
          error:
            "Mode ANONYME: aucun anonymat trouvé pour cette session (examId). Génère d'abord les anonymats.",
        });
      }
    }

    // detect composedIds (toujours des studentId)
    const composedIds = new Set();

    if (isAnonymous) {
      // entries key = anonCode
      Object.keys(entries).forEach((anonCodeRaw) => {
        const anonCode = cleanStr(anonCodeRaw);
        const entry = entries[anonCodeRaw] || entries[anonCode] || null;

        const val = pickEntryValue(entry, mode);
        if (val === null) return;

        const sid = anonToStudent.get(anonCode);
        if (!sid) return;

        composedIds.add(sid);
      });
    } else {
      // entries key = studentId OR matricule
      Object.keys(entries).forEach((kRaw) => {
        const k = cleanStr(kRaw);
        const entry = entries[kRaw] || entries[k] || null;

        const val = pickEntryValue(entry, mode);
        if (val === null) return;

        // 1) si entry.studentId existe
        let sid = cleanStr(entry?.studentId);

        // 2) sinon si k est un studentId connu
        if (!sid && byId.has(k)) sid = k;

        // 3) sinon si k est un matricule
        if (!sid && byMatricule.has(k)) sid = byMatricule.get(k);

        if (sid) composedIds.add(sid);
      });
    }

    const normalizeName = (s) =>
      cleanStr(s?.fullName || `${cleanStr(s?.lastName)} ${cleanStr(s?.firstName)}`.trim());

    const composed = [];
    const notComposed = [];

    for (const s of students) {
      const sid = cleanStr(s.id);
      if (!sid) continue;

      const row = {
        studentId: sid,
        matricule: cleanStr(s.matricule) || "",
        fullName: normalizeName(s) || "",
        anonCode: isAnonymous ? studentToAnon.get(sid) || null : null,
      };

      if (composedIds.has(sid)) composed.push(row);
      else notComposed.push(row);
    }

    // tri
    const sortFn = (a, b) => {
      const A = (a.fullName || "").toUpperCase();
      const B = (b.fullName || "").toUpperCase();
      if (A < B) return -1;
      if (A > B) return 1;
      return (a.matricule || "").localeCompare(b.matricule || "");
    };
    composed.sort(sortFn);
    notComposed.sort(sortFn);

    return res.json({
      meta: {
        academicYear,
        classId,
        classTitle: cleanStr(cls.title || cls.abbrev || cls.displayName || classId),
        semester,
        examType,
        sessionName,
        subjectId,
        subjectCode,
        subjectLabel: subjectLabel || "",
        mode,
        examId: examId || null,
        isAnonymous,
        sheetId,
      },
      composed,
      notComposed,
    });
  } catch (e) {
    console.error("GET /presences-examens/sheet error", e);
    return res.status(500).json({ error: e.message || "Erreur serveur." });
  }
});

module.exports = router;