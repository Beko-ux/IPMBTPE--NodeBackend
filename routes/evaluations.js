// // routes/evaluations.js
// const express = require("express");
// const router = express.Router();
// const { db } = require("../src/firebase");

// function cleanStr(x) {
//   return (x ?? "").toString().trim();
// }

// function normalizeAcademicYear(y) {
//   const s = cleanStr(y);
//   if (!s) return "";
//   return s
//     .replace(/[–—]/g, "-")
//     .replace(/\s*\/\s*/g, "-")
//     .replace(/\s*-\s*/g, "-");
// }

// function normalizeSemester(v) {
//   const s = cleanStr(v).toUpperCase();
//   if (!s) return "S1";
//   if (s === "1" || s === "SEM1" || s === "SEMESTRE1" || s === "SEMESTRE 1") return "S1";
//   if (s === "2" || s === "SEM2" || s === "SEMESTRE2" || s === "SEMESTRE 2") return "S2";
//   if (s === "S1" || s === "S2") return s;
//   return "S1";
// }

// function normalizeExamType(v) {
//   const s = cleanStr(v).toUpperCase();
//   if (!s) return "SN";
//   if (s === "EXAM" || s === "EXAMEN") return "EXAMEN";
//   if (s === "CC" || s === "SN") return s;
//   return s;
// }

// function normalizeSessionName(v) {
//   const s = cleanStr(v);
//   return s || "SESSION PRINCIPALE";
// }

// function isTruthy(x) {
//   const s = cleanStr(x).toLowerCase();
//   return s === "1" || s === "true" || s === "yes" || s === "y";
// }

// function normalizeEval(docSnap) {
//   const d = docSnap.data() || {};
//   return {
//     id: docSnap.id,
//     academicYear: d.academicYear ?? null,
//     classId: d.classId ?? null,
//     semester: d.semester ?? "S1",
//     examType: d.examType ?? "CC",
//     sessionType: d.sessionType ?? "main",
//     isAnonymous: !!d.isAnonymous,
//     subjects: Array.isArray(d.subjects) ? d.subjects : [],
//     locked: !!d.locked,
//     createdAt: d.createdAt ?? null,
//     updatedAt: d.updatedAt ?? null,
//   };
// }

// // Ton classId = "academicYear|filiere|specialiteCode|optionCode|cycle|studyYear"
// function classKeyFromClientClassId(classId) {
//   const raw = cleanStr(classId);
//   if (!raw) return "";
//   if (!raw.includes("|")) return "";

//   const parts = raw.split("|").map((x) => cleanStr(x));
//   const academicYear = parts[0];
//   const filiere = parts[1];
//   const specialiteCode = parts[2];
//   const optionCode = parts[3];
//   const cycle = parts[4];
//   const studyYear = parts[5];

//   const spec = optionCode || specialiteCode;
//   if (!filiere || !spec || !cycle) return "";
//   return `${filiere}::${spec}::${studyYear || ""}::${cycle}`;
// }

// function classKeyFromSubject(s) {
//   const filiere = cleanStr(s?.filiere);
//   const cycle = cleanStr(s?.cycle);
//   const studyYear = cleanStr(s?.studyYear);

//   const specialiteCode = cleanStr(s?.specialiteCode);
//   const optionCode = cleanStr(s?.optionCode);
//   const spec = optionCode || specialiteCode;

//   if (!filiere || !spec || !cycle) return "";
//   return `${filiere}::${spec}::${studyYear}::${cycle}`;
// }

// function normalizeSemesterMode(x) {
//   const s = cleanStr(x).toUpperCase();
//   if (s === "S1" || s === "S2" || s === "S1S2") return s;
//   return "S1";
// }

// function buildAnonKey({ academicYear, classKey, semester, examType, sessionName }) {
//   return `${academicYear}__${classKey}__${semester}__${examType}__${sessionName}`;
// }

// /* =========================================================
//    POST /evaluations
//    ========================================================= */
// router.post("/", async (req, res) => {
//   try {
//     const p = req.body || {};

