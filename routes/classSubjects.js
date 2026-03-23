// routes/classSubjects.js
// ✅ Étape 1 — Collection "class_subjects"
//
// Principe :
//   subjects       = catalogue global (original immuable)
//   class_subjects = instance d'une matière pour une classe + une année
//                    hérite de subjects mais peut écraser crédit/code/label
//                    sans toucher l'original ni les autres années
//
// Structure du doc class_subject :
// {
//   classId,          ← ID stable Firestore (ex: "Filières de gestion__CGE____BTS__1")
//   academicYear,     ← "2025-2026"
//   subjectId,        ← référence au subject original (peut être null si créé manuellement)
//   // Champs hérités (copie au moment de l'activation)
//   label,
//   code,
//   semesterMode,
//   moduleCode,
//   moduleLabel,
//   credits,
//   coefficient,
//   // Surcharges locales (modifiables sans toucher l'original)
//   labelOverride,
//   codeOverride,
//   creditsOverride,
//   coefficientOverride,
//   // Statut
//   active,           ← true = activée pour cette classe/année
//   // Timestamps
//   createdAt, updatedAt
// }

const express = require("express");
const router = express.Router();
const { db, FieldValue } = require("../src/firebase");

/* ─────────────────────────────────────────────
   Helpers
───────────────────────────────────────────── */
function cleanStr(x) {
  return (x ?? "").toString().trim();
}
function normalizeAcademicYear(y) {
  const s = cleanStr(y);
  if (!s) return "";
  return s
    .replace(/[–—]/g, "-")
    .replace(/\s*\/\s*/g, "-")
    .replace(/\s*-\s*/g, "-");
}
function normalizeSemester(v) {
  const s = cleanStr(v).toUpperCase();
  if (!s) return "S1";
  // Accepter S1..S10 (semestres absolus sur tout le cycle)
  if (/^S(\d{1,2})$/.test(s)) return s;
  if (s === "S1S2") return "S1S2";
  if (s === "1" || s === "SEM1") return "S1";
  if (s === "2" || s === "SEM2") return "S2";
  return "S1";
}

/**
 * Génère les variantes d'ID format | depuis un classId format __
 * pour retrouver les anciens class_subjects migrés.
 *
 * classId format __ : "Filières industrielles__BAT____BTS__1"
 *   → parts: ["Filières industrielles", "BAT", "", "BTS", "1"]
 * classId format | : "2025-2026|Filières industrielles|BAT||BTS|1"
 *   → avec et sans academicYear
 */
function buildCompositeVariants(classId, academicYear) {
  const variants = new Set();

  // Si déjà format | on renvoie vide (pas de fallback nécessaire)
  if (classId.includes("|")) return [];

  // Décomposer format __ : "filiere__spec__opt__cycle__year"
  const parts = classId.split("__");
  if (parts.length < 5) return [];
  const [filiere, specialiteCode, optionCode, cycle, studyYear] = parts;

  // Format | avec academicYear (nouveau composite)
  variants.add([academicYear, filiere, specialiteCode, optionCode, cycle, studyYear].join("|"));
  // Format | sans academicYear (très ancien format)
  variants.add([filiere, specialiteCode, optionCode, cycle, studyYear].join("|"));
  // Format | avec optionCode vide si pas d'option
  if (!optionCode) {
    variants.add([academicYear, filiere, specialiteCode, "", cycle, studyYear].join("|"));
  }

  return Array.from(variants).filter(Boolean);
}

/**
 * ID stable d'un class_subject :
 * Format : classId__academicYear__subjectCode__semesterMode
 * (unique par classe + année + code matière + semestre)
 */
function buildClassSubjectId({ classId, academicYear, code, semesterMode }) {
  const ay = normalizeAcademicYear(academicYear).replace(/[^a-zA-Z0-9-]/g, "_");
  const c = cleanStr(code).replace(/[^a-zA-Z0-9_-]/g, "");
  const sem = normalizeSemester(semesterMode);
  return `${cleanStr(classId)}__${ay}__${c}__${sem}`;
}

/**
 * Résout la valeur effective (override > héritage)
 */
function resolveField(override, inherited) {
  if (override !== undefined && override !== null && cleanStr(String(override)) !== "") {
    return override;
  }
  return inherited ?? null;
}

/**
 * Normalise un doc class_subject
 */
