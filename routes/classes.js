// routes/classes.js
// ✅ Version robuste : construit les classes depuis les étudiants (pas la collection "classes")
//    + enrichit avec class_subjects si disponible
//    Compatible avec MatieresPage (classId = format __)

const express = require("express");
const router = express.Router();
const { db } = require("../src/firebase");

function cleanStr(x) {
  return (x ?? "").toString().trim();
}
function normalizeAcademicYear(y) {
  const s = cleanStr(y);
  if (!s) return "";
  return s.replace(/[–—]/g, "-").replace(/\s*\/\s*/g, "-").replace(/\s*-\s*/g, "-");
}

/**
 * ID stable d'une classe : format __ (compatibilité class_subjects)
 * Filières de gestion__CGE____BTS__1
 */
function buildClassDocId({ filiere, specialiteCode, optionCode, cycle, studyYear }) {
  return [
    cleanStr(filiere),
    cleanStr(specialiteCode),
    cleanStr(optionCode || ""),
    cleanStr(cycle),
    cleanStr(studyYear ?? ""),
  ].join("__").replace(/[\/\\]/g, "_");
}

/**
 * ID composite (format | — compatibilité pages existantes)
 * 2025-2026|Filières de gestion|CGE||BTS|1
 */
function buildCompositeId({ academicYear, filiere, specialiteCode, optionCode, cycle, studyYear }) {
  return [
    cleanStr(academicYear),
    cleanStr(filiere),
    cleanStr(specialiteCode),
    cleanStr(optionCode || ""),
    cleanStr(cycle),
    cleanStr(studyYear ?? ""),
  ].join("|");
}

function buildClassTitle({ displayName, optionCode, specialiteCode, cycle, studyYear }) {
  const code = cleanStr(optionCode || specialiteCode || "");
  const dn = cleanStr(displayName || "");
  const level = cycle && studyYear != null ? `${cleanStr(cycle)}${cleanStr(studyYear)}` : "";
  if (dn) return `${dn}${level ? ` - ${level}` : ""}`;
  if (code) return `${code}${level ? ` - ${level}` : ""}`;
  return level || "Classe";
}

function buildClassAbbrev({ optionCode, specialiteCode, cycle, studyYear }) {
  const code = cleanStr(optionCode || specialiteCode || "");
  const level = cycle && studyYear != null ? `${cleanStr(cycle)}${cleanStr(studyYear)}` : "";
  if (code && level) return `${code} - ${level}`;
  if (code) return code;
  return level || "—";
}

