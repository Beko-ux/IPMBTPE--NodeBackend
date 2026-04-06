require("dotenv").config();
const { db, FieldValue } = require("../src/firebase");

const DRY_RUN = process.env.DRY_RUN === "1" || process.env.DRY_RUN === "true";

function cleanStr(x) {
  return (x ?? "").toString().trim();
}

async function syncModulesToClassSubjects() {
  console.log("=== Synchronisation des modules vers class_subjects ===");
  console.log(`Mode : ${DRY_RUN ? "DRY RUN" : "PRODUCTION"}\n`);

  // Récupérer tous les subjects qui ont un moduleCode et moduleClassKey
  const snapSubjects = await db
    .collection("subjects")
    .where("moduleCode", "!=", null)
    .limit(10000)
    .get();

  console.log(`Subjects avec moduleCode trouvés : ${snapSubjects.size}`);

  // Grouper par classKey et par moduleCode
  const map = new Map(); // classKey -> Map(moduleCode -> { moduleLabel, subjectIds[] })

  for (const doc of snapSubjects.docs) {
    const s = doc.data() || {};
    const moduleCode = cleanStr(s.moduleCode);
    const moduleLabel = cleanStr(s.moduleLabel) || moduleCode;
    const classKey = cleanStr(s.moduleClassKey);

    if (!moduleCode || !classKey) continue;

    if (!map.has(classKey)) map.set(classKey, new Map());
    const classMap = map.get(classKey);
    if (!classMap.has(moduleCode)) {
      classMap.set(moduleCode, { moduleLabel, subjectIds: [] });
    }
    classMap.get(moduleCode).subjectIds.push(doc.id);
  }

  console.log(`Classes avec modules : ${map.size}`);

  // Pour chaque classe, récupérer les documents class_subjects correspondants
  let updated = 0;
  let skipped = 0;

  for (const [classKey, moduleMap] of map.entries()) {
    // Trouver le classId (format __) à partir du classKey
    // Le classKey est "filiere::spec::studyYear::cycle"
    const parts = classKey.split("::");
    if (parts.length < 4) {
      console.warn(`⚠️ classKey invalide : ${classKey}, ignoré.`);
      continue;
    }
    const [filiere, spec, studyYear, cycle] = parts;

    // Construire l'ID de classe au format __ (utilisé dans class_subjects)
    const optionCode = ""; // on ne connaît pas l'optionCode ici
    const classId = [filiere, spec, optionCode, cycle, studyYear].join("__");

    // Récupérer tous les class_subjects actifs pour cette classe/année
    // On suppose que academicYear est celui utilisé dans le contexte (par ex. 2025-2026)
    // Pour la synchronisation, on peut utiliser l'année académique en cours (2025-2026) ou la détecter
    const academicYear = "2025-2026"; // à ajuster si besoin

    const snapCS = await db
      .collection("class_subjects")
      .where("classId", "==", classId)
      .where("academicYear", "==", academicYear)
      .where("active", "==", true)
      .get();

    // Créer un mapping subjectId -> docRef
    const subjectToRef = new Map();
    snapCS.forEach((doc) => {
      const cs = doc.data();
      const sid = cleanStr(cs.subjectId);
      if (sid) subjectToRef.set(sid, doc.ref);
    });

    // Pour chaque module, mettre à jour les class_subjects concernés
    for (const [moduleCode, { moduleLabel, subjectIds }] of moduleMap.entries()) {
      const toUpdate = subjectIds.filter((sid) => subjectToRef.has(sid));
      if (toUpdate.length === 0) continue;

      console.log(`  ${classKey} / ${moduleCode} : ${toUpdate.length} ECUE`);

      if (!DRY_RUN) {
        const batch = db.batch();
        for (const sid of toUpdate) {
          batch.set(
            subjectToRef.get(sid),
            { moduleCode, moduleLabel, updatedAt: FieldValue.serverTimestamp() },
            { merge: true }
          );
        }
        await batch.commit();
      }
      updated += toUpdate.length;
    }
  }

  console.log(`\n✅ Synchronisation terminée : ${updated} ECUE mises à jour, ${skipped} ignorées.`);
  if (DRY_RUN) console.log("⚠️ Mode DRY RUN : aucune écriture réelle.");
}

syncModulesToClassSubjects().catch(console.error);