//     const academicYear = normalizeAcademicYear(p.academicYear);
//     const classId = cleanStr(p.classId);
//     const semester = normalizeSemester(p.semester);
//     const examType = cleanStr(p.examType || "CC");
//     const sessionType = cleanStr(p.sessionType || "main");
//     const isAnonymous = !!p.isAnonymous;

//     const subjects = Array.isArray(p.subjects) ? p.subjects : [];
//     const cleanedSubjects = subjects
//       .map((s) => ({
//         subjectId: cleanStr(s.subjectId),
//         label: cleanStr(s.label),
//         code: cleanStr(s.code),
//       }))
//       .filter((s) => s.subjectId && s.label);

//     if (!academicYear) return res.status(400).json({ error: "academicYear requis." });
//     if (!classId) return res.status(400).json({ error: "classId requis." });
//     if (!semester) return res.status(400).json({ error: "semester requis." });
//     if (!examType) return res.status(400).json({ error: "examType requis." });
//     if (!cleanedSubjects.length) {
//       return res.status(400).json({ error: "Ajoute au moins une matière à l'évaluation." });
//     }

//     const doc = {
//       academicYear,
//       classId,
//       semester,
//       examType,
//       sessionType,
//       isAnonymous,
//       subjects: cleanedSubjects,
//       locked: false,
//       createdAt: new Date(),
//       updatedAt: new Date(),
//     };

//     const ref = await db.collection("evaluations").add(doc);
//     const snap = await ref.get();
//     return res.status(201).json(normalizeEval(snap));
//   } catch (err) {
//     console.error("POST /evaluations:", err);
//     return res.status(500).json({ error: err.message || "Erreur serveur" });
//   }
// });

// /* =========================================================
//    GET /evaluations
//    ========================================================= */
// router.get("/", async (req, res) => {
//   try {
//     const classId = cleanStr(req.query.classId);
//     const academicYear = normalizeAcademicYear(req.query.academicYear);
//     const semester = req.query.semester ? normalizeSemester(req.query.semester) : "";
//     const examType = cleanStr(req.query.examType);

//     let q = db.collection("evaluations").orderBy("createdAt", "desc").limit(200);
//     const snap = await q.get();

//     let out = [];
//     snap.forEach((docSnap) => out.push(normalizeEval(docSnap)));

//     if (classId) out = out.filter((e) => cleanStr(e.classId) === classId);
//     if (academicYear) out = out.filter((e) => cleanStr(e.academicYear) === academicYear);
//     if (semester) out = out.filter((e) => cleanStr(e.semester) === semester);
//     if (examType) out = out.filter((e) => cleanStr(e.examType) === examType);

//     return res.json(out);
//   } catch (err) {
//     console.error("GET /evaluations:", err);
//     return res.status(500).json({ error: err.message || "Erreur serveur" });
//   }
// });

// /* =========================================================
//    POST /evaluations/:id/lock
//    ========================================================= */
// router.post("/:id/lock", async (req, res) => {
//   try {
//     const { id } = req.params;
//     const ref = db.collection("evaluations").doc(id);
//     const snap = await ref.get();
//     if (!snap.exists) return res.status(404).json({ error: "Évaluation introuvable." });

//     await ref.set({ locked: true, updatedAt: new Date() }, { merge: true });

//     const after = await ref.get();
//     return res.json(normalizeEval(after));
//   } catch (err) {
//     console.error("POST /evaluations/:id/lock:", err);
//     return res.status(500).json({ error: err.message || "Erreur serveur" });
//   }
// });

// /* =========================================================
//    GET /evaluations/subjects
//    ========================================================= */
// router.get("/subjects", async (req, res) => {
//   try {
//     const academicYear = normalizeAcademicYear(req.query.academicYear);
//     const classId = cleanStr(req.query.classId);
//     const semester = normalizeSemester(req.query.semester);
//     const examType = normalizeExamType(req.query.examType);
//     const sessionName = normalizeSessionName(req.query.sessionName);

//     if (!academicYear) return res.status(400).json({ error: "academicYear requis." });
//     if (!classId) return res.status(400).json({ error: "classId requis." });

