// // routes/notes.js
// const express = require("express");
// const router = express.Router();
// const { db } = require("../src/firebase");

// /**
//  * Collection Firestore pour les fiches
//  */
// const SHEETS_COL = "note_sheets";

// /**
//  * Id stable et "safe" pour Firestore
//  */
// function safePart(v) {
//   return String(v || "")
//     .trim()
//     .replace(/[\/\\?#\[\]]/g, "_")
//     .replace(/\s+/g, "_");
// }

// function buildSheetId({ academicYear, classId, semester, examType, subjectId }) {
//   return [
//     safePart(academicYear),
//     safePart(classId),
//     safePart(semester),
//     safePart(examType),
//     safePart(subjectId),
//   ].join("__");
// }

// function computeMention(noteFinal) {
//   if (noteFinal === null || noteFinal === undefined) return "—";
//   const n = Number(noteFinal);
//   if (Number.isNaN(n)) return "—";
//   if (n < 10) return "Ajourné";
//   if (n < 12) return "Passable";
//   if (n < 14) return "Assez bien";
//   if (n < 16) return "Bien";
//   return "Très bien";
// }

// function computeStatus(noteFinal) {
//   if (noteFinal === null || noteFinal === undefined) return "—";
//   const n = Number(noteFinal);
//   if (Number.isNaN(n)) return "—";
//   return n >= 10 ? "Validé" : "Non validé";
// }

// function bestOf(main, retake) {
//   const a = main === null || main === undefined ? null : Number(main);
//   const b = retake === null || retake === undefined ? null : Number(retake);

//   if (a === null && b === null) return null;
//   if (a === null) return Number.isNaN(b) ? null : b;
//   if (b === null) return Number.isNaN(a) ? null : a;

//   if (Number.isNaN(a) && Number.isNaN(b)) return null;
//   if (Number.isNaN(a)) return b;
//   if (Number.isNaN(b)) return a;
//   return Math.max(a, b);
// }

// function normalizeMeta(q) {
//   const academicYear = (q.academicYear || "").trim();
//   const classId = (q.classId || "").trim();
//   const semester = (q.semester || "").trim(); // S1/S2
//   const examType = (q.examType || "").trim(); // CC/SN
//   const subjectId = (q.subjectId || "").trim();
//   const subjectLabel = (q.subjectLabel || "").trim();

//   const scaleMax =
//     q.scaleMax !== undefined && q.scaleMax !== ""
//       ? Number(q.scaleMax)
//       : 20;

//   return {
//     academicYear,
//     classId,
//     semester,
//     examType,
//     subjectId,
//     subjectLabel,
//     scaleMax: Number.isNaN(scaleMax) ? 20 : scaleMax,
//   };
// }

// function validateMeta(meta) {
//   if (!meta.academicYear) return "academicYear requis.";
//   if (!meta.classId) return "classId requis.";
//   if (!meta.semester || !["S1", "S2"].includes(meta.semester)) return "semester invalide (S1 ou S2).";
//   if (!meta.examType || !["CC", "SN"].includes(meta.examType)) return "examType invalide (CC ou SN).";
//   if (!meta.subjectId) return "subjectId requis.";
//   if (!meta.scaleMax || Number(meta.scaleMax) <= 0) return "scaleMax invalide.";
//   return null;
// }

// /**
//  * GET /notes/sheet
//  * Query:
//  *  academicYear, classId, semester(S1/S2), examType(CC/SN), subjectId, subjectLabel?
//  * Retour:
//  *  { sheet }
//  */
// router.get("/sheet", async (req, res) => {
//   try {
//     const meta = normalizeMeta(req.query);
//     const err = validateMeta(meta);
//     if (err) return res.status(400).json({ error: err });

//     const sheetId = buildSheetId(meta);
//     const ref = db.collection(SHEETS_COL).doc(sheetId);
//     const snap = await ref.get();

//     if (!snap.exists) {
//       const now = new Date();
//       const doc = {
//         ...meta,
//         id: sheetId,
//         locked: false,
//         lockedAt: null,
//         createdAt: now,
//         updatedAt: now,
//         entries: {}, // map par studentKey
//       };
//       await ref.set(doc);
//       return res.json({ sheet: doc });
//     }

