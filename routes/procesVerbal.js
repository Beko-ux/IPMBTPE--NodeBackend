// routes/procesVerbal.js
// ✅ Version corrigée : gestion des codes override, des classId, et du filtrage des notes
//   - Correction 1 : mapping des codes originaux ET overrides vers le code canonique
//   - Correction 2 : fallback pour les notes avec classId différent (format | vs __)
//   - Correction 3 : suppression du filtrage restrictif ecueNormSet

const express = require("express");
const router = express.Router();
const { db } = require("../src/firebase");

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

function normalizeSubjectCode(code) {
  const s = cleanStr(code);
  if (!s) return "";
  return s
    .toUpperCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[\s\-_]+/g, "");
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

/**
 * ✅ Convertit un semestre relatif (S1, S2) en semestre absolu
 *    en fonction du studyYear (1..5). Ex: studyYear=3, S1 → S5, S2 → S6
 */
function relativeToAbsolute(relativeSemester, studyYear) {
  const y = Number(studyYear);
  if (isNaN(y) || y < 1) return relativeSemester;
  const base = (y - 1) * 2;
  if (relativeSemester === "S1") return `S${base + 1}`;
  if (relativeSemester === "S2") return `S${base + 2}`;
  return relativeSemester;
}

/* ────────────────────────────────────────────────────────────── */
/* ✅ parseCompositeClassId — accepte format | ET format __
 *
 * Format pipe : "academicYear|filiere|specialiteCode|optionCode|cycle|studyYear"
 * Format double underscore : "filiere__specialiteCode__optionCode__cycle__studyYear"
 *    ou "academicYear__filiere__specialiteCode__optionCode__cycle__studyYear"
 *
 * Retourne { filiere, specialiteCode, optionCode, cycle, studyYear }
 * ────────────────────────────────────────────────────────────── */
function parseCompositeClassId(classId, academicYear) {
  const raw = cleanStr(classId);
  if (!raw) return null;

  // ── Format pipe | ──
  if (raw.includes("|")) {
    const parts = raw.split("|");
    if (parts.length >= 6) {
      const [ay, filiere, specialiteCode, optionCode, cycle, studyYear] = parts;
      return {
        academicYear: normalizeAcademicYear(ay || academicYear),
        filiere: cleanStr(filiere),
        specialiteCode: cleanStr(specialiteCode),
        optionCode: cleanStr(optionCode),
        cycle: cleanStr(cycle),
        studyYear: cleanStr(studyYear),
      };
    }
    if (parts.length === 5) {
      const [filiere, specialiteCode, optionCode, cycle, studyYear] = parts;
      return {
        academicYear: normalizeAcademicYear(academicYear),
        filiere: cleanStr(filiere),
        specialiteCode: cleanStr(specialiteCode),
        optionCode: cleanStr(optionCode),
        cycle: cleanStr(cycle),
        studyYear: cleanStr(studyYear),
      };
    }
    return null;
  }

  // ── Format double underscore __ ──
  if (raw.includes("__")) {
    const parts = raw.split("__");

    if (parts.length === 5) {
      const [filiere, specialiteCode, optionCode, cycle, studyYear] = parts;
      return {
        academicYear: normalizeAcademicYear(academicYear),
        filiere: cleanStr(filiere),
        specialiteCode: cleanStr(specialiteCode),
        optionCode: cleanStr(optionCode),
        cycle: cleanStr(cycle),
        studyYear: cleanStr(studyYear),
      };
    }

    // 6 parts avec année académique en premier
    if (parts.length === 6 && /^\d{4}-\d{4}$/.test(parts[0])) {
      const [ay, filiere, specialiteCode, optionCode, cycle, studyYear] = parts;
      return {
        academicYear: normalizeAcademicYear(ay || academicYear),
        filiere: cleanStr(filiere),
        specialiteCode: cleanStr(specialiteCode),
        optionCode: cleanStr(optionCode),
        cycle: cleanStr(cycle),
        studyYear: cleanStr(studyYear),
      };
    }

    // Fallback: prendre les 5 dernières parties
    if (parts.length > 5) {
      const tail = parts.slice(parts.length - 5);
      const [filiere, specialiteCode, optionCode, cycle, studyYear] = tail;
      return {
        academicYear: normalizeAcademicYear(academicYear),
        filiere: cleanStr(filiere),
        specialiteCode: cleanStr(specialiteCode),
        optionCode: cleanStr(optionCode),
        cycle: cleanStr(cycle),
        studyYear: cleanStr(studyYear),
      };
    }
  }

  return null;
}