//     // ✅ LOG 1 — classId reçu et classKey construit
//     const classKey = classKeyFromClientClassId(classId);
//     console.log("─────────────────────────────────────────");
//     console.log("[/evaluations/subjects] classId reçu  :", classId);
//     console.log("[/evaluations/subjects] classKey construit:", classKey);
//     console.log("[/evaluations/subjects] semester:", semester, "| examType:", examType);

//     if (!classKey) {
//       console.warn("[/evaluations/subjects] ❌ classKey vide → 400");
//       return res.status(400).json({
//         error: "Classe introuvable ou classKey manquant.",
//         details: { classId },
//       });
//     }

//     // 1) récupérer tous les subjects
//     const subjSnap = await db.collection("subjects").limit(5000).get();
//     console.log("[/evaluations/subjects] Total docs subjects Firestore:", subjSnap.size);

//     // ✅ LOG 2 — comparaison classKey pour chaque doc
//     let matchCount = 0;
//     subjSnap.forEach((doc) => {
//       const s = doc.data() || {};
//       const ck = classKeyFromSubject(s);
//       const match = ck === classKey;
//       if (match) matchCount++;
//       // On log uniquement les docs qui ont une filière pour ne pas polluer
//       if (cleanStr(s?.filiere)) {
//         console.log(
//           `  DOC ${doc.id.slice(0, 8)}… | ck="${ck}" | expected="${classKey}" | match=${match} | semester=${s.semesterMode || s.semester}`
//         );
//       }
//     });
//     console.log(`[/evaluations/subjects] Docs qui matchent classKey: ${matchCount}`);

//     const list = [];
//     subjSnap.forEach((doc) => {
//       const s = doc.data() || {};
//       if (s.archived === true) return;

//       const ck = classKeyFromSubject(s);
//       if (ck !== classKey) return;

//       const semesterMode = normalizeSemesterMode(s.semesterMode || s.semester || "S1");
//       const okSemester = semesterMode === "S1S2" || semesterMode === semester;
//       if (!okSemester) return;

//       const label =
//         cleanStr(s.label) ||
//         cleanStr(s.name) ||
//         cleanStr(s.baseLabel) ||
//         (semesterMode === "S1S2"
//           ? cleanStr(s.baseLabel || s.labelS1 || s.labelS2 || "")
//           : semester === "S2"
//           ? cleanStr(s.labelS2 || s.labelS1 || s.baseLabel || "")
//           : cleanStr(s.labelS1 || s.labelS2 || s.baseLabel || ""));

//       list.push({
//         id: doc.id,
//         subjectId: doc.id,
//         label: label || "",
//         code: cleanStr(s.code || s.subjectCode || ""),
//         subjectLabel: label || "",
//         subjectCode: cleanStr(s.code || s.subjectCode || ""),
//         semesterMode,
//         moduleCode: cleanStr(s.moduleCode || ""),
//         moduleLabel: cleanStr(s.moduleLabel || ""),
//       });
//     });

//     console.log(`[/evaluations/subjects] Subjects après filtre semestre: ${list.length}`);

//     // 2) lire anonymats
//     const anonKey = buildAnonKey({ academicYear, classKey, semester, examType, sessionName });
//     const anonRef = db.collection("evaluation_anonymats").doc(anonKey);
//     const anonSnap = await anonRef.get();
//     const saved = anonSnap.exists ? (anonSnap.data() || {}) : {};
//     const map = saved?.map && typeof saved.map === "object" ? saved.map : {};

//     const out = list.map((s) => ({
//       ...s,
//       isAnonymous: !!map[cleanStr(s.id)],
//     }));

//     out.sort((a, b) => String(a.label || "").localeCompare(String(b.label || "")));

//     console.log(`[/evaluations/subjects] ✅ Réponse: ${out.length} subject(s)`);
//     console.log("─────────────────────────────────────────");

//     return res.json({
//       classKey,
//       subjects: out,
//     });
//   } catch (err) {
//     console.error("GET /evaluations/subjects:", err);
//     return res.status(500).json({ error: err.message || "Erreur serveur" });
//   }
// });

