// routes/procesVerbal.js
const express = require("express");
const router = express.Router();
const { db } = require("../src/firebase");

// sous-routes (si tu veux les garder montées)
const subjectsRouter = require("./subjects");
const notesRouter = require("./notes");
const modulesRouter = require("./modules");
const classesRouter = require("./classes");

/* ────────────────────────────────────────────────────────────── */
/* Utils                                                         */
/* ────────────────────────────────────────────────────────────── */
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

function normalizeKey(str) {
  return cleanStr(str)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

/**
 * ✅ IMPORTANT: normalisation robuste des codes ECUE
 * But: faire matcher subjects.code avec notes.subjectCode même si c’est "sale"
 * Ex: " ang 11 " -> "ANG11"
 * Ex: "eco_11" -> "ECO11"
 * Ex: "cge-31" -> "CGE31"
 */
function normalizeSubjectCode(code) {
  const s = cleanStr(code);
  if (!s) return "";
  return s
    .toUpperCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[\s\-_]+/g, "");
}

function parseCompositeClassId(classId) {
  const raw = cleanStr(classId);
  if (!raw) return null;

  // attendu: academicYear|filiere|specialiteCode|optionCode|cycle|studyYear
  const parts = raw.split("|");
  if (parts.length < 6) return null;

  const [academicYear, filiere, specialiteCode, optionCode, cycle, studyYear] = parts;
  return {
    academicYear: normalizeAcademicYear(academicYear),
    filiere: cleanStr(filiere),
    specialiteCode: cleanStr(specialiteCode),
    optionCode: cleanStr(optionCode),
    cycle: cleanStr(cycle),
    studyYear: cleanStr(studyYear),
  };
}

