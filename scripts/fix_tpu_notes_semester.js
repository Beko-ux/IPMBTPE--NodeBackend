// scripts/fix_tpu_notes_semester.js
require("dotenv").config();
const { db } = require("../src/firebase");

const DRY_RUN = process.env.DRY_RUN === "1" || process.env.DRY_RUN === "true";

async function fixTpuNotes() {
  console.log("=== Correction des notes TPU LICENCE3 ===");

  const classId = "Filières industrielles__TPU____LICENCE__3";
  const academicYear = "2025-2026";

  // 1) note_sheets avec semester = "S1"
  const snap = await db.collection("note_sheets")
    .where("classId", "==", classId)
    .where("academicYear", "==", academicYear)
    .where("semester", "==", "S1")
    .limit(100)
    .get();

  console.log(`Documents note_sheets trouvés : ${snap.size}`);

  for (const doc of snap.docs) {
    const data = doc.data();
    const oldId = doc.id;
    const newId = oldId.replace(/__S1__/, "__S5__");
    if (newId === oldId) continue;

    console.log(`🔁 ${oldId} → ${newId}`);

    if (!DRY_RUN) {
      const newRef = db.collection("note_sheets").doc(newId);
      await newRef.set({ ...data, semester: "S5", updatedAt: new Date(), migratedFrom: oldId });
      await doc.ref.delete();
    }
  }

  // 2) notes individuelles
  const notesSnap = await db.collection("notes")
    .where("classId", "==", classId)
    .where("academicYear", "==", academicYear)
    .where("semester", "==", "S1")
    .limit(500)
    .get();

  console.log(`\nNotes individuelles trouvées : ${notesSnap.size}`);

  for (const doc of notesSnap.docs) {
    const data = doc.data();
    const oldId = doc.id;
    const newId = oldId.replace(/__S1__/, "__S5__");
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