// /* =========================================================
//    POST /evaluations/upsert
//    ========================================================= */
// router.post("/upsert", async (req, res) => {
//   try {
//     const p = req.body || {};

//     const academicYear = normalizeAcademicYear(p.academicYear);
//     const classId = cleanStr(p.classId);
//     const semester = normalizeSemester(p.semester);
//     const examType = normalizeExamType(p.examType);
//     const sessionName = normalizeSessionName(p.sessionName);

//     if (!academicYear) return res.status(400).json({ error: "academicYear requis." });
//     if (!classId) return res.status(400).json({ error: "classId requis." });

//     const classKey = classKeyFromClientClassId(classId);
//     if (!classKey) return res.status(400).json({ error: "Classe introuvable ou classKey manquant." });

//     const items = Array.isArray(p.items) ? p.items : [];
//     if (!items.length) return res.status(400).json({ error: "items vide." });

//     const map = {};
//     for (const it of items) {
//       const subjectId = cleanStr(it.subjectId);
//       if (!subjectId) continue;
//       map[subjectId] = !!it.isAnonymous;
//     }

//     const anonKey = buildAnonKey({ academicYear, classKey, semester, examType, sessionName });

//     const total = Object.keys(map).length;
//     const anonCount = Object.values(map).filter(Boolean).length;
//     const mode =
//       anonCount === 0 ? "UNIQUEMENT_NOMINATIF" : anonCount === total ? "UNIQUEMENT_ANONYMAT" : "MIXTE";

//     await db.collection("evaluation_anonymats").doc(anonKey).set(
//       {
//         academicYear,
//         classId,
//         classKey,
//         semester,
//         examType,
//         sessionName,
//         mode,
//         map,
//         updatedAt: new Date(),
//         createdAt: new Date(),
//       },
//       { merge: true }
//     );

//     return res.json({ ok: true, mode, key: anonKey });
//   } catch (err) {
//     console.error("POST /evaluations/upsert:", err);
//     return res.status(500).json({ error: err.message || "Erreur serveur" });
//   }
// });

// module.exports = router;




// routes/evaluations.js
const express = require("express");
const router = express.Router();
const { db } = require("../src/firebase");
const {
  cleanStr,
  normalizeAcademicYear,
  normalizeSemester,
  normalizeExamType,
  normalizeSessionName,
  classKeyFromClassId,
} = require("../utils/helpers");

/* =========================================================
   POST /evaluations (legacy, gardé)
========================================================= */
router.post("/", async (req, res) => {
  // ... inchangé, voir version précédente ...
});

/* =========================================================
   GET /evaluations (legacy, gardé)
========================================================= */
router.get("/", async (req, res) => {
  // ... inchangé ...
});

/* =========================================================
   POST /evaluations/:id/lock (legacy, gardé)
========================================================= */
router.post("/:id/lock", async (req, res) => {
  // ... inchangé ...
});

