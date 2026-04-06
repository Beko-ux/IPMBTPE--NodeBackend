require("dotenv").config();
const { db } = require("../src/firebase");

const DRY_RUN = process.env.DRY_RUN === "1" || process.env.DRY_RUN === "true";

function cleanStr(x) {
  return (x ?? "").toString().trim();
}

/**
 * Convertit un classId au format pipe en format __
 * Format pipe : "2025-2026|filiere|specialiteCode|optionCode|cycle|studyYear"
 * Format __ : "filiere__specialiteCode__optionCode__cycle__studyYear"
 */
function pipeToUnderscore(pipeId) {
  const parts = pipeId.split("|");
  if (parts.length < 6) return null;
  const [, filiere, specialiteCode, optionCode, cycle, studyYear] = parts;
  return [filiere, specialiteCode, optionCode, cycle, studyYear].join("__");
}

async function migrateNotes() {
  console.log("=== Migration des notes : classId pipe → __ ===");
  const snap = await db.collection("notes").get();
  console.log(`Total notes : ${snap.size}`);

  let updated = 0;
  let skipped = 0;

  for (const doc of snap.docs) {
    const data = doc.data();
    const oldClassId = data.classId;
    if (!oldClassId) {
      skipped++;
      continue;
    }

    // Vérifier si c'est un pipe
    if (!oldClassId.includes("|")) {
      skipped++;
      continue;
    }

    const newClassId = pipeToUnderscore(oldClassId);
    if (!newClassId) {
      console.warn(`⚠️ Impossible de convertir ${oldClassId}`);
      skipped++;
      continue;
    }

    // Vérifier que la classe existe dans la collection classes (optionnel)
    const classRef = db.collection("classes").doc(newClassId);
    const classSnap = await classRef.get();
    if (!classSnap.exists) {
      console.warn(`⚠️ Classe ${newClassId} introuvable dans 'classes', migration quand même?`);
      // On peut décider de migrer quand même
    }

    console.log(`🔁 ${doc.id} : ${oldClassId} → ${newClassId}`);

    if (!DRY_RUN) {
      await doc.ref.update({
        classId: newClassId,
        updatedAt: new Date().toISOString(),
      });
    }
    updated++;
  }

  console.log(`Résultat : ${updated} notes mises à jour, ${skipped} ignorées.`);
  if (DRY_RUN) console.log("⚠️ Mode DRY RUN : aucune écriture réelle.");
}

async function main() {
  console.log(`Mode : ${DRY_RUN ? "DRY RUN" : "PRODUCTION"}`);
  await migrateNotes();
  console.log("Migration terminée.");
}

main().catch(console.error);