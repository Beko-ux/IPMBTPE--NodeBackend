// src/matricule.js
// Gestion des compteurs et génération / libération des matricules Firestore.

const { db, FieldValue } = require("./firebase");

/**
 * Convertit l'année d'étude en chiffre de niveau pour le matricule.
 * studyYear = 1 -> 0 ; 2 -> 1 ; 3 -> 2 ; etc. (borné entre 0 et 9)
 */
function getLevelDigitFromStudyYear(studyYear) {
  const n = Number(studyYear || 1);
  if (!Number.isFinite(n)) return 0;
  let d = n - 1;
  if (d < 0) d = 0;
  if (d > 9) d = 9;
  return d;
}

/**
 * Génération interne dans une transaction existante.
 * - academicYear: "2025-2026"
 * - filiereType: "gestion" | "juridique" | "industriel"
 * - specialiteCode / optionCode: ex "CGE", "MEC"
 * - studyYear: 1, 2, 3...
 * - tx: transaction Firestore
 */
async function _generateInTx({
  academicYear,
  filiereType,
  specialiteCode,
  optionCode,
  studyYear,
  tx,
}) {
  if (!academicYear) {
    throw new Error("Année académique manquante pour le matricule");
  }

  const match = /^(\d{4})-\d{4}$/.exec(academicYear);
  if (!match) {
    throw new Error("Format d'année académique invalide");
  }

  const yearStart = Number(match[1]);
  const yearShort = String(yearStart).slice(2); // "25"

  // Pour les filières industrielles : on prend le code d'option, sinon celui de la spécialité
  const code = filiereType === "industriel" ? optionCode : specialiteCode;
  if (!code) {
    throw new Error(
      "Code de spécialité/option manquant pour la génération du matricule"
    );
  }

  const levelDigit = getLevelDigitFromStudyYear(studyYear); // 0,1,2...
  const key = `${yearShort}_${code}_${levelDigit}`; // ex: "25_MEC_0"

  const counterRef = db.collection("counters").doc(key);
  const snap = await tx.get(counterRef);

  let lastNumber = 0;
  let available = [];

  if (snap.exists) {
    const data = snap.data();
    if (typeof data.lastNumber === "number") lastNumber = data.lastNumber;
    if (Array.isArray(data.availableNumbers))
      available = data.availableNumbers.slice();
  }

  let twoDigitNumber;

  if (available.length > 0) {
    // On réutilise le plus petit numéro libre
    available.sort((a, b) => a - b);
    twoDigitNumber = available.shift();
  } else {
    // Sinon on continue d'incrémenter
    lastNumber += 1;
    twoDigitNumber = lastNumber;
  }

  const twoStr = String(twoDigitNumber).padStart(2, "0"); // "01", "02", ...
  const seqStr = `${levelDigit}${twoStr}`; // ex: "001", "102"

  tx.set(
    counterRef,
    {
      yearShort,
      code,
      levelDigit,
      lastNumber,
      availableNumbers: available,
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );

  const matricule = `${yearShort}IP${code}${seqStr}`; // ex: "25IPMEC001"
  return matricule;
}

/**
 * API publique : generateMatricule
 * - peut être appelée avec une transaction existante (tx ou transaction)
 *   ou sans (dans ce cas on crée une transaction interne).
 */
async function generateMatricule(params) {
  const { tx, transaction, ...rest } = params;
  const t = tx || transaction;

  if (t) {
    return _generateInTx({ ...rest, tx: t });
  }

  return db.runTransaction(async (innerTx) =>
    _generateInTx({ ...rest, tx: innerTx })
  );
}

/**
 * Libère un matricule pour qu'il puisse être réutilisé.
 * On ajoute son "numéro 2 chiffres" dans availableNumbers.
 *
 * matricule: ex "25IPMEC002"
 */
async function _releaseInTx({ matricule, tx }) {
  if (!matricule) return;

  const m = /^(\d{2})IP([A-Z0-9]{3})(\d{3})$/.exec(matricule);
  if (!m) {
    // Format non reconnu → on ne fait rien
    return;
  }

  const yearShort = m[1];       // "25"
  const code = m[2];            // "MEC"
  const seqPart = m[3];         // "002"
  const levelDigit = seqPart[0]; // "0"
  const twoDigitNumber = Number(seqPart.slice(1)); // 2

  if (!Number.isFinite(twoDigitNumber) || twoDigitNumber <= 0) return;

  const key = `${yearShort}_${code}_${levelDigit}`;
  const counterRef = db.collection("counters").doc(key);
  const snap = await tx.get(counterRef);

  let lastNumber = 0;
  let available = [];

  if (snap.exists) {
    const data = snap.data();
    if (typeof data.lastNumber === "number") lastNumber = data.lastNumber;
    if (Array.isArray(data.availableNumbers))
      available = data.availableNumbers.slice();
  }

  if (!available.includes(twoDigitNumber)) {
    available.push(twoDigitNumber);
  }
  available.sort((a, b) => a - b);

  tx.set(
    counterRef,
    {
      yearShort,
      code,
      levelDigit,
      lastNumber,
      availableNumbers: available,
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );
}

async function releaseMatricule({ matricule, tx, transaction }) {
  const t = tx || transaction;
  if (t) {
    return _releaseInTx({ matricule, tx: t });
  }
  return db.runTransaction(async (innerTx) =>
    _releaseInTx({ matricule, tx: innerTx })
  );
}

module.exports = {
  generateMatricule,
  releaseMatricule,
};
