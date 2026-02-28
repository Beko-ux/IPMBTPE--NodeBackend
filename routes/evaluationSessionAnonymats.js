// routes/evaluationSessionAnonymats.js
const express = require("express");
const router = express.Router();
const { db } = require("../src/firebase");

const SESS_COL = "evaluation_sessions";
const ITEMS_COL = "evaluation_session_items";
const ANON_COL = "evaluation_session_anonymats";
const EVALS_COL = "evaluations"; // ✅ fallback source of truth (UI "ECUE ANONYME")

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
function normalizeSemester(s) {
  const v = cleanStr(s).toUpperCase();
  return v === "S1" || v === "S2" ? v : "S1";
}
function normalizeExamType(s) {
  const v = cleanStr(s).toUpperCase();
  return ["CC", "SN", "EXAMEN"].includes(v) ? v : "SN";
}

function padNum(n, width = 3) {
  const s = String(n);
  return s.length >= width ? s : "0".repeat(width - s.length) + s;
}
function buildAnonCode(prefix, n, width = 3) {
  return `${prefix}${padNum(n, width)}`;
}
function shuffleInPlace(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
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

async function loadSessionOrFail(sessionId) {
  const ref = db.collection(SESS_COL).doc(cleanStr(sessionId));
  const snap = await ref.get();
  if (!snap.exists) return null;
  return { id: snap.id, ...(snap.data() || {}) };
}

/**
 * ✅ Source de vérité "safe":
 * - 1) on check d'abord evaluation_session_items.isAnonymous=true
 * - 2) si absent/non synchronisé -> fallback sur collection evaluations.isAnonymous=true
 *    (celle qui sert à remplir la table "ECUE de l’évaluation")
 */
async function hasAnonymousEnabledForSession(sess) {
  if (!sess?.id) return false;

  // 1) check items (si ta logique est déjà là)
  try {
    const snapItems = await db
      .collection(ITEMS_COL)
      .where("sessionId", "==", cleanStr(sess.id))
      .where("isAnonymous", "==", true)
      .limit(1)
      .get();

    if (!snapItems.empty) return true;
  } catch (_e) {
    // ignore, on fallback
  }

  // 2) fallback sur evaluations (cohérent avec /evaluations/subjects)
  const academicYear = normalizeAcademicYear(sess.academicYear);
  const classId = cleanStr(sess.classId);
  const semester = normalizeSemester(sess.semester);
  const examType = normalizeExamType(sess.examType);
  const sessionName = cleanStr(sess.name || sess.sessionName || "");

  if (!academicYear || !classId || !semester || !examType || !sessionName) {
    return false;
  }

  // On essaie sessionName (souvent "sessionName" dans evaluations)
  // puis fallback "name" si ton schéma est différent.
  let snap = await db
    .collection(EVALS_COL)
    .where("academicYear", "==", academicYear)
    .where("classId", "==", classId)
    .where("semester", "==", semester)
    .where("examType", "==", examType)
    .where("sessionName", "==", sessionName)
    .where("isAnonymous", "==", true)
    .limit(1)
    .get();

  if (!snap.empty) return true;

  snap = await db
    .collection(EVALS_COL)
    .where("academicYear", "==", academicYear)
    .where("classId", "==", classId)
    .where("semester", "==", semester)
    .where("examType", "==", examType)
    .where("name", "==", sessionName)
    .where("isAnonymous", "==", true)
    .limit(1)
    .get();

  return !snap.empty;
}

async function findSessionByContext({
  academicYear,
  classId,
  semester,
  examType,
  sessionName,
}) {
  const yearNorm = normalizeAcademicYear(academicYear);
  const semNorm = normalizeSemester(semester);
  const typeNorm = normalizeExamType(examType);
  const nameNorm = cleanStr(sessionName);

  const snap = await db
    .collection(SESS_COL)
    .where("academicYear", "==", yearNorm)
    .where("classId", "==", cleanStr(classId))
    .where("semester", "==", semNorm)
    .where("examType", "==", typeNorm)
    .where("name", "==", nameNorm)
    .limit(1)
    .get();

  if (snap.empty) return null;
  const d = snap.docs[0];
  return { id: d.id, ...(d.data() || {}) };
}

async function listStudentsForClassId(classId) {
  const ck = parseCompositeClassId(classId);
  if (!ck) return [];

  const snap = await db
    .collection("students")
    .where("academicYear", "==", ck.academicYear)
    .limit(5000)
    .get();

  const out = [];
  snap.forEach((doc) => {
    const s = doc.data() || {};
    if (cleanStr(s.filiere) !== ck.filiere) return;
    if (cleanStr(s.specialiteCode) !== ck.specialiteCode) return;
    if (cleanStr(s.optionCode) !== ck.optionCode) return;
    if (cleanStr(s.cycle) !== ck.cycle) return;
    if (cleanStr(String(s.studyYear ?? "")) !== ck.studyYear) return;

    const ln = cleanStr(s.lastName).toUpperCase();
    const fn = cleanStr(s.firstName);
    const fullName = (`${ln} ${fn}`).trim() || cleanStr(s.fullName);

    out.push({
      id: doc.id,
      matricule: cleanStr(s.matricule),
      fullName,
      lastName: cleanStr(s.lastName),
      firstName: cleanStr(s.firstName),
    });
  });

  return out;
}

async function loadExistingMap(sessionId) {
  const snap = await db
    .collection(ANON_COL)
    .where("sessionId", "==", cleanStr(sessionId))
    .limit(8000)
    .get();

  const byStudentId = new Map(); // studentId -> anonCode
  const byAnonCode = new Map(); // anonCode -> studentId

  snap.forEach((d) => {
    const x = d.data() || {};
    const studentId = cleanStr(x.studentId);
    const anonCode = cleanStr(x.anonCode);
    if (studentId) byStudentId.set(studentId, anonCode);
    if (anonCode) byAnonCode.set(anonCode, studentId);
  });

  return { byStudentId, byAnonCode };
}

/**
 * GET /evaluation-session-anonymats/context?academicYear&classId&semester&examType&sessionName
 * => { exists, examId, locked, hasAnonymous }
 */
router.get("/context", async (req, res) => {
  try {
    const academicYear = req.query.academicYear;
    const classId = req.query.classId;
    const semester = req.query.semester;
    const examType = req.query.examType;
    const sessionName = req.query.sessionName;

    if (!academicYear || !classId || !semester || !examType || !sessionName) {
      return res.status(400).json({ error: "Paramètres manquants." });
    }

    const sess = await findSessionByContext({
      academicYear,
      classId,
      semester,
      examType,
      sessionName,
    });

    if (!sess?.id) {
      return res.json({
        exists: false,
        examId: null,
        locked: false,
        hasAnonymous: false,
      });
    }

    const hasAnon = await hasAnonymousEnabledForSession(sess);

    return res.json({
      exists: true,
      examId: sess.id,
      locked: !!sess.anonymatsLocked,
      hasAnonymous: hasAnon,
    });
  } catch (e) {
    console.error("GET /evaluation-session-anonymats/context error", e);
    return res.status(500).json({ error: e.message || "Erreur serveur." });
  }
});

/**
 * GET /evaluation-session-anonymats?examId=...&includeStudents=0|1
 * ✅ IMPORTANT:
 * - Recharger/afficher la liste même si verrouillé
 * - Donc GET est TOUJOURS autorisé
 */
router.get("/", async (req, res) => {
  try {
    const examId = cleanStr(req.query.examId);
    const includeStudents =
      req.query.includeStudents === "1" ||
      req.query.includeStudents === "true" ||
      req.query.includeStudents === "yes";

    if (!examId) return res.status(400).json({ error: "examId requis." });

    const sess = await loadSessionOrFail(examId);
    if (!sess) return res.status(404).json({ error: "Session introuvable." });

    const locked = !!sess.anonymatsLocked;

    const snap = await db
      .collection(ANON_COL)
      .where("sessionId", "==", examId)
      .limit(8000)
      .get();

    const rows = [];
    const studentIds = [];

    snap.forEach((d) => {
      const x = d.data() || {};
      const anonCode = cleanStr(x.anonCode);
      const studentId = cleanStr(x.studentId);
      if (!anonCode) return;

      rows.push({ anonCode, studentId: studentId || null });
      if (includeStudents && studentId) studentIds.push(studentId);
    });

    rows.sort((a, b) => String(a.anonCode).localeCompare(String(b.anonCode)));

    if (!includeStudents) {
      return res.json({
        anonymats: rows.map((r) => ({ anonCode: r.anonCode, studentId: r.studentId })),
        locked,
      });
    }

    // join students
    const studentsMap = new Map();
    for (let i = 0; i < studentIds.length; i += 400) {
      const chunk = studentIds.slice(i, i + 400);
      const refs = chunk.map((id) => db.collection("students").doc(id));
      const snaps = await db.getAll(...refs);

      for (const sSnap of snaps) {
        if (!sSnap.exists) continue;
        const s = sSnap.data() || {};
        const ln = cleanStr(s.lastName).toUpperCase();
        const fn = cleanStr(s.firstName);
        const fullName = (`${ln} ${fn}`).trim() || cleanStr(s.fullName);

        studentsMap.set(sSnap.id, {
          fullName,
          matricule: cleanStr(s.matricule),
        });
      }
    }

    const out = rows.map((r) => ({
      anonCode: r.anonCode,
      studentId: r.studentId,
      fullName: studentsMap.get(r.studentId)?.fullName || null,
      matricule: studentsMap.get(r.studentId)?.matricule || null,
    }));

    return res.json({ anonymats: out, locked });
  } catch (e) {
    console.error("GET /evaluation-session-anonymats error", e);
    return res.status(500).json({ error: e.message || "Erreur serveur." });
  }
});

/**
 * POST /evaluation-session-anonymats/generate
 * body: { examId, prefix="AT", force=false, startAt=101, width=3, mode="RANDOM|ASC|DESC", by="NAME|MATRICULE" }
 * ✅ si verrouillé => 423
 * ✅ IMPORTANT: utilise la même logique hasAnonymous que /context (fallback evaluations)
 */
router.post("/generate", async (req, res) => {
  try {
    const b = req.body || {};
    const examId = cleanStr(b.examId);
    const prefix = cleanStr(b.prefix) || "AT";
    const force = !!b.force;
    const startAt =
      b.startAt !== undefined && b.startAt !== "" ? Number(b.startAt) : 101;
    const width =
      b.width !== undefined && b.width !== "" ? Number(b.width) : 3;

    const mode = cleanStr(b.mode || "RANDOM").toUpperCase(); // RANDOM|ASC|DESC
    const by = cleanStr(b.by || "NAME").toUpperCase(); // NAME|MATRICULE

    if (!examId) return res.status(400).json({ error: "examId requis." });
    if (!Number.isFinite(startAt) || startAt < 0)
      return res.status(400).json({ error: "startAt invalide." });
    if (!Number.isFinite(width) || width < 1 || width > 6)
      return res.status(400).json({ error: "width invalide." });

    const sess = await loadSessionOrFail(examId);
    if (!sess) return res.status(404).json({ error: "Session introuvable." });

    if (sess.anonymatsLocked) {
      return res.status(423).json({
        error: "Anonymats verrouillés. Impossible de générer.",
        locked: true,
      });
    }

    const hasAnon = await hasAnonymousEnabledForSession(sess);
    if (!hasAnon) {
      return res.status(400).json({
        error:
          "Session trouvée, mais aucune ECUE n'est en mode ANONYME. Active l’anonymat dans Évaluations.",
      });
    }

    const classId = cleanStr(sess.classId);
    if (!classId)
      return res.status(400).json({ error: "classId manquant sur la session." });

    let students = await listStudentsForClassId(classId);
    const { byStudentId, byAnonCode } = await loadExistingMap(examId);

    // tri / ordre
    if (mode === "RANDOM") {
      students = shuffleInPlace([...students]);
    } else {
      const keyFn =
        by === "MATRICULE"
          ? (s) => cleanStr(s.matricule).toUpperCase()
          : (s) => cleanStr(s.fullName).toUpperCase();

      students = [...students].sort((a, b) => keyFn(a).localeCompare(keyFn(b)));
      if (mode === "DESC") students.reverse();
    }

    // assign
    const assignments = [];
    let seq = 0;

    for (const s of students) {
      let code = byStudentId.get(s.id) || "";

      if (force || !code) {
        let n = startAt + seq;
        code = buildAnonCode(prefix, n, width);

        // collision
        while (byAnonCode.has(code) && byAnonCode.get(code) !== s.id) {
          seq++;
          n = startAt + seq;
          code = buildAnonCode(prefix, n, width);
        }
      }

      byStudentId.set(s.id, code);
      byAnonCode.set(code, s.id);

      assignments.push({ studentId: s.id, anonCode: code });
      seq++;
    }

    // batch writes
    let saved = 0;
    for (let i = 0; i < assignments.length; i += 450) {
      const chunk = assignments.slice(i, i + 450);
      const batch = db.batch();

      for (const a of chunk) {
        const docId = `${examId}__${a.studentId}`;
        const ref = db.collection(ANON_COL).doc(docId);

        batch.set(
          ref,
          {
            sessionId: examId,
            classId,
            studentId: a.studentId,
            anonCode: a.anonCode,
            updatedAt: new Date(),
            createdAt: new Date(),
          },
          { merge: true }
        );
        saved++;
      }

      await batch.commit();
    }

    return res.json({
      ok: true,
      examId,
      totalStudents: students.length,
      saved,
      force,
      prefix,
      startAt,
      width,
      mode,
      by,
    });
  } catch (e) {
    console.error("POST /evaluation-session-anonymats/generate error", e);
    return res.status(500).json({ error: e.message || "Erreur serveur." });
  }
});

/**
 * POST /evaluation-session-anonymats/set
 * body: { examId, items: [{ studentId, anonCode }] }
 *
 * ✅ accepte réaffectations en bloc (swap)
 * ✅ si verrouillé => 423
 */
router.post("/set", async (req, res) => {
  try {
    const examId = cleanStr(req.body?.examId);
    const items = Array.isArray(req.body?.items) ? req.body.items : [];

    if (!examId) return res.status(400).json({ error: "examId requis." });
    if (!items.length) return res.status(400).json({ error: "items requis." });

    const sess = await loadSessionOrFail(examId);
    if (!sess) return res.status(404).json({ error: "Session introuvable." });

    if (sess.anonymatsLocked) {
      return res.status(423).json({
        error: "Anonymats verrouillés. Impossible d’enregistrer.",
        locked: true,
      });
    }

    const { byAnonCode } = await loadExistingMap(examId);

    // 1) doublons dans la requête
    const seenCodes = new Set();
    const plannedByStudentId = new Map();

    for (const it of items) {
      const studentId = cleanStr(it.studentId);
      const anonCode = cleanStr(it.anonCode);
      if (!studentId || !anonCode) {
        return res.status(400).json({ error: "studentId et anonCode requis." });
      }
      if (seenCodes.has(anonCode)) {
        return res
          .status(400)
          .json({ error: `Code en double dans la requête: ${anonCode}` });
      }
      seenCodes.add(anonCode);
      plannedByStudentId.set(studentId, anonCode);
    }

    // 2) unicité avec support “swap”
    for (const [studentId, anonCode] of plannedByStudentId.entries()) {
      const existingHolder = byAnonCode.get(anonCode);

      if (!existingHolder) continue;
      if (existingHolder === studentId) continue;

      const holderPlanned = plannedByStudentId.get(existingHolder);
      const holderWillMoveAway = holderPlanned && holderPlanned !== anonCode;

      if (!holderWillMoveAway) {
        return res.status(400).json({ error: `Code déjà utilisé: ${anonCode}` });
      }
    }

    // write
    const classId = cleanStr(sess.classId) || null;
    let saved = 0;

    for (let i = 0; i < items.length; i += 450) {
      const chunk = items.slice(i, i + 450);
      const batch = db.batch();

      for (const it of chunk) {
        const studentId = cleanStr(it.studentId);
        const anonCode = cleanStr(it.anonCode);

        const docId = `${examId}__${studentId}`;
        const ref = db.collection(ANON_COL).doc(docId);

        batch.set(
          ref,
          {
            sessionId: examId,
            classId,
            studentId,
            anonCode,
            updatedAt: new Date(),
            createdAt: new Date(),
          },
          { merge: true }
        );
        saved++;
      }

      await batch.commit();
    }

    return res.json({ ok: true, saved });
  } catch (e) {
    console.error("POST /evaluation-session-anonymats/set error", e);
    return res.status(500).json({ error: e.message || "Erreur serveur." });
  }
});

/**
 * POST /evaluation-session-anonymats/lock
 * body: { examId, lock: true|false }
 *
 * ✅ lock=true : empêche GENERATE/SET (écriture)
 * ✅ GET reste autorisé (recharger/voir/imprimer)
 */
router.post("/lock", async (req, res) => {
  try {
    const examId = cleanStr(req.body?.examId);
    const lock = req.body?.lock !== undefined ? !!req.body.lock : true;

    if (!examId) return res.status(400).json({ error: "examId requis." });

    const ref = db.collection(SESS_COL).doc(examId);
    const snap = await ref.get();
    if (!snap.exists)
      return res.status(404).json({ error: "Session introuvable." });

    await ref.set(
      {
        anonymatsLocked: lock,
        anonymatsLockedAt: lock ? new Date() : null,
      },
      { merge: true }
    );

    return res.json({ ok: true, examId, locked: lock });
  } catch (e) {
    console.error("POST /evaluation-session-anonymats/lock error", e);
    return res.status(500).json({ error: e.message || "Erreur serveur." });
  }
});

module.exports = router;