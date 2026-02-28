// routes/evaluationAnonymats.js
const express = require("express");
const router = express.Router();
const { db } = require("../src/firebase");

const EVALS_COL = "evaluations";

function cleanStr(x) {
  return (x ?? "").toString().trim();
}
function normalizeAcademicYear(y) {
  const s = cleanStr(y);
  if (!s) return "";
  return s.replace(/[–—]/g, "-").replace(/\s*\/\s*/g, "-").replace(/\s*-\s*/g, "-");
}
function normalizeSemester(s) {
  const v = cleanStr(s).toUpperCase();
  return v === "S1" || v === "S2" ? v : "S1";
}
function normalizeExamType(s) {
  const v = cleanStr(s).toUpperCase();
  return ["CC", "SN", "EXAMEN"].includes(v) ? v : "SN";
}

/**
 * GET /evaluation-anonymats/items?academicYear&classId&semester&examType&sessionName
 * -> liste brute des docs "evaluations" du contexte
 */
router.get("/items", async (req, res) => {
  try {
    const academicYear = normalizeAcademicYear(req.query.academicYear);
    const classId = cleanStr(req.query.classId);
    const semester = normalizeSemester(req.query.semester);
    const examType = normalizeExamType(req.query.examType);
    const sessionName = cleanStr(req.query.sessionName);

    if (!academicYear || !classId || !semester || !examType || !sessionName) {
      return res.status(400).json({ error: "Paramètres manquants." });
    }

    const snap = await db
      .collection(EVALS_COL)
      .where("academicYear", "==", academicYear)
      .where("classId", "==", classId)
      .where("semester", "==", semester)
      .where("examType", "==", examType)
      .where("sessionName", "==", sessionName)
      .limit(5000)
      .get();

    const items = [];
    snap.forEach((d) => items.push({ id: d.id, ...(d.data() || {}) }));

    return res.json({ items });
  } catch (e) {
    console.error("GET /evaluation-anonymats/items error", e);
    return res.status(500).json({ error: e.message || "Erreur serveur." });
  }
});

/**
 * GET /evaluation-anonymats/summary?academicYear&classId&semester&examType&sessionName
 * -> { total, anonymousCount, hasAnonymous }
 */
router.get("/summary", async (req, res) => {
  try {
    const academicYear = normalizeAcademicYear(req.query.academicYear);
    const classId = cleanStr(req.query.classId);
    const semester = normalizeSemester(req.query.semester);
    const examType = normalizeExamType(req.query.examType);
    const sessionName = cleanStr(req.query.sessionName);

    if (!academicYear || !classId || !semester || !examType || !sessionName) {
      return res.status(400).json({ error: "Paramètres manquants." });
    }

    const snap = await db
      .collection(EVALS_COL)
      .where("academicYear", "==", academicYear)
      .where("classId", "==", classId)
      .where("semester", "==", semester)
      .where("examType", "==", examType)
      .where("sessionName", "==", sessionName)
      .limit(5000)
      .get();

    let total = 0;
    let anonymousCount = 0;

    snap.forEach((d) => {
      total++;
      const x = d.data() || {};
      if (!!x.isAnonymous) anonymousCount++;
    });

    return res.json({
      total,
      anonymousCount,
      hasAnonymous: anonymousCount > 0,
    });
  } catch (e) {
    console.error("GET /evaluation-anonymats/summary error", e);
    return res.status(500).json({ error: e.message || "Erreur serveur." });
  }
});

/**
 * POST /evaluation-anonymats/upsert
 * body:
 * {
 *   academicYear, sessionName, examType, semester, classId,
 *   items: [{ subjectId, subjectCode, subjectLabel, moduleCode, moduleLabel, isAnonymous }]
 * }
 *
 * -> écrit/merge dans la collection "evaluations"
 */
router.post("/upsert", async (req, res) => {
  try {
    const b = req.body || {};
    const academicYear = normalizeAcademicYear(b.academicYear);
    const sessionName = cleanStr(b.sessionName);
    const examType = normalizeExamType(b.examType);
    const semester = normalizeSemester(b.semester);
    const classId = cleanStr(b.classId);
    const items = Array.isArray(b.items) ? b.items : [];

    if (!academicYear || !sessionName || !examType || !semester || !classId) {
      return res.status(400).json({ error: "Paramètres manquants." });
    }
    if (!items.length) return res.status(400).json({ error: "items requis." });

    let saved = 0;

    for (let i = 0; i < items.length; i += 450) {
      const chunk = items.slice(i, i + 450);
      const batch = db.batch();

      for (const it of chunk) {
        const subjectId = cleanStr(it.subjectId);
        if (!subjectId) continue;

        // docId stable: contexte + subjectId
        const docId = `${academicYear}__${sessionName}__${examType}__${semester}__${classId}__${subjectId}`;
        const ref = db.collection(EVALS_COL).doc(docId);

        batch.set(
          ref,
          {
            academicYear,
            sessionName,
            examType,
            semester,
            classId,

            subjectId,
            subjectCode: cleanStr(it.subjectCode) || subjectId,
            subjectLabel: cleanStr(it.subjectLabel) || null,
            moduleCode: cleanStr(it.moduleCode) || null,
            moduleLabel: cleanStr(it.moduleLabel) || null,

            isAnonymous: !!it.isAnonymous,

            updatedAt: new Date(),
            createdAt: new Date(),
          },
          { merge: true }
        );

        saved++;
      }

      await batch.commit();
    }

    return res.json({ ok: true, saved });
  } catch (e) {
    console.error("POST /evaluation-anonymats/upsert error", e);
    return res.status(500).json({ error: e.message || "Erreur serveur." });
  }
});

module.exports = router;