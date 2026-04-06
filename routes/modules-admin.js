// routes/modules-admin.js
const express = require("express");
const router = express.Router();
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
      ...(credit !== undefined ? { credit } : {}),
      updatedAt: FieldValue.serverTimestamp(),
      ...(exists ? {} : { createdAt: FieldValue.serverTimestamp() }),
    };

    tx.set(ref, payload, { merge: true });
  });

  return id;
}

/**
 * ✅ Met à jour les documents class_subjects pour les subjectId donnés
 *    avec le moduleCode et moduleLabel.
 *    Version corrigée : cherche aussi par code pour les matières manuelles.
 */
async function updateClassSubjectsForSubjects(subjectIds, classId, academicYear, moduleCode, moduleLabel) {
  if (!subjectIds.length) return;

  const snap = await db
    .collection("class_subjects")
    .where("classId", "==", classId)
    .where("academicYear", "==", academicYear)
    .where("active", "==", true)
    .limit(5000)
    .get();

  const bySubjectId = new Map();
  const byCode = new Map(); // fallback pour les manuels

  snap.forEach(doc => {
    const cs = doc.data();
    const sid = cleanStr(cs.subjectId);
    const code = cleanStr(cs.code || cs.codeOverride || "");
    if (sid) bySubjectId.set(sid, doc.ref);
    if (code) byCode.set(code, doc.ref);
  });

  // Récupérer les codes des subjects
  const subjectDocs = await Promise.all(
    subjectIds.map(sid => db.collection("subjects").doc(sid).get())
  );
  const subjectCodeById = new Map();
  subjectDocs.forEach(d => {
    if (d.exists) subjectCodeById.set(d.id, cleanStr(d.data()?.code || ""));
  });

  const batchSize = 450;
  let batch = db.batch();
  let count = 0;

  for (const sid of subjectIds) {
    let ref = bySubjectId.get(sid);
    if (!ref) {
      const code = subjectCodeById.get(sid);
      if (code) ref = byCode.get(code);
    }
    if (!ref) continue;

    batch.set(ref, {
      moduleCode,
      moduleLabel,
      updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });

    count++;
    if (count % batchSize === 0) {
      await batch.commit();
      batch = db.batch();
    }
  }
  if (count % batchSize !== 0) await batch.commit();
}

/**
 * ✅ Efface moduleCode/moduleLabel de tous les class_subjects concernés
 *    pour une classe donnée.
 */
async function clearModuleFromClassSubjects(moduleCode, classId, academicYear) {
  const snap = await db
    .collection("class_subjects")
    .where("classId", "==", classId)
    .where("academicYear", "==", academicYear)
    .where("moduleCode", "==", moduleCode)
    .limit(5000)
    .get();

  const batchSize = 450;
  let batch = db.batch();
  let count = 0;

  for (const doc of snap.docs) {
    batch.set(doc.ref, {
      moduleCode: FieldValue.delete(),
      moduleLabel: FieldValue.delete(),
      updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });

    count++;
    if (count % batchSize === 0) {
      await batch.commit();
      batch = db.batch();
    }
  }
  if (count % batchSize !== 0) await batch.commit();
}

