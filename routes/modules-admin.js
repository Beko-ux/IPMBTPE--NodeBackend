// routes/modules-admin.js
const express = require("express");
const router = express.Router();

// ✅ ton fichier est: /src/firebase.js
const { db, FieldValue } = require("../src/firebase");

const cleanStr = (x) => (x ?? "").toString().trim();

function buildClassKey({ filiere, specialiteCode, studyYear, cycle }) {
  const f = cleanStr(filiere);
  const s = cleanStr(specialiteCode);
  const y = String(studyYear ?? "").trim();
  const c = cleanStr(cycle || "");
  return `${f}::${s}::${y}::${c}`;
}

function moduleDocId(code, classKey) {
  const c = cleanStr(code);
  const k = cleanStr(classKey);
  return `${c}__${k}`;
}

function parseCredit(x) {
  if (x == null || x === "") return null;
  const n = Number(String(x).replace(",", "."));
  if (!Number.isFinite(n)) return null;
  return n;
}

/**
 * Helper: upsert module (sans écraser createdAt si déjà existant)
 */
async function upsertModule({ code, label, credit, classKey, filiere, specialite, specialiteCode, studyYear, cycle }) {
  const id = moduleDocId(code, classKey);
  const ref = db.collection("modules").doc(id);

  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const exists = snap.exists;

    const payload = {
      code,
      label: label || code,
      classKey,

      filiere: filiere || null,
      specialite: specialite || null,
      specialiteCode: specialiteCode || null,
      studyYear: studyYear != null ? Number(studyYear) : null,
      cycle: cycle || "",

      // credit peut être null (optionnel)
      ...(credit !== undefined ? { credit } : {}),

      updatedAt: FieldValue.serverTimestamp(),
      ...(exists ? {} : { createdAt: FieldValue.serverTimestamp() }),
    };

    tx.set(ref, payload, { merge: true });
  });

  return id;
}

/* ───────────────────────────────────────────────────────────── */
/* POST /modules-admin/create                                     */
/* ───────────────────────────────────────────────────────────── */
/**
 * body: { code, label, credit?, filiere, specialite, specialiteCode, studyYear, cycle? }
 */
router.post("/create", async (req, res) => {
  try {
    const code = cleanStr(req.body.code);
    const label = cleanStr(req.body.label) || code;

    const filiere = cleanStr(req.body.filiere);
    const specialite = cleanStr(req.body.specialite);
    const specialiteCode = cleanStr(req.body.specialiteCode);
    const studyYear = req.body.studyYear;
    const cycle = cleanStr(req.body.cycle || "");

    if (!code) return res.status(400).json({ error: "code requis" });
    if (!filiere || !specialiteCode || studyYear == null) {
      return res.status(400).json({ error: "filiere, specialiteCode, studyYear requis" });
    }

    const classKey = buildClassKey({ filiere, specialiteCode, studyYear, cycle });
    const credit = parseCredit(req.body.credit);

    const id = await upsertModule({
      code,
      label,
      credit, // peut être null
      classKey,
      filiere,
      specialite,
      specialiteCode,
      studyYear,
      cycle,
    });

    return res.json({ ok: true, id, code, label, credit: credit ?? 0, classKey });
  } catch (err) {
    console.error("POST /modules-admin/create error:", err);
    return res.status(500).json({ error: err?.message || "Internal Server Error" });
  }
});

/* ───────────────────────────────────────────────────────────── */
/* POST /modules-admin/assign-subjects                            */
/* ───────────────────────────────────────────────────────────── */
/**
 * body: {
 *   moduleCode, moduleLabel, classKey, subjectIds: [],
 *   filiere, specialiteCode, studyYear, cycle
 * }
 *
 * => affecte les ECUE à une UE (met à jour les documents subjects)
 */
