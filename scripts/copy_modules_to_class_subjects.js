// scripts/copy_modules_to_class_subjects.js
// Copie les champs moduleCode / moduleLabel de subjects vers class_subjects
//
// Usage :
//   DRY_RUN=1 node scripts/copy_modules_to_class_subjects.js   (aperçu)
//   node scripts/copy_modules_to_class_subjects.js            (migration réelle)
//   FORCE_OVERWRITE=1 node scripts/copy_modules_to_class_subjects.js   (force l'écrasement des champs existants)

require("dotenv").config();
const { db, FieldValue } = require("../src/firebase");

const DRY_RUN = process.env.DRY_RUN === "1" || process.env.DRY_RUN === "true";
const FORCE_OVERWRITE = process.env.FORCE_OVERWRITE === "1" || process.env.FORCE_OVERWRITE === "true";

function cleanStr(x) {
  return (x ?? "").toString().trim();
}

async function main() {
  console.log("=== Migration : copie moduleCode/moduleLabel de subjects vers class_subjects ===");
  console.log(`Mode : ${DRY_RUN ? "DRY RUN" : "PRODUCTION"}`);
  console.log(`Force écrasement : ${FORCE_OVERWRITE ? "OUI" : "NON (ne remplit que les champs vides)"}`);

  // 1) Charger tous les sujets pour accès rapide
  console.log("Chargement des sujets...");
  const subjectsSnap = await db.collection("subjects").get();
  const subjectsMap = new Map(); // subjectId -> { moduleCode, moduleLabel }
  subjectsSnap.forEach((doc) => {
    const data = doc.data();
    subjectsMap.set(doc.id, {
      moduleCode: cleanStr(data.moduleCode),
      moduleLabel: cleanStr(data.moduleLabel),
    });
  });
  console.log(`Sujets chargés : ${subjectsMap.size}`);

  // 2) Parcourir class_subjects
  console.log("Chargement des class_subjects...");
  const classSubjectsSnap = await db.collection("class_subjects").get();
  console.log(`Documents class_subjects : ${classSubjectsSnap.size}`);

  let updated = 0;
  let skipped = 0;
  let notFound = 0;
  let alreadyOk = 0;

  const CHUNK = 400;
  let batch = db.batch();
  let ops = 0;

  for (const doc of classSubjectsSnap.docs) {
    const data = doc.data();
    const subjectId = cleanStr(data.subjectId);
    if (!subjectId) {
      // Pas de référence → on ne peut pas copier
      skipped++;
      continue;
    }

    const subjectInfo = subjectsMap.get(subjectId);
    if (!subjectInfo) {
      console.warn(`⚠️ SubjectId ${subjectId} introuvable pour class_subject ${doc.id}`);
      notFound++;
      continue;
    }

    const currentModuleCode = cleanStr(data.moduleCode);
    const currentModuleLabel = cleanStr(data.moduleLabel);
    const needUpdate = FORCE_OVERWRITE
      ? (subjectInfo.moduleCode !== currentModuleCode || subjectInfo.moduleLabel !== currentModuleLabel)
      : ((!currentModuleCode && subjectInfo.moduleCode) || (!currentModuleLabel && subjectInfo.moduleLabel));

    if (!needUpdate) {
      alreadyOk++;
      continue;
    }

    if (DRY_RUN) {
      console.log(`[DRY] Mise à jour de ${doc.id} : moduleCode "${currentModuleCode}" → "${subjectInfo.moduleCode}", moduleLabel "${currentModuleLabel}" → "${subjectInfo.moduleLabel}"`);
      updated++;
      continue;
    }

    // Préparer le patch
    const patch = {
      updatedAt: FieldValue.serverTimestamp(),
    };
    if (subjectInfo.moduleCode) patch.moduleCode = subjectInfo.moduleCode;
    if (subjectInfo.moduleLabel) patch.moduleLabel = subjectInfo.moduleLabel;

    batch.update(doc.ref, patch);
    ops++;
    updated++;

    if (ops >= CHUNK) {
      await batch.commit();
      batch = db.batch();
      ops = 0;
      console.log(`Progress: ${updated} documents traités...`);
    }
  }

  if (!DRY_RUN && ops > 0) {
    await batch.commit();
  }

  console.log("\n=== Résumé ===");
  console.log(`Documents mis à jour : ${updated}`);
  console.log(`Déjà à jour : ${alreadyOk}`);
  console.log(`Ignorés (pas de subjectId) : ${skipped}`);
  console.log(`SubjectId introuvables : ${notFound}`);

  if (DRY_RUN) {
    console.log("⚠️ Mode DRY RUN : aucune écriture réelle.");
  } else {
    console.log("✅ Migration terminée.");
  }
}

main().catch(console.error);