/* ───────────────────────────────────────────────────────────── */
/* POST /modules-admin/create                                     */
/* ───────────────────────────────────────────────────────────── */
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
      credit,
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

    const classId = cleanStr(req.body.classId);
    const academicYear = cleanStr(req.body.academicYear);

    if (!moduleCode) return res.status(400).json({ error: "moduleCode requis" });
    if (!classKey) return res.status(400).json({ error: "classKey requis" });
    if (subjectIds.length === 0) return res.status(400).json({ error: "subjectIds requis (au moins 1)" });
    if (!classId || !academicYear) {
      return res.status(400).json({ error: "classId et academicYear requis pour synchroniser class_subjects" });
    }

    await upsertModule({
      code: moduleCode,
      label: moduleLabel,
      classKey,
      filiere,
      specialite: null,
      specialiteCode,
      studyYear,
      cycle,
    });

    // Mise à jour de la collection subjects (original)
    const col = db.collection("subjects");
    const CHUNK = 450;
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
            moduleClassKey: classKey,
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
      }
      await batch.commit();
    }

    await updateClassSubjectsForSubjects(subjectIds, classId, academicYear, moduleCode, moduleLabel);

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
/* DELETE /modules-admin/:moduleCode?classKey=...&classId=...&academicYear=... */
/* ───────────────────────────────────────────────────────────── */
router.delete("/:moduleCode", async (req, res) => {
  try {
    const moduleCode = cleanStr(req.params.moduleCode);
    const classKey = cleanStr(req.query.classKey);
    const classId = cleanStr(req.query.classId);
    const academicYear = cleanStr(req.query.academicYear);

    if (!moduleCode) return res.status(400).json({ error: "moduleCode requis" });
    if (!classKey) return res.status(400).json({ error: "classKey requis (query param)" });
    if (!classId || !academicYear) {
      return res.status(400).json({ error: "classId et academicYear requis pour nettoyer class_subjects" });
    }

    const moduleId = moduleDocId(moduleCode, classKey);

    // 1) Détacher des subjects (catalogue)
    const snap = await db.collection("subjects").where("moduleClassKey", "==", classKey).get();
    const targets = snap.docs.filter((d) => cleanStr(d.data()?.moduleCode) === moduleCode);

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

    // 2) Nettoyer class_subjects
    await clearModuleFromClassSubjects(moduleCode, classId, academicYear);

    // 3) Supprimer le module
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
router.post("/rebuild-from-subjects", async (req, res) => {
  try {
    const classKey = cleanStr(req.body.classKey);
    if (!classKey) return res.status(400).json({ error: "classKey requis" });

    const snap = await db.collection("subjects").where("moduleClassKey", "==", classKey).get();
    const map = new Map();
    for (const docSnap of snap.docs) {
      const s = docSnap.data() || {};
      const code = cleanStr(s.moduleCode);
      if (!code) continue;
      const label = cleanStr(s.moduleLabel) || code;
      if (!map.has(code)) map.set(code, { code, label });
    }

    const list = Array.from(map.values());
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

/* ───────────────────────────────────────────────────────────── */
/* PUT /modules-admin/:moduleCode                                 */
/* Met à jour les métadonnées d’un module et synchronise avec class_subjects */
/* body: { classKey, label?, credit? }                            */
/* ───────────────────────────────────────────────────────────── */
router.put("/:moduleCode", async (req, res) => {
  try {
    const moduleCode = cleanStr(req.params.moduleCode);
    const classKey = cleanStr(req.body.classKey);
    const newLabel = req.body.label !== undefined ? cleanStr(req.body.label) : undefined;
    const newCredit = req.body.credit !== undefined ? parseCredit(req.body.credit) : undefined;

    if (!moduleCode) return res.status(400).json({ error: "moduleCode requis" });
    if (!classKey) return res.status(400).json({ error: "classKey requis" });

    const parts = classKey.split("::");
    if (parts.length < 4) return res.status(400).json({ error: "classKey invalide" });
    const [filiere, specialiteCode, studyYear, cycle] = parts;

    const classId = [filiere, specialiteCode, "", cycle, studyYear].join("__");
    const academicYear = "2025-2026"; // À adapter si nécessaire

    const moduleId = moduleDocId(moduleCode, classKey);
    const moduleRef = db.collection("modules").doc(moduleId);
    const moduleSnap = await moduleRef.get();
    if (!moduleSnap.exists) {
      return res.status(404).json({ error: "Module introuvable" });
    }

    const updateData = { updatedAt: FieldValue.serverTimestamp() };
    if (newLabel !== undefined) updateData.label = newLabel;
    if (newCredit !== undefined) updateData.credit = newCredit;
    await moduleRef.update(updateData);

    const snapCS = await db
      .collection("class_subjects")
      .where("classId", "==", classId)
      .where("academicYear", "==", academicYear)
      .where("moduleCode", "==", moduleCode)
      .limit(5000)
      .get();

    if (snapCS.size > 0) {
      const batch = db.batch();
      snapCS.forEach((doc) => {
        const patch = { updatedAt: FieldValue.serverTimestamp() };
        if (newLabel !== undefined) patch.moduleLabel = newLabel;
        batch.set(doc.ref, patch, { merge: true });
      });
      await batch.commit();
    }

    return res.json({ ok: true, moduleCode, classKey });
  } catch (err) {
    console.error("PUT /modules-admin/:moduleCode error:", err);
    return res.status(500).json({ error: err?.message || "Internal Server Error" });
  }
});

module.exports = router;