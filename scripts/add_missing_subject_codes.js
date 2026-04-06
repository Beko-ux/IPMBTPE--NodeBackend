// scripts/add_missing_subject_codes.js
// Ajoute un champ "code" aux sujets de Licence 3 qui n’en ont pas, avec gestion des doublons.
// Usage : node scripts/add_missing_subject_codes.js
//        DRY_RUN=1 node scripts/add_missing_subject_codes.js (aperçu)

require("dotenv").config();
const { db, FieldValue } = require("../src/firebase");

const DRY_RUN = process.env.DRY_RUN === "1" || process.env.DRY_RUN === "true";

function cleanStr(x) { return (x ?? "").toString().trim(); }

// Génère un code de base à partir du label
function baseCodeFromLabel(label) {
  const words = label.split(/\s+/);
  let code = words
    .map(w => w[0]?.toUpperCase() || "")
    .join("")
    .slice(0, 8);
  if (!code) code = "ECUE";
  return code;
}

async function main() {
  console.log("=== Ajout des codes manquants pour les sujets Licence 3 ===");
  console.log(`Mode : ${DRY_RUN ? "DRY RUN" : "PRODUCTION"}\n`);

  // Charger tous les sujets
  const snap = await db.collection("subjects").get();
  const subjects = [];
  snap.forEach(doc => {
    const data = doc.data();
    const cycle = cleanStr(data.cycle);
    const studyYear = data.studyYear;
    if (cycle === "LICENCE" && studyYear === 3) {
      subjects.push({ id: doc.id, ref: doc.ref, data });
    }
  });
  console.log(`Sujets Licence 3 trouvés : ${subjects.length}`);

  // Compter les occurrences des codes déjà existants (pour gérer les doublons)
  const existingCodes = new Map(); // code -> count
  for (const subj of subjects) {
    const existingCode = cleanStr(subj.data.code || subj.data.subjectCode);
    if (existingCode) {
      existingCodes.set(existingCode, (existingCodes.get(existingCode) || 0) + 1);
    }
  }

  // Préparer une map pour compter les codes générés pendant le parcours
  const generatedCount = new Map();

  let updated = 0;
  let skipped = 0;
  let errors = 0;

  for (const subj of subjects) {
    const existingCode = cleanStr(subj.data.code || subj.data.subjectCode);
    if (existingCode) {
      console.log(`⏩ ${subj.id} a déjà un code : ${existingCode}`);
      skipped++;
      continue;
    }

    const label = cleanStr(subj.data.label || subj.data.ueLabel || subj.data.name || "");
    if (!label) {
      console.warn(`⚠️ ${subj.id} : label manquant, impossible de générer un code`);
      errors++;
      continue;
    }

    let baseCode = baseCodeFromLabel(label);
    let finalCode = baseCode;
    let suffix = 1;

    // Vérifier les doublons : d'abord parmi les codes déjà existants dans la base
    if (existingCodes.has(finalCode)) {
      suffix = existingCodes.get(finalCode) + 1;
      finalCode = `${baseCode}_${suffix}`;
    }
    // Ensuite, vérifier les codes générés pendant ce même parcours
    while (generatedCount.has(finalCode)) {
      suffix++;
      finalCode = `${baseCode}_${suffix}`;
    }

    generatedCount.set(finalCode, (generatedCount.get(finalCode) || 0) + 1);
    console.log(`🔁 ${subj.id} : ajout code = "${finalCode}" (label: "${label}")`);

    if (!DRY_RUN) {
      try {
        await subj.ref.set({ code: finalCode }, { merge: true });
        updated++;
      } catch (err) {
        console.error(`❌ Erreur pour ${subj.id} :`, err.message);
        errors++;
      }
    } else {
      updated++;
    }
  }

  console.log("\n=== RÉSULTAT ===");
  console.log(`Sujets traités : ${subjects.length}`);
  console.log(`Codes ajoutés : ${updated}`);
  console.log(`Déjà présents : ${skipped}`);
  console.log(`Erreurs : ${errors}`);
  if (DRY_RUN) console.log("⚠️ Mode DRY RUN – aucune écriture réelle.");
}

main().catch(console.error);