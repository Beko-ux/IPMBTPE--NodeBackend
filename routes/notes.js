// routes/notes.js
const express = require("express");
const router = express.Router();
const { db } = require("../src/firebase");

/**
 * ------------------------------------------------------------
 * 1) COMPAT: POST /notes  (enregistrer UNE note)
 *    -> on fait un UPSERT stable dans la collection "notes"
 * ------------------------------------------------------------
 */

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

function safePart(v) {
  return String(v || "")
    .trim()
    .replace(/[\/\\?#\[\]]/g, "_")
    .replace(/\s+/g, "_");
}

// classId composite attendu: academicYear|filiere|specialiteCode|optionCode|cycle|studyYear
function parseCompositeClassId(classId) {
  const raw = cleanStr(classId);
  if (!raw) return null;

  const parts = raw.split("|");
  if (parts.length < 6) return null;

  const [academicYear, filiere, specialiteCode, optionCode, cycle, studyYear] =
    parts;

  return {
    academicYear: normalizeAcademicYear(academicYear),
    filiere: cleanStr(filiere),
    specialiteCode: cleanStr(specialiteCode),
    optionCode: cleanStr(optionCode),
    cycle: cleanStr(cycle),
    studyYear: cleanStr(studyYear),
  };
}

function normalizeKey(str) {
  return cleanStr(str)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

// Id stable pour éviter doublons lors des mises à jour
function buildNoteDocId({
  academicYear,
  classId,
  semester,
  exam,
  session,
  subjectCode,
  studentId,
}) {
  return [
    safePart(academicYear),
    safePart(classId),
    safePart(semester),
    safePart(exam),
    safePart(session),
    safePart(subjectCode),
    safePart(studentId),
  ].join("__");
}

// Charge le catalogue des codes UE (subjects_catalog) => resolve(label) -> code
async function loadCatalogResolver({ studyYear, cycle }) {
  const snap = await db
    .collection("subjects_catalog")
    .orderBy("updatedAt", "desc")
    .limit(5000)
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

function toSessionLabelFromMode(mode) {
  return mode === "retake" ? "Rattrapage" : "Principale";
}

function normalizeMode(raw) {
  const m = String(raw || "").trim().toLowerCase();
  if (m === "main" || m === "principale") return "main";
  if (m === "retake" || m === "rattrapage") return "retake";
  return "main";
}

function normalizeNumber(value, scaleMax = 20) {
  if (value === null || value === undefined || value === "") return null;
  const num = Number(value);
  if (Number.isNaN(num)) return null;
  if (num < 0 || num > Number(scaleMax)) return null;
  return num;
}

// UPSERT d'une note dans la collection "notes"
async function upsertSingleNote({
  studentId,
  classId,
  academicYear,
  semester,
  exam,
  session,
  subjectCode,
  subjectLabel,
  subjectId,
  value,
}) {
  const ay = normalizeAcademicYear(academicYear);
  const docId = buildNoteDocId({
    academicYear: ay,
    classId,
    semester,
    exam,
    session,
    subjectCode,
    studentId,
  });

  const noteDoc = {
    studentId,
    classId,
    academicYear: ay,
    semester,
    exam,
    session,
    subjectCode,
    subjectLabel: subjectLabel || null,
    subjectId: subjectId || null,
    value: value === undefined ? null : value, // number ou null
    updatedAt: new Date().toISOString(),
  };

  // createdAt seulement si nouveau doc
  const ref = db.collection("notes").doc(docId);
  const snap = await ref.get();
  if (!snap.exists) {
    noteDoc.createdAt = new Date().toISOString();
  }

  await ref.set(noteDoc, { merge: true });
  return { id: docId };
}

// --------- POST /notes (compat) ----------
router.post("/", async (req, res) => {
  try {
    const b = req.body || {};

    const studentId = cleanStr(b.studentId);
    const classId = cleanStr(b.classId);
    const academicYear = normalizeAcademicYear(b.academicYear);
    const semester = cleanStr(b.semester);
    const exam = cleanStr(b.exam);
    const session = cleanStr(b.session);
    const subjectCode = cleanStr(b.subjectCode);
    const subjectLabel = cleanStr(b.subjectLabel) || null;
    const subjectId = cleanStr(b.subjectId) || null;
    const value = b.value;

    if (
      !studentId ||
      !classId ||
      !academicYear ||
      !semester ||
      !exam ||
      !session ||
      !subjectCode
    ) {
      return res.status(400).json({ error: "Champs requis manquants." });
    }

    const num = normalizeNumber(value, 20); // par défaut /20
    await upsertSingleNote({
      studentId,
      classId,
      academicYear,
      semester,
      exam,
      session,
      subjectCode,
      subjectLabel,
      subjectId,
      value: num,
    });

    return res.json({ success: true });
  } catch (err) {
    console.error("POST /notes error:", err);
    return res.status(500).json({ error: err.message });
  }
});

/**
 * ------------------------------------------------------------
 * 2) SYSTEME FICHES: note_sheets
 *    GET /notes/sheet
 *    POST /notes/sheet/save
 *    POST /notes/sheet/lock
 *
 *    ✅ CORRECTION: /sheet/save synchronise aussi vers "notes"
 * ------------------------------------------------------------
 */

const SHEETS_COL = "note_sheets";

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
  const academicYear = normalizeAcademicYear(q.academicYear);
  const classId = cleanStr(q.classId);
  const semester = cleanStr(q.semester); // S1/S2
  const examType = cleanStr(q.examType); // CC/SN
  const subjectId = cleanStr(q.subjectId);
  const subjectLabel = cleanStr(q.subjectLabel);
  const subjectCode = cleanStr(q.subjectCode); // ✅ ajouté

  const scaleMax =
    q.scaleMax !== undefined && q.scaleMax !== "" ? Number(q.scaleMax) : 20;

  return {
    academicYear,
    classId,
    semester,
    examType,
    subjectId,
    subjectLabel,
    subjectCode, // ✅ ajouté
    scaleMax: Number.isNaN(scaleMax) ? 20 : scaleMax,
  };
}

function validateMeta(meta) {
  if (!meta.academicYear) return "academicYear requis.";
  if (!meta.classId) return "classId requis.";
  if (!meta.semester || !["S1", "S2"].includes(meta.semester))
    return "semester invalide (S1 ou S2).";
  if (!meta.examType || !["CC", "SN", "EXAMEN"].includes(meta.examType))
    return "examType invalide (CC, SN ou EXAMEN).";
  if (!meta.subjectId) return "subjectId requis.";
  if (!meta.scaleMax || Number(meta.scaleMax) <= 0) return "scaleMax invalide.";
  return null;
}

/**
 * GET /notes/sheet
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
        entries: {},
      };
      await ref.set(doc);
      return res.json({ sheet: doc });
    }

    const data = snap.data() || {};

    // Mise à jour douce du subjectLabel / subjectCode si fourni
    const patch = {};
    if (meta.subjectLabel && (!data.subjectLabel || data.subjectLabel !== meta.subjectLabel)) {
      patch.subjectLabel = meta.subjectLabel;
      data.subjectLabel = meta.subjectLabel;
    }
    if (meta.subjectCode && (!data.subjectCode || data.subjectCode !== meta.subjectCode)) {
      patch.subjectCode = meta.subjectCode;
      data.subjectCode = meta.subjectCode;
    }
    if (Object.keys(patch).length) {
      patch.updatedAt = new Date();
      await ref.update(patch);
    }

    return res.json({ sheet: { id: sheetId, ...data } });
  } catch (e) {
    console.error("GET /notes/sheet error", e);
    return res.status(500).json({ error: "Erreur serveur." });
  }
});

/**
 * POST /notes/sheet/save
 * ✅ + sync automatique vers "notes"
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

    const notesArr = Array.isArray(b.notes) ? b.notes : [];
    if (notesArr.length === 0)
      return res.status(400).json({ error: "Aucune note fournie." });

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
    for (const n of notesArr) {
      const studentId = cleanStr(n.studentId);
      const matricule = cleanStr(n.matricule);
      const fullName = cleanStr(n.fullName);

      const key = studentId || matricule;
      if (!key) continue;

      // accepte value ou note
      let value = n.value;
      if (value === undefined) value = n.note;

      const num = normalizeNumber(value, scaleMax);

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

      if (mode === "main") prev.main = num;
      else prev.retake = num;

      const finalNote = bestOf(prev.main, prev.retake);
      prev.final = finalNote;
      prev.mention = computeMention(finalNote);
      prev.status = computeStatus(finalNote);
      prev.updatedAt = now;

      entries[key] = prev;
    }

    const updateDoc = {
      subjectLabel: meta.subjectLabel || sheet.subjectLabel || "",
      subjectCode: meta.subjectCode || sheet.subjectCode || "", // ✅ ajouté
      scaleMax: scaleMax,
      entries,
      updatedAt: now,
    };

    await ref.set({ ...sheet, ...updateDoc }, { merge: true });

    /**
     * ------------------------------------------------------------
     * ✅ SYNC VERS "notes" (pour la matrice /class-reports/notes-matrix)
     * ------------------------------------------------------------
     *
     * La matrice utilise:
     *  academicYear, classId, semester, exam, session, subjectCode, studentId, value
     *
     * Ici:
     *  exam = meta.examType
     *  session = (mode main=>Principale, retake=>Rattrapage)
     *  value = note de la session (main ou retake)
     */

    // Résolution du subjectCode :
    // 1) si front l'envoie -> meta.subjectCode
    // 2) sinon tentative via subjects_catalog avec classId composite
    let subjectCode = cleanStr(meta.subjectCode);
    if (!subjectCode && meta.subjectLabel) {
      const ck = parseCompositeClassId(meta.classId);
      const studyYear = ck ? Number(ck.studyYear) : 0;
      const cycle = ck ? ck.cycle : null;

      if (studyYear && !Number.isNaN(studyYear)) {
        const resolve = await loadCatalogResolver({ studyYear, cycle });
        subjectCode = resolve(meta.subjectLabel) || "";
      }
    }

    // Si toujours pas de code, on ne peut pas remplir la matrice (elle indexe par code)
    // => on ne casse pas, mais on avertit dans console
    if (!subjectCode) {
      console.warn(
        "[notes/sheet/save] subjectCode introuvable => matrice restera vide pour cette matière. Envoie subjectCode depuis le front."
      );
    } else {
      const sessionLabel = toSessionLabelFromMode(mode);

      // UPSERT par étudiant
      const batch = db.batch();

      for (const n of notesArr) {
        const studentId = cleanStr(n.studentId);
        if (!studentId) continue;

        // value session (main/retake) => ce que la matrice doit afficher
        let rawVal = n.value;
        if (rawVal === undefined) rawVal = n.note;

        const num = normalizeNumber(rawVal, scaleMax); // number ou null

        const docId = buildNoteDocId({
          academicYear: meta.academicYear,
          classId: meta.classId,
          semester: meta.semester,
          exam: meta.examType,
          session: sessionLabel,
          subjectCode,
          studentId,
        });

        const refNote = db.collection("notes").doc(docId);

        const noteDoc = {
          studentId,
          classId: meta.classId,
          academicYear: meta.academicYear,
          semester: meta.semester,
          exam: meta.examType,
          session: sessionLabel,
          subjectCode,
          subjectLabel: meta.subjectLabel || null,
          subjectId: meta.subjectId || null,
          value: num, // number ou null => la matrice affichera vide si null
          updatedAt: new Date().toISOString(),
          // createdAt mis seulement si doc n'existe pas (on laisse Firestore le garder si déjà présent)
        };

        batch.set(refNote, noteDoc, { merge: true });
      }

      await batch.commit();
    }

    const fresh = await ref.get();
    return res.json({ sheet: { id: sheetId, ...(fresh.data() || {}) } });
  } catch (e) {
    console.error("POST /notes/sheet/save error", e);
    return res.status(500).json({ error: "Erreur serveur." });
  }
});

/**
 * POST /notes/sheet/lock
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
      subjectCode: meta.subjectCode || data.subjectCode || "",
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
 * Aliases compat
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
