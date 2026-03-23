// backend-ipmbtpe/utils/helpers.js
function cleanStr(x) {
  return (x ?? "").toString().trim();
}

function normalizeAcademicYear(y) {
  const s = cleanStr(y);
  if (!s) return "";
  return s.replace(/[–—]/g, "-").replace(/\s*\/\s*/g, "-").replace(/\s*-\s*/g, "-");
}

function normalizeSemester(v) {
  const s = cleanStr(v).toUpperCase();
  if (s === "S1" || s === "S2") return s;
  if (s === "S1S2" || s === "S1&S2") return "S1S2";
  if (s === "1" || s === "SEM1") return "S1";
  if (s === "2" || s === "SEM2") return "S2";
  return "S1";
}

function normalizeExamType(v) {
  const s = cleanStr(v).toUpperCase();
  if (s === "CC") return "CC";
  if (s === "SN") return "SN";
  if (s === "EXAMEN") return "EXAMEN";
  return "SN";
}

function normalizeSessionName(v) {
  return cleanStr(v).toUpperCase().replace(/\s+/g, " ");
}

/**
 * Convertit un classId (format __ ou |) en classKey (filiere::spec::studyYear::cycle)
 */
function classKeyFromClassId(classId) {
  const raw = cleanStr(classId);
  if (!raw) return "";

  // Déjà au bon format ?
  if (raw.includes("::")) return raw;

  // Format __ : filiere__specialiteCode__optionCode__cycle__studyYear
  if (raw.includes("__")) {
    const parts = raw.split("__");
    if (parts.length >= 5) {
      const [filiere, specialiteCode, optionCode, cycle, studyYear] = parts;
      const spec = cleanStr(optionCode) || cleanStr(specialiteCode);
      return `${filiere}::${spec}::${studyYear}::${cycle}`;
    }
  }

  // Format | : academicYear|filiere|specialiteCode|optionCode|cycle|studyYear
  if (raw.includes("|")) {
    const parts = raw.split("|");
    if (parts.length >= 6) {
      const [, filiere, specialiteCode, optionCode, cycle, studyYear] = parts;
      const spec = cleanStr(optionCode) || cleanStr(specialiteCode);
      return `${filiere}::${spec}::${studyYear}::${cycle}`;
    }
  }

  return "";
}

module.exports = {
  cleanStr,
  normalizeAcademicYear,
  normalizeSemester,
  normalizeExamType,
  normalizeSessionName,
  classKeyFromClassId,
};