/* =========================================================
   GET /evaluations/subjects
========================================================= */
router.get("/subjects", async (req, res) => {
  try {
    const academicYear = normalizeAcademicYear(req.query.academicYear);
    const classId = cleanStr(req.query.classId);
    const semester = normalizeSemester(req.query.semester);
    const examType = normalizeExamType(req.query.examType);
    const sessionName = normalizeSessionName(req.query.sessionName);

    if (!academicYear || !classId || !semester || !examType || !sessionName) {
      return res.status(400).json({ error: "Paramètres manquants." });
    }

    // 1) Essayer de récupérer depuis class_subjects (plus efficace)
    const classSubjectsSnap = await db
      .collection("class_subjects")
      .where("classId", "==", classId)
      .where("academicYear", "==", academicYear)
      .where("active", "==", true)
      .limit(5000)
      .get();

    let subjects = [];

    if (!classSubjectsSnap.empty) {
      classSubjectsSnap.forEach(doc => {
        const cs = doc.data();
        const semMode = normalizeSemester(cs.semesterMode);
        if (semMode === "S1S2" || semMode === semester) {
          subjects.push({
            id: cs.subjectId || doc.id,
            subjectId: cs.subjectId || doc.id,
            code: cs.code,
            label: cs.label,
            semesterMode: semMode,
            moduleCode: cs.moduleCode,
            moduleLabel: cs.moduleLabel,
          });
        }
      });
    }

    // 2) Fallback si class_subjects n'a rien : méthode historique (scan subjects)
    if (subjects.length === 0) {
      const classKey = classKeyFromClassId(classId);
      if (!classKey) {
        return res.status(400).json({ error: "Impossible de déterminer la classe (classKey)." });
      }

      const subjSnap = await db.collection("subjects").limit(5000).get();
      const list = [];

      subjSnap.forEach(doc => {
        const s = doc.data();
        if (s.isArchived === true) return;

        // Vérifier que le subject correspond à cette classe via classKey
        const subjectClassKey = `${cleanStr(s.filiere)}::${cleanStr(s.optionCode || s.specialiteCode)}::${cleanStr(s.studyYear)}::${cleanStr(s.cycle)}`;
        if (subjectClassKey !== classKey) return;

        const semMode = normalizeSemester(s.semesterMode || s.semester || "S1");
        if (!(semMode === "S1S2" || semMode === semester)) return;

        const label =
          cleanStr(s.label) ||
          cleanStr(s.name) ||
          cleanStr(s.baseLabel) ||
          (semMode === "S2" ? cleanStr(s.labelS2 || s.labelS1) : cleanStr(s.labelS1 || s.labelS2));

        list.push({
          id: doc.id,
          subjectId: doc.id,
          code: cleanStr(s.code || s.subjectCode),
          label: label || "—",
          semesterMode: semMode,
          moduleCode: cleanStr(s.moduleCode),
          moduleLabel: cleanStr(s.moduleLabel),
        });
      });

      subjects = list;
    }

    // 3) Lire les anonymats depuis evaluation_anonymats
    const classKey = classKeyFromClassId(classId);
    const anonKey = `${academicYear}__${classKey}__${semester}__${examType}__${sessionName}`;
    const anonDoc = await db.collection("evaluation_anonymats").doc(anonKey).get();
    const map = anonDoc.exists ? (anonDoc.data().map || {}) : {};

    const finalSubjects = subjects.map(s => ({
      ...s,
      isAnonymous: !!map[s.subjectId],
    }));

    finalSubjects.sort((a, b) => (a.label || "").localeCompare(b.label || ""));

    return res.json({ subjects: finalSubjects, source: subjects.length ? (classSubjectsSnap.empty ? "subjects_fallback" : "class_subjects") : "none" });
  } catch (err) {
    console.error("GET /evaluations/subjects error:", err);
    return res.status(500).json({ error: err.message || "Erreur serveur" });
  }
});

/* =========================================================
   POST /evaluations/upsert
========================================================= */
router.post("/upsert", async (req, res) => {
  try {
    const p = req.body || {};
    const academicYear = normalizeAcademicYear(p.academicYear);
    const classId = cleanStr(p.classId);
    const semester = normalizeSemester(p.semester);
    const examType = normalizeExamType(p.examType);
    const sessionName = normalizeSessionName(p.sessionName);

    if (!academicYear || !classId || !semester || !examType || !sessionName) {
      return res.status(400).json({ error: "Paramètres manquants." });
    }

    const items = Array.isArray(p.items) ? p.items : [];
    if (!items.length) return res.status(400).json({ error: "items vide." });

    const map = {};
    for (const it of items) {
      const subjectId = cleanStr(it.subjectId);
      if (subjectId) map[subjectId] = !!it.isAnonymous;
    }

    const classKey = classKeyFromClassId(classId);
    const anonKey = `${academicYear}__${classKey}__${semester}__${examType}__${sessionName}`;
    const total = Object.keys(map).length;
    const anonCount = Object.values(map).filter(Boolean).length;
    const mode = anonCount === 0 ? "UNIQUEMENT_NOMINATIF" : anonCount === total ? "UNIQUEMENT_ANONYMAT" : "MIXTE";

    await db.collection("evaluation_anonymats").doc(anonKey).set(
      {
        academicYear,
        classId,
        classKey,
        semester,
        examType,
        sessionName,
        mode,
        map,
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