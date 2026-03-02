// routes/migrations.js
const express = require("express");
const router = express.Router();
const { db } = require("../src/firebase");

const {
  cleanStr,
  normalizeAcademicYear,
  normalizeSemester,
  normalizeExamType,
  buildSheetId,
  hasFilledEntries,
  loadSheet,
} = require("../utils/notesConflicts");

// Réutilise le mapping anonymat
async function loadAnonMapByExamId(examId) {
  const id = cleanStr(examId);
  const anonToStudent = new Map();
  const studentToAnon = new Map();

  if (!id) return { anonToStudent, studentToAnon };

  let snap = await db
    .collection("evaluation_session_anonymats")
    .where("sessionId", "==", id)
    .limit(8000)
    .get();

  if (snap.empty) {
    snap = await db
      .collection("evaluation_session_anonymats")
      .where("examId", "==", id)
      .limit(8000)
      .get();
  }

  snap.forEach((d) => {
    const x = d.data() || {};
    const anonCode = cleanStr(x.anonCode);
    const studentId = cleanStr(x.studentId);
    if (!anonCode || !studentId) return;
    anonToStudent.set(anonCode, studentId);
    studentToAnon.set(studentId, anonCode);
  });

  return { anonToStudent, studentToAnon };
}

async function loadStudentsMatriculeMap(classId, academicYear) {
  // Pour gérer le cas où la sheet nominative a des keys=matricule
  // On construit matricule -> studentId
  const cls = cleanStr(classId);
  const ay = normalizeAcademicYear(academicYear);
  const map = new Map();

  // On filtre côté code: "students" chez toi semble plus complexe,
  // mais ici on prend large et on limite à 5000.
  const snap = await db.collection("students").where("academicYear", "==", ay).limit(5000).get();
  snap.forEach((doc) => {
    const s = doc.data() || {};
    // On garde seulement ceux dont le classId correspond exactement (si tu stockes classId sur student)
    // Si tu ne stockes PAS classId sur student, ce map peut être incomplet.
    if (cleanStr(s.classId) && cleanStr(s.classId) !== cls) return;

    const matricule = cleanStr(s.matricule);
    if (!matricule) return;
    map.set(matricule, doc.id);
  });

  return map;
}

/**
 * POST /migrations/notes-to-anonymous
 *
 * But:
 * - Copier une sheet nominative (sans examId) vers une sheet anonyme (avec examId)
 * - keys source: studentId OR matricule
 * - keys cible: anonCode (via mapping examId)
 *
 * body:
 * {
 *   academicYear, classId, semester, examType,
 *   subjectId, subjectCode, subjectLabel,
 *   examId,
 *   lockSource?: true|false (default true)
 *   overwriteTarget?: true|false (default false)  // refuse si target déjà remplie
 * }
 */
