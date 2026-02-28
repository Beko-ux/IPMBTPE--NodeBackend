// routes/modules.js
const express = require("express");
const router = express.Router();

// ✅ ton fichier est: /src/firebase.js
const { db } = require("../src/firebase");

const cleanStr = (x) => (x ?? "").toString().trim();

function buildClassKey({ filiere, specialiteCode, studyYear, cycle }) {
  const f = cleanStr(filiere);
  const s = cleanStr(specialiteCode);
  const y = String(studyYear ?? "").trim();
  const c = cleanStr(cycle || "");
  return `${f}::${s}::${y}::${c}`;
}

function normalizeModuleDoc(docSnap) {
  const d = docSnap.data() || {};
  const code = cleanStr(d.code) || cleanStr(docSnap.id).split("__")[0];
  const label = cleanStr(d.label) || code;

  const rawCredit = d.credit ?? d.credits ?? d.ects ?? null;
  const credit = rawCredit == null ? 0 : Number(rawCredit);
  const safeCredit = Number.isFinite(credit) ? credit : 0;

  return {
    id: docSnap.id,
    code,
    label,
    credit: safeCredit,
    classKey: cleanStr(d.classKey || ""),
    filiere: cleanStr(d.filiere || ""),
    specialite: cleanStr(d.specialite || ""),
    specialiteCode: cleanStr(d.specialiteCode || ""),
    studyYear: d.studyYear ?? null,
    cycle: d.cycle ?? "",
  };
}

/**
 * GET /modules?filiere=...&specialiteCode=...&studyYear=...&cycle=...
 * Retourne les UE (modules) de la classe sélectionnée.
 *
 * ✅ Requête SAFE: where(classKey == ...) => pas d'index composite.
 */
router.get("/", async (req, res) => {
  try {
    const filiere = cleanStr(req.query.filiere);
    const specialiteCode = cleanStr(req.query.specialiteCode);
    const studyYear = cleanStr(req.query.studyYear);
    const cycle = cleanStr(req.query.cycle || "");

    if (!filiere || !specialiteCode || !studyYear) {
      return res.status(400).json({
        error: "Paramètres requis: filiere, specialiteCode, studyYear (cycle optionnel)",
      });
    }

    const wantClassKey = buildClassKey({ filiere, specialiteCode, studyYear, cycle });

    // ✅ 1) standard: modules avec classKey
    const snap = await db.collection("modules").where("classKey", "==", wantClassKey).get();
    const list = snap.docs.map(normalizeModuleDoc).sort((a, b) => a.code.localeCompare(b.code));

    if (list.length > 0) return res.json(list);

    // ✅ 2) fallback legacy: anciens modules sans classKey ou sans cycle
    // (scan + filter) - utile si tu avais des données anciennes
    const snapAll = await db.collection("modules").limit(5000).get();

    const wantY = Number(studyYear);
    const wantC = cleanStr(cycle);

    const out = [];
    for (const docSnap of snapAll.docs) {
      const d = docSnap.data() || {};

      const mF = cleanStr(d.filiere);
      const mS = cleanStr(d.specialiteCode);
      const mY = Number(d.studyYear);
      const mC = cleanStr(d.cycle || "");
      const mClassKey = cleanStr(d.classKey || "");

      const matchByFields =
        mF === filiere &&
        mS === specialiteCode &&
        Number.isFinite(mY) &&
        mY === wantY &&
        (!wantC || mC === wantC || !mC); // accepte anciens sans cycle

      // ancien classKey sans cycle
      const wantClassKeyNoCycle = `${filiere}::${specialiteCode}::${studyYear}::`;
      const matchByClassKey =
        mClassKey === wantClassKey ||
        mClassKey === wantClassKeyNoCycle ||
        (mClassKey.startsWith(`${filiere}::${specialiteCode}::${studyYear}::`) && !mC);

      if (matchByFields || matchByClassKey) out.push(normalizeModuleDoc(docSnap));
    }

    out.sort((a, b) => a.code.localeCompare(b.code));
    return res.json(out);
  } catch (err) {
    console.error("GET /modules error:", err);
    return res.status(500).json({ error: err?.message || "Internal Server Error" });
  }
});

module.exports = router;