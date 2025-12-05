// routes/notes.js
const express = require("express");
const router = express.Router();

const { db } = require("../src/firebase");

/**
 * Dictionnaire filières / spécialités / options
 * (identique à celui de routes/classes.js)
 */
const DICT = {
  "Filières de gestion": {
    type: "gestion",
    specialites: [
      ["Comptabilité et Gestion des Entreprises", "CGE"],
      ["Administration des Collectivités Territoriales", "ACT"],
      ["Gestion des ONG", "ONG"],
      ["Gestion de Projets", "GPR"],
      ["Gestion des Ressources Humaines", "GRH"],
      ["Assistant Manager", "AMA"],
      ["Banque et Finance", "BAF"],
      ["Marketing – Commerce – Vente", "MCV"],
      ["Commerce International", "CIN"],
      ["Gestion Logistique et Transport", "GLT"],
      ["Statistiques", "STA"],
      ["Douane et Transit", "DTR"],
      ["Comptabilité – Contrôle – Audit", "CCA"],
      ["Finance – Comptabilité", "FIC"],
      ["Banque – Finance et Assurance", "BFA"],
      ["Marketing et Communication Digitale", "MCD"],
      ["Marketing – Management Opérationnel", "MMO"],
      ["Management des Organisations", "MOR"],
      ["Gestion des Ressources Humaines", "GRH"],
      ["Management de la Qualité", "MAQ"],
      ["Management des Projets", "MPR"],
    ],
  },
  "Filières carrières juridiques": {
    type: "juridique",
    specialites: [
      ["Droit Foncier et Domanial", "DFD"],
      ["Professions Immobilières", "PRI"],
      ["Douane et Transit", "DTR"],
      ["Droit des Affaires et de l'Entreprise", "DAE"],
    ],
  },
  "Filières industrielles": {
    type: "industriel",
    specialites: [
      ["Génie Civil", "GC"],
      ["Génie Informatique", "GI"],
      ["Télécommunication", "TEL"],
      ["Génie Mécanique", "GM"],
      ["Génie Thermique", "GT"],
      ["Génie Électrique", "GE"],
    ],
    optionsBySpecialite: {
      "Génie Civil": [
        ["Bâtiment", "BAT"],
        ["Travaux Publics", "TPU"],
        ["Géométrie Topographe", "GTP"],
        ["Installation Sanitaire", "INS"],
      ],
      "Génie Informatique": [
        ["Génie Logiciel", "GLI"],
        ["E-Commerce et Marketing Numérique", "ECM"],
        ["Maintenance Systèmes Informatiques", "GSI"],
        ["Informatique Industrielle et Automatisme", "IIA"],
      ],
      "Télécommunication": [
        ["Télécommunication", "TEL"],
        ["Réseau et Sécurité", "RES"],
      ],
      "Génie Mécanique": [
        ["Chaudronnerie et Soudure", "CHS"],
        ["Fabrication Mécanique", "FBM"],
        ["Mécatronique", "MEC"],
        ["Maintenance Systèmes Industriels", "MSI"],
        ["Électromécanique", "ELM"],
      ],
      "Génie Thermique": [
        ["Énergies Renouvelables", "ENR"],
        ["Froid et Climatisation", "FRC"],
      ],
      "Génie Électrique": [
        ["Maintenance Appareils Biomédicaux", "MAB"],
        ["Électrotechnique", "ELT"],
      ],
    },
  },
};

/* -------- Helpers -------- */

function getClassMainLabel(student) {
  const filiere = student.filiere;
  const specCode = student.specialiteCode || "";
  const optCode = student.optionCode || "";

  const conf = DICT[filiere];
  if (!conf) return filiere || "";

  if (conf.type === "industriel") {
    // On cherche d'abord via l'option
    if (optCode) {
      const bySpec = conf.optionsBySpecialite || {};
      for (const specName of Object.keys(bySpec)) {
        const found = (bySpec[specName] || []).find(
          ([, code]) => code === optCode
        );
        if (found) return found[0]; // nom de l'option
      }
    }
    // À défaut, via specialiteCode
    if (specCode) {
      const foundSpec = (conf.specialites || []).find(
        ([, code]) => code === specCode
      );
      if (foundSpec) return foundSpec[0];
    }
  } else {
    // Gestion / juridique : on prend la spécialité
    if (specCode) {
      const found = (conf.specialites || []).find(
        ([, code]) => code === specCode
      );
      if (found) return found[0];
    }
  }

  return filiere || "";
}

function getClassAbbrev(student) {
  const filiere = student.filiere;
  if (filiere === "Filières industrielles") {
    return student.optionCode || student.specialiteCode || "";
  }
  return student.specialiteCode || student.optionCode || "";
}

function getLevelLabel(cycle, studyYear) {
  const y = Number(studyYear);
  if (!cycle || !y) return "";
  switch (cycle) {
    case "BTS":
      return `BTS${y}`;
    case "LICENCE":
      return `L${y}`;
    case "MASTER":
      return y === 4 ? "M1" : "M2";
    case "INGÉNIEUR":
      return `ING${y}`;
    default:
      return "";
  }
}

function getFullName(s) {
  const ln = (s.lastName || "").toString().toUpperCase();
  const fn = (s.firstName || "").toString();
  return `${ln} ${fn}`.trim();
}

