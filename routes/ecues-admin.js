// routes/ecues-admin.js  (NOUVEAU FICHIER)
const express = require("express");
const router = express.Router();
const { db } = require("../src/firebase");

function cleanStr(x) {
  return (x ?? "").toString().trim();
}

async function recomputeModuleCredit(moduleCode) {
  if (!moduleCode) return;

  const snap = await db.collection("ecues").where("moduleCode", "==", moduleCode).get();
  let sum = 0;
  const codes = [];

  snap.forEach((d) => {
    const x = d.data() || {};
    const c = Number(x.credit);
    if (!Number.isNaN(c)) sum += c;
    if (x.code) codes.push(String(x.code));
  });

  await db.collection("modules").doc(moduleCode).set(
    {
      code: moduleCode,
      credit: sum,
      ecueCodes: codes.sort(),
      updatedAt: new Date().toISOString(),
    },
    { merge: true }
  );
}

// POST /ecues-admin/upsert
router.post("/upsert", async (req, res) => {
  try {
    const b = req.body || {};
    const code = cleanStr(b.code);
    const label = cleanStr(b.label);
    const credit = Number(b.credit);

    const moduleCode = cleanStr(b.moduleCode);
    const moduleLabel = cleanStr(b.moduleLabel);

    if (!code || !label) return res.status(400).json({ error: "code/label requis." });
    if (Number.isNaN(credit) || credit <= 0) return res.status(400).json({ error: "credit invalide." });
    if (!moduleCode || !moduleLabel) return res.status(400).json({ error: "moduleCode/moduleLabel requis." });

    const doc = {
      code,
      label,
      credit,
      moduleCode,
      moduleLabel,
      filiere: b.filiere || null,
      specialiteCode: b.specialiteCode || null,
      cycle: b.cycle || null,
      studyYear: b.studyYear != null ? Number(b.studyYear) : null,
      semester: b.semester || null,
      updatedAt: new Date().toISOString(),
    };

    const ref = db.collection("ecues").doc(code);
    const snap = await ref.get();
    if (!snap.exists) doc.createdAt = new Date().toISOString();

    await ref.set(doc, { merge: true });

    // ✅ recalc credit UE
    await recomputeModuleCredit(moduleCode);

    return res.json({ success: true });
  } catch (e) {
    console.error("POST /ecues-admin/upsert error:", e);
    return res.status(500).json({ error: "Erreur serveur." });
  }
});

module.exports = router;