//     const data = snap.data() || {};
//     // Mise à jour douce du subjectLabel si fourni
//     if (meta.subjectLabel && (!data.subjectLabel || data.subjectLabel !== meta.subjectLabel)) {
//       await ref.update({ subjectLabel: meta.subjectLabel, updatedAt: new Date() });
//       data.subjectLabel = meta.subjectLabel;
//     }

//     res.json({ sheet: { id: sheetId, ...data } });
//   } catch (e) {
//     console.error("GET /notes/sheet error", e);
//     res.status(500).json({ error: "Erreur serveur." });
//   }
// });

// /**
//  * POST /notes/sheet/save
//  * Body:
//  *  academicYear, classId, semester, examType, subjectId, subjectLabel, scaleMax,
//  *  mode: "main" | "retake"
//  *  notes: [{ studentId, matricule, fullName, value }]
//  *
//  * Règles:
//  *  - si sheet.locked et mode="main" => refuse
//  *  - final = max(main, retake)
//  */
// router.post("/sheet/save", async (req, res) => {
//   try {
//     const b = req.body || {};
//     const meta = normalizeMeta(b);
//     const err = validateMeta(meta);
//     if (err) return res.status(400).json({ error: err });

//     const mode = (b.mode || "main").trim();
//     if (!["main", "retake"].includes(mode)) {
//       return res.status(400).json({ error: "mode invalide (main|retake)." });
//     }

//     const notes = Array.isArray(b.notes) ? b.notes : [];
//     if (notes.length === 0) return res.status(400).json({ error: "Aucune note fournie." });

//     const sheetId = buildSheetId(meta);
//     const ref = db.collection(SHEETS_COL).doc(sheetId);
//     const snap = await ref.get();

//     let sheet = null;
//     const now = new Date();

//     if (!snap.exists) {
//       sheet = {
//         ...meta,
//         id: sheetId,
//         locked: false,
//         lockedAt: null,
//         createdAt: now,
//         updatedAt: now,
//         entries: {},
//       };
//       await ref.set(sheet);
//     } else {
//       sheet = snap.data() || {};
//       sheet.id = sheetId;
//     }

//     if (sheet.locked && mode === "main") {
//       return res.status(403).json({
//         error: "Fiche verrouillée : impossible de modifier les notes principales.",
//       });
//     }

//     const scaleMax = Number(meta.scaleMax) || 20;

//     const entries = sheet.entries || {};
//     for (const n of notes) {
//       const studentId = (n.studentId || "").toString().trim();
//       const matricule = (n.matricule || "").toString().trim();
//       const fullName = (n.fullName || "").toString().trim();

//       // clé stable: priorité studentId, sinon matricule
//       const key = studentId || matricule;
//       if (!key) continue;

//       let value = n.value;
//       if (value === null || value === undefined || value === "") {
//         value = null;
//       } else {
//         const num = Number(value);
//         if (Number.isNaN(num)) continue;
//         if (num < 0 || num > scaleMax) continue;
//         value = num;
//       }

//       const prev = entries[key] || {
//         studentId: studentId || null,
//         matricule: matricule || null,
//         fullName: fullName || null,
//         main: null,
//         retake: null,
//         final: null,
//         mention: "—",
//         status: "—",
//         updatedAt: now,
//       };

//       if (!prev.studentId && studentId) prev.studentId = studentId;
//       if (!prev.matricule && matricule) prev.matricule = matricule;
//       if (!prev.fullName && fullName) prev.fullName = fullName;

//       if (mode === "main") {
//         prev.main = value;
//       } else {
//         prev.retake = value;
//       }

//       const finalNote = bestOf(prev.main, prev.retake);
//       prev.final = finalNote;

//       prev.mention = computeMention(finalNote);
//       prev.status = computeStatus(finalNote);

//       prev.updatedAt = now;

//       entries[key] = prev;
//     }

//     const updateDoc = {
//       subjectLabel: meta.subjectLabel || sheet.subjectLabel || "",
//       scaleMax: scaleMax,
//       entries,
//       updatedAt: now,
//     };

//     await ref.set(
//       {
//         ...sheet,
//         ...updateDoc,
//       },
//       { merge: true }
//     );

