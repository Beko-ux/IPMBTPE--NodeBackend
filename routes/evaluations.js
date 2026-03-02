// routes/evaluations.js
const express = require("express");
const router = express.Router();
const { db } = require("../src/firebase");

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
  if (s === "1" || s === "SEM1" || s === "SEMESTRE1" || s === "SEMESTRE 1") return "S1";
  if (s === "2" || s === "SEM2" || s === "SEMESTRE2" || s === "SEMESTRE 2") return "S2";
  if (s === "S1" || s === "S2") return s;
  return "S1";
}

function normalizeExamType(v) {
  const s = cleanStr(v).toUpperCase();
  // tu utilises CC / SN / EXAMEN
  if (!s) return "SN";
  if (s === "EXAM" || s === "EXAMEN") return "EXAMEN";
  if (s === "CC" || s === "SN") return s;
  return s;
}

function normalizeSessionName(v) {
  const s = cleanStr(v);
  return s || "SESSION PRINCIPALE";
}

function isTruthy(x) {
  const s = cleanStr(x).toLowerCase();
  return s === "1" || s === "true" || s === "yes" || s === "y";
}

// ✅ format de réponse stable (TES ROUTES EXISTANTES)
function normalizeEval(docSnap) {
  const d = docSnap.data() || {};
  return {
    id: docSnap.id,
    academicYear: d.academicYear ?? null,
    classId: d.classId ?? null,
    semester: d.semester ?? "S1",
    examType: d.examType ?? "CC",
    sessionType: d.sessionType ?? "main", // main | rattrapage
    isAnonymous: !!d.isAnonymous,

    // matières de l’évaluation (source de vérité pour Notes)
    subjects: Array.isArray(d.subjects) ? d.subjects : [],
    // subjects: [{ subjectId, label, code }]

    locked: !!d.locked,

    createdAt: d.createdAt ?? null,
    updatedAt: d.updatedAt ?? null,
  };
}

/* =========================================================
   ✅ AJOUT: helpers pour filtrer subjects par "classe"
   ========================================================= */

// Ton classId = "academicYear|filiere|specialiteCode|optionCode|cycle|studyYear"
function classKeyFromClientClassId(classId) {
  const raw = cleanStr(classId);
  if (!raw) return "";
  if (!raw.includes("|")) return ""; // on ne gère ici que TON format actuel

  const parts = raw.split("|").map((x) => cleanStr(x));
  const academicYear = parts[0];
  const filiere = parts[1];
  const specialiteCode = parts[2];
  const optionCode = parts[3];
  const cycle = parts[4];
  const studyYear = parts[5];

  const spec = optionCode || specialiteCode;
  if (!filiere || !spec || !cycle) return "";
  return `${filiere}::${spec}::${studyYear || ""}::${cycle}`;
}

function classKeyFromSubject(s) {
  const filiere = cleanStr(s?.filiere);
  const cycle = cleanStr(s?.cycle);
  const studyYear = cleanStr(s?.studyYear);

  const specialiteCode = cleanStr(s?.specialiteCode);
  const optionCode = cleanStr(s?.optionCode);
  const spec = optionCode || specialiteCode;

  if (!filiere || !spec || !cycle) return "";
  return `${filiere}::${spec}::${studyYear}::${cycle}`;
}

function normalizeSemesterMode(x) {
  const s = cleanStr(x).toUpperCase();
  if (s === "S1" || s === "S2" || s === "S1S2") return s;
  // défaut chez toi souvent "S1" ou "S1S2"
  return "S1";
}

function buildAnonKey({ academicYear, classKey, semester, examType, sessionName }) {
  // clé stable
  return `${academicYear}__${classKey}__${semester}__${examType}__${sessionName}`;
}

/* =========================================================
   ✅ ROUTE EXISTANTE: POST /evaluations
   ========================================================= */
