// routes/procesVerbal.js
const express = require("express");
const router = express.Router();
const { db } = require("../src/firebase");

// sous-routes
const subjectsRouter = require("./subjects");
const notesRouter = require("./notes");
const modulesRouter = require("./modules");
const classesRouter = require("./classes");

/* utils */
function cleanStr(x) {
  return (x ?? "").toString().trim();
}
function normalizeAcademicYear(y) {
  const s = cleanStr(y);
  if (!s) return "";
  return s.replace(/[–—]/g, "-").replace(/\s*\/\s*/g, "-").replace(/\s*-\s*/g, "-");
}
function normalizeKey(str) {
  return cleanStr(str)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}
function parseCompositeClassId(classId) {
  const raw = cleanStr(classId);
  if (!raw) return null;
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
  const n = Number(v);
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

async function loadSubjectsCatalogResolver({ studyYear, cycle }) {
  const snap = await db.collection("subjects_catalog").orderBy("updatedAt", "desc").limit(8000).get();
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

// ✅ helper: compare subject to class composite
function subjectMatchesClass(subject, ck) {
  const s = subject || {};
  if (cleanStr(s.filiere) && cleanStr(s.filiere) !== ck.filiere) return false;
  if (cleanStr(s.specialiteCode) && cleanStr(s.specialiteCode) !== ck.specialiteCode) return false;

  // optionCode: si tu l’utilises vraiment dans subjects
  if (cleanStr(ck.optionCode) && cleanStr(s.optionCode) && cleanStr(s.optionCode) !== ck.optionCode) return false;

  // cycle / studyYear
  if (cleanStr(s.cycle) && cleanStr(s.cycle) !== ck.cycle) return false;
  if (s.studyYear != null && String(s.studyYear).trim() !== String(ck.studyYear).trim()) return false;

  return true;
}

router.get("/matrix", async (req, res) => {
  try {
    const academicYear = normalizeAcademicYear(req.query.academicYear);
    const classId = cleanStr(req.query.classId);
    const semester = cleanStr(req.query.semester || "S1");
    const session = cleanStr(req.query.session || "Principale");

    if (!academicYear) return res.status(400).json({ error: "academicYear requis." });
    if (!classId) return res.status(400).json({ error: "classId requis." });
    if (!["S1", "S2"].includes(semester)) return res.status(400).json({ error: "semester invalide (S1/S2)." });
    if (!["Principale", "Rattrapage"].includes(session))
      return res.status(400).json({ error: "session invalide (Principale/Rattrapage)." });

    const ck = parseCompositeClassId(classId);
    if (!ck) {
      return res.status(400).json({
        error: "classId composite invalide. Attendu: academicYear|filiere|specialiteCode|optionCode|cycle|studyYear",
      });
    }
    ck.academicYear = academicYear;

    // 1) Students
    const snapStudents = await db.collection("students").where("academicYear", "==", academicYear).limit(8000).get();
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

    // 2) Modules (UE) => PRIORITÉ
    // on lit modules filtrés par classe (filiere/specialiteCode/studyYear/cycle)
    let modules = [];
    {
      let q = db.collection("modules").where("filiere", "==", ck.filiere).where("specialiteCode", "==", ck.specialiteCode);
      q = q.where("studyYear", "==", Number(ck.studyYear));
      if (cleanStr(ck.cycle) !== "") q = q.where("cycle", "==", ck.cycle);
      const snapModules = await q.limit(2000).get();

      snapModules.forEach((docSnap) => {
        const d = docSnap.data() || {};
        const code = cleanStr(d.code);
        if (!code) return;
        modules.push({
          code,
          label: cleanStr(d.label) || code,
          credits: Number(d.credits ?? 0) || 0,
        });
      });

      modules.sort((a, b) => a.code.localeCompare(b.code));
    }

    const moduleLabelByCode = new Map(modules.map((m) => [m.code, m.label]));

    // 3) Subjects (ECUE)
    const snapSubjects = await db.collection("subjects").orderBy("createdAt", "desc").limit(8000).get();

    const resolver = await loadSubjectsCatalogResolver({
      studyYear: Number(ck.studyYear),
      cycle: ck.cycle,
    });

    let subjects = [];
    snapSubjects.forEach((docSnap) => {
      const d = docSnap.data() || {};
      if (d.isArchived) return;

      // ✅ filtre par classe réelle
      if (!subjectMatchesClass(d, ck)) return;

      // semestre (si le subject a semester/semesterMode)
      const sem = cleanStr(d.semesterMode || d.semester || "");
      if (sem && sem !== "S1S2" && sem !== semester) return;

      const label = cleanStr(d.ueLabel || d.label || d.name || "");
      if (!label) return;

      let code = cleanStr(d.code || d.subjectCode || d.ecueCode || "");
      if (!code) code = resolver(label) || "";
      if (!code) return;

      // module info (priorité modules collection, sinon subject)
      const moduleCode = cleanStr(d.moduleCode || "");
      const moduleLabel =
        (moduleCode && (moduleLabelByCode.get(moduleCode) || cleanStr(d.moduleLabel || ""))) || "";

      subjects.push({
        id: docSnap.id,
        code,
        label,
        coefficient: d.coefficient ?? 1,
        credits: d.credits ?? 0,
        semester: d.semester ?? semester,
        academicYear: d.academicYear ?? academicYear,
        moduleCode: moduleCode || null,
        moduleLabel: moduleLabel || null,
      });
    });

    // tri: modules d’abord, puis code ECUE
    subjects.sort((a, b) => {
      const ma = cleanStr(a.moduleCode);
      const mb = cleanStr(b.moduleCode);
      const aHas = !!ma;
      const bHas = !!mb;
      if (aHas !== bHas) return aHas ? -1 : 1;
      if (ma !== mb) return ma.localeCompare(mb);
      return cleanStr(a.code).localeCompare(cleanStr(b.code));
    });

    const ecueCodes = subjects.map((s) => s.code);

    // 4) Notes (CC + SN) (classe composite)
    const snapNotes = await db
      .collection("notes")
      .where("academicYear", "==", academicYear)
      .where("classId", "==", classId)
      .where("semester", "==", semester)
      .where("session", "==", session)
      .limit(20000)
      .get();

    const values = {};
    snapNotes.forEach((doc) => {
      const n = doc.data() || {};
      const exam = cleanStr(n.exam);
      if (exam !== "CC" && exam !== "SN") return;

      const studentId = cleanStr(n.studentId);
      const code = cleanStr(n.subjectCode);
      if (!studentId || !code) return;

      // ✅ ignore hors PV
      if (ecueCodes.length && !ecueCodes.includes(code)) return;

      const v = toNumberOrNull(n.value);
      if (v === null) return;

      if (!values[studentId]) values[studentId] = {};
      if (!values[studentId][code]) values[studentId][code] = { cc: null, sn: null, nf: null };

      if (exam === "CC") values[studentId][code].cc = v;
      if (exam === "SN") values[studentId][code].sn = v;

      const cc = values[studentId][code].cc;
      const sn = values[studentId][code].sn;
      values[studentId][code].nf = computeNF(cc, sn);
    });

    // stats
    let notesCount = 0;
    for (const sid of Object.keys(values)) {
      for (const code of Object.keys(values[sid] || {})) {
        const cell = values[sid][code];
        if (cell && (cell.cc !== null || cell.sn !== null)) notesCount += 1;
      }
    }

    return res.json({
      meta: { academicYear, classId, semester, session },
      students,
      modules, // ✅ utile si tu veux afficher “modules/pages”
      subjects,
      values,
      stats: { students: students.length, subjects: subjects.length, notes: notesCount },
    });
  } catch (err) {
    console.error("GET /proces-verbal/matrix error:", err);
    return res.status(500).json({ error: err.message || "Erreur serveur" });
  }
});

// mount other routes
router.use("/subjects", subjectsRouter);
router.use("/notes", notesRouter);
router.use("/modules", modulesRouter);
router.use("/classes", classesRouter);

module.exports = router;