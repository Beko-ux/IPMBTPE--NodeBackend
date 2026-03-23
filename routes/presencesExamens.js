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

/**
 * Parse le classId composite: "academicYear|filiere|specialiteCode|optionCode|cycle|studyYear"
 * Retourne les champs nécessaires pour requêter students
 */
function parseClassId(classId) {
  const raw = cleanStr(classId);
  if (!raw) return null;

  // Format: "academicYear|filiere|specialiteCode|optionCode|cycle|studyYear"
  const parts = raw.split("|");
  if (parts.length < 6) return null;

  const [academicYear, filiere, specialiteCode, optionCode, cycle, studyYear] = parts.map(cleanStr);

  // refKey / spec = optionCode si présent, sinon specialiteCode
  const spec = optionCode || specialiteCode;

  if (!filiere || !spec || !cycle) return null;

  return {
    academicYear: normalizeAcademicYear(academicYear),
    filiere,
    specialiteCode,
    optionCode: optionCode || null,
    cycle,
    studyYear: studyYear !== "" ? Number(studyYear) : null,
    spec, // clé de matching: optionCode || specialiteCode
  };
}

/**
 * Charge les étudiants depuis la collection students
 * en filtrant par academicYear, filiere, cycle, studyYear, et spec (refKey/optionCode/specialiteCode)
 */
async function loadStudentsForClass(parsed) {
  const { academicYear, filiere, cycle, studyYear, spec } = parsed;

  let q = db
    .collection("students")
    .where("academicYear", "==", academicYear)
    .where("filiere", "==", filiere)
    .where("cycle", "==", cycle);

  if (studyYear !== null && Number.isFinite(studyYear)) {
    q = q.where("studyYear", "==", studyYear);
  }

  const snap = await q.limit(5000).get();

  const students = [];
  snap.forEach((doc) => {
    const s = doc.data() || {};

    // Filtrer par spec (refKey OU optionCode OU specialiteCode)
    const refKey = cleanStr(s.refKey);
    const optionCode = cleanStr(s.optionCode);
    const specialiteCode = cleanStr(s.specialiteCode);

    const okSpec =
      refKey === spec || optionCode === spec || specialiteCode === spec;

    if (!okSpec) return;

    const ln = cleanStr(s.lastName).toUpperCase();
    const fn = cleanStr(s.firstName);
    const fullName = `${ln} ${fn}`.trim() || cleanStr(s.fullName);

    students.push({
      id: doc.id,
      matricule: cleanStr(s.matricule),
      fullName,
      lastName: cleanStr(s.lastName),
      firstName: cleanStr(s.firstName),
    });
  });

  // Tri alphabétique
  students.sort((a, b) => {
    const na = (a.fullName || "").toUpperCase();
    const nb = (b.fullName || "").toUpperCase();
    if (na !== nb) return na.localeCompare(nb);
    return (a.matricule || "").localeCompare(b.matricule || "");
  });

  return students;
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

    // 1) Parser le classId pour extraire les filtres
    const parsed = parseClassId(classId);
    if (!parsed) {
      return res.status(400).json({
        error: "classId invalide. Format attendu: academicYear|filiere|specialiteCode|optionCode|cycle|studyYear",
        classId,
      });
    }

    // 2) Charger les étudiants depuis students collection
    const students = await loadStudentsForClass(parsed);

    if (students.length === 0) {
      return res.status(404).json({
        error: "Aucun étudiant trouvé pour cette classe.",
        details: { classId, parsed },
      });
    }

    // index étudiants
    const byId = new Map();
    const byMatricule = new Map();
    students.forEach((s) => {
      const sid = cleanStr(s.id);
      const m = cleanStr(s.matricule);
      if (sid) byId.set(sid, s);
      if (m) byMatricule.set(m, sid);
    });

    // 3) sheetId (doit matcher notes.js)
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

    // 4) anonymat ?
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

    // 5) Détecter les composedIds (toujours des studentId)
    const composedIds = new Set();

    if (isAnonymous) {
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

    // Tri
    const sortFn = (a, b) => {
      const A = (a.fullName || "").toUpperCase();
      const B = (b.fullName || "").toUpperCase();
      if (A < B) return -1;
      if (A > B) return 1;
      return (a.matricule || "").localeCompare(b.matricule || "");
    };
    composed.sort(sortFn);
    notComposed.sort(sortFn);

    // Titre de la classe
    const classTitle = [
      parsed.spec,
      parsed.cycle,
      parsed.studyYear ? `Année ${parsed.studyYear}` : "",
    ]
      .filter(Boolean)
      .join(" - ");

    return res.json({
      meta: {
        academicYear,
        classId,
        classTitle,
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
        totalStudents: students.length,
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