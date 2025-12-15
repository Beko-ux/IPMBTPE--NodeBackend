// src/catalog.js
// Catalogue des filières / spécialités / options
// et fonction pour les résoudre côté backend.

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

// Normalisation pour tolérer les accents / majuscules / espaces
function normalize(str) {
  if (!str) return "";
  return String(str)
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .trim();
}

/**
 * Résout (filiereType, specialiteName/code, optionName/code) à partir
 * des libellés venant du frontend OU des codes déjà présents en base.
 *
 * Lance une Error("Filière/spécialité/option non reconnue par le catalogue")
 * si quelque chose ne colle pas.
 */
function resolveCatalog({
  filiere,
  specialite,
  specialiteCode,
  option,
  optionCode,
}) {
  const filiereLabel = (filiere || "").trim();
  const conf = DICT[filiereLabel];

  if (!conf) {
    throw new Error("Filière/spécialité/option non reconnue par le catalogue");
  }

  const filiereType = conf.type;

  // ---------- GESTION / JURIDIQUE ----------
  if (filiereType === "gestion" || filiereType === "juridique") {
    const specNorm = normalize(specialite);
    const specCodeNorm = String(specialiteCode || "").trim().toUpperCase();

    const found =
      conf.specialites.find(([label]) => normalize(label) === specNorm) ||
      conf.specialites.find(([, code]) => code && code === specCodeNorm);

    if (!found) {
      throw new Error(
        "Filière/spécialité/option non reconnue par le catalogue"
      );
    }

    const [specialiteName, spCode] = found;

    return {
      filiereType,
      specialiteName,
      specialiteCode: spCode || specCodeNorm || null,
      optionName: null,
      optionCode: null,
    };
  }

  // ---------- INDUSTRIEL ----------
  if (filiereType === "industriel") {
    const specNorm = normalize(specialite);

    // 1) Essayez de résoudre la spécialité par libellé
    let specEntry = conf.specialites.find(
      ([label]) => normalize(label) === specNorm
    );

    // 2) Si pas de spécialité trouvée, mais option/optionCode existants,
    //    on infère la spécialité en cherchant l'option dans toutes les listes.
    if (!specEntry && (option || optionCode)) {
      const optNorm = normalize(option);
      const optCodeNorm = String(optionCode || "").trim().toUpperCase();

      for (const [specName, optList] of Object.entries(
        conf.optionsBySpecialite || {}
      )) {
        const foundOpt =
          optList.find(([label]) => normalize(label) === optNorm) ||
          optList.find(([, code]) => code && code === optCodeNorm);

        if (foundOpt) {
          specEntry = [specName, ""];
          break;
        }
      }
    }

    if (!specEntry) {
      throw new Error(
        "Filière/spécialité/option non reconnue par le catalogue"
      );
    }

    const [specialiteName] = specEntry;

    // option obligatoire pour industriel (mais on protège)
    const optionLabel = (option || "").trim();
    const optNorm = normalize(optionLabel);
    const optCodeNorm = String(optionCode || "").trim().toUpperCase();

    const optionList = conf.optionsBySpecialite[specialiteName] || [];
    const optEntry =
      optionList.find(([label]) => normalize(label) === optNorm) ||
      optionList.find(([, code]) => code && code === optCodeNorm);

    if (!optEntry) {
      throw new Error(
        "Filière/spécialité/option non reconnue par le catalogue"
      );
    }

    const [optionName, optCode] = optEntry;

    return {
      filiereType,
      specialiteName,
      specialiteCode: null,
      optionName,
      optionCode: optCode || optCodeNorm || null,
    };
  }

  // Par sécurité (ne devrait pas arriver)
  throw new Error("Filière/spécialité/option non reconnue par le catalogue");
}

module.exports = {
  DICT,
  resolveCatalog,
};