//     const fresh = await ref.get();
//     res.json({ sheet: { id: sheetId, ...(fresh.data() || {}) } });
//   } catch (e) {
//     console.error("POST /notes/sheet/save error", e);
//     res.status(500).json({ error: "Erreur serveur." });
//   }
// });

// /**
//  * POST /notes/sheet/lock
//  * Body:
//  *  academicYear, classId, semester, examType, subjectId, subjectLabel, scaleMax
//  *
//  * Verrouille la fiche principale (session principale).
//  */
// router.post("/sheet/lock", async (req, res) => {
//   try {
//     const meta = normalizeMeta(req.body || {});
//     const err = validateMeta(meta);
//     if (err) return res.status(400).json({ error: err });

//     const sheetId = buildSheetId(meta);
//     const ref = db.collection(SHEETS_COL).doc(sheetId);
//     const snap = await ref.get();

//     const now = new Date();

//     if (!snap.exists) {
//       // crée puis lock
//       const doc = {
//         ...meta,
//         id: sheetId,
//         locked: true,
//         lockedAt: now,
//         createdAt: now,
//         updatedAt: now,
//         entries: {},
//       };
//       await ref.set(doc);
//       return res.json({ sheet: doc });
//     }

//     const data = snap.data() || {};
//     if (data.locked) {
//       return res.json({ sheet: { id: sheetId, ...data } });
//     }

//     await ref.update({
//       locked: true,
//       lockedAt: now,
//       updatedAt: now,
//       subjectLabel: meta.subjectLabel || data.subjectLabel || "",
//       scaleMax: Number(meta.scaleMax) || data.scaleMax || 20,
//     });

//     const fresh = await ref.get();
//     res.json({ sheet: { id: sheetId, ...(fresh.data() || {}) } });
//   } catch (e) {
//     console.error("POST /notes/sheet/lock error", e);
//     res.status(500).json({ error: "Erreur serveur." });
//   }
// });

// module.exports = router;


















// routes/notes.js
const express = require("express");
const router = express.Router();
const { db } = require("../src/firebase");

/**
 * Collection Firestore pour les fiches
 */
const SHEETS_COL = "note_sheets";

/**
 * Id stable et "safe" pour Firestore
 */