/* ────────────────────────────────────────────────────────────── */
/* ✅ Construire la liste des labels de session acceptés (PV3)   */
/* ────────────────────────────────────────────────────────────── */
function buildSessionLabels(session) {
  const s = cleanStr(session);
  if (!s) return [];

  const lower = s.toLowerCase();

  if (lower === "principale" || lower === "session principale" || lower.includes("principal")) {
    return [
      "Principale",
      "SESSION PRINCIPALE",
      "session principale",
      "Session Principale",
      "PRINCIPALE",
    ];
  }

  if (lower === "rattrapage" || lower === "session rattrapage" || lower.includes("rattrap")) {
    return [
      "Rattrapage",
      "SESSION RATTRAPAGE",
      "session rattrapage",
      "Session Rattrapage",
      "RATTRAPAGE",
    ];
  }

  // Session personnalisée : on accepte l'exacte valeur + variantes casse
  return [s, s.toUpperCase(), s.toLowerCase()];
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

    const ck = parseCompositeClassId(classId, academicYear);
    if (!ck) {
      return res.status(400).json({
        error: `classId composite invalide : "${classId}". Formats acceptés : "academicYear|filiere|spec|opt|cycle|year" ou "filiere__spec__opt__cycle__year"`,
      });
    }
    ck.academicYear = academicYear;

    // ✅ Conversion du semestre relatif en semestre absolu
    const absoluteSemester = relativeToAbsolute(semester, ck.studyYear);

    // ✅ Labels de session (pour la compatibilité des anciennes notes)
    const sessionLabels = buildSessionLabels(session);

    /* ──────────────────────────────────────────────────────────
     * 1) Charger les ECUE depuis class_subjects (source principale)
     * ────────────────────────────────────────────────────────── */
    const snapCS = await db
      .collection("class_subjects")
      .where("classId", "==", classId)
      .where("academicYear", "==", academicYear)
      .where("active", "==", true)
      .limit(2000)
      .get();

    let classSubjectsDocs = [];
    snapCS.forEach((d) => classSubjectsDocs.push(d));

    // Fallback si classId format __ ne matche pas (anciens docs format |)
    if (classSubjectsDocs.length === 0 && !classId.includes("|")) {
      const pipeParts = [
        academicYear,
        ck.filiere,
        ck.specialiteCode,
        ck.optionCode,
        ck.cycle,
        ck.studyYear,
      ].join("|");

      const snapCS2 = await db
        .collection("class_subjects")
        .where("classId", "==", pipeParts)
        .where("academicYear", "==", academicYear)
        .where("active", "==", true)
        .limit(2000)
        .get();

      snapCS2.forEach((d) => classSubjectsDocs.push(d));
    }

    /* ──────────────────────────────────────────────────────────
     * 2) Étudiants (depuis classes embed ou fallback students)
     * ────────────────────────────────────────────────────────── */
    const snapClasses = await db
      .collection("classes")
      .where("academicYear", "==", academicYear)
      .limit(500)
      .get();

    let students = [];
    let classDoc = null;

    snapClasses.forEach((doc) => {
      const d = doc.data() || {};
      const matchById = doc.id === classId || cleanStr(d.id) === classId;
      const matchByParts =
        cleanStr(d.filiere) === ck.filiere &&
        cleanStr(d.specialiteCode) === ck.specialiteCode &&
        cleanStr(d.optionCode) === ck.optionCode &&
        cleanStr(d.cycle) === ck.cycle &&
        String(d.studyYear ?? "").trim() === String(ck.studyYear ?? "").trim();

      if (matchById || matchByParts) {
        classDoc = d;
        (d.students || []).forEach((s) => {
          const ln = cleanStr(s.lastName || "").toUpperCase();
          const fn = cleanStr(s.firstName || "");
          const fullName = ln || fn ? `${ln} ${fn}`.trim() : cleanStr(s.fullName || "");
          students.push({
            id: cleanStr(s.id || s._id || ""),
            matricule: cleanStr(s.matricule || ""),
            lastName: cleanStr(s.lastName || ""),
            firstName: cleanStr(s.firstName || ""),
            fullName,
          });
        });
      }
    });

    if (students.length === 0) {
      console.warn("[PV] Fallback: chargement depuis collection students");
      const snapStudents = await db
        .collection("students")
        .where("academicYear", "==", academicYear)
        .limit(8000)
        .get();

      snapStudents.forEach((doc) => {
        const s = doc.data() || {};
        if (cleanStr(s.filiere) !== ck.filiere) return;
        if (cleanStr(s.specialiteCode) !== ck.specialiteCode) return;
        if (cleanStr(s.optionCode) !== ck.optionCode) return;
        if (cleanStr(s.cycle) !== ck.cycle) return;
        if (String(s.studyYear ?? "").trim() !== String(ck.studyYear ?? "").trim()) return;

        const ln = cleanStr(s.lastName || "").toUpperCase();
        const fn = cleanStr(s.firstName || "");
        const fullName = ln || fn ? `${ln} ${fn}`.trim() : cleanStr(s.fullName || "");
        students.push({
          id: doc.id,
          matricule: cleanStr(s.matricule || ""),
          lastName: cleanStr(s.lastName || ""),
          firstName: cleanStr(s.firstName || ""),
          fullName,
        });
      });
    }

    students.sort((a, b) => (a.fullName || "").localeCompare(b.fullName || ""));

    /* ──────────────────────────────────────────────────────────
     * 3) Construire la liste des ECUE (code, label, module, crédits)
     *    en filtrant par absoluteSemester OU semester (relatif)
     *    ✅ Correction 1 : enregistrer à la fois le code original et le code override
     * ────────────────────────────────────────────────────────── */
    const normToCanonicalCode = new Map(); // codeNorm -> code canonique (affiché)
    const subjectIdByNormCode = new Map();
    let subjects = [];
    const modules = new Map();

    for (const docSnap of classSubjectsDocs) {
      const d = docSnap.data() || {};

      const sem = cleanStr(d.semesterMode || d.semester || "");
      if (sem && sem !== "S1S2" && sem !== semester && sem !== absoluteSemester) continue;

      // ✅ Récupérer le code original (avant override) si différent
      const originalCode = cleanStr(d.code || "");
      const overrideCode = cleanStr(d.codeOverride || "");
      const finalCode = overrideCode || originalCode;

      if (!finalCode) continue;

      const codeNorm = normalizeSubjectCode(finalCode);
      if (!codeNorm) continue;

      // ✅ Mapper le code original ET le code override vers le code canonique final
      if (originalCode && originalCode !== finalCode) {
        const originalNorm = normalizeSubjectCode(originalCode);
        if (originalNorm && !normToCanonicalCode.has(originalNorm)) {
          normToCanonicalCode.set(originalNorm, finalCode);
        }
      }
      if (!normToCanonicalCode.has(codeNorm)) {
        normToCanonicalCode.set(codeNorm, finalCode);
      }

      const label = cleanStr(d.labelOverride || d.label || "");
      if (!label) continue;

      const subjectId = cleanStr(d.subjectId || "");
      if (subjectId && !subjectIdByNormCode.has(codeNorm)) {
        subjectIdByNormCode.set(codeNorm, subjectId);
      }

      const moduleCode = cleanStr(d.moduleCode || "");
      const moduleLabel = cleanStr(d.moduleLabel || "");

      if (moduleCode && !modules.has(moduleCode)) {
        modules.set(moduleCode, {
          code: moduleCode,
          label: moduleLabel,
          credits: 0,
        });
      }

      subjects.push({
        id: docSnap.id,
        subjectId: subjectId || null,
        code: finalCode,
        codeNorm,
        label,
        coefficient: Number(d.coefficientOverride ?? d.coefficient ?? 1) || 1,
        credits: Number(d.creditsOverride ?? d.credits ?? 0) || 0,
        moduleCode: moduleCode || null,
        moduleLabel: moduleLabel || null,
      });
    }

    // Fallback sur subjects collection si class_subjects vide
    if (subjects.length === 0) {
      console.warn("[PV] Fallback: aucun class_subject trouvé, lecture depuis subjects");

      const resolver = await loadSubjectsCatalogResolver({
        studyYear: Number(ck.studyYear),
        cycle: ck.cycle,
      });

      const snapSubjects = await db
        .collection("subjects")
        .orderBy("createdAt", "desc")
        .limit(8000)
        .get();

      snapSubjects.forEach((docSnap) => {
        const d = docSnap.data() || {};
        if (d.isArchived) return;
        if (!subjectMatchesClass(d, ck)) return;

        const sem = cleanStr(d.semesterMode || d.semester || "");
        if (sem && sem !== "S1S2" && sem !== semester && sem !== absoluteSemester) return;

        const label = cleanStr(d.label || d.ueLabel || d.name || d.ecTitle || "");
        if (!label) return;

        let code = cleanStr(d.subjectCode || d.ecueCode || d.code || d.abbrev || "");
        if (!code) code = resolver(label) || "";
        if (!code) return;

        const codeNorm = normalizeSubjectCode(code);
        if (!codeNorm) return;

        if (!normToCanonicalCode.has(codeNorm)) {
          normToCanonicalCode.set(codeNorm, cleanStr(code));
        }

        const moduleCode = cleanStr(d.moduleCode || "");
        const moduleLabel = cleanStr(d.moduleLabel || "");
        if (moduleCode && !modules.has(moduleCode)) {
          modules.set(moduleCode, { code: moduleCode, label: moduleLabel, credits: 0 });
        }

        subjects.push({
          id: docSnap.id,
          subjectId: docSnap.id,
          code: normToCanonicalCode.get(codeNorm) || cleanStr(code),
          codeNorm,
          label,
          coefficient: Number(d.coefficient ?? 1) || 1,
          credits: Number(d.credits ?? 0) || 0,
          moduleCode: moduleCode || null,
          moduleLabel: moduleLabel || null,
        });
      });
    }

    subjects.sort((a, b) => {
      const ma = cleanStr(a.moduleCode);
      const mb = cleanStr(b.moduleCode);
      if (ma !== mb) return ma.localeCompare(mb);
      return cleanStr(a.code).localeCompare(cleanStr(b.code));
    });

    // ✅ Correction 3 : on ne crée plus ecueNormSet pour filtrer les notes
    // Les notes seront comparées via normToCanonicalCode, qui contient les deux codes

    const modulesArray = Array.from(modules.values()).sort((a, b) =>
      a.code.localeCompare(b.code)
    );

    /* ──────────────────────────────────────────────────────────
     * 4) Charger les notes (en utilisant absoluteSemester)
     *    ✅ Correction 2 : fallback sur les classId alternatifs
     * ────────────────────────────────────────────────────────── */
    const values = {};
    let ignoredByCode = 0;
    let ignoredByMissingFields = 0;
    const noteDocs = new Map();

    // Générer les classId alternatifs
    const classIdsToTry = [classId];
    if (!classId.includes("|")) {
      const pipeVersion = [academicYear, ck.filiere, ck.specialiteCode, ck.optionCode, ck.cycle, ck.studyYear].join("|");
      if (pipeVersion !== classId) classIdsToTry.push(pipeVersion);
    } else {
      const underscoreVersion = [ck.filiere, ck.specialiteCode, ck.optionCode, ck.cycle, ck.studyYear].join("__");
      if (underscoreVersion !== classId) classIdsToTry.push(underscoreVersion);
    }

    for (const altClassId of classIdsToTry) {
      for (const sessionLabel of sessionLabels) {
        try {
          const snap = await db
            .collection("notes")
            .where("academicYear", "==", academicYear)
            .where("classId", "==", altClassId)
            .where("semester", "==", absoluteSemester)
            .where("session", "==", sessionLabel)
            .limit(20000)
            .get();

          snap.forEach((doc) => {
            if (!noteDocs.has(doc.id)) {
              noteDocs.set(doc.id, doc.data() || {});
            }
          });
        } catch (err) {
          console.warn(`[PV] Notes query failed for classId="${altClassId}", session="${sessionLabel}":`, err?.message);
        }
      }
    }

    // Fallback scan si rien trouvé (éviter index manquant)
    if (noteDocs.size === 0) {
      console.warn("[PV] Fallback: scan notes sans filtre session");
      for (const altClassId of classIdsToTry) {
        try {
          const snapAll = await db
            .collection("notes")
            .where("academicYear", "==", academicYear)
            .where("classId", "==", altClassId)
            .where("semester", "==", absoluteSemester)
            .limit(40000)
            .get();

          snapAll.forEach((doc) => {
            if (!noteDocs.has(doc.id)) {
              noteDocs.set(doc.id, doc.data() || {});
            }
          });
        } catch (err) {
          console.error("[PV] Fallback scan failed:", err?.message);
        }
      }
    }

    noteDocs.forEach((n) => {
      const exam = cleanStr(n.exam);
      if (exam !== "CC" && exam !== "SN") return;

      const studentId = cleanStr(n.studentId);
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

      // ✅ Utiliser normToCanonicalCode pour trouver le code canonique, même si le code de la note est l'original
      const canonicalCode = normToCanonicalCode.get(codeNorm);
      if (!canonicalCode) {
        ignoredByCode += 1;
        return;
      }

      const v = toNumberOrNull(n.value);
      if (v === null) return;

      if (!values[studentId]) values[studentId] = {};
      if (!values[studentId][canonicalCode]) {
        values[studentId][canonicalCode] = { cc: null, sn: null, nf: null };
      }

      if (exam === "CC") values[studentId][canonicalCode].cc = v;
      if (exam === "SN") values[studentId][canonicalCode].sn = v;

      const cc = values[studentId][canonicalCode].cc;
      const sn = values[studentId][canonicalCode].sn;
      values[studentId][canonicalCode].nf = computeNF(cc, sn);
    });

    // Statistiques des notes
    let notesCount = 0;
    for (const sid of Object.keys(values)) {
      for (const code of Object.keys(values[sid] || {})) {
        const cell = values[sid][code];
        if (cell && (cell.cc !== null || cell.sn !== null)) notesCount += 1;
      }
    }

    // Sujets finaux (sans codeNorm)
    let subjectsOut = subjects.map(({ codeNorm, ...rest }) => rest);

    // Fallback inférence si subjects vide mais notes existent
    if (subjectsOut.length === 0 && Object.keys(values).length > 0) {
      console.warn("[PV] ⚠️ Subjects vides — inférence depuis notes (crédits=0, moyGen incorrecte)");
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
          subjectId: null,
          code,
          label: code,
          coefficient: 1,
          credits: 0,
          moduleCode: null,
          moduleLabel: null,
        }));
    }

    return res.json({
      meta: {
        academicYear,
        classId,
        semester,
        absoluteSemester,
        session,
        sessionLabels,
        classSubjectsCount: classSubjectsDocs.length,
        classIdsTried: classIdsToTry,
      },
      students,
      modules: modulesArray,
      subjects: subjectsOut,
      values,
      stats: {
        students: students.length,
        subjects: subjectsOut.length,
        notes: notesCount,
        ignoredByCode,
        ignoredByMissingFields,
        subjectsSource: classSubjectsDocs.length > 0 ? "class_subjects" : "subjects_fallback",
        studentsSource: classDoc ? "classes_embed" : "students_collection_fallback",
      },
    });
  } catch (err) {
    console.error("GET /proces-verbal/matrix error:", err);
    return res.status(500).json({ error: err.message || "Erreur serveur" });
  }
});

/* ────────────────────────────────────────────────────────────── */
/* Helpers pour le fallback subjects                             */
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

function subjectMatchesClass(subject, ck) {
  const s = subject || {};
  if (cleanStr(s.filiere) && cleanStr(s.filiere) !== ck.filiere) return false;
  if (cleanStr(s.specialiteCode) && cleanStr(s.specialiteCode) !== ck.specialiteCode) return false;
  if (cleanStr(ck.optionCode) && cleanStr(s.optionCode) && cleanStr(s.optionCode) !== ck.optionCode) return false;
  if (cleanStr(s.cycle) && cleanStr(s.cycle) !== ck.cycle) return false;
  if (s.studyYear != null && String(s.studyYear).trim() !== String(ck.studyYear).trim()) return false;
  return true;
}

/* ────────────────────────────────────────────────────────────── */
/* Sous-routes                                                   */
/* ────────────────────────────────────────────────────────────── */
router.use("/subjects", subjectsRouter);
router.use("/notes", notesRouter);
router.use("/modules", modulesRouter);
router.use("/classes", classesRouter);

module.exports = router;