/* ─────────────────────────────────────────────
   GET /classes?year=2025-2026
   Construit les classes depuis les étudiants.
   id retourné = format __ pour compatibilité class_subjects.
   compositeId retourné = format | pour compat pages existantes.
───────────────────────────────────────────── */
router.get("/", async (req, res) => {
  const year = normalizeAcademicYear(req.query.year || "");
  if (!year) return res.json([]);

  const label = `[GET /classes] firestore ${Date.now()}_${Math.random().toString(16).slice(2)}`;
  try {
    console.time(label);
    const snap = await db
      .collection("students")
      .where("academicYear", "==", year)
      .limit(5000)
      .get();
    console.timeEnd(label);

    const students = [];
    snap.forEach((doc) => {
      const s = doc.data() || {};
      const ln = cleanStr(s.lastName || "").toUpperCase();
      const fn = cleanStr(s.firstName || "");
      const fullName = `${ln} ${fn}`.trim() || cleanStr(s.fullName || "");
      students.push({
        id: doc.id,
        matricule: cleanStr(s.matricule || ""),
        fullName,
        lastName: cleanStr(s.lastName || ""),
        firstName: cleanStr(s.firstName || ""),
        academicYear: cleanStr(s.academicYear || ""),
        filiere: cleanStr(s.filiere || ""),
        specialite: cleanStr(s.specialite || ""),
        specialiteCode: cleanStr(s.specialiteCode || ""),
        option: cleanStr(s.option || ""),
        optionCode: cleanStr(s.optionCode || ""),
        cycle: cleanStr(s.cycle || ""),
        studyYear: s.studyYear ?? "",
        classRole: cleanStr(s.classRole || "Aucune") || "Aucune",
        schoolRole: cleanStr(s.schoolRole || "Aucune") || "Aucune",
        contact: cleanStr(s.contact || ""),
      });
    });

    // Tri stable
    students.sort((a, b) => {
      const na = (a.fullName || "").toUpperCase();
      const nb = (b.fullName || "").toUpperCase();
      if (na !== nb) return na.localeCompare(nb);
      return (a.matricule || "").localeCompare(b.matricule || "");
    });

    // Regrouper en classes
    const map = new Map();
    for (const s of students) {
      // Clé = format __ (compatibilité class_subjects)
      const stableId = buildClassDocId({
        filiere: s.filiere,
        specialiteCode: s.specialiteCode,
        optionCode: s.optionCode,
        cycle: s.cycle,
        studyYear: s.studyYear,
      });
      if (!map.has(stableId)) {
        const refKey = s.optionCode || s.specialiteCode || "";
        const level =
          s.cycle && s.studyYear !== "" && s.studyYear != null
            ? `${s.cycle}${String(s.studyYear)}`
            : "";
        const displayName = (s.option || s.specialite || refKey || "").toString().trim();
        map.set(stableId, {
          // ✅ id = format __ (stable, compatible class_subjects)
          id: stableId,
          // ✅ compositeId = format | (compat pages existantes)
          compositeId: buildCompositeId({
            academicYear: year,
            filiere: s.filiere,
            specialiteCode: s.specialiteCode,
            optionCode: s.optionCode,
            cycle: s.cycle,
            studyYear: s.studyYear,
          }),
          academicYear: year,
          filiere: s.filiere || "",
          specialite: s.specialite || "",
          specialiteCode: s.specialiteCode || "",
          option: s.option || "",
          optionCode: s.optionCode || "",
          cycle: s.cycle || "",
          studyYear: s.studyYear ?? "",
          level,
          displayName,
          title: buildClassTitle({ displayName, optionCode: refKey, cycle: s.cycle, studyYear: s.studyYear }),
          abbrev: buildClassAbbrev({ optionCode: refKey, specialiteCode: s.specialiteCode, cycle: s.cycle, studyYear: s.studyYear }),
          students: [],
        });
      }
      map.get(stableId).students.push({
        id: s.id,
        matricule: s.matricule || "",
        fullName: s.fullName || "",
        lastName: s.lastName || "",
        firstName: s.firstName || "",
        classRole: s.classRole || "Aucune",
        schoolRole: s.schoolRole || "Aucune",
        contact: s.contact || "",
      });
    }

    const out = Array.from(map.values());

    // Trier étudiants dans chaque classe
    out.forEach((c) => {
      c.students.sort((a, b) => {
        const na = (a.fullName || "").toUpperCase();
        const nb = (b.fullName || "").toUpperCase();
        if (na !== nb) return na.localeCompare(nb);
        return (a.matricule || "").localeCompare(b.matricule || "");
      });
    });

    // Trier classes par titre
    out.sort((a, b) => String(a.title).localeCompare(String(b.title)));

    // Ajouter effectif (nb réel d'étudiants dans la classe)
    out.forEach((c) => { c.effectif = c.students.length; });

    return res.json(out);
  } catch (err) {
    try { console.timeEnd(label); } catch (_) {}
    console.error("Erreur GET /classes", err);
    return res.status(500).json({ error: err.message || "Erreur serveur" });
  }
});

/* ─────────────────────────────────────────────
   GET /classes/:id
───────────────────────────────────────────── */
router.get("/:id", async (req, res) => {
  try {
    const classId = cleanStr(req.params.id);
    if (!classId) return res.status(400).json({ error: "id requis" });
    const snap = await db.collection("classes").doc(classId).get();
    if (!snap.exists) return res.status(404).json({ error: "Classe introuvable" });
    return res.json({ id: snap.id, ...snap.data() });
  } catch (err) {
    console.error("GET /classes/:id error:", err);
    return res.status(500).json({ error: err.message || "Erreur serveur" });
  }
});

module.exports = router;