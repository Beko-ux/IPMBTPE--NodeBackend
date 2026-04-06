// scripts/fix_licence3_notes_semester.js
require("dotenv").config();
const { db } = require("../src/firebase");

const DRY_RUN = process.env.DRY_RUN === "1" || process.env.DRY_RUN === "true";

// Fonction pour extraire le studyYear d'un classId (même logique que dans le backend)
function extractStudyYearFromClassId(classId) {
  const raw = (classId ?? "").toString().trim();
  if (!raw) return null;

  // Format __
  if (raw.includes("__")) {
    const parts = raw.split("__");
    if (parts.length >= 5) {
      const studyYear = parts[parts.length - 1];
      const num = Number(studyYear);
      return isNaN(num) ? null : num;
    }
  }

  // Format |
  if (raw.includes("|")) {
    const parts = raw.split("|");
    if (parts.length >= 6) {
      const studyYear = parts[parts.length - 1];
      const num = Number(studyYear);
      return isNaN(num) ? null : num;
    }
  }

  return null;
}

async function fixLicence3Notes() {
  console.log("=== Correction des notes de Licence 3 (semestre relatif → absolu) ===");

  // 1) note_sheets
  const allSheets = await db.collection("note_sheets").limit(10000).get();
  const targetSheets = [];

  for (const doc of allSheets.docs) {
    const data = doc.data();
    const classId = data.classId || "";
    const semester = data.semester || "";

    const studyYear = extractStudyYearFromClassId(classId);
    // On ne traite que les classes dont studyYear = 3 (Licence 3)
    if (studyYear !== 3) continue;
    if (semester !== "S1") continue;

    targetSheets.push(doc);
  }

  console.log(`Documents note_sheets ciblés : ${targetSheets.length}`);

  for (const doc of targetSheets) {
    const data = doc.data();
    const oldId = doc.id;

    // Remplacer le semestre dans l'ID
    let newId = oldId.replace(/__S1__/g, "__S5__");
    if (newId === oldId) newId = oldId.replace(/_S1_/g, "_S5_");
    if (newId === oldId) continue;

    console.log(`🔁 ${oldId} → ${newId}`);

    if (!DRY_RUN) {
      const newRef = db.collection("note_sheets").doc(newId);
      await newRef.set({ ...data, semester: "S5", updatedAt: new Date(), migratedFrom: oldId });
      await doc.ref.delete();
    }
  }

  // 2) notes individuelles
  const allNotes = await db.collection("notes").limit(50000).get();
  const targetNotes = [];

  for (const doc of allNotes.docs) {
    const data = doc.data();
    const classId = data.classId || "";
    const semester = data.semester || "";

    const studyYear = extractStudyYearFromClassId(classId);
    if (studyYear !== 3) continue;
    if (semester !== "S1") continue;

    targetNotes.push(doc);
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

fixLicence3Notes().catch(console.error);