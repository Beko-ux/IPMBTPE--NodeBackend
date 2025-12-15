// routes/subjects.js
const express = require("express");
const router = express.Router();
const { db } = require("../src/firebase");

function normalizeSubject(docSnap) {
  const d = docSnap.data() || {};
  const label = (d.ueLabel || d.label || d.name || "").toString().trim();

  return {
    id: docSnap.id,

    // ✅ champ standard pour le front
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

    // on garde ces champs, mais on ne filtre plus dessus pour l’instant
    academicYear: d.academicYear ?? null,
    classId: d.classId ?? null,

    semester: d.semester ?? "S1",
    createdAt: d.createdAt ?? null,
  };
}

// POST /subjects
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

      // global (on laisse, mais pas obligatoire)
      academicYear: p.academicYear || null,
      classId: p.classId || null,
      semester: p.semester || "S1",

      createdAt: new Date(),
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

// ✅ GET /subjects?classId=xxx (year ignoré volontairement)
router.get("/", async (req, res) => {
  try {
    const { classId } = req.query;

    // On charge large puis filtre léger
    const snap = await db
      .collection("subjects")
      .orderBy("createdAt", "desc")
      .limit(5000)
      .get();

    let out = [];
    snap.forEach((docSnap) => out.push(normalizeSubject(docSnap)));

    // si classId fourni: on garde ceux liés à cette classe OU globaux (null/empty)
    if (classId) {
      out = out.filter((s) => {
        const cid = (s.classId || "").toString().trim();
        return cid === "" || cid === classId;
      });
    }

    // garder seulement ceux qui ont un label affichable
    out = out.filter((s) => s.label && s.label.trim().length > 0);

    // tri alpha
    out.sort((a, b) => String(a.label).localeCompare(String(b.label)));

    res.json(out);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

module.exports = router;