// NOUVELLE FONCTION : Récupérer le nom d'affichage pour la spécialité/option
function getDisplayNameForStudent(student) {
  const filiere = student.filiere;
  const specCode = student.specialiteCode || "";
  const optCode = student.optionCode || "";

  const conf = DICT[filiere];
  if (!conf) {
    // Si pas dans le dictionnaire, retourner ce qu'on a
    return student.specialite || student.option || "";
  }

  if (conf.type === "industriel") {
    // Pour les filières industrielles, priorité à l'option
    if (optCode) {
      const bySpec = conf.optionsBySpecialite || {};
      for (const specName of Object.keys(bySpec)) {
        const found = (bySpec[specName] || []).find(
          ([, code]) => code === optCode
        );
        if (found) return found[0]; // Nom de l'option
      }
    }
    // Sinon, chercher par spécialité
    if (specCode) {
      const foundSpec = (conf.specialites || []).find(
        ([, code]) => code === specCode
      );
      if (foundSpec) return foundSpec[0];
    }
  } else {
    // Pour gestion/juridique, chercher par spécialité
    if (specCode) {
      const found = (conf.specialites || []).find(
        ([, code]) => code === specCode
      );
      if (found) return found[0];
    }
  }

  // Fallback : utiliser les champs texte
  return student.specialite || student.option || specCode || optCode || "";
}

/**
 * GET /notes/preview
 * Query params:
 *  - academicYear
 *  - filiere
 *  - specialite
 *  - studyYear
 * 
 * Réponse: { groups: [ { key, title, abbrev, academicYear, filiere, specialite, option, studyYear, cycle, level, displayName, students: [...] } ] }
 */
router.get("/preview", async (req, res) => {
  try {
    const {
      academicYear = "",
      filiere = "",
      specialite = "",
      studyYear = "",
    } = req.query;

    // Construire la requête avec filtres
    let query = db.collection("students");

    // Ajouter les filtres de manière incrémentale
    if (academicYear) {
      query = query.where("academicYear", "==", academicYear);
    }
    if (filiere) {
      query = query.where("filiere", "==", filiere);
    }

    // Limiter pour éviter trop de données
    query = query.orderBy("createdAt", "desc").limit(2000);

    const snap = await query.get();
    const students = [];

    snap.forEach((doc) => {
      const data = doc.data();
      students.push({
        id: doc.id,
        ...data,
        fullName: getFullName(data),
      });
    });

    // Filtrer côté serveur pour les filtres restants
    const filtered = students.filter((s) => {
      if (academicYear && s.academicYear !== academicYear) return false;
      if (filiere && s.filiere !== filiere) return false;
      
      // Filtre spécialité: soit par nom soit par code
      if (specialite) {
        const matchesSpecialiteName = s.specialite === specialite;
        const matchesSpecialiteCode = s.specialiteCode === specialite;
        if (!matchesSpecialiteName && !matchesSpecialiteCode) return false;
      }
      
      if (studyYear && String(s.studyYear) !== String(studyYear)) return false;
      return true;
    });

    // Regrouper par classe (même logique que dans classes.js)
    const map = new Map();

    filtered.forEach((s) => {
      const key = [
        s.academicYear || "",
        s.filiere || "",
        s.specialiteCode || "",
        s.optionCode || "",
        s.cycle || "",
        s.studyYear || "",
      ].join("|");

      if (!map.has(key)) {
        const titleMain = getClassMainLabel(s);
        const level = getLevelLabel(s.cycle, s.studyYear);
        const abbrev = getClassAbbrev(s);
        const title = level ? `${titleMain} - ${level}` : titleMain;
        
        // Utiliser la nouvelle fonction pour obtenir le nom d'affichage
        const displayName = getDisplayNameForStudent(s);

        map.set(key, {
          key,
          title,
          abbrev,
          academicYear: s.academicYear || "",
          filiere: s.filiere || "",
          specialite: s.specialite || "",
          specialiteCode: s.specialiteCode || "",
          option: s.option || "",
          optionCode: s.optionCode || "",
          cycle: s.cycle || "",
          studyYear: s.studyYear || "",
          level: level || "",
          displayName: displayName || "", // NOUVEAU CHAMP
          students: [],
        });
      }

      map.get(key).students.push({
        id: s.id,
        lastName: s.lastName || "",
        firstName: s.firstName || "",
        fullName: s.fullName,
        matricule: s.matricule || "",
      });
    });

    // Convertir en tableau et trier
    const groups = Array.from(map.values());

    // Trier les étudiants dans chaque groupe
    groups.forEach((g) => {
      g.students.sort((a, b) => {
        const lnA = (a.lastName || "").toUpperCase();
        const lnB = (b.lastName || "").toUpperCase();
        const lastNameCompare = lnA.localeCompare(lnB);
        if (lastNameCompare !== 0) return lastNameCompare;
        return (a.firstName || "").localeCompare(b.firstName || "");
      });
    });

    // Trier les groupes
    groups.sort((a, b) => {
      // D'abord par année académique
      const yearCompare = (a.academicYear || "").localeCompare(b.academicYear || "");
      if (yearCompare !== 0) return yearCompare;
      
      // Puis par filière
      const filiereCompare = (a.filiere || "").localeCompare(b.filiere || "");
      if (filiereCompare !== 0) return filiereCompare;
      
      // Puis par spécialité
      const specialiteCompare = (a.specialite || "").localeCompare(b.specialite || "");
      if (specialiteCompare !== 0) return specialiteCompare;
      
      // Puis par option
      const optionCompare = (a.option || "").localeCompare(b.option || "");
      if (optionCompare !== 0) return optionCompare;
      
      // Puis par année d'étude
      return Number(a.studyYear || 0) - Number(b.studyYear || 0);
    });

    res.json({ groups });
  } catch (err) {
    console.error("Erreur GET /notes/preview", err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

module.exports = router;