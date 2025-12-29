// routes/subjects.js
const express = require("express");
const router = express.Router();
const { db } = require("../src/firebase");

function normalizeSubject(docSnap) {
  const d = docSnap.data() || {};
  const label = (d.ueLabel || d.label || d.name || "").toString().trim();

  return {
    id: docSnap.id,

    // champ standard pour le front
    label,

    // compat / legacy
    ueLabel: d.ueLabel ?? null,
    name: d.name ?? null,
    ecTitle: d.ecTitle ?? null,

    coefficient: d.coefficient ?? 1,
    credits: d.credits ?? 0,

    filiere: d.filiere ?? null,
    specialite: d.specialite ?? null,
    specialiteCode: d.specialiteCode ?? null,
    option: d.option ?? null,
    optionCode: d.optionCode ?? null,

    cycle: d.cycle ?? null,
    studyYear: d.studyYear ?? null,

    isOptional: !!d.isOptional,

    academicYear: d.academicYear ?? null,
    classId: d.classId ?? null,

    semester: d.semester ?? "S1",
    createdAt: d.createdAt ?? null,
  };
}

function cleanStr(x) {
  return (x ?? "").toString().trim();
}

function normalizeKey(str) {
  return cleanStr(str)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

/* ────────────────────────────────────────────────────────────── */
/*  POST /subjects                                                */
/* ────────────────────────────────────────────────────────────── */
router.post("/", async (req, res) => {
  try {
    const p = req.body || {};
    const ueLabel = (p.ueLabel || p.name || p.label || "").trim();

    if (!ueLabel) {
      return res
        .status(400)
        .json({ error: "Intitulé de l’UE (Unité d’enseignement) requis." });
    }

    const doc = {
      name: ueLabel,
      ueLabel,
      ecTitle: (p.ecTitle || "").trim() || null,

      coefficient:
        p.coefficient !== undefined && p.coefficient !== ""
          ? Number(p.coefficient)
          : 1,

      credits:
        p.credits !== undefined && p.credits !== ""
          ? Number(p.credits)
          : 0,

      filiere: p.filiere || null,
      specialite: p.specialite || null,
      specialiteCode: p.specialiteCode || null,
      option: p.option || null,
      optionCode: p.optionCode || null,

      cycle: p.cycle || null,
      studyYear:
        p.studyYear !== undefined && p.studyYear !== ""
          ? Number(p.studyYear)
          : null,

      isOptional: !!p.isOptional,

      academicYear: p.academicYear || null,
      classId: p.classId || null,
      semester: p.semester || "S1",

      createdAt: new Date(),
      updatedAt: new Date(),
    };

    Object.keys(doc).forEach((k) => {
      if (doc[k] === undefined) delete doc[k];
    });

    const ref = await db.collection("subjects").add(doc);
    res.status(201).json({ id: ref.id });
  } catch (err) {
    console.error(err);
    res.status(400).json({ error: err.message || "Bad Request" });
  }
});

/* ────────────────────────────────────────────────────────────── */
/*  PUT /subjects/:id  (EDIT)                                     */
/* ────────────────────────────────────────────────────────────── */
router.put("/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const p = req.body || {};

    const ueLabel = (p.ueLabel || p.name || p.label || "").trim();
    if (!ueLabel) {
      return res
        .status(400)
        .json({ error: "Intitulé de l’UE (Unité d’enseignement) requis." });
    }

    const ref = db.collection("subjects").doc(id);
    const snap = await ref.get();
    if (!snap.exists) return res.status(404).json({ error: "Matière introuvable." });

    const patch = {
      name: ueLabel,
      ueLabel,
      ecTitle: (p.ecTitle || "").trim() || null,

      coefficient:
        p.coefficient !== undefined && p.coefficient !== ""
          ? Number(p.coefficient)
          : 1,

      credits:
        p.credits !== undefined && p.credits !== ""
          ? Number(p.credits)
          : 0,

      filiere: p.filiere || null,
      specialite: p.specialite || null,
      specialiteCode: p.specialiteCode || null,
      option: p.option || null,
      optionCode: p.optionCode || null,

      cycle: p.cycle || null,
      studyYear:
        p.studyYear !== undefined && p.studyYear !== ""
          ? Number(p.studyYear)
          : null,

      isOptional: !!p.isOptional,

      academicYear: p.academicYear || null,
      classId: p.classId || null,
      semester: p.semester || "S1",

      updatedAt: new Date(),
    };

    Object.keys(patch).forEach((k) => {
      if (patch[k] === undefined) delete patch[k];
    });

    await ref.set(patch, { merge: true });

    const after = await ref.get();
    return res.json(normalizeSubject(after));
  } catch (err) {
    console.error(err);
    res.status(400).json({ error: err.message || "Bad Request" });
  }
});

