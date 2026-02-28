// // routes/classes.js
// const express = require("express");
// const router = express.Router();
// const { db } = require("../src/firebase");

// /**
//  * GET /classes?year=2025-2026
//  * Retour: [ { id, key, title, displayName, filiere, specialiteCode, optionCode, cycle, studyYear, academicYear, students: [...] } ]
//  *
//  * ✅ Version robuste:
//  * - essaie orderBy(createdAt) (plus "récent d'abord")
//  * - si Firestore demande un index -> fallback sans orderBy + tri côté Node
//  *
//  * ✅ IMPORTANT (fix représentants):
//  * - on inclut classRole / schoolRole / contact dans students[]
//  *   car ClassesPage filtre reps sur cls.students[].classRole
//  */
// router.get("/", async (req, res) => {
//   try {
//     const year = (req.query.year || "").toString().trim();
//     if (!year) return res.json([]);

//     const studentsCol = db.collection("students");

//     // 1) On tente la requête "idéale"
//     let snap;
//     try {
//       snap = await studentsCol
//         .where("academicYear", "==", year)
//         .orderBy("createdAt", "desc") // ⚠️ peut nécessiter index composite
//         .limit(5000)
//         .get();
//     } catch (err) {
//       // 2) Fallback si index manquant / Firestore refuse l'ordre
//       console.warn(
//         "[GET /classes] Fallback sans orderBy(createdAt). Cause probable: index composite manquant.",
//         err?.message || err
//       );

//       snap = await studentsCol.where("academicYear", "==", year).limit(5000).get();
//     }

//     const students = [];

//     snap.forEach((doc) => {
//       const s = doc.data() || {};

//       const ln = (s.lastName || "").toString().trim().toUpperCase();
//       const fn = (s.firstName || "").toString().trim();
//       const fullName =
//         `${ln} ${fn}`.trim() || (s.fullName || "").toString().trim();

//       students.push({
//         id: doc.id,
//         matricule: (s.matricule || "").toString().trim(),
//         fullName,

//         lastName: (s.lastName || "").toString().trim(),
//         firstName: (s.firstName || "").toString().trim(),

//         academicYear: (s.academicYear || "").toString().trim(),

//         filiere: (s.filiere || "").toString().trim(),
//         specialite: (s.specialite || "").toString().trim(),
//         specialiteCode: (s.specialiteCode || "").toString().trim(),
//         option: (s.option || "").toString().trim(),
//         optionCode: (s.optionCode || "").toString().trim(),
//         cycle: (s.cycle || "").toString().trim(),
//         studyYear: s.studyYear ?? "",

//         // ✅ champs nécessaires à ClassesPage (représentants / badges)
//         classRole: (s.classRole || "Aucune").toString().trim() || "Aucune",
//         schoolRole: (s.schoolRole || "Aucune").toString().trim() || "Aucune",
//         contact: (s.contact || "").toString().trim(),

//         // on garde createdAt pour trier si besoin
//         createdAt: s.createdAt || null,
//       });
//     });

//     // ✅ Tri côté Node (utile en fallback)
//     // - d'abord createdAt si présent, sinon par fullName/matricule
//     students.sort((a, b) => {
//       const ta = a.createdAt?.toMillis ? a.createdAt.toMillis() : 0;
//       const tb = b.createdAt?.toMillis ? b.createdAt.toMillis() : 0;
//       if (tb !== ta) return tb - ta;

//       const na = (a.fullName || "").toUpperCase();
//       const nb = (b.fullName || "").toUpperCase();
//       if (na !== nb) return na.localeCompare(nb);

//       const ma = (a.matricule || "").toUpperCase();
//       const mb = (b.matricule || "").toUpperCase();
//       return ma.localeCompare(mb);
//     });

//     // ✅ regrouper en classes
//     const map = new Map();

//     for (const s of students) {
//       const key = [
//         s.academicYear || "",
//         s.filiere || "",
//         s.specialiteCode || "",
//         s.optionCode || "",
//         s.cycle || "",
//         s.studyYear != null ? String(s.studyYear).trim() : "",
//       ].join("|");

//       if (!map.has(key)) {
//         const refKey = s.optionCode || s.specialiteCode || "";
//         const level =
//           s.cycle && s.studyYear !== "" && s.studyYear != null
//             ? `${s.cycle}${String(s.studyYear)}`
//             : "";

//         const displayName = (s.option || s.specialite || refKey || "")
//           .toString()
//           .trim();

//         map.set(key, {
//           id: key,
//           key,

//           academicYear: s.academicYear || "",
//           filiere: s.filiere || "",

//           specialite: s.specialite || "",
//           specialiteCode: s.specialiteCode || "",

//           option: s.option || "",
//           optionCode: s.optionCode || "",

//           cycle: s.cycle || "",
//           studyYear: s.studyYear ?? "",

//           level,
//           displayName,
//           title: displayName
//             ? `${displayName}${level ? ` - ${level}` : ""}`
//             : key,

//           students: [],
//         });
//       }

//       map.get(key).students.push({
//         id: s.id,
//         matricule: s.matricule || "",
//         fullName: s.fullName || "",
//         lastName: s.lastName || "",
//         firstName: s.firstName || "",

//         // ✅ champs nécessaires à ClassesPage (représentants / badges)
//         classRole: s.classRole || "Aucune",
//         schoolRole: s.schoolRole || "Aucune",
//         contact: s.contact || "",
//       });
//     }

//     const out = Array.from(map.values());

//     // ✅ trier élèves dans chaque classe
//     out.forEach((c) => {
//       c.students.sort((a, b) => {
//         const na = (a.fullName || "").toUpperCase();
//         const nb = (b.fullName || "").toUpperCase();
//         if (na !== nb) return na.localeCompare(nb);

