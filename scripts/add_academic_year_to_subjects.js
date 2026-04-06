// scripts/add_academic_year_to_subjects.js
const { db } = require("../src/firebase");
async function run() {
  const snap = await db.collection("subjects").get();
  for (const doc of snap.docs) {
    const data = doc.data();
    if (!data.academicYear && !data.isArchived) {
      await doc.ref.set({ academicYear: "2025-2026" }, { merge: true });
      console.log(`Mise à jour de ${doc.id}`);
    }
  }
}
run();