function normalizeClassSubject(docSnap) {
  const d = docSnap.data() || {};
  return {
    id: docSnap.id,
    classId: cleanStr(d.classId || ""),
    academicYear: cleanStr(d.academicYear || ""),
    subjectId: d.subjectId || null,
    // Valeurs effectives (override ou héritage)
    label: resolveField(d.labelOverride, d.label) || "",
    code: resolveField(d.codeOverride, d.code) || "",
    semesterMode: normalizeSemester(d.semesterMode),
    semesterOverride: d.semesterOverride ? normalizeSemester(d.semesterOverride) : null,
    moduleCode: cleanStr(d.moduleCode || ""),
    moduleLabel: cleanStr(d.moduleLabel || ""),
    credits: resolveField(d.creditsOverride, d.credits),
    coefficient: resolveField(d.coefficientOverride, d.coefficient) ?? 1,
    // Valeurs originales (pour affichage comparatif)
    originalLabel: d.label || null,
    originalCode: d.code || null,
    originalCredits: d.credits ?? null,
    originalCoefficient: d.coefficient ?? null,
    // Surcharges (ce qui a été modifié localement)
    labelOverride: d.labelOverride ?? null,
    codeOverride: d.codeOverride ?? null,
    creditsOverride: d.creditsOverride ?? null,
    coefficientOverride: d.coefficientOverride ?? null,
    // Indique si au moins un champ a été surchargé
    hasOverrides: !!(d.labelOverride || d.codeOverride || d.creditsOverride !== undefined || d.coefficientOverride !== undefined),
    // Statut
    active: !!d.active,
    createdAt: d.createdAt ?? null,
    updatedAt: d.updatedAt ?? null,
  };
}

/* ─────────────────────────────────────────────
   GET /class-subjects?classId=...&academicYear=...&semesterMode=...
   Liste les matières d'une classe pour une année
───────────────────────────────────────────── */
router.get("/", async (req, res) => {
  try {
    const classId = cleanStr(req.query.classId);
    const academicYear = normalizeAcademicYear(req.query.academicYear || "");
    const semesterMode = req.query.semesterMode ? normalizeSemester(req.query.semesterMode) : "";
    const onlyActive = req.query.onlyActive === "1" || req.query.onlyActive === "true";

    if (!classId) return res.status(400).json({ error: "classId est requis." });
    if (!academicYear) return res.status(400).json({ error: "academicYear est requis." });

    // ── Requête avec le classId reçu (format __ nouveau) ──
    const snap1 = await db
      .collection("class_subjects")
      .where("classId", "==", classId)
      .where("academicYear", "==", academicYear)
      .limit(2000)
      .get();

    // ── Fallback : anciens class_subjects avec classId format | (ex: "2025-2026|filiere|spec||cycle|year") ──
    // Le classId format __ est : "filiere__spec__opt__cycle__year"
    // Le classId format | est  : "academicYear|filiere|spec|opt|cycle|year"
    // On cherche aussi avec le compositeId pipe pour compatibilité migration
    const compositeIdVariants = buildCompositeVariants(classId, academicYear);
    let snap2Docs = [];
    for (const altId of compositeIdVariants) {
      const s = await db
        .collection("class_subjects")
        .where("classId", "==", altId)
        .where("academicYear", "==", academicYear)
        .limit(2000)
        .get();
      s.forEach((d) => snap2Docs.push(d));
    }

    // Fusionner en dédupliquant par id de doc
    const seen = new Set();
    let out = [];
    const addDoc = (docSnap) => {
      if (seen.has(docSnap.id)) return;
      seen.add(docSnap.id);
      out.push(normalizeClassSubject(docSnap));
    };
    snap1.forEach(addDoc);
    snap2Docs.forEach(addDoc);

    // Filtres côté Node
    if (semesterMode) {
      out = out.filter((s) => {
        const sm = normalizeSemester(s.semesterMode);
        return sm === semesterMode || sm === "S1S2";
      });
    }
    if (onlyActive) {
      out = out.filter((s) => s.active);
    }

    out.sort((a, b) => {
      const mc = cleanStr(a.moduleCode).localeCompare(cleanStr(b.moduleCode));
      if (mc !== 0) return mc;
      return cleanStr(a.code).localeCompare(cleanStr(b.code));
    });

    return res.json(out);
  } catch (err) {
    console.error("GET /class-subjects error:", err);
    return res.status(500).json({ error: err.message || "Erreur serveur" });
  }
});

