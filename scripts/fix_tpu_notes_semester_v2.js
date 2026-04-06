// scripts/fix_tpu_notes_semester_v2.js
require("dotenv").config();
const { db } = require("../src/firebase");

const DRY_RUN = process.env.DRY_RUN === "1" || process.env.DRY_RUN === "true";

async function fixTpuNotes() {
  console.log("=== Correction des notes TPU LICENCE3 (recherche large) ===");

  // 1) note_sheets
  const allSheets = await db.collection("note_sheets").limit(5000).get();
  const targetSheets = [];

  for (const doc of allSheets.docs) {
    const data = doc.data();
    const classId = data.classId || "";
    const semester = data.semester || "";
    // Vérifier si c'est TPU et Licence 3, et semestre S1
    if (classId.includes("TPU") && classId.includes("LICENCE3") && semester === "S1") {
      targetSheets.push(doc);
    }
  }

  console.log(`Documents note_sheets ciblés : ${targetSheets.length}`);

  for (const doc of targetSheets) {
    const data = doc.data();
    const oldId = doc.id;
    // Remplacer S1 par S5 dans l'ID (attention: ne pas toucher aux codes matières qui pourraient contenir S1)
    // On peut faire un remplacement ciblé : on remplace "S1" par "S5" dans la partie qui correspond au semestre.
    // Une manière simple : remplacer le premier "__S1__" ou le pattern standard.
    let newId = oldId.replace(/__S1__/g, "__S5__");
    if (newId === oldId) {
      // Si pas trouvé, essayer avec des simples underscores
      newId = oldId.replace(/_S1_/g, "_S5_");
    }
    if (newId === oldId) continue;

    console.log(`🔁 ${oldId} → ${newId}`);

    if (!DRY_RUN) {
      const newRef = db.collection("note_sheets").doc(newId);
      await newRef.set({ ...data, semester: "S5", updatedAt: new Date(), migratedFrom: oldId });
      await doc.ref.delete();
    }
  }

  // 2) notes individuelles
  const allNotes = await db.collection("notes").limit(5000).get();
  const targetNotes = [];

  for (const doc of allNotes.docs) {
    const data = doc.data();
    const classId = data.classId || "";
    const semester = data.semester || "";
    if (classId.includes("TPU") && classId.includes("LICENCE3") && semester === "S1") {
      targetNotes.push(doc);
    }
  }

  console.log(`\nNotes individuelles ciblées : ${targetNotes.length}`);

  for (const doc of targetNotes) {
    const data = doc.data();
    const oldId = doc.id;
    let newId = oldId.replace(/__S1__/g, "__S5__");
    if (newId === oldId) newId = oldId.replace(/_S1_/g, "_S5_");
    if (newId === oldId) continue;

    console.log(`🔁 ${oldId} → ${newId}`);

    if (!DRY_RUN) {
      await db.collection("notes").doc(newId).set({ ...data, semester: "S5", updatedAt: new Date(), migratedFrom: oldId });
      await doc.ref.delete();
    }
  }

  console.log("\n✅ Correction terminée.");
  if (DRY_RUN) console.log("⚠️ Mode DRY RUN : aucune écriture réelle.");
}

fixTpuNotes().catch(console.error);