function toNumberOrNull(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(String(v).replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

function computeNF(cc, sn) {
  const a = toNumberOrNull(cc);
  const b = toNumberOrNull(sn);
  if (a === null && b === null) return null;
  const ccV = a === null ? 0 : a;
  const snV = b === null ? 0 : b;
  return 0.3 * ccV + 0.7 * snV;
}

/* ────────────────────────────────────────────────────────────── */
/* Catalog resolver (label -> code)                               */
/* ────────────────────────────────────────────────────────────── */
async function loadSubjectsCatalogResolver({ studyYear, cycle }) {
  const snap = await db
    .collection("subjects_catalog")
    .orderBy("updatedAt", "desc")
    .limit(8000)
    .get();

  const map = new Map();

  snap.forEach((d) => {
    const x = d.data() || {};
    const label = cleanStr(x.label);
    const code = cleanStr(x.code);
    const y = Number(x.studyYear);
    const cyc = x.cycle ? cleanStr(x.cycle) : null;

    if (!label || !code || Number.isNaN(y)) return;
    const key = `${normalizeKey(label)}__${y}__${normalizeKey(cyc || "ANY")}`;
    map.set(key, code);
  });

  return (label) => {
    const labK = normalizeKey(label);
    const y = Number(studyYear);
    if (!labK || Number.isNaN(y) || y <= 0) return "";

    if (cycle) {
      const kExact = `${labK}__${y}__${normalizeKey(cycle)}`;
      if (map.get(kExact)) return map.get(kExact);
    }
    const kAny = `${labK}__${y}__${normalizeKey("ANY")}`;
    return map.get(kAny) || "";
  };
}

/* ────────────────────────────────────────────────────────────── */
/* Subject matches class composite                                */
/* ────────────────────────────────────────────────────────────── */
function subjectMatchesClass(subject, ck) {
  const s = subject || {};

  // filiere/specialiteCode: si le champ existe dans subject, il doit matcher
  if (cleanStr(s.filiere) && cleanStr(s.filiere) !== ck.filiere) return false;
  if (cleanStr(s.specialiteCode) && cleanStr(s.specialiteCode) !== ck.specialiteCode) return false;

  // optionCode: filtrer seulement si subject.optionCode existe réellement
  if (cleanStr(ck.optionCode) && cleanStr(s.optionCode) && cleanStr(s.optionCode) !== ck.optionCode) return false;

  if (cleanStr(s.cycle) && cleanStr(s.cycle) !== ck.cycle) return false;
  if (s.studyYear != null && String(s.studyYear).trim() !== String(ck.studyYear).trim()) return false;

  return true;
}

/* ────────────────────────────────────────────────────────────── */
/* GET /proces-verbal/matrix                                      */
/* ────────────────────────────────────────────────────────────── */
router.get("/matrix", async (req, res) => {
  try {
    const academicYear = normalizeAcademicYear(req.query.academicYear);
    const classId = cleanStr(req.query.classId);
    const semester = cleanStr(req.query.semester || "S1");
    const session = cleanStr(req.query.session || "Principale");

    if (!academicYear) return res.status(400).json({ error: "academicYear requis." });
    if (!classId) return res.status(400).json({ error: "classId requis." });
    if (!["S1", "S2"].includes(semester)) return res.status(400).json({ error: "semester invalide (S1/S2)." });
    if (!["Principale", "Rattrapage"].includes(session)) {
      return res.status(400).json({ error: "session invalide (Principale/Rattrapage)." });
    }

    const ck = parseCompositeClassId(classId);
    if (!ck) {
      return res.status(400).json({
        error: "classId composite invalide. Attendu: academicYear|filiere|specialiteCode|optionCode|cycle|studyYear",
      });
    }
    ck.academicYear = academicYear;

    // ✅ classKey (doit matcher modules-admin assign: `${filiere}::${specialiteCode}::${studyYear}::${cycle}`)
    const classKeyForModules = `${ck.filiere}::${ck.specialiteCode}::${ck.studyYear}::${ck.cycle || ""}`;

    /* ------------------ 1) Students ------------------ */
    const snapStudents = await db
      .collection("students")
      .where("academicYear", "==", academicYear)
      .limit(8000)
      .get();

    const students = [];
    snapStudents.forEach((doc) => {
      const s = doc.data() || {};

      if (cleanStr(s.filiere) !== ck.filiere) return;
      if (cleanStr(s.specialiteCode) !== ck.specialiteCode) return;
      if (cleanStr(s.optionCode) !== ck.optionCode) return;
      if (cleanStr(s.cycle) !== ck.cycle) return;
      if (String(s.studyYear ?? "").trim() !== String(ck.studyYear ?? "").trim()) return;

      const ln = cleanStr(s.lastName).toUpperCase();
      const fn = cleanStr(s.firstName);
      const fullName = `${ln} ${fn}`.trim() || cleanStr(s.fullName);

      students.push({
        id: doc.id,
        matricule: cleanStr(s.matricule),
        lastName: cleanStr(s.lastName),
        firstName: cleanStr(s.firstName),
        fullName,
      });
    });

    students.sort((a, b) => (a.fullName || "").localeCompare(b.fullName || ""));

    /* ------------------ 2) Modules (UE) ------------------ */
    const snapModules = await db
      .collection("modules")
      .where("classKey", "==", classKeyForModules)
      .limit(2000)
      .get();

    const modules = [];
    snapModules.forEach((docSnap) => {
      const d = docSnap.data() || {};
      const code = cleanStr(d.code);
      if (!code) return;

      modules.push({
        code,
        label: cleanStr(d.label) || code,
        credits: Number(d.credits ?? d.credit ?? d.ects ?? 0) || 0,
      });
    });

    modules.sort((a, b) => a.code.localeCompare(b.code));
    const moduleLabelByCode = new Map(modules.map((m) => [m.code, m.label]));

    /* ------------------ 3) Subjects (ECUE) ------------------ */
    const snapSubjects = await db.collection("subjects").orderBy("createdAt", "desc").limit(8000).get();

    const resolver = await loadSubjectsCatalogResolver({
      studyYear: Number(ck.studyYear),
      cycle: ck.cycle,
    });

    let subjects = [];

    // ✅ mapping code normalisé -> code “canonical” affiché dans le PV
    const normToCanonicalCode = new Map();

    snapSubjects.forEach((docSnap) => {
      const d = docSnap.data() || {};
      if (d.isArchived) return;

      if (!subjectMatchesClass(d, ck)) return;

      const sem = cleanStr(d.semesterMode || d.semester || "");
      if (sem && sem !== "S1S2" && sem !== semester) return;

      const label = cleanStr(d.label || d.ueLabel || d.name || d.ecTitle || "");
      if (!label) return;

      let code = cleanStr(
        d.subjectCode ||
        d.ecueCode ||
        d.ecue_code ||
        d.codeECUE ||
        d.subject_code ||
        d.abbrev ||
        d.code ||
        ""
      );
      if (!code) code = resolver(label) || "";
      code = cleanStr(code);
      if (!code) return;

      const codeNorm = normalizeSubjectCode(code);
      if (!codeNorm) return;

      if (!normToCanonicalCode.has(codeNorm)) {
        normToCanonicalCode.set(codeNorm, cleanStr(code));
      }

      const moduleCode = cleanStr(d.moduleCode || "");
      const moduleLabel =
        (moduleCode && (moduleLabelByCode.get(moduleCode) || cleanStr(d.moduleLabel || ""))) || "";

      subjects.push({
        id: docSnap.id,
        code: normToCanonicalCode.get(codeNorm) || cleanStr(code),
        codeNorm,
        label,
        coefficient: Number(d.coefficient ?? 1) || 1,
        credits: Number(d.credits ?? d.credit ?? d.ects ?? 0) || 0,
        moduleCode: moduleCode || null,
        moduleLabel: moduleLabel || null,
      });
    });

    subjects.sort((a, b) => {
      const ma = cleanStr(a.moduleCode);
      const mb = cleanStr(b.moduleCode);
      const aHas = !!ma;
      const bHas = !!mb;
      if (aHas !== bHas) return aHas ? -1 : 1;
      if (ma !== mb) return ma.localeCompare(mb);
      return cleanStr(a.code).localeCompare(cleanStr(b.code));
    });

    const ecueNormSet = new Set(subjects.map((s) => s.codeNorm).filter(Boolean));

    /* ------------------ 4) Notes (try ideal, fallback scan) ------------------ */
    let snapNotes;

    try {
      snapNotes = await db
        .collection("notes")
        .where("academicYear", "==", academicYear)
        .where("classId", "==", classId)
        .where("semester", "==", semester)
        .where("session", "==", session)
        .limit(20000)
        .get();
    } catch (err) {
      console.warn("[GET /proces-verbal/matrix] Fallback notes scan:", err?.message || err);
      snapNotes = await db.collection("notes").where("academicYear", "==", academicYear).limit(40000).get();
    }

    const values = {};
    let ignoredByCode = 0;
    let ignoredByMissingFields = 0;

    snapNotes.forEach((doc) => {
      const n = doc.data() || {};

      // fallback filter (si scan)
      if (cleanStr(n.classId) !== classId) return;
      if (cleanStr(n.semester) !== semester) return;
      if (cleanStr(n.session) !== session) return;

      const exam = cleanStr(n.exam);
      if (exam !== "CC" && exam !== "SN") return;

      const studentId = cleanStr(n.studentId);

      // ✅ on ne filtre JAMAIS locked => les notes verrouillées s’affichent
      const rawCode = cleanStr(n.subjectCode || n.ecueCode || n.code || "");
      if (!studentId || !rawCode) {
        ignoredByMissingFields += 1;
        return;
      }

      const codeNorm = normalizeSubjectCode(rawCode);
      if (!codeNorm) {
        ignoredByMissingFields += 1;
        return;
      }

      // ✅ si subjects existent, on filtre par la liste d’ECUE de la classe/semestre
      if (ecueNormSet.size && !ecueNormSet.has(codeNorm)) {
        ignoredByCode += 1;
        return;
      }

      const canonicalCode = normToCanonicalCode.get(codeNorm) || cleanStr(rawCode);

      const v = toNumberOrNull(n.value);
      if (v === null) return;

      if (!values[studentId]) values[studentId] = {};
      if (!values[studentId][canonicalCode]) values[studentId][canonicalCode] = { cc: null, sn: null, nf: null };

      if (exam === "CC") values[studentId][canonicalCode].cc = v;
      if (exam === "SN") values[studentId][canonicalCode].sn = v;

      const cc = values[studentId][canonicalCode].cc;
      const sn = values[studentId][canonicalCode].sn;
      values[studentId][canonicalCode].nf = computeNF(cc, sn);
    });

    // stats
    let notesCount = 0;
    for (const sid of Object.keys(values)) {
      for (const code of Object.keys(values[sid] || {})) {
        const cell = values[sid][code];
        if (cell && (cell.cc !== null || cell.sn !== null)) notesCount += 1;
      }
    }

    // ✅ sortie subjects (sans codeNorm)
    let subjectsOut = subjects.map(({ codeNorm, ...rest }) => rest);

    // ✅ optionnel: si subjectsOut vide mais values existe, on peut déduire subjects côté API aussi
    if (subjectsOut.length === 0) {
      const inferred = new Set();
      for (const sid of Object.keys(values)) {
        for (const code of Object.keys(values[sid] || {})) {
          const c = cleanStr(code);
          if (c) inferred.add(c);
        }
      }
      subjectsOut = Array.from(inferred)
        .sort((a, b) => a.localeCompare(b))
        .map((code) => ({
          id: `__inferred__${code}`,
          code,
          label: code,
          coefficient: 1,
          credits: 0,
          moduleCode: null,
          moduleLabel: null,
        }));
    }

    return res.json({
      meta: { academicYear, classId, semester, session },
      students,
      modules,
      subjects: subjectsOut,
      values,
      stats: {
        students: students.length,
        subjects: subjectsOut.length,
        notes: notesCount,
        ignoredByCode,
        ignoredByMissingFields,
      },
    });
  } catch (err) {
    console.error("GET /proces-verbal/matrix error:", err);
    return res.status(500).json({ error: err.message || "Erreur serveur" });
  }
});

// (Optionnel) mount other routes
router.use("/subjects", subjectsRouter);
router.use("/notes", notesRouter);
router.use("/modules", modulesRouter);
router.use("/classes", classesRouter);

module.exports = router;