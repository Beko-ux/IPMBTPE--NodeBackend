// src/validators.js
// Validation basique du payload étudiant
// + génération du champ "keywords" pour la recherche.

const ALLOWED_CYCLES = ["BTS", "LICENCE", "MASTER", "INGÉNIEUR"];

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

/**
 * Vérifie les champs essentiels envoyés par le frontend.
 * Si quelque chose ne va pas -> throw Error("message en français").
 */
function validateRequiredStudentPayload(p) {
  const lastName = (p.lastName || "").trim();
  const firstName = (p.firstName || "").trim();
  const birthDate = (p.birthDate || "").trim();
  const academicYear = (p.academicYear || "").trim();
  const filiere = (p.filiere || "").trim();
  const specialite = (p.specialite || "").trim();
  const option = (p.option || "").trim();
  const cycle = (p.cycle || "").trim();
  const studyYear = Number(p.studyYear);

  // Champs texte obligatoires
  assert(lastName, "Nom obligatoire");
  assert(firstName, "Prénoms obligatoires");
  assert(birthDate, "Date de naissance obligatoire");
  assert(academicYear, "Année académique obligatoire");
  assert(filiere, "Filière obligatoire");
  assert(specialite, "Spécialité obligatoire");
  assert(cycle, "Cycle obligatoire");
  assert(!Number.isNaN(studyYear), "Année d'étude obligatoire");

  // Format date YYYY-MM-DD (on reste simple)
  assert(
    /^\d{4}-\d{2}-\d{2}$/.test(birthDate),
    "Format de date de naissance invalide (AAAA-MM-JJ)"
  );

  // Format année académique
  assert(
    /^\d{4}-\d{4}$/.test(academicYear),
    "Année académique invalide (ex: 2025-2026)"
  );

  // Cycle connu
  assert(ALLOWED_CYCLES.includes(cycle), "Cycle invalide");

  // Année d'étude 1..5
  assert(
    Number.isInteger(studyYear) && studyYear >= 1 && studyYear <= 5,
    "Année d'étude invalide"
  );

  // Pour les filières industrielles, l'option est obligatoire
  if (filiere === "Filières industrielles") {
    assert(option, "Option obligatoire pour les filières industrielles");
  }

  // Téléphone optionnel, mais si présent il doit respecter le format
  let contact = (p.contact || "").trim();
  if (contact === "+237 6") {
    // on considère que l'utilisateur n'a rien saisi
    contact = "";
    p.contact = "";
  }

  if (contact) {
    const phoneOk = /^\+237 6\d{8}$/.test(contact);
    assert(phoneOk, "Téléphone invalide (+237 6XXXXXXXX)");
  }

  // rien à retourner, on modifie seulement p éventuellement (contact)
}

/**
 * Construit une liste de mots-clés pour recherche simple.
 * On indexe nom, prénom et matricule en minuscules.
 */
function buildKeywords({ lastName, firstName, matricule }) {
  const tokens = new Set();

  function add(value) {
    if (!value) return;
    const s = String(value).toLowerCase();
    tokens.add(s);
    s.split(/[\s\-_.]+/).forEach((part) => {
      if (part) tokens.add(part);
    });
  }

  add(lastName);
  add(firstName);
  add(matricule);

  return Array.from(tokens);
}

module.exports = {
  validateRequiredStudentPayload,
  buildKeywords,
};
