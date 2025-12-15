// routes/classes.js
const express = require("express");
const router = express.Router();

const { db } = require("../src/firebase");

/**
 * Dictionnaire filières / spécialités / options
 * (même logique que dans ClassesPage.jsx et notes.js)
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
      ["Droit des Affaires et de l’Entreprise", "DAE"],
    ],
  },
  "Filières industrielles": {
    type: "industriel",
    specialites: [
      ["Génie Civil", ""],
      ["Génie Informatique", ""],
      ["Télécommunication", ""],
      ["Génie Mécanique", ""],
      ["Génie Thermique", ""],
      ["Génie Électrique", ""],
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
        ["Gestion des Systèmes Informatiques", "GSI"],
        ["Informatique Industrielle et Automatisme", "IIA"],
      ],
      Télécommunication: [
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

function normalizeRole(r = "") {
  return r
    .toString()
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

/**
 * Seuls "Délégué" ou "Adjoint" (ou variantes commençant par ça)
 * comptent comme représentants de classe.
 */
function isClassRepresentativeRole(role) {
  const nr = normalizeRole(role);
  if (!nr) return false;
  return nr.startsWith("delegue") || nr.startsWith("adjoint");
}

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

/**
 * Nom d'affichage pour la spécialité/option d'un étudiant
 * - Filières industrielles → nom de l'OPTION (BAT, GLI, …)
 * - Gestion / Juridique → nom de la SPÉCIALITÉ (CGE, DFD, …)
 */
function getDisplayNameForStudent(student) {
  const filiere = student.filiere;
  const specCode = student.specialiteCode || "";
  const optCode = student.optionCode || "";

  const conf = DICT[filiere];
  if (!conf) {
    return student.specialite || student.option || "";
  }

  if (conf.type === "industriel") {
    // Priorité à l'option
    if (optCode) {
      const bySpec = conf.optionsBySpecialite || {};
      for (const specName of Object.keys(bySpec)) {
        const found = (bySpec[specName] || []).find(
          ([, code]) => code === optCode
        );
        if (found) return found[0]; // nom de l'option
      }
    }
    // Sinon, essayer par specialité
    if (specCode) {
      const foundSpec = (conf.specialites || []).find(
        ([, code]) => code === specCode
      );
      if (foundSpec) return foundSpec[0];
    }
  } else {
    // Gestion / Juridique : chercher la spécialité
    if (specCode) {
      const found = (conf.specialites || []).find(
        ([, code]) => code === specCode
      );
      if (found) return found[0];
    }
  }

  // Fallback
  return (
    student.specialite ||
    student.option ||
    specCode ||
    optCode ||
    ""
  );
}

/**
 * GET /classes?year=2024-2025
 * Regroupe les étudiants en classes.
 */
router.get("/", async (req, res) => {
  try {
    const year = (req.query.year || "").toString().trim();

    let ref = db.collection("students");
    if (year) {
      ref = ref.where("academicYear", "==", year);
    }

    const snap = await ref.get();

    const map = new Map();

    snap.forEach((doc) => {
      const s = doc.data() || {};
      s.id = doc.id;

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
        const displayName = getDisplayNameForStudent(s);

        map.set(key, {
          id: key,
          title: level ? `${titleMain} - ${level}` : titleMain,
          abbrev,
          filiere: s.filiere || null,
          cycle: s.cycle || null,
          level,
          studyYear: Number(s.studyYear) || null,
          academicYear: s.academicYear || null,

          // NOUVEAUX CHAMPS pour la fiche vierge
          specialite: s.specialite || null,
          specialiteCode: s.specialiteCode || null,
          option: s.option || null,
          optionCode: s.optionCode || null,
          displayName: displayName || null,

          effectif: 0,
          representatives: [],
          students: [],
        });
      }

      const cls = map.get(key);

      const studentLite = {
        id: s.id,
        fullName: getFullName(s),
        matricule: s.matricule || "",
        contact: s.contact || "",
        classRole: s.classRole || "Aucune",
        schoolRole: s.schoolRole || "Aucune",
      };

      cls.effectif += 1;
      cls.students.push(studentLite);

      // ✅ Représentants DE CLASSE = uniquement classRole Délégué/Adjoint
      if (isClassRepresentativeRole(studentLite.classRole)) {
        cls.representatives.push(studentLite);
      }
    });

    const out = Array.from(map.values()).sort((a, b) =>
      (a.title || "").localeCompare(b.title || "")
    );

    res.json(out);
  } catch (err) {
    console.error("Erreur GET /classes", err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

module.exports = router;
