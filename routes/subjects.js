// routes/subjects.js
// ✅ Patch complet Firestore : normalize + POST + PUT (compat legacy incluse)
// ✅ + Ajout : classKey (composite) pour requêtes rapides par classe
// ✅ + FIX : alias "code" dans normalizeSubject + baseLabel/labelS1/labelS2 préservés

const express = require("express");
const router = express.Router();
const { db } = require("../src/firebase");

/* ────────────────────────────────────────────────────────────── */
/* Helpers                                                       */
/* ────────────────────────────────────────────────────────────── */
function cleanStr(x) {
  return (x ?? "").toString().trim();
}

function normalizeKey(str) {
  return cleanStr(str)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function toNumberOrDefault(v, def) {
  if (v === undefined || v === null || v === "") return def;
  const n = Number(v);
  return Number.isFinite(n) ? n : def;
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
  if (s === "1" || s === "SEM1" || s === "SEMESTRE1" || s === "SEMESTRE 1") return "S1";
  if (s === "2" || s === "SEM2" || s === "SEMESTRE2" || s === "SEMESTRE 2") return "S2";
  if (s === "S1" || s === "S2" || s === "S1S2") return s;
  return s;
}

function normalizeLoose(v) {
  const s = cleanStr(v);
  if (!s) return "";
  return s.replace(/\s+/g, " ");
}

function normalizeCode(v) {
  const s = cleanStr(v);
  if (!s) return "";
  return s.replace(/\s+/g, " ").toUpperCase();
}

function isTruthyFlag(x) {
  const s = cleanStr(x).toLowerCase();
  return s === "1" || s === "true" || s === "yes" || s === "y";
}

function pickFirst(obj, keys) {
  for (const k of keys) {
    const v = obj?.[k];
    if (v !== undefined && v !== null && cleanStr(v) !== "") return v;
  }
  return "";
}

/**
 * classKey canonique (même format que classes.js)
 * academicYear|filiere|specialiteCode|optionCode|cycle|studyYear
 */
function buildClassKey({ academicYear, filiere, specialiteCode, optionCode, cycle, studyYear }) {
  return [
    cleanStr(academicYear),
    cleanStr(filiere),
    cleanStr(specialiteCode),
    cleanStr(optionCode),
    cleanStr(cycle),
    studyYear != null ? String(studyYear).trim() : "",
  ].join("|");
}

/* ────────────────────────────────────────────────────────────── */
function normalizeSubject(docSnap) {
  const d = docSnap.data() || {};

  const label = cleanStr(d.label || d.ueLabel || d.name || d.ecTitle || "");
  const academicYear = cleanStr(d.academicYear) ? normalizeAcademicYear(d.academicYear) : null;

  const semesterMode = normalizeSemester(d.semesterMode || d.semester || "S1");

  // ✅ FIX : on lit "code" en priorité (champ unifié), puis les variantes legacy
  // On ne fallback plus sur docSnap.id pour éviter de polluer le champ code
  const subjectCode =
    normalizeCode(pickFirst(d, ["code", "subjectCode", "ecueCode", "subject_code", "ecue_code"])) || "";

  const filiere = d.filiere ?? null;
  const specialiteCode = d.specialiteCode ?? null;
  const optionCode = d.optionCode ?? null;
  const cycle = d.cycle ?? null;
  const studyYear =
    d.studyYear === undefined || d.studyYear === null || d.studyYear === "" ? null : d.studyYear;

  const classKey = d.classKey ?? null;

  return {
    id: docSnap.id,

    // canonique
    label,
    subjectCode,
    // ✅ FIX : "code" = alias de "subjectCode" — le frontend lit toujours s.code
    code: subjectCode || null,
    academicYear,
    semesterMode,
    filiere,
    specialiteCode,
    optionCode,
    cycle,
    studyYear,
    classKey,

    moduleCode: d.moduleCode ?? null,
    moduleLabel: d.moduleLabel ?? null,

    // compat / legacy
    ueLabel: d.ueLabel ?? null,
    name: d.name ?? null,
    ecTitle: d.ecTitle ?? null,

    // ✅ FIX : parts ECUE préservées pour que le frontend puisse reconstruire le label
    baseLabel: d.baseLabel ?? null,
    labelS1: d.labelS1 ?? null,
    labelS2: d.labelS2 ?? null,

    coefficient: d.coefficient ?? 1,
    // ✅ FIX : credits null si absent (pas 0 par défaut)
    credits: d.credits != null ? d.credits : null,
    specialite: d.specialite ?? null,
    option: d.option ?? null,
    isOptional: !!d.isOptional,
    classId: d.classId ?? null,

    // soft delete
    isArchived: !!d.isArchived,
    archivedAt: d.archivedAt ?? null,

    createdAt: d.createdAt ?? null,
    updatedAt: d.updatedAt ?? null,
  };
}

/* ────────────────────────────────────────────────────────────── */
function buildSubjectDocFromPayload(p, { mode = "create" } = {}) {
  const payload = p || {};

  const label = cleanStr(payload.label || payload.ueLabel || payload.name || payload.ecTitle);

  // ✅ FIX : "code" en priorité (champ envoyé par le frontend), puis variantes legacy
  const subjectCodeRaw = pickFirst(payload, ["code", "subjectCode", "ecueCode"]);
  const subjectCode = normalizeCode(subjectCodeRaw);

  const academicYear = cleanStr(payload.academicYear)
    ? normalizeAcademicYear(payload.academicYear)
    : null;

  const semesterMode = normalizeSemester(payload.semesterMode || payload.semester || "S1");

  const filiere = payload.filiere !== undefined ? normalizeLoose(payload.filiere) || null : undefined;
  const specialiteCode =
    payload.specialiteCode !== undefined ? normalizeLoose(payload.specialiteCode) || null : undefined;
  const optionCode =
    payload.optionCode !== undefined ? normalizeLoose(payload.optionCode) || null : undefined;
  const cycle = payload.cycle !== undefined ? normalizeLoose(payload.cycle) || null : undefined;

  const studyYear =
    payload.studyYear !== undefined
      ? cleanStr(payload.studyYear) === ""
        ? null
        : payload.studyYear
      : undefined;

  const moduleCode =
    payload.moduleCode !== undefined ? normalizeCode(payload.moduleCode) || null : undefined;
  const moduleLabel =
    payload.moduleLabel !== undefined ? cleanStr(payload.moduleLabel) || null : undefined;

  const ueLabel = cleanStr(payload.ueLabel || payload.name || payload.label);
  const ecTitle = payload.ecTitle !== undefined ? cleanStr(payload.ecTitle) || null : undefined;

  // ✅ FIX : parts ECUE préservées
  const baseLabel =
    payload.baseLabel !== undefined ? cleanStr(payload.baseLabel) || null : undefined;
  const labelS1 =
    payload.labelS1 !== undefined ? cleanStr(payload.labelS1) || null : undefined;
  const labelS2 =
    payload.labelS2 !== undefined ? cleanStr(payload.labelS2) || null : undefined;

  const coefficient =
    payload.coefficient !== undefined ? toNumberOrDefault(payload.coefficient, 1) : undefined;

  // ✅ FIX : credits → null si vide/absent, pas 0
  const credits =
    payload.credits !== undefined
      ? payload.credits === null || cleanStr(String(payload.credits)) === ""
        ? null
        : toNumberOrDefault(payload.credits, null)
      : undefined;

  const specialite = payload.specialite !== undefined ? payload.specialite || null : undefined;
  const option = payload.option !== undefined ? payload.option || null : undefined;

  const isOptional = payload.isOptional !== undefined ? !!payload.isOptional : undefined;

  const classId = payload.classId !== undefined ? cleanStr(payload.classId) || null : undefined;

  const isArchived = payload.isArchived !== undefined ? !!payload.isArchived : undefined;
  const archivedAt =
    payload.isArchived !== undefined ? (!!payload.isArchived ? new Date() : null) : undefined;

  // classKey : priorité si payload.classKey existe, sinon on le reconstruit
  const classKey =
    payload.classKey !== undefined && cleanStr(payload.classKey)
      ? cleanStr(payload.classKey)
      : buildClassKey({
          academicYear: academicYear || "",
          filiere: payload.filiere,
          specialiteCode: payload.specialiteCode,
          optionCode: payload.optionCode,
          cycle: payload.cycle,
          studyYear: payload.studyYear,
        }) || null;

  const doc = {
    // canonique
    label: label || undefined,
    // ✅ FIX : stocke sous "code" ET "subjectCode" pour compat totale
    code: subjectCode || null,
    subjectCode: subjectCode || undefined,
    academicYear,
    semesterMode,

    // classe
    filiere,
    specialiteCode,
    optionCode,
    cycle,
    studyYear,
    classKey: classKey || null,

    // modules
    moduleCode,
    moduleLabel,

    // ✅ FIX : parts ECUE
    baseLabel,
    labelS1,
    labelS2,

    // legacy conservé
    name: ueLabel || (label || undefined),
    ueLabel: ueLabel || (label || undefined),
    ecTitle,
    coefficient,
    credits,
    specialite,
    option,
    isOptional,
    classId,

    isArchived,
    archivedAt,
  };

  if (mode === "create") {
    doc.isArchived = false;
    doc.archivedAt = null;
    doc.createdAt = new Date();
    doc.updatedAt = new Date();
  } else {
    doc.updatedAt = new Date();
  }

  Object.keys(doc).forEach((k) => {
    if (doc[k] === undefined) delete doc[k];
  });

  return doc;
}

/* ────────────────────────────────────────────────────────────── */
/* POST /subjects                                                 */
/* ────────────────────────────────────────────────────────────── */
router.post("/", async (req, res) => {
  try {
    const p = req.body || {};

    const label = cleanStr(p.label || p.ueLabel || p.name || p.ecTitle);
    if (!label) {
      return res.status(400).json({ error: "Intitulé requis (label ou ueLabel ou name)." });
    }

    const doc = buildSubjectDocFromPayload(p, { mode: "create" });
    const ref = await db.collection("subjects").add(doc);
    return res.status(201).json({ id: ref.id });
  } catch (err) {
    console.error(err);
    res.status(400).json({ error: err.message || "Bad Request" });
  }
});

/* ────────────────────────────────────────────────────────────── */
/* PUT /subjects/:id                                              */
/* ────────────────────────────────────────────────────────────── */
router.put("/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const p = req.body || {};

    const ref = db.collection("subjects").doc(id);
    const snap = await ref.get();
    if (!snap.exists) return res.status(404).json({ error: "Matière introuvable." });

    const providedLabelField =
      p.label !== undefined ||
      p.ueLabel !== undefined ||
      p.name !== undefined ||
      p.ecTitle !== undefined;

    if (providedLabelField) {
      const label = cleanStr(p.label || p.ueLabel || p.name || p.ecTitle);
      if (!label) return res.status(400).json({ error: "Intitulé requis (label/ueLabel/name)." });
    }

    const patch = buildSubjectDocFromPayload(p, { mode: "update" });
    await ref.set(patch, { merge: true });

    const after = await ref.get();
    return res.json(normalizeSubject(after));
  } catch (err) {
    console.error(err);
    res.status(400).json({ error: err.message || "Bad Request" });
  }
});

