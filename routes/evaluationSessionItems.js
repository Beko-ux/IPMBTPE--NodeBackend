// routes/evaluationSessionItems.js
const express = require("express");
const router = express.Router();
const { db } = require("../src/firebase");

const cleanStr = (x) => (x ?? "").toString().trim();

function itemId(sessionId, subjectId) {
  return `${cleanStr(sessionId)}__${cleanStr(subjectId)}`;
}

// GET /evaluation-session-items?sessionId=...
router.get("/", async (req, res) => {
  try {
    const sessionId = cleanStr(req.query.sessionId);
    if (!sessionId) return res.status(400).json({ error: "sessionId requis." });

    const snap = await db
      .collection("evaluation_session_items")
      .where("sessionId", "==", sessionId)
      .limit(5000)
      .get();

    const items = [];
    snap.forEach((d) => items.push({ id: d.id, ...(d.data() || {}) }));

    // tri alphabétique
    items.sort((a, b) =>
      String(a.subjectLabel || "").localeCompare(String(b.subjectLabel || ""))
    );

    return res.json({ items });
  } catch (e) {
    return res.status(500).json({ error: e.message || "Erreur serveur" });
  }
});

// POST /evaluation-session-items (upsert)
router.post("/", async (req, res) => {
  try {
    const b = req.body || {};
    const sessionId = cleanStr(b.sessionId);
    const subjectId = cleanStr(b.subjectId);
    const subjectCode = cleanStr(b.subjectCode);
    const subjectLabel = cleanStr(b.subjectLabel) || null;

    if (!sessionId) return res.status(400).json({ error: "sessionId requis." });
    if (!subjectId) return res.status(400).json({ error: "subjectId requis." });
    if (!subjectCode) return res.status(400).json({ error: "subjectCode requis." });

    const refSession = db.collection("evaluation_sessions").doc(sessionId);
    const snapSession = await refSession.get();
    if (!snapSession.exists) return res.status(404).json({ error: "Session introuvable." });

    const id = itemId(sessionId, subjectId);
    const ref = db.collection("evaluation_session_items").doc(id);

    const patch = {
      sessionId,
      subjectId,
      subjectCode,
      subjectLabel,

      moduleCode: cleanStr(b.moduleCode) || null,
      moduleLabel: cleanStr(b.moduleLabel) || null,

      isAnonymous: !!b.isAnonymous,

      updatedAt: new Date(),
    };

    const before = await ref.get();
    if (!before.exists) patch.createdAt = new Date();

    await ref.set(patch, { merge: true });
    const after = await ref.get();

    return res.status(201).json({ item: { id, ...(after.data() || {}) } });
  } catch (e) {
    return res.status(500).json({ error: e.message || "Erreur serveur" });
  }
});

// DELETE /evaluation-session-items/:id
router.delete("/:id", async (req, res) => {
  try {
    const id = cleanStr(req.params.id);
    if (!id) return res.status(400).json({ error: "id requis" });

    await db.collection("evaluation_session_items").doc(id).delete();
    return res.json({ ok: true });
  } catch (e) {
    return res.status(500).json({ error: e.message || "Erreur serveur" });
  }
});

module.exports = router;