function safePart(v) {
  return String(v || "")
    .trim()
    .replace(/[\/\\?#\[\]]/g, "_")
    .replace(/\s+/g, "_");
}

function buildSheetId({ academicYear, classId, semester, examType, subjectId }) {
  return [
    safePart(academicYear),
    safePart(classId),
    safePart(semester),
    safePart(examType),
    safePart(subjectId),
  ].join("__");
}

function computeMention(noteFinal) {
  if (noteFinal === null || noteFinal === undefined) return "—";
  const n = Number(noteFinal);
  if (Number.isNaN(n)) return "—";
  if (n < 10) return "Ajourné";
  if (n < 12) return "Passable";
  if (n < 14) return "Assez bien";
  if (n < 16) return "Bien";
  return "Très bien";
}

function computeStatus(noteFinal) {
  if (noteFinal === null || noteFinal === undefined) return "—";
  const n = Number(noteFinal);
  if (Number.isNaN(n)) return "—";
  return n >= 10 ? "Validé" : "Non validé";
}

function bestOf(main, retake) {
  const a = main === null || main === undefined ? null : Number(main);
  const b = retake === null || retake === undefined ? null : Number(retake);

  if (a === null && b === null) return null;
  if (a === null) return Number.isNaN(b) ? null : b;
  if (b === null) return Number.isNaN(a) ? null : a;

  if (Number.isNaN(a) && Number.isNaN(b)) return null;
  if (Number.isNaN(a)) return b;
  if (Number.isNaN(b)) return a;
  return Math.max(a, b);
}

function normalizeMeta(q) {
  const academicYear = (q.academicYear || "").trim();
  const classId = (q.classId || "").trim();
  const semester = (q.semester || "").trim(); // S1/S2
  const examType = (q.examType || "").trim(); // CC/SN
  const subjectId = (q.subjectId || "").trim();
  const subjectLabel = (q.subjectLabel || "").trim();

  const scaleMax =
    q.scaleMax !== undefined && q.scaleMax !== ""
      ? Number(q.scaleMax)
      : 20;

  return {
    academicYear,
    classId,
    semester,
    examType,
    subjectId,
    subjectLabel,
    scaleMax: Number.isNaN(scaleMax) ? 20 : scaleMax,
  };
}

function validateMeta(meta) {
  if (!meta.academicYear) return "academicYear requis.";
  if (!meta.classId) return "classId requis.";
  if (!meta.semester || !["S1", "S2"].includes(meta.semester)) return "semester invalide (S1 ou S2).";
  if (!meta.examType || !["CC", "SN"].includes(meta.examType)) return "examType invalide (CC ou SN).";
  if (!meta.subjectId) return "subjectId requis.";
  if (!meta.scaleMax || Number(meta.scaleMax) <= 0) return "scaleMax invalide.";
  return null;
}

function normalizeMode(raw) {
  const m = String(raw || "").trim().toLowerCase();
  if (m === "main" || m === "principale") return "main";
  if (m === "retake" || m === "rattrapage") return "retake";
  return "main";
}

/**
 * GET /notes/sheet
 * Query:
 *  academicYear, classId, semester(S1/S2), examType(CC/SN), subjectId, subjectLabel?
 * Retour:
 *  { sheet }
 */
router.get("/sheet", async (req, res) => {
  try {
    const meta = normalizeMeta(req.query);
    const err = validateMeta(meta);
    if (err) return res.status(400).json({ error: err });

    const sheetId = buildSheetId(meta);
    const ref = db.collection(SHEETS_COL).doc(sheetId);
    const snap = await ref.get();

    if (!snap.exists) {
      const now = new Date();
      const doc = {
        ...meta,
        id: sheetId,
        locked: false,
        lockedAt: null,
        createdAt: now,
        updatedAt: now,
        entries: {}, // map par studentKey
      };
      await ref.set(doc);
      return res.json({ sheet: doc });
    }

    const data = snap.data() || {};

    // Mise à jour douce du subjectLabel si fourni
    if (meta.subjectLabel && (!data.subjectLabel || data.subjectLabel !== meta.subjectLabel)) {
      await ref.update({ subjectLabel: meta.subjectLabel, updatedAt: new Date() });
      data.subjectLabel = meta.subjectLabel;
    }

    return res.json({ sheet: { id: sheetId, ...data } });
  } catch (e) {
    console.error("GET /notes/sheet error", e);
    return res.status(500).json({ error: "Erreur serveur." });
  }
});

/**
 * POST /notes/sheet/save
 * Body:
 *  academicYear, classId, semester, examType, subjectId, subjectLabel, scaleMax,
 *  mode: "main" | "retake"
 *  notes: [{ studentId, matricule, fullName, value }]   // ✅ value attendu
 *
 * Compat:
 *  - si le front envoie "note" au lieu de "value", on accepte aussi
 *  - si le front envoie "sessionType": "main"|"rattrapage", on le mappe
 *
 * Règles:
 *  - si sheet.locked et mode="main" => refuse
 *  - final = max(main, retake)
 */
router.post("/sheet/save", async (req, res) => {
  try {
    const b = req.body || {};
    const meta = normalizeMeta(b);
    const err = validateMeta(meta);
    if (err) return res.status(400).json({ error: err });

    const mode = normalizeMode(b.mode || b.sessionType || "main");
    if (!["main", "retake"].includes(mode)) {
      return res.status(400).json({ error: "mode invalide (main|retake)." });
    }

    const notes = Array.isArray(b.notes) ? b.notes : [];
    if (notes.length === 0) return res.status(400).json({ error: "Aucune note fournie." });

    const sheetId = buildSheetId(meta);
    const ref = db.collection(SHEETS_COL).doc(sheetId);
    const snap = await ref.get();

    let sheet = null;
    const now = new Date();

    if (!snap.exists) {
      sheet = {
        ...meta,
        id: sheetId,
        locked: false,
        lockedAt: null,
        createdAt: now,
        updatedAt: now,
        entries: {},
      };
      await ref.set(sheet);
    } else {
      sheet = snap.data() || {};
      sheet.id = sheetId;
    }

    if (sheet.locked && mode === "main") {
      return res.status(403).json({
        error: "Fiche verrouillée : impossible de modifier les notes principales.",
      });
    }

    const scaleMax = Number(meta.scaleMax) || 20;

    const entries = sheet.entries || {};
    for (const n of notes) {
      const studentId = (n.studentId || "").toString().trim();
      const matricule = (n.matricule || "").toString().trim();
      const fullName = (n.fullName || "").toString().trim();

      // clé stable: priorité studentId, sinon matricule
      const key = studentId || matricule;
      if (!key) continue;

      // ✅ accepte value ou note
      let value = n.value;
      if (value === undefined) value = n.note;

      if (value === null || value === undefined || value === "") {
        value = null;
      } else {
        const num = Number(value);
        if (Number.isNaN(num)) continue;
        if (num < 0 || num > scaleMax) continue;
        value = num;
      }

      const prev = entries[key] || {
        studentId: studentId || null,
        matricule: matricule || null,
        fullName: fullName || null,
        main: null,
        retake: null,
        final: null,
        mention: "—",
        status: "—",
        updatedAt: now,
      };

      if (!prev.studentId && studentId) prev.studentId = studentId;
      if (!prev.matricule && matricule) prev.matricule = matricule;
      if (!prev.fullName && fullName) prev.fullName = fullName;

      if (mode === "main") {
        prev.main = value;
      } else {
        prev.retake = value;
      }

      const finalNote = bestOf(prev.main, prev.retake);
      prev.final = finalNote;
      prev.mention = computeMention(finalNote);
      prev.status = computeStatus(finalNote);
      prev.updatedAt = now;

      entries[key] = prev;
    }

    const updateDoc = {
      subjectLabel: meta.subjectLabel || sheet.subjectLabel || "",
      scaleMax: scaleMax,
      entries,
      updatedAt: now,
    };

    await ref.set({ ...sheet, ...updateDoc }, { merge: true });

    const fresh = await ref.get();
    return res.json({ sheet: { id: sheetId, ...(fresh.data() || {}) } });
  } catch (e) {
    console.error("POST /notes/sheet/save error", e);
    return res.status(500).json({ error: "Erreur serveur." });
  }
});

/**
 * POST /notes/sheet/lock
 * Body:
 *  academicYear, classId, semester, examType, subjectId, subjectLabel, scaleMax
 *
 * Verrouille la fiche principale (session principale).
 */
router.post("/sheet/lock", async (req, res) => {
  try {
    const meta = normalizeMeta(req.body || {});
    const err = validateMeta(meta);
    if (err) return res.status(400).json({ error: err });

    const sheetId = buildSheetId(meta);
    const ref = db.collection(SHEETS_COL).doc(sheetId);
    const snap = await ref.get();

    const now = new Date();

    if (!snap.exists) {
      const doc = {
        ...meta,
        id: sheetId,
        locked: true,
        lockedAt: now,
        createdAt: now,
        updatedAt: now,
        entries: {},
      };
      await ref.set(doc);
      return res.json({ sheet: doc });
    }

    const data = snap.data() || {};
    if (data.locked) {
      return res.json({ sheet: { id: sheetId, ...data } });
    }

    await ref.update({
      locked: true,
      lockedAt: now,
      updatedAt: now,
      subjectLabel: meta.subjectLabel || data.subjectLabel || "",
      scaleMax: Number(meta.scaleMax) || data.scaleMax || 20,
    });

    const fresh = await ref.get();
    return res.json({ sheet: { id: sheetId, ...(fresh.data() || {}) } });
  } catch (e) {
    console.error("POST /notes/sheet/lock error", e);
    return res.status(500).json({ error: "Erreur serveur." });
  }
});

/**
 * (Optionnel) alias compat si jamais un ancien front appelle encore:
 * - POST /notes/save
 * - POST /notes/lock
 *
 * On redirige vers les handlers sheet/* (sans changer la logique).
 */
router.post("/save", (req, res, next) => {
  req.url = "/sheet/save";
  next();
});
router.post("/lock", (req, res, next) => {
  req.url = "/sheet/lock";
  next();
});

module.exports = router;
