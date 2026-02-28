// routes/evaluationSessions.js
const express = require("express");
const router = express.Router();
const { db } = require("../src/firebase");

const cleanStr = (x) => (x ?? "").toString().trim();
const normalizeAcademicYear = (y) =>
  cleanStr(y)
    .replace(/[–—]/g, "-")
    .replace(/\s*\/\s*/g, "-")
    .replace(/\s*-\s*/g, "-");

function safePart(v) {
  return String(v || "")
    .trim()
    .replace(/[\/\\?#\[\]]/g, "_")
    .replace(/\s+/g, "_");
}

function buildSessionId({ academicYear, classId, semester, examType, name }) {
  return [
    safePart(normalizeAcademicYear(academicYear)),
    safePart(classId),
    safePart(semester),
    safePart(examType),
    safePart(name),
  ].join("__");
}

// POST /evaluation-sessions  (upsert)
router.post("/", async (req, res) => {
  try {
    const b = req.body || {};
    const academicYear = normalizeAcademicYear(b.academicYear);
    const classId = cleanStr(b.classId);
    const semester = cleanStr(b.semester);
    const examType = cleanStr(b.examType);
    const name = cleanStr(b.name) || "SESSION";

    if (!academicYear) return res.status(400).json({ error: "academicYear requis." });
    if (!classId) return res.status(400).json({ error: "classId requis." });
    if (!["S1", "S2"].includes(semester)) return res.status(400).json({ error: "semester invalide." });
    if (!["CC", "SN", "EXAMEN"].includes(examType)) return res.status(400).json({ error: "examType invalide." });

    // Snapshot classe pour filtrer students/subjects de manière fiable
    const classSnap = await db.collection("classes").doc(classId).get();
    const classData = classSnap.exists ? (classSnap.data() || {}) : {};

    const session = {
      academicYear,
      classId,
      semester,
      examType,
      name,

      classTitle: cleanStr(classData.title || classData.displayName || "") || null,
      filiere: cleanStr(classData.filiere || "") || null,
      specialiteCode: cleanStr(classData.specialiteCode || "") || null,
      optionCode: cleanStr(classData.optionCode || "") || null,
      cycle: cleanStr(classData.cycle || "") || null,
      studyYear: classData.studyYear ?? null,

      updatedAt: new Date(),
    };

    const id = buildSessionId(session);
    const ref = db.collection("evaluation_sessions").doc(id);
    const before = await ref.get();
    if (!before.exists) session.createdAt = new Date();

    await ref.set(session, { merge: true });
    const after = await ref.get();

    return res.status(201).json({ session: { id, ...(after.data() || {}) } });
  } catch (e) {
    return res.status(500).json({ error: e.message || "Erreur serveur" });
  }
});

// GET /evaluation-sessions/find?academicYear&classId&semester&examType&name
router.get("/find", async (req, res) => {
  try {
    const academicYear = normalizeAcademicYear(req.query.academicYear);
    const classId = cleanStr(req.query.classId);
    const semester = cleanStr(req.query.semester);
    const examType = cleanStr(req.query.examType);
    const name = cleanStr(req.query.name) || "SESSION";

    if (!academicYear || !classId || !semester || !examType) {
      return res.status(400).json({ error: "Paramètres requis manquants." });
    }

    const id = buildSessionId({ academicYear, classId, semester, examType, name });
    const snap = await db.collection("evaluation_sessions").doc(id).get();
    if (!snap.exists) return res.json({ session: null });

    return res.json({ session: { id, ...(snap.data() || {}) } });
  } catch (e) {
    return res.status(500).json({ error: e.message || "Erreur serveur" });
  }
});

module.exports = router;