/* ─────────────────────────────────────────────
   POST /class-subjects/activate
   Active une matière du catalogue global pour
   une classe + année spécifique.
   Si déjà existante, la réactive.
   body: { classId, academicYear, subjectId (optionnel), 
           label, code, semesterMode, moduleCode, moduleLabel,
           credits, coefficient }
───────────────────────────────────────────── */
router.post("/activate", async (req, res) => {
  try {
    const b = req.body || {};
    const classId = cleanStr(b.classId);
    const academicYear = normalizeAcademicYear(b.academicYear || "");
    const code = cleanStr(b.code || b.subjectCode || "");
    const semesterMode = normalizeSemester(b.semesterMode || b.semester || "S1");

    if (!classId) return res.status(400).json({ error: "classId est requis." });
    if (!academicYear) return res.status(400).json({ error: "academicYear est requis." });
    if (!code) return res.status(400).json({ error: "code (subjectCode) est requis." });
    if (!cleanStr(b.label)) return res.status(400).json({ error: "label est requis." });

    const docId = buildClassSubjectId({ classId, academicYear, code, semesterMode });
    const ref = db.collection("class_subjects").doc(docId);
    const existing = await ref.get();

    const doc = {
      classId,
      academicYear,
      subjectId: cleanStr(b.subjectId || "") || null,
      // Valeurs héritées de l'original (snapshot au moment de l'activation)
      label: cleanStr(b.label),
      code,
      semesterMode,
      moduleCode: cleanStr(b.moduleCode || ""),
      moduleLabel: cleanStr(b.moduleLabel || ""),
      credits: b.credits !== undefined && b.credits !== null && b.credits !== "" ? Number(b.credits) : null,
      coefficient: b.coefficient !== undefined ? Number(b.coefficient) : 1,
      // Surcharges : null par défaut (aucune modification)
      labelOverride: null,
      codeOverride: null,
      creditsOverride: null,
      coefficientOverride: null,
      // Statut
      active: true,
      updatedAt: FieldValue.serverTimestamp(),
    };

    if (!existing.exists) {
      doc.createdAt = FieldValue.serverTimestamp();
      await ref.set(doc);
    } else {
      // Réactivation : on ne touche pas aux surcharges déjà définies
      await ref.set({ active: true, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    }

    const after = await ref.get();
    return res.status(existing.exists ? 200 : 201).json(normalizeClassSubject(after));
  } catch (err) {
    console.error("POST /class-subjects/activate error:", err);
    return res.status(500).json({ error: err.message || "Erreur serveur" });
  }
});

/* ─────────────────────────────────────────────
   PATCH /class-subjects/:id/override
   Modifie les champs d'une matière pour CETTE
   classe+année UNIQUEMENT (sans toucher l'original)
   body: { labelOverride?, codeOverride?, creditsOverride?, coefficientOverride? }
───────────────────────────────────────────── */
router.patch("/:id/override", async (req, res) => {
  try {
    const { id } = req.params;
    const b = req.body || {};
    const ref = db.collection("class_subjects").doc(id);
    const snap = await ref.get();
    if (!snap.exists) return res.status(404).json({ error: "Matière de classe introuvable." });

    const patch = { updatedAt: FieldValue.serverTimestamp() };

    // Chaque champ est optionnel : null = supprimer la surcharge (revenir à l'original)
    if ("labelOverride" in b) {
      patch.labelOverride = b.labelOverride ? cleanStr(b.labelOverride) : null;
    }
    if ("codeOverride" in b) {
      patch.codeOverride = b.codeOverride ? cleanStr(b.codeOverride) : null;
    }
    if ("creditsOverride" in b) {
      patch.creditsOverride = (b.creditsOverride !== null && b.creditsOverride !== undefined && b.creditsOverride !== "")
        ? Number(b.creditsOverride)
        : null;
    }
    if ("coefficientOverride" in b) {
      patch.coefficientOverride = (b.coefficientOverride !== null && b.coefficientOverride !== undefined && b.coefficientOverride !== "")
        ? Number(b.coefficientOverride)
        : null;
    }
    if ("moduleCode" in b) patch.moduleCode = cleanStr(b.moduleCode || "");
    if ("moduleLabel" in b) patch.moduleLabel = cleanStr(b.moduleLabel || "");
    // semesterMode = le semestre d'origine (base)
    if ("semesterMode" in b) patch.semesterMode = normalizeSemester(b.semesterMode);
    // semesterOverride = report vers un autre semestre du cycle (S1→S3, etc.)
    if ("semesterOverride" in b) {
      patch.semesterOverride = b.semesterOverride ? normalizeSemester(b.semesterOverride) : null;
    }
    // hasOverrides = true si au moins un champ est surchargé
    const anyOverride = [
      patch.labelOverride, patch.codeOverride, patch.creditsOverride,
      patch.semesterOverride
    ].some(v => v !== undefined && v !== null);
    if (anyOverride !== undefined) patch.hasOverrides = anyOverride;

    await ref.set(patch, { merge: true });
    const after = await ref.get();
    return res.json(normalizeClassSubject(after));
  } catch (err) {
    console.error("PATCH /class-subjects/:id/override error:", err);
    return res.status(500).json({ error: err.message || "Erreur serveur" });
  }
});

/* ─────────────────────────────────────────────
   PATCH /class-subjects/:id/toggle
   Active ou désactive une matière pour cette classe+année
   body: { active: true|false }
───────────────────────────────────────────── */
router.patch("/:id/toggle", async (req, res) => {
  try {
    const { id } = req.params;
    const active = !!req.body?.active;
    const ref = db.collection("class_subjects").doc(id);
    const snap = await ref.get();
    if (!snap.exists) return res.status(404).json({ error: "Matière de classe introuvable." });

    await ref.set({ active, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    const after = await ref.get();
    return res.json(normalizeClassSubject(after));
  } catch (err) {
    console.error("PATCH /class-subjects/:id/toggle error:", err);
    return res.status(500).json({ error: err.message || "Erreur serveur" });
  }
});

/* ─────────────────────────────────────────────
   DELETE /class-subjects/:id
   Supprime une instance (désactive définitivement
   pour cette classe+année). L'original est intact.
───────────────────────────────────────────── */
router.delete("/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const ref = db.collection("class_subjects").doc(id);
    const snap = await ref.get();
    if (!snap.exists) return res.status(404).json({ error: "Matière de classe introuvable." });
    await ref.delete();
    return res.json({ ok: true, deleted: id });
  } catch (err) {
    console.error("DELETE /class-subjects/:id error:", err);
    return res.status(500).json({ error: err.message || "Erreur serveur" });
  }
});

/* ─────────────────────────────────────────────
   POST /class-subjects/bulk-activate
   Active plusieurs matières d'un coup pour une classe+année
   (utile lors de l'initialisation d'une année scolaire)
   body: { classId, academicYear, subjects: [{label, code, semesterMode, ...}] }
───────────────────────────────────────────── */
router.post("/bulk-activate", async (req, res) => {
  try {
    const b = req.body || {};
    const classId = cleanStr(b.classId);
    const academicYear = normalizeAcademicYear(b.academicYear || "");
    const subjects = Array.isArray(b.subjects) ? b.subjects : [];

    if (!classId) return res.status(400).json({ error: "classId est requis." });
    if (!academicYear) return res.status(400).json({ error: "academicYear est requis." });
    if (!subjects.length) return res.status(400).json({ error: "subjects[] est requis." });

    let created = 0;
    let updated = 0;

    const CHUNK = 450;
    for (let i = 0; i < subjects.length; i += CHUNK) {
      const chunk = subjects.slice(i, i + CHUNK);
      const batch = db.batch();
      for (const s of chunk) {
        const code = cleanStr(s.code || s.subjectCode || "");
        const label = cleanStr(s.label || "");
        if (!code || !label) continue;
        const semesterMode = normalizeSemester(s.semesterMode || s.semester || "S1");
        const docId = buildClassSubjectId({ classId, academicYear, code, semesterMode });
        const ref = db.collection("class_subjects").doc(docId);
        const existing = await ref.get();
        if (existing.exists) {
          batch.set(ref, { active: true, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
          updated++;
        } else {
          batch.set(ref, {
            classId,
            academicYear,
            subjectId: cleanStr(s.subjectId || "") || null,
            label,
            code,
            semesterMode,
            moduleCode: cleanStr(s.moduleCode || ""),
            moduleLabel: cleanStr(s.moduleLabel || ""),
            credits: s.credits !== undefined && s.credits !== null ? Number(s.credits) : null,
            coefficient: s.coefficient !== undefined ? Number(s.coefficient) : 1,
            labelOverride: null,
            codeOverride: null,
            creditsOverride: null,
            coefficientOverride: null,
            active: true,
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          });
          created++;
        }
      }
      await batch.commit();
    }

    return res.json({ ok: true, created, updated, total: subjects.length });
  } catch (err) {
    console.error("POST /class-subjects/bulk-activate error:", err);
    return res.status(500).json({ error: err.message || "Erreur serveur" });
  }
});

module.exports = router;