router.post("/assign-subjects", async (req, res) => {
  try {
    const moduleCode = cleanStr(req.body.moduleCode);
    const moduleLabel = cleanStr(req.body.moduleLabel) || moduleCode;
    const classKey = cleanStr(req.body.classKey);

    const subjectIds = Array.isArray(req.body.subjectIds)
      ? req.body.subjectIds.map(cleanStr).filter(Boolean)
      : [];

    const filiere = cleanStr(req.body.filiere);
    const specialiteCode = cleanStr(req.body.specialiteCode);
    const studyYear = req.body.studyYear;
    const cycle = cleanStr(req.body.cycle || "");

    if (!moduleCode) return res.status(400).json({ error: "moduleCode requis" });
    if (!classKey) return res.status(400).json({ error: "classKey requis" });
    if (subjectIds.length === 0) return res.status(400).json({ error: "subjectIds requis (au moins 1)" });

    // ✅ upsert module (pour être sûr qu'il existe)
    await upsertModule({
      code: moduleCode,
      label: moduleLabel,
      classKey,
      filiere,
      specialite: null,
      specialiteCode,
      studyYear,
      cycle,
      // credit: undefined -> ne touche pas au credit
    });

    // ✅ batch updates subjects
    const col = db.collection("subjects");
    const CHUNK = 450; // safe batch size
    for (let i = 0; i < subjectIds.length; i += CHUNK) {
      const part = subjectIds.slice(i, i + CHUNK);
      const batch = db.batch();

      for (const id of part) {
        const ref = col.doc(id);
        batch.set(
          ref,
          {
            moduleCode,
            moduleLabel,

            // utile pour filtrage rapide sans composite indexes
            moduleClassKey: classKey,

            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
      }

      await batch.commit();
    }

    return res.json({
      ok: true,
      moduleCode,
      moduleLabel,
      classKey,
      updated: subjectIds.length,
    });
  } catch (err) {
    console.error("POST /modules-admin/assign-subjects error:", err);
    return res.status(500).json({ error: err?.message || "Internal Server Error" });
  }
});

/* ───────────────────────────────────────────────────────────── */
/* DELETE /modules-admin/:moduleCode?classKey=...                 */
/* ───────────────────────────────────────────────────────────── */
/**
 * ✅ Supprime une UE sans supprimer les ECUE :
 * - détache les ECUE (supprime moduleCode/moduleLabel/moduleClassKey sur subjects)
 * - supprime le doc module (modules)
 */
router.delete("/:moduleCode", async (req, res) => {
  try {
    const moduleCode = cleanStr(req.params.moduleCode);
    const classKey = cleanStr(req.query.classKey);

    if (!moduleCode) return res.status(400).json({ error: "moduleCode requis" });
    if (!classKey) return res.status(400).json({ error: "classKey requis (query param)" });

    const moduleId = moduleDocId(moduleCode, classKey);

    // 1) Charger subjects de la classe via moduleClassKey (1 seul where => pas d'index composite)
    const snap = await db.collection("subjects").where("moduleClassKey", "==", classKey).get();

    // 2) Filtrer ceux qui sont sur ce module
    const targets = snap.docs.filter((d) => cleanStr(d.data()?.moduleCode) === moduleCode);

    // 3) Détacher en batch
    const CHUNK = 450;
    for (let i = 0; i < targets.length; i += CHUNK) {
      const part = targets.slice(i, i + CHUNK);
      const batch = db.batch();

      part.forEach((docSnap) => {
        batch.set(
          docSnap.ref,
          {
            moduleCode: FieldValue.delete(),
            moduleLabel: FieldValue.delete(),
            moduleClassKey: FieldValue.delete(),
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
      });

      await batch.commit();
    }

    // 4) Supprimer le module
    await db.collection("modules").doc(moduleId).delete();

    return res.json({ ok: true, deletedModule: moduleId, detachedSubjects: targets.length });
  } catch (err) {
    console.error("DELETE /modules-admin/:moduleCode error:", err);
    return res.status(500).json({ error: err?.message || "Internal Server Error" });
  }
});

/* ───────────────────────────────────────────────────────────── */
/* POST /modules-admin/rebuild-from-subjects                      */
/* ───────────────────────────────────────────────────────────── */
/**
 * ✅ Reconstruire la collection modules à partir des ECUE déjà affectées
 * body: { classKey }
 */
router.post("/rebuild-from-subjects", async (req, res) => {
  try {
    const classKey = cleanStr(req.body.classKey);
    if (!classKey) return res.status(400).json({ error: "classKey requis" });

    // 1) Charger les subjects de la classe (1 seul where)
    const snap = await db.collection("subjects").where("moduleClassKey", "==", classKey).get();

    // 2) Extraire modules uniques
    const map = new Map();
    for (const docSnap of snap.docs) {
      const s = docSnap.data() || {};
      const code = cleanStr(s.moduleCode);
      if (!code) continue;
      const label = cleanStr(s.moduleLabel) || code;
      if (!map.has(code)) map.set(code, { code, label });
    }

    const list = Array.from(map.values());

    // 3) Upsert modules
    const CHUNK = 450;
    for (let i = 0; i < list.length; i += CHUNK) {
      const part = list.slice(i, i + CHUNK);
      const batch = db.batch();

      for (const m of part) {
        const id = moduleDocId(m.code, classKey);
        const ref = db.collection("modules").doc(id);

        batch.set(
          ref,
          {
            code: m.code,
            label: m.label,
            classKey,
            updatedAt: FieldValue.serverTimestamp(),
            // createdAt ne doit pas être écrasé : on le met seulement si absent via transaction,
            // mais ici en batch on ne peut pas savoir. On laisse donc createdAt inchangé.
          },
          { merge: true }
        );
      }

      await batch.commit();
    }

    return res.json({ ok: true, rebuilt: list.length });
  } catch (err) {
    console.error("POST /modules-admin/rebuild-from-subjects error:", err);
    return res.status(500).json({ error: err?.message || "Internal Server Error" });
  }
});

module.exports = router;