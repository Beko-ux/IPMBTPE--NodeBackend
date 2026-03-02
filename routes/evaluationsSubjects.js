// routes/evaluationsSubjects.js
const express = require("express");
const router = express.Router();
const { db } = require("../src/firebase");

const cleanStr = (x) => (x ?? "").toString().trim();

function normalizeAcademicYear(y) {
  const s = cleanStr(y);
  if (!s) return "";
  return s.replace(/[–—]/g, "-").replace(/\s*\/\s*/g, "-").replace(/\s*-\s*/g, "-");
}
function normalizeSemester(v) {
  const s = cleanStr(v).toUpperCase();
  if (!s) return "S1";
  if (s === "1" || s === "SEM1" || s === "SEMESTRE1" || s === "SEMESTRE 1") return "S1";
  if (s === "2" || s === "SEM2" || s === "SEMESTRE2" || s === "SEMESTRE 2") return "S2";
  if (s === "S1" || s === "S2") return s;
  return s;
}
function normalizeExamType(v) {
  const s = cleanStr(v).toUpperCase();
  if (!s) return "CC";
  if (s === "CC") return "CC";
  if (s === "SN") return "SN";
  if (s === "EXAMEN" || s === "EXAM") return "EXAMEN";
  return s;
}

/**
 * GET /evaluations/subjects?academicYear&semester&examType&sessionName&filiere&specialiteCode&studyYear&cycle
 *
 * Retour:
 * { subjects: [{ subjectId, code, label, moduleCode, moduleLabel }] }
 *
 * ✅ Déduplication pour éviter clés React en double (DAB11, DAT11, etc.)
 *
 * ⚠️ Source:
 * - on lit d’abord evaluation_session_items (si existe)
 * - sinon fallback: evaluations (compat)
 */
router.get("/subjects", async (req, res) => {
  try {
    const academicYear = normalizeAcademicYear(req.query.academicYear);
    const semester = normalizeSemester(req.query.semester);
    const examType = normalizeExamType(req.query.examType);
    const sessionName = cleanStr(req.query.sessionName);

    const filiere = cleanStr(req.query.filiere);
    const specialiteCode = cleanStr(req.query.specialiteCode);
    const cycle = cleanStr(req.query.cycle);
    const studyYear = cleanStr(req.query.studyYear);

    if (!academicYear || !semester || !examType || !sessionName || !filiere || !specialiteCode || !cycle || !studyYear) {
      return res.status(400).json({ error: "Paramètres manquants." });
    }

    // 1) Trouver la session (evaluation_sessions) correspondant au contexte
    const sessSnap = await db
      .collection("evaluation_sessions")
      .where("academicYear", "==", academicYear)
      .where("semester", "==", semester)
      .where("examType", "==", examType)
      .where("name", "==", sessionName)
      .limit(200)
      .get();

    let session = null;

    // filtre classId composite à partir des champs filiere/specialite/cycle/studyYear
    // Ton classId est: academicYear|filiere|specialiteCode|optionCode|cycle|studyYear
    // Ici on ne connait pas optionCode => on matche "contient" (filiere/specialite/cycle/studyYear)
    sessSnap.forEach((doc) => {
      if (session) return;
      const s = doc.data() || {};
      const classId = cleanStr(s.classId);
      if (!classId) return;

      const parts = classId.split("|");
      if (parts.length < 6) return;

      const [_ay, f, sp, _op, cy, sy] = parts;

      if (normalizeAcademicYear(_ay) !== academicYear) return;
      if (cleanStr(f) !== filiere) return;
      if (cleanStr(sp) !== specialiteCode) return;
      if (cleanStr(cy) !== cycle) return;
      if (cleanStr(String(sy)) !== studyYear) return;

      session = { id: doc.id, ...(s || {}) };
    });

    if (!session?.id) {
      // rien trouvé -> renvoyer vide au lieu de 404 (le frontend saura afficher catalogue)
      return res.json({ subjects: [], source: "none", reason: "NO_SESSION_FOR_CONTEXT" });
    }

    // 2) Source préférée: evaluation_session_items (ce qui est réellement dans la session)
    // ⚠️ Evite index composite en récupérant large puis filtrant côté Node
    const itemsSnap = await db
      .collection("evaluation_session_items")
      .where("sessionId", "==", session.id)
      .limit(5000)
      .get();

    const seenId = new Set();
    const seenCode = new Set();
    const subjects = [];

    itemsSnap.forEach((doc) => {
      const it = doc.data() || {};

      // Si tu veux seulement les anonymes, tu peux décommenter:
      // if (it.isAnonymous !== true) return;

      const subjectId = cleanStr(it.subjectId || doc.id);
      const code = cleanStr(it.subjectCode || it.code || subjectId);
      const label = cleanStr(it.subjectLabel || it.label || it.name || it.title);

      if (!subjectId || !label) return;

      const codeKey = code.toUpperCase();

      if (seenId.has(subjectId)) return;
      if (codeKey && seenCode.has(codeKey)) return;

      seenId.add(subjectId);
      if (codeKey) seenCode.add(codeKey);

      subjects.push({
        subjectId,
        code,
        label,
        moduleCode: cleanStr(it.moduleCode),
        moduleLabel: cleanStr(it.moduleLabel),
      });
    });

    // 3) Fallback si session_items vide: lire evaluations (compat)
    if (subjects.length === 0) {
      const evalSnap = await db
        .collection("evaluations")
        .where("academicYear", "==", academicYear)
        .where("semester", "==", semester)
        .where("examType", "==", examType)
        .where("sessionName", "==", sessionName)
        .limit(5000)
        .get();

      evalSnap.forEach((doc) => {
        const e = doc.data() || {};
        const classId = cleanStr(e.classId);
        if (!classId) return;

        const parts = classId.split("|");
        if (parts.length < 6) return;

        const [_ay, f, sp, _op, cy, sy] = parts;

        if (normalizeAcademicYear(_ay) !== academicYear) return;
        if (cleanStr(f) !== filiere) return;
        if (cleanStr(sp) !== specialiteCode) return;
        if (cleanStr(cy) !== cycle) return;
        if (cleanStr(String(sy)) !== studyYear) return;

        const subjArr = Array.isArray(e.subjects) ? e.subjects : [];
        subjArr.forEach((s) => {
          const subjectId = cleanStr(s.subjectId);
          const code = cleanStr(s.code || s.subjectCode || subjectId);
          const label = cleanStr(s.label || s.subjectLabel);

          if (!subjectId || !label) return;

          const codeKey = code.toUpperCase();
          if (seenId.has(subjectId)) return;
          if (codeKey && seenCode.has(codeKey)) return;

          seenId.add(subjectId);
          if (codeKey) seenCode.add(codeKey);

          subjects.push({
            subjectId,
            code,
            label,
            moduleCode: cleanStr(s.moduleCode),
            moduleLabel: cleanStr(s.moduleLabel),
          });
        });
      });

      subjects.sort((a, b) => (a.code || "").localeCompare(b.code || ""));
      return res.json({ subjects, source: "evaluations_fallback", sessionId: session.id });
    }

    subjects.sort((a, b) => (a.code || "").localeCompare(b.code || ""));
    return res.json({ subjects, source: "session_items", sessionId: session.id });
  } catch (e) {
    console.error("GET /evaluations/subjects error:", e);
    return res.status(500).json({ error: e.message || "Erreur serveur." });
  }
});

module.exports = router;