/* ────────────────────────────────────────────────────────────── */
/* DELETE /subjects/:id (soft delete)                              */
/* ────────────────────────────────────────────────────────────── */
router.delete("/:id", async (req, res) => {
  try {
    const { id } = req.params;

    const ref = db.collection("subjects").doc(id);
    const snap = await ref.get();
    if (!snap.exists) return res.status(404).json({ error: "Matière introuvable." });

    await ref.set(
      { isArchived: true, archivedAt: new Date(), updatedAt: new Date() },
      { merge: true }
    );
    return res.json({ ok: true, softDeleted: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

/* ────────────────────────────────────────────────────────────── */
/* POST /subjects/:id/restore                                      */
/* ────────────────────────────────────────────────────────────── */
router.post("/:id/restore", async (req, res) => {
  try {
    const { id } = req.params;

    const ref = db.collection("subjects").doc(id);
    const snap = await ref.get();
    if (!snap.exists) return res.status(404).json({ error: "Matière introuvable." });

    await ref.set(
      { isArchived: false, archivedAt: null, updatedAt: new Date() },
      { merge: true }
    );

    const after = await ref.get();
    return res.json(normalizeSubject(after));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

/* ────────────────────────────────────────────────────────────── */
/* GET /subjects (scan filtré, compat)                             */
/* ────────────────────────────────────────────────────────────── */
router.get("/", async (req, res) => {
  try {
    const {
      classId,
      classKey,
      filiere,
      specialiteCode,
      optionCode,
      cycle,
      studyYear,
      academicYear,
      semesterMode,
      moduleCode,
      includeArchived,
    } = req.query;

    const snap = await db.collection("subjects").orderBy("createdAt", "desc").limit(5000).get();

    let out = [];
    snap.forEach((docSnap) => out.push(normalizeSubject(docSnap)));

    const wantArchived = isTruthyFlag(includeArchived);
    if (!wantArchived) out = out.filter((s) => !s.isArchived);

    out = out.filter((s) => cleanStr(s.label).length > 0);

    const qAcademicYear = cleanStr(academicYear) ? normalizeAcademicYear(academicYear) : "";
    const qSemesterMode = cleanStr(semesterMode) ? normalizeSemester(semesterMode) : "";
    const qFiliere = filiere !== undefined ? normalizeLoose(filiere) : "";
    const qSpecialiteCode = specialiteCode !== undefined ? normalizeLoose(specialiteCode) : "";
    const qOptionCode = optionCode !== undefined ? normalizeLoose(optionCode) : "";
    const qCycle = cycle !== undefined ? normalizeLoose(cycle) : "";
    const qModuleCode = moduleCode !== undefined ? normalizeCode(moduleCode) : "";
    const qClassKey = classKey !== undefined ? cleanStr(classKey) : "";

    const hasAnyFilter =
      !!classId ||
      !!qClassKey ||
      !!qFiliere ||
      !!qSpecialiteCode ||
      !!qOptionCode ||
      !!qCycle ||
      (studyYear !== undefined && studyYear !== "") ||
      !!qAcademicYear ||
      !!qSemesterMode ||
      !!qModuleCode;

    if (hasAnyFilter) {
      out = out.filter((s) => {
        if (classId) {
          if (cleanStr(s.classId) !== cleanStr(classId)) return false;
        }
        if (qClassKey) {
          if (cleanStr(s.classKey) !== qClassKey) return false;
        }
        if (qFiliere) {
          if (normalizeLoose(s.filiere) !== qFiliere) return false;
        }
        if (qSpecialiteCode) {
          if (normalizeLoose(s.specialiteCode) !== qSpecialiteCode) return false;
        }
        if (qOptionCode) {
          if (normalizeLoose(s.optionCode) !== qOptionCode) return false;
        }
        if (qCycle) {
          if (normalizeLoose(s.cycle) !== qCycle) return false;
        }
        if (studyYear !== undefined && studyYear !== "") {
          const want = cleanStr(studyYear);
          const got = cleanStr(s.studyYear);
          const wn = Number(want);
          const gn = Number(got);
          const bothNum = !Number.isNaN(wn) && !Number.isNaN(gn);
          if (bothNum) {
            if (wn !== gn) return false;
          } else {
            if (got !== want) return false;
          }
        }
        if (qAcademicYear) {
          const got = normalizeAcademicYear(s.academicYear);
          if (got !== qAcademicYear) return false;
        }
        if (qSemesterMode) {
          const got = normalizeSemester(s.semesterMode);
          if (got !== qSemesterMode) return false;
        }
        if (qModuleCode) {
          if (normalizeCode(s.moduleCode) !== qModuleCode) return false;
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
/* GET /subjects/labels                                            */
/* ────────────────────────────────────────────────────────────── */
router.get("/labels", async (req, res) => {
  try {
    const { studyYear, cycle, moduleCode, includeArchived } = req.query;

    const yRaw = cleanStr(studyYear);
    const yNum = Number(yRaw);
    if (!yRaw || Number.isNaN(yNum)) {
      return res.status(400).json({ error: "studyYear est obligatoire (nombre)." });
    }

    const snap = await db.collection("subjects").orderBy("createdAt", "desc").limit(5000).get();

    const wantArchived = isTruthyFlag(includeArchived);
    const qCycle = cycle ? normalizeLoose(cycle) : "";
    const qModuleCode = moduleCode ? normalizeCode(moduleCode) : "";

    const set = new Set();
    snap.forEach((docSnap) => {
      const s = normalizeSubject(docSnap);
      if (!wantArchived && s.isArchived) return;

      const got = Number(cleanStr(s.studyYear));
      if (Number.isNaN(got) || got !== yNum) return;

      if (qCycle && normalizeLoose(s.cycle) !== qCycle) return;
      if (qModuleCode && normalizeCode(s.moduleCode) !== qModuleCode) return;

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
/* CATALOGUE                                                       */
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
    if (!items.length) return res.status(400).json({ error: "items est requis (array)." });

    const batch = db.batch();
    let count = 0;

    for (const it of items) {
      const label = cleanStr(it.label);
      const code = cleanStr(it.code);
      const y = Number(it.studyYear);
      const cyc = it.cycle ? cleanStr(it.cycle) : null;

      if (!label || !code || Number.isNaN(y)) continue;

      const docId = `${normalizeKey(label)}__${y}__${normalizeKey(cyc || "ANY")}`;
      const ref = db.collection("subjects_catalog").doc(docId);

      batch.set(
        ref,
        { label, code, studyYear: y, cycle: cyc, updatedAt: new Date(), createdAt: new Date() },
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