/* ────────────────────────────────────────────────────────────── */
/*  DELETE /subjects/:id                                          */
/* ────────────────────────────────────────────────────────────── */
router.delete("/:id", async (req, res) => {
  try {
    const { id } = req.params;

    const ref = db.collection("subjects").doc(id);
    const snap = await ref.get();
    if (!snap.exists) return res.status(404).json({ error: "Matière introuvable." });

    await ref.delete();
    return res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

/* ────────────────────────────────────────────────────────────── */
/**
 * ✅ GET /subjects
 * Supporte filtres:
 * - classId
 * - filiere
 * - specialiteCode
 * - optionCode
 * - cycle
 * - studyYear
 * - academicYear
 * - semester
 */
/* ────────────────────────────────────────────────────────────── */
router.get("/", async (req, res) => {
  try {
    const {
      classId,
      filiere,
      specialiteCode,
      optionCode,
      cycle,
      studyYear,
      academicYear,
      semester,
    } = req.query;

    const snap = await db
      .collection("subjects")
      .orderBy("createdAt", "desc")
      .limit(5000)
      .get();

    let out = [];
    snap.forEach((docSnap) => out.push(normalizeSubject(docSnap)));

    out = out.filter((s) => s.label && s.label.trim().length > 0);

    const hasAnyFilter =
      !!classId ||
      !!filiere ||
      !!specialiteCode ||
      !!optionCode ||
      !!cycle ||
      (studyYear !== undefined && studyYear !== "") ||
      !!academicYear ||
      !!semester;

    if (hasAnyFilter) {
      out = out.filter((s) => {
        if (classId) {
          const cid = (s.classId || "").toString().trim();
          if (cid !== classId) return false;
        }
        if (filiere) {
          if ((s.filiere || "") !== filiere) return false;
        }
        if (specialiteCode) {
          if ((s.specialiteCode || "") !== specialiteCode) return false;
        }
        if (optionCode) {
          if ((s.optionCode || "") !== optionCode) return false;
        }
        if (cycle) {
          if ((s.cycle || "") !== cycle) return false;
        }
        if (studyYear !== undefined && studyYear !== "") {
          const y = Number(studyYear);
          if (Number.isNaN(y)) return false;
          if (Number(s.studyYear) !== y) return false;
        }
        if (academicYear) {
          if ((s.academicYear || "") !== academicYear) return false;
        }
        if (semester) {
          if ((s.semester || "") !== semester) return false;
        }
        return true;
      });
    }

    out.sort((a, b) => String(a.label).localeCompare(String(b.label)));
    res.json(out);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

/* ────────────────────────────────────────────────────────────── */
/**
 * ✅ GET /subjects/labels
 * /subjects/labels?studyYear=1&cycle=BTS
 */
/* ────────────────────────────────────────────────────────────── */
router.get("/labels", async (req, res) => {
  try {
    const { studyYear, cycle } = req.query;

    const y = Number(studyYear);
    if (!studyYear || Number.isNaN(y)) {
      return res.status(400).json({ error: "studyYear est obligatoire (nombre)." });
    }

    const snap = await db
      .collection("subjects")
      .orderBy("createdAt", "desc")
      .limit(5000)
      .get();

    const set = new Set();

    snap.forEach((docSnap) => {
      const s = normalizeSubject(docSnap);

      if (Number(s.studyYear) !== y) return;
      if (cycle && cleanStr(s.cycle) !== cleanStr(cycle)) return;

      const label = cleanStr(s.label);
      if (!label) return;

      set.add(label);
    });

    const labels = Array.from(set).sort((a, b) => a.localeCompare(b));
    res.json(labels);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

/* ────────────────────────────────────────────────────────────── */
/**
 * ✅ CATALOGUE DES CODES
 * Collection Firestore: subjects_catalog
 *
 * - GET /subjects/catalog?studyYear=1&cycle=BTS
 * - POST /subjects/catalog/bulk   body: { items: [{ label, code, studyYear, cycle }] }
 */
/* ────────────────────────────────────────────────────────────── */

// GET /subjects/catalog
router.get("/catalog", async (req, res) => {
  try {
    const { studyYear, cycle } = req.query;

    const snap = await db
      .collection("subjects_catalog")
      .orderBy("updatedAt", "desc")
      .limit(5000)
      .get();

    let out = [];
    snap.forEach((d) => {
      const x = d.data() || {};
      out.push({
        id: d.id,
        label: cleanStr(x.label),
        code: cleanStr(x.code),
        studyYear: x.studyYear ?? null,
        cycle: x.cycle ?? null,
        updatedAt: x.updatedAt ?? null,
        createdAt: x.createdAt ?? null,
      });
    });

    if (studyYear !== undefined && studyYear !== "") {
      const y = Number(studyYear);
      out = out.filter((r) => Number(r.studyYear) === y);
    }
    if (cycle) {
      out = out.filter((r) => cleanStr(r.cycle) === cleanStr(cycle));
    }

    out.sort((a, b) => String(a.label).localeCompare(String(b.label)));
    res.json(out);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

// POST /subjects/catalog/bulk
router.post("/catalog/bulk", async (req, res) => {
  try {
    const items = Array.isArray(req.body?.items) ? req.body.items : [];

    if (!items.length) {
      return res.status(400).json({ error: "items est requis (array)." });
    }

    const batch = db.batch();
    let count = 0;

    for (const it of items) {
      const label = cleanStr(it.label);
      const code = cleanStr(it.code);
      const y = Number(it.studyYear);
      const cyc = it.cycle ? cleanStr(it.cycle) : null;

      // tu as dit: pas de validation stricte => on ignore juste les lignes vides
      if (!label || !code || Number.isNaN(y)) continue;

      const docId = `${normalizeKey(label)}__${y}__${normalizeKey(cyc || "ANY")}`;
      const ref = db.collection("subjects_catalog").doc(docId);

      batch.set(
        ref,
        {
          label,
          code,
          studyYear: y,
          cycle: cyc,
          updatedAt: new Date(),
          createdAt: new Date(),
        },
        { merge: true }
      );

      count++;
    }

    await batch.commit();
    res.json({ ok: true, saved: count });
  } catch (err) {
    console.error(err);
    res.status(400).json({ error: err.message || "Bad Request" });
  }
});

module.exports = router;