router.post("/", async (req, res) => {
  try {
    const p = req.body || {};

    const academicYear = normalizeAcademicYear(p.academicYear);
    const classId = cleanStr(p.classId);
    const semester = normalizeSemester(p.semester);
    const examType = cleanStr(p.examType || "CC");
    const sessionType = cleanStr(p.sessionType || "main");
    const isAnonymous = !!p.isAnonymous;

    const subjects = Array.isArray(p.subjects) ? p.subjects : [];
    const cleanedSubjects = subjects
      .map((s) => ({
        subjectId: cleanStr(s.subjectId),
        label: cleanStr(s.label),
        code: cleanStr(s.code),
      }))
      .filter((s) => s.subjectId && s.label);

    if (!academicYear) return res.status(400).json({ error: "academicYear requis." });
    if (!classId) return res.status(400).json({ error: "classId requis." });
    if (!semester) return res.status(400).json({ error: "semester requis." });
    if (!examType) return res.status(400).json({ error: "examType requis." });
    if (!cleanedSubjects.length) {
      return res.status(400).json({ error: "Ajoute au moins une matière à l’évaluation." });
    }

    const doc = {
      academicYear,
      classId,
      semester,
      examType,
      sessionType,
      isAnonymous,

      subjects: cleanedSubjects,

      locked: false,

      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const ref = await db.collection("evaluations").add(doc);
    const snap = await ref.get();
    return res.status(201).json(normalizeEval(snap));
  } catch (err) {
    console.error("POST /evaluations:", err);
    return res.status(500).json({ error: err.message || "Erreur serveur" });
  }
});

/* =========================================================
   ✅ ROUTE EXISTANTE: GET /evaluations
   ========================================================= */
router.get("/", async (req, res) => {
  try {
    const classId = cleanStr(req.query.classId);
    const academicYear = normalizeAcademicYear(req.query.academicYear);
    const semester = req.query.semester ? normalizeSemester(req.query.semester) : "";
    const examType = cleanStr(req.query.examType);

    let q = db.collection("evaluations").orderBy("createdAt", "desc").limit(200);
    const snap = await q.get();

    let out = [];
    snap.forEach((docSnap) => out.push(normalizeEval(docSnap)));

    if (classId) out = out.filter((e) => cleanStr(e.classId) === classId);
    if (academicYear) out = out.filter((e) => cleanStr(e.academicYear) === academicYear);
    if (semester) out = out.filter((e) => cleanStr(e.semester) === semester);
    if (examType) out = out.filter((e) => cleanStr(e.examType) === examType);

    return res.json(out);
  } catch (err) {
    console.error("GET /evaluations:", err);
    return res.status(500).json({ error: err.message || "Erreur serveur" });
  }
});

/* =========================================================
   ✅ ROUTE EXISTANTE: POST /evaluations/:id/lock
   ========================================================= */
router.post("/:id/lock", async (req, res) => {
  try {
    const { id } = req.params;
    const ref = db.collection("evaluations").doc(id);
    const snap = await ref.get();
    if (!snap.exists) return res.status(404).json({ error: "Évaluation introuvable." });

    await ref.set({ locked: true, updatedAt: new Date() }, { merge: true });

    const after = await ref.get();
    return res.json(normalizeEval(after));
  } catch (err) {
    console.error("POST /evaluations/:id/lock:", err);
    return res.status(500).json({ error: err.message || "Erreur serveur" });
  }
});

/* =========================================================
   ✅ NOUVEAU: GET /evaluations/subjects
   - retourne les subjects filtrés par classe + semestre
   - et injecte isAnonymous depuis evaluation_anonymats
   ========================================================= */
router.get("/subjects", async (req, res) => {
  try {
    const academicYear = normalizeAcademicYear(req.query.academicYear);
    const classId = cleanStr(req.query.classId);
    const semester = normalizeSemester(req.query.semester);
    const examType = normalizeExamType(req.query.examType);
    const sessionName = normalizeSessionName(req.query.sessionName);

    if (!academicYear) return res.status(400).json({ error: "academicYear requis." });
    if (!classId) return res.status(400).json({ error: "classId requis." });

    const classKey = classKeyFromClientClassId(classId);
    if (!classKey) {
      return res.status(400).json({
        error: "Classe introuvable ou classKey manquant.",
        details: { classId },
      });
    }

    // 1) récupérer subjects (large scan + filter Node comme tu fais ailleurs)
    const subjSnap = await db.collection("subjects").limit(5000).get();

    const list = [];
    subjSnap.forEach((doc) => {
      const s = doc.data() || {};
      if (s.archived === true) return;

      const ck = classKeyFromSubject(s);
      if (ck !== classKey) return;

      const semesterMode = normalizeSemesterMode(s.semesterMode || s.semester || "S1");
      const okSemester = semesterMode === "S1S2" || semesterMode === semester;
      if (!okSemester) return;

      // ✅ IMPORTANT: renvoyer label & code dans les champs attendus par ton UI
      const label =
        cleanStr(s.label) ||
        cleanStr(s.name) ||
        cleanStr(s.baseLabel) ||
        (semesterMode === "S1S2"
          ? cleanStr(s.baseLabel || s.labelS1 || s.labelS2 || "")
          : semester === "S2"
          ? cleanStr(s.labelS2 || s.labelS1 || s.baseLabel || "")
          : cleanStr(s.labelS1 || s.labelS2 || s.baseLabel || ""));

      list.push({
        id: doc.id,
        subjectId: doc.id, // pour compat
        label: label || "", // <- c'est ça qui manquait
        code: cleanStr(s.code || s.subjectCode || ""),
        subjectLabel: label || "", // si jamais
        subjectCode: cleanStr(s.code || s.subjectCode || ""),
        semesterMode,
        moduleCode: cleanStr(s.moduleCode || ""),
        moduleLabel: cleanStr(s.moduleLabel || ""),
      });
    });

    // 2) lire anonymats déjà enregistrés
    const anonKey = buildAnonKey({ academicYear, classKey, semester, examType, sessionName });
    const anonRef = db.collection("evaluation_anonymats").doc(anonKey);
    const anonSnap = await anonRef.get();
    const saved = anonSnap.exists ? (anonSnap.data() || {}) : {};
    const map = saved?.map && typeof saved.map === "object" ? saved.map : {}; // subjectId -> boolean

    const out = list.map((s) => ({
      ...s,
      isAnonymous: !!map[cleanStr(s.id)],
    }));

    // tri simple
    out.sort((a, b) => String(a.label || "").localeCompare(String(b.label || "")));

    return res.json({
      classKey,
      subjects: out,
    });
  } catch (err) {
    console.error("GET /evaluations/subjects:", err);
    return res.status(500).json({ error: err.message || "Erreur serveur" });
  }
});

/* =========================================================
   ✅ NOUVEAU: POST /evaluations/upsert
   - sauvegarde isAnonymous par subjectId (sans toucher evaluations)
   ========================================================= */
router.post("/upsert", async (req, res) => {
  try {
    const p = req.body || {};

    const academicYear = normalizeAcademicYear(p.academicYear);
    const classId = cleanStr(p.classId);
    const semester = normalizeSemester(p.semester);
    const examType = normalizeExamType(p.examType);
    const sessionName = normalizeSessionName(p.sessionName);

    if (!academicYear) return res.status(400).json({ error: "academicYear requis." });
    if (!classId) return res.status(400).json({ error: "classId requis." });

    const classKey = classKeyFromClientClassId(classId);
    if (!classKey) return res.status(400).json({ error: "Classe introuvable ou classKey manquant." });

    const items = Array.isArray(p.items) ? p.items : [];
    if (!items.length) return res.status(400).json({ error: "items vide." });

    // construire map subjectId -> boolean
    const map = {};
    for (const it of items) {
      const subjectId = cleanStr(it.subjectId);
      if (!subjectId) continue;
      map[subjectId] = !!it.isAnonymous;
    }

    const anonKey = buildAnonKey({ academicYear, classKey, semester, examType, sessionName });

    const total = Object.keys(map).length;
    const anonCount = Object.values(map).filter(Boolean).length;
    const mode =
      anonCount === 0 ? "UNIQUEMENT_NOMINATIF" : anonCount === total ? "UNIQUEMENT_ANONYMAT" : "MIXTE";

    await db.collection("evaluation_anonymats").doc(anonKey).set(
      {
        academicYear,
        classId,
        classKey,
        semester,
        examType,
        sessionName,
        mode,
        map, // subjectId -> boolean
        updatedAt: new Date(),
        createdAt: new Date(),
      },
      { merge: true }
    );

    return res.json({ ok: true, mode, key: anonKey });
  } catch (err) {
    console.error("POST /evaluations/upsert:", err);
    return res.status(500).json({ error: err.message || "Erreur serveur" });
  }
});

module.exports = router;