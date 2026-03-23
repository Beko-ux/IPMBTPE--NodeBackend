// utils/semesters.js  (Backend Node.js — CommonJS)
// ✅ Logique centralisée des semestres IPMBTPE
//
// Règle :
//   studyYear 1 → S1,  S2,  S1&S2
//   studyYear 2 → S3,  S4,  S3&S4
//   studyYear 3 → S5,  S6,  S5&S6
//   studyYear 4 → S7,  S8,  S7&S8
//   studyYear 5 → S9,  S10, S9&S10

function getSemesterNumbers(studyYear) {
  const y = Math.max(1, Math.min(5, Number(studyYear) || 1));
  const base = (y - 1) * 2;
  return [base + 1, base + 2];
}

function getSemesterOptions(studyYear) {
  const [a, b] = getSemesterNumbers(studyYear);
  return [
    { value: `S${a}`,       label: `S${a}`,         short: `S${a}` },
    { value: `S${b}`,       label: `S${b}`,         short: `S${b}` },
    { value: `S${a}&S${b}`, label: `S${a} & S${b}`, short: `S${a}&S${b}` },
  ];
}

function getBothSemestersCode(studyYear) {
  const [a, b] = getSemesterNumbers(studyYear);
  return `S${a}&S${b}`;
}

function semesterMatchesStudyYear(semesterCode, studyYear) {
  const [a, b] = getSemesterNumbers(studyYear);
  const both = `S${a}&S${b}`;
  const s = (semesterCode || "").toString().trim();
  return s === `S${a}` || s === `S${b}` || s === both;
}

/**
 * Normalise un code semestre legacy vers le bon semestre absolu.
 * normalizeSemesterCode("S1", 2) → "S3"
 * normalizeSemesterCode("S2", 2) → "S4"
 * normalizeSemesterCode("S1&S2", 2) → "S3&S4"
 */
function normalizeSemesterCode(semesterCode, studyYear) {
  const s = (semesterCode || "").toString().trim();
  const [a, b] = getSemesterNumbers(studyYear);

  // Déjà correct
  if (s === `S${a}` || s === `S${b}` || s === `S${a}&S${b}`) return s;

  // Legacy relatifs
  if (s === "S1") return `S${a}`;
  if (s === "S2") return `S${b}`;
  if (s === "S1&S2" || s === "S1S2") return `S${a}&S${b}`;

  // Numéro direct
  const match = s.match(/^S(\d+)$/);
  if (match) {
    const n = Number(match[1]);
    if (n === a || n === b) return s;
    if (n === 1) return `S${a}`;
    if (n === 2) return `S${b}`;
  }

  return s;
}

/**
 * Vérifie si un semestre de matière matche le semestre demandé.
 * "S3&S4" matche "S3" et "S4"
 */
function semesterMatches(subjectSemester, requestedSemester) {
  const sub = (subjectSemester || "").toString().trim();
  const req = (requestedSemester || "").toString().trim();
  if (!req) return true;
  if (sub === req) return true;
  if (sub.includes("&")) {
    const parts = sub.split("&").map((x) => x.trim());
    return parts.includes(req);
  }
  return false;
}

function getSemesterLabel(semesterCode, studyYear = null) {
  const s = (semesterCode || "").toString().trim();
  if (!studyYear) return s;
  const y = Number(studyYear);
  if (!Number.isFinite(y)) return s;
  const [a, b] = getSemesterNumbers(y);
  if (s === `S${a}` || s === `S${b}` || s === `S${a}&S${b}`) {
    return `${s} — Année ${y}`;
  }
  return s;
}

function getFullSemesterOptions(studyYear, cycle = "") {
  const y = Math.max(1, Math.min(5, Number(studyYear) || 1));
  const [a, b] = getSemesterNumbers(y);
  const cycleLabel = cycle ? ` — ${cycle} Année ${y}` : ` — Année ${y}`;
  const ordinals = ["1er", "2e", "3e", "4e", "5e", "6e", "7e", "8e", "9e", "10e"];
  return [
    {
      value: `S${a}`,
      label: `S${a}`,
      description: `${ordinals[a - 1] || a + "e"} semestre${cycleLabel}`,
    },
    {
      value: `S${b}`,
      label: `S${b}`,
      description: `${ordinals[b - 1] || b + "e"} semestre${cycleLabel}`,
    },
    {
      value: `S${a}&S${b}`,
      label: `S${a} & S${b}`,
      description: `Les deux semestres${cycleLabel}`,
    },
  ];
}

function getStudyYearFromSemester(semesterCode) {
  const s = (semesterCode || "").toString().trim();
  const match = s.match(/^S(\d+)/);
  if (!match) return null;
  const n = Number(match[1]);
  return Math.ceil(n / 2);
}

/**
 * Normalise un semestre venant du frontend/base vers
 * la valeur absolue correcte selon le studyYear de la classe.
 * Utilisé dans les routes backend pour normaliser les requêtes.
 */
function resolveAndNormalizeSemester(rawSemester, studyYear) {
  const s = (rawSemester || "").toString().trim();
  if (!s) return null;
  if (!studyYear) return s;
  return normalizeSemesterCode(s, studyYear);
}

module.exports = {
  getSemesterNumbers,
  getSemesterOptions,
  getBothSemestersCode,
  semesterMatchesStudyYear,
  normalizeSemesterCode,
  semesterMatches,
  getSemesterLabel,
  getFullSemesterOptions,
  getStudyYearFromSemester,
  resolveAndNormalizeSemester,
};