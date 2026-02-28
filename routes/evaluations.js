// routes/evaluations.js
const express = require("express");
const router = express.Router();

const firebase = require("../src/firebase");
const db = firebase.db || firebase;
const FieldValue =
  firebase.FieldValue ||
  (firebase.admin?.firestore ? firebase.admin.firestore.FieldValue : null);

// ------------------------------------------------------------
// Helpers
// ------------------------------------------------------------
const cleanStr = (x) => (x ?? "").toString().trim();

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

function normalizeLoose(str) {
  return cleanStr(str)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function stripQuotes(v) {
  const s = cleanStr(v);
  if (!s) return "";
  return s.replace(/^["']+/, "").replace(/["']+$/, "");
}

function buildClassKeyDC({ filiere, specialiteCode, studyYear, cycle }) {
  const f = stripQuotes(filiere);
  const sp = stripQuotes(specialiteCode);
  const y = stripQuotes(studyYear != null ? String(studyYear) : "");
  const c = stripQuotes(cycle || "");
  return `${f}::${sp}::${y}::${c}`;
}

function classKeyFromClientClassId(classId) {
  const raw = stripQuotes(classId);

  if (raw.includes("::")) return raw;

  if (raw.includes("|")) {
    const parts = raw.split("|").map((x) => stripQuotes(x));
    // [academicYear, filiere, specialiteCode, optionCode, cycle, studyYear]
    const filiere = parts[1] || "";
    const specialiteCode = parts[2] || "";
    const cycle = parts[4] || "";
    const studyYear = parts[5] || "";
    return buildClassKeyDC({ filiere, specialiteCode, studyYear, cycle });
  }

  return raw; // fallback (si classId est déjà un classKey simple)
}

function classKeyFromSubject(subject) {
  const filiere = stripQuotes(subject?.filiere);
  const specialiteCode = stripQuotes(subject?.specialiteCode);
  const studyYear = stripQuotes(
    subject?.studyYear != null ? String(subject.studyYear) : ""
  );
  const cycle = stripQuotes(subject?.cycle || "");
  return buildClassKeyDC({ filiere, specialiteCode, studyYear, cycle });
}

function subjectSemesterMode(subject) {
  return cleanStr(subject?.semesterMode || subject?.semester || "S1").toUpperCase();
}

function serverNow() {
  return FieldValue?.serverTimestamp ? FieldValue.serverTimestamp() : new Date();
}

function buildExamId({ yearNorm, typeNorm, semNorm, classKey, sessNorm }) {
  const sessKey = normalizeLoose(sessNorm);
  const classKeySlug = normalizeLoose(classKey);
  return `${yearNorm}__${typeNorm}__${semNorm}__${classKeySlug}__${sessKey}`;
}

// ------------------------------------------------------------
// GET /evaluations/subjects
// - charge subjects pour la classeKey + semestre
// - jointure via examId -> isAnonymous par subjectId
// ------------------------------------------------------------
router.get("/subjects", async (req, res) => {
  try {
    const { academicYear, classId, semester, examType, sessionName } = req.query;

    if (!academicYear || !classId || !semester || !examType) {
      return res.status(400).json({ error: "Paramètres contextuels manquants." });
    }

    const yearNorm = normalizeAcademicYear(academicYear);
    const semNorm = normalizeSemester(semester);
    const typeNorm = normalizeExamType(examType);
    const sessNorm = cleanStr(sessionName || "SESSION PRINCIPALE");
    const classKey = stripQuotes(classKeyFromClientClassId(classId));

    const examId = buildExamId({ yearNorm, typeNorm, semNorm, classKey, sessNorm });

    // 1) Charger subjects + filtre Node
    let snap;
    try {
      snap = await db
        .collection("subjects")
        .orderBy("createdAt", "desc")
        .limit(5000)
        .get();
    } catch {
      snap = await db.collection("subjects").limit(5000).get();
    }

    const subjects = [];
    for (const doc of snap.docs) {
      const s = doc.data() || {};
      if (!!s.isArchived) continue;

      const sKey = classKeyFromSubject(s);
      if (stripQuotes(sKey) !== stripQuotes(classKey)) continue;

      const mode = subjectSemesterMode(s);
      const matchSem = mode === "S1S2" || mode === semNorm;
      if (!matchSem) continue;

      subjects.push({
        id: doc.id,
        subjectId: doc.id,
        label: s.label || s.ueLabel || s.name || s.ecTitle || "Sans nom",
        code: s.subjectCode || s.ecueCode || s.code || doc.id,
        moduleCode: s.moduleCode || null,
        moduleLabel: s.moduleLabel || null,
        semesterMode: mode,
        filiere: s.filiere ?? null,
        specialiteCode: s.specialiteCode ?? null,
        studyYear: s.studyYear ?? null,
        cycle: s.cycle ?? null,
        isAnonymous: false,
      });
    }

    // 2) Charger evaluations (par examId)
    let evalSnap;
    try {
      evalSnap = await db.collection("evaluations").where("examId", "==", examId).get();
    } catch (e) {
      // fallback: ancien schéma sans examId (optionnel)
      evalSnap = await db
        .collection("evaluations")
        .where("academicYear", "==", yearNorm)
        .where("classKey", "==", classKey)
        .where("semester", "==", semNorm)
        .where("examType", "==", typeNorm)
        .where("sessionName", "==", sessNorm)
        .get();
    }

    const anonMap = new Map();
    evalSnap.forEach((d) => {
      const x = d.data() || {};
      if (x.subjectId) anonMap.set(String(x.subjectId), !!x.isAnonymous);
    });

    const out = subjects
      .map((s) => ({
        ...s,
        isAnonymous: anonMap.get(String(s.subjectId)) || false,
      }))
      .sort((a, b) => String(a.label).localeCompare(String(b.label)));

    return res.json({ subjects: out, classKey, examId });
  } catch (e) {
    console.error("GET /evaluations/subjects error:", e);
    return res.status(500).json({ error: e.message || "Erreur serveur" });
  }
});

// ------------------------------------------------------------
// POST /evaluations/upsert
// - UPSERT header (pas de 409)
// - UPSERT 1 doc par ECUE
// ------------------------------------------------------------
router.post("/upsert", async (req, res) => {
  try {
    const { academicYear, sessionName, examType, semester, classId, items } = req.body || {};

    if (!academicYear || !classId || !semester || !examType) {
      return res.status(400).json({ error: "Paramètres contextuels manquants." });
    }
    if (!items || !Array.isArray(items)) {
      return res.status(400).json({ error: "Items manquants" });
    }

    const yearNorm = normalizeAcademicYear(academicYear);
    const sessNorm = cleanStr(sessionName || "SESSION PRINCIPALE");
    const typeNorm = normalizeExamType(examType);
    const semNorm = normalizeSemester(semester);

    const classKey = stripQuotes(classKeyFromClientClassId(classId));
    const examId = buildExamId({ yearNorm, typeNorm, semNorm, classKey, sessNorm });

    const examRef = db.collection("evaluation_exams").doc(examId);

    // ✅ Transaction: create OR update header (no 409)
    await db.runTransaction(async (tx) => {
      const existing = await tx.get(examRef);
      if (!existing.exists) {
        tx.set(examRef, {
          examId,
          academicYear: yearNorm,
          sessionName: sessNorm,
          examType: typeNorm,
          semester: semNorm,
          classId: cleanStr(classId),
          classKey,
          createdAt: serverNow(),
          updatedAt: serverNow(),
        });
      } else {
        tx.set(
          examRef,
          {
            academicYear: yearNorm,
            sessionName: sessNorm,
            examType: typeNorm,
            semester: semNorm,
            classId: cleanStr(classId),
            classKey,
            updatedAt: serverNow(),
          },
          { merge: true }
        );
      }
    });

    // ✅ Batch upsert des ECUE
    const batch = db.batch();
    let saved = 0;

    for (const it of items) {
      const sid = cleanStr(it?.subjectId);
      if (!sid) continue;

      const docId = `${examId}__${sid}`;
      const ref = db.collection("evaluations").doc(docId);

      const payload = {
        examId,
        academicYear: yearNorm,
        sessionName: sessNorm,
        examType: typeNorm,
        semester: semNorm,

        classId: cleanStr(classId),
        classKey,

        subjectId: sid,
        subjectCode: cleanStr(it.subjectCode) || sid,
        subjectLabel: cleanStr(it.subjectLabel) || "",
        moduleCode: cleanStr(it.moduleCode) || null,
        moduleLabel: cleanStr(it.moduleLabel) || null,

        isAnonymous: !!it.isAnonymous,

        updatedAt: serverNow(),
      };

      // Optionnel: garder createdAt au 1er insert
      payload.createdAt = serverNow();

      batch.set(ref, payload, { merge: true });
      saved++;
    }

    await batch.commit();

    // update header updatedAt
    await examRef.set({ updatedAt: serverNow() }, { merge: true });

    return res.json({ success: true, count: saved, classKey, examId });
  } catch (e) {
    console.error("POST /evaluations/upsert error:", e);
    return res.status(500).json({ error: e.message || "Erreur serveur" });
  }
});

module.exports = router;