//         const ma = (a.matricule || "").toUpperCase();
//         const mb = (b.matricule || "").toUpperCase();
//         return ma.localeCompare(mb);
//       });
//     });

//     // ✅ trier classes
//     out.sort((a, b) => String(a.title).localeCompare(String(b.title)));

//     return res.json(out);
//   } catch (err) {
//     console.error("Erreur GET /classes", err);
//     return res.status(500).json({ error: err.message || "Erreur serveur" });
//   }
// });

// module.exports = router;









// routes/classes.js
const express = require("express");
const router = express.Router();
const { db } = require("../src/firebase");

/**
 * GET /classes?year=2025-2026
 * Retour: [ { id, key, title, displayName, filiere, specialiteCode, optionCode, cycle, studyYear, academicYear, students:[...] } ]
 *
 * ✅ Optimisée (sans cache) :
 * - 1 seule requête Firestore (where academicYear)
 * - pas de orderBy(createdAt) => pas d'index composite
 * - tri côté Node (stable) : fullName puis matricule
 * - champs reps inclus: classRole / schoolRole / contact
 *
 * ✅ Mesure latence Firestore (sans warnings) :
 * - label unique par requête (Date.now + random)
 */
router.get("/", async (req, res) => {
  const year = (req.query.year || "").toString().trim();
  if (!year) return res.json([]);

  // ✅ label unique pour éviter: "Label already exists for console.time()"
  const label = `[GET /classes] firestore ${Date.now()}_${Math.random()
    .toString(16)
    .slice(2)}`;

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

      const ln = (s.lastName || "").toString().trim().toUpperCase();
      const fn = (s.firstName || "").toString().trim();
      const fullName =
        `${ln} ${fn}`.trim() || (s.fullName || "").toString().trim();

      students.push({
        id: doc.id,
        matricule: (s.matricule || "").toString().trim(),
        fullName,

        lastName: (s.lastName || "").toString().trim(),
        firstName: (s.firstName || "").toString().trim(),

        academicYear: (s.academicYear || "").toString().trim(),

        filiere: (s.filiere || "").toString().trim(),
        specialite: (s.specialite || "").toString().trim(),
        specialiteCode: (s.specialiteCode || "").toString().trim(),
        option: (s.option || "").toString().trim(),
        optionCode: (s.optionCode || "").toString().trim(),
        cycle: (s.cycle || "").toString().trim(),
        studyYear: s.studyYear ?? "",

        // ✅ champs nécessaires à ClassesPage (représentants / badges)
        classRole: (s.classRole || "Aucune").toString().trim() || "Aucune",
        schoolRole: (s.schoolRole || "Aucune").toString().trim() || "Aucune",
        contact: (s.contact || "").toString().trim(),
      });
    });

    // ✅ Tri stable côté Node
    students.sort((a, b) => {
      const na = (a.fullName || "").toUpperCase();
      const nb = (b.fullName || "").toUpperCase();
      if (na !== nb) return na.localeCompare(nb);

      const ma = (a.matricule || "").toUpperCase();
      const mb = (b.matricule || "").toUpperCase();
      return ma.localeCompare(mb);
    });

    // ✅ Regrouper en classes
    const map = new Map();

    for (const s of students) {
      const key = [
        s.academicYear || "",
        s.filiere || "",
        s.specialiteCode || "",
        s.optionCode || "",
        s.cycle || "",
        s.studyYear != null ? String(s.studyYear).trim() : "",
      ].join("|");

      if (!map.has(key)) {
        const refKey = s.optionCode || s.specialiteCode || "";
        const level =
          s.cycle && s.studyYear !== "" && s.studyYear != null
            ? `${s.cycle}${String(s.studyYear)}`
            : "";

        const displayName = (s.option || s.specialite || refKey || "")
          .toString()
          .trim();

        map.set(key, {
          id: key,
          key,

          academicYear: s.academicYear || "",
          filiere: s.filiere || "",

          specialite: s.specialite || "",
          specialiteCode: s.specialiteCode || "",

          option: s.option || "",
          optionCode: s.optionCode || "",

          cycle: s.cycle || "",
          studyYear: s.studyYear ?? "",

          level,
          displayName,
          title: displayName
            ? `${displayName}${level ? ` - ${level}` : ""}`
            : key,

          students: [],
        });
      }

      map.get(key).students.push({
        id: s.id,
        matricule: s.matricule || "",
        fullName: s.fullName || "",
        lastName: s.lastName || "",
        firstName: s.firstName || "",

        // ✅ champs nécessaires à ClassesPage (représentants / badges)
        classRole: s.classRole || "Aucune",
        schoolRole: s.schoolRole || "Aucune",
        contact: s.contact || "",
      });
    }

    const out = Array.from(map.values());

    // ✅ Trier élèves dans chaque classe
    out.forEach((c) => {
      c.students.sort((a, b) => {
        const na = (a.fullName || "").toUpperCase();
        const nb = (b.fullName || "").toUpperCase();
        if (na !== nb) return na.localeCompare(nb);

        const ma = (a.matricule || "").toUpperCase();
        const mb = (b.matricule || "").toUpperCase();
        return ma.localeCompare(mb);
      });
    });

    // ✅ Trier classes
    out.sort((a, b) => String(a.title).localeCompare(String(b.title)));

    return res.json(out);
  } catch (err) {
    // si erreur avant timeEnd, on ferme proprement le timer
    try {
      console.timeEnd(label);
    } catch (_) {}

    console.error("Erreur GET /classes", err);
    return res.status(500).json({ error: err.message || "Erreur serveur" });
  }
});

module.exports = router;