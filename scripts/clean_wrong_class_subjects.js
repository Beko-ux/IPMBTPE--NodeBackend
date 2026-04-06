// scripts/clean_wrong_class_subjects.js
require("dotenv").config();
const { db } = require("../src/firebase");

const classesToClean = [
  "Filières industrielles__GLI____LICENCE__3",   // adaptez l'ID réel
  "Filières industrielles__BAT____LICENCE__3"
];

async function clean() {
  for (const classId of classesToClean) {
    const snap = await db.collection("class_subjects")
      .where("classId", "==", classId)
      .get();
    const batch = db.batch();
    snap.forEach(doc => batch.delete(doc.ref));
    await batch.commit();
    console.log(`Supprimé ${snap.size} class_subjects pour ${classId}`);
  }
}
clean().catch(console.error);