router.post("/notes-to-anonymous", async (req, res) => {
  try {
    const b = req.body || {};
    const academicYear = normalizeAcademicYear(b.academicYear);
    const classId = cleanStr(b.classId);
    const semester = normalizeSemester(b.semester);
    const examType = normalizeExamType(b.examType);
    const subjectId = cleanStr(b.subjectId);
    const subjectCode = cleanStr(b.subjectCode);
    const subjectLabel = cleanStr(b.subjectLabel) || null;
    const examId = cleanStr(b.examId);

    const lockSource = b.lockSource !== undefined ? !!b.lockSource : true;
    const overwriteTarget = !!b.overwriteTarget;

    if (!academicYear || !classId || !semester || !examType || !subjectId || !subjectCode || !examId) {
      return res.status(400).json({ error: "Paramètres manquants (academicYear/classId/semester/examType/subjectId/subjectCode/examId)." });
    }

    // 1) Charger mapping anonymats
    const { studentToAnon } = await loadAnonMapByExamId(examId);
    if (studentToAnon.size === 0) {
      return res.status(400).json({
        error: "Aucun anonymat trouvé pour examId. Génère d'abord les anonymats dans Anonymats.",
      });
    }

    // 2) Charger sheet source nominative (sans examId)
    const sourceSheetId = buildSheetId({
      academicYear,
      classId,
      semester,
      examType,
      subjectId,
      evaluationId: null,
      examId: null,
    });

    const source = await loadSheet(db, sourceSheetId);
    if (!source) {
      return res.status(404).json({ error: "Sheet nominative source introuvable." });
    }
    if (!hasFilledEntries(source.entries)) {
      return res.status(400).json({ error: "Sheet nominative source vide (aucune note à migrer)." });
    }

    // 3) Charger/valider sheet cible anonyme (avec examId)
    const targetSheetId = buildSheetId({
      academicYear,
      classId,
      semester,
      examType,
      subjectId,
      evaluationId: null,
      examId,
    });

    const targetRef = db.collection("note_sheets").doc(targetSheetId);
    const targetSnap = await targetRef.get();
    const target = targetSnap.exists ? (targetSnap.data() || {}) : null;

    if (target && hasFilledEntries(target.entries) && !overwriteTarget) {
      return res.status(409).json({
        error: "Sheet anonyme cible contient déjà des notes. Refus migration (overwriteTarget=false).",
        conflict: true,
        targetSheetId,
      });
    }

    // 4) Préparer matricule->studentId (si besoin)
    const matriculeToStudent = await loadStudentsMatriculeMap(classId, academicYear);

    // 5) Construire entries anonymes
    const srcEntries = source.entries || {};
    const outEntries = {};
    let migrated = 0;
    let skippedNoAnon = 0;

    for (const key of Object.keys(srcEntries)) {
      const e = srcEntries[key] || {};
      let studentId = cleanStr(e.studentId);

      // si pas studentId dans entry, essayer key comme studentId puis matricule
      if (!studentId) {
        // si key ressemble à un docId Firestore (pas fiable), on essaye direct
        if (cleanStr(key)) studentId = cleanStr(key);
      }

      // si ça ne mappe pas, essayer matricule -> studentId
      if (studentId && !studentToAnon.get(studentId)) {
        const maybeMat = cleanStr(e.matricule) || cleanStr(key);
        const sid = matriculeToStudent.get(maybeMat);
        if (sid) studentId = sid;
      }

      const anonCode = studentToAnon.get(studentId);
      if (!anonCode) {
        skippedNoAnon++;
        continue;
      }

      outEntries[anonCode] = {
        anonCode,
        studentId: studentId || null,
        // anti fuite
        matricule: null,
        fullName: null,

        main: e.main ?? null,
        retake: e.retake ?? null,
        final: e.final ?? null,
        mention: e.mention ?? "—",
        status: e.status ?? "—",

        updatedAt: new Date(),
      };

      migrated++;
    }

    // 6) Ecrire sheet cible + option lock source
    const now = new Date();
    const targetDoc = {
      id: targetSheetId,
      academicYear,
      classId,
      semester,
      examType,
      subjectId,
      subjectCode,
      subjectLabel,

      isAnonymous: true,
      examId,

      locked: false,
      lockedAt: null,

      entries: outEntries,
      updatedAt: now,
      createdAt: target && target.createdAt ? target.createdAt : now,
    };

    await targetRef.set(targetDoc, { merge: true });

    // lock source si demandé
    if (lockSource) {
      await db.collection("note_sheets").doc(sourceSheetId).set(
        {
          locked: true,
          lockedAt: now,
          updatedAt: now,
        },
        { merge: true }
      );
    }

    return res.json({
      ok: true,
      migrated,
      skippedNoAnon,
      sourceSheetId,
      targetSheetId,
      lockedSource: lockSource,
    });
  } catch (e) {
    console.error("POST /migrations/notes-to-anonymous error", e);
    return res.status(500).json({ error: e.message || "Erreur serveur." });
  }
});

module.exports = router;