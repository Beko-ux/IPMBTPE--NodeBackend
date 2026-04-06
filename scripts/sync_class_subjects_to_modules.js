// scripts/sync_class_subjects_to_modules.js (corrigé)
require("dotenv").config();
const { db, FieldValue } = require("../src/firebase");

const DRY_RUN = process.env.DRY_RUN === "1" || process.env.DRY_RUN === "true";

function cleanStr(x) {
  return (x ?? "").toString().trim();
}

function buildClassKey({ filiere, specialiteCode, studyYear, cycle }) {
  const f = cleanStr(filiere);
  const s = cleanStr(specialiteCode);
  const y = String(studyYear ?? "").trim();
  const c = cleanStr(cycle || "");
  return `${f}::${s}::${y}::${c}`;
}

function moduleDocId(code, classKey) {
  const c = cleanStr(code);
  const k = cleanStr(classKey);
  return `${c}__${k}`;
}

async function syncClassSubjectsToModules(academicYear = "2025-2026") {
  console.log("=== Synchronisation des modules depuis class_subjects vers modules ===");
  console.log(`Mode : ${DRY_RUN ? "DRY RUN" : "PRODUCTION"}`);
  console.log(`Année académique ciblée : ${academicYear}\n`);

  // 1) Récupérer tous les class_subjects actifs de l'année, qui ont un moduleCode
  const snap = await db
    .collection("class_subjects")
    .where("academicYear", "==", academicYear)
    .where("active", "==", true)
    .where("moduleCode", "!=", null)
    .limit(10000)
    .get();

  console.log(`Class_subjects avec moduleCode trouvés : ${snap.size}`);

  // Grouper par (classKey, moduleCode)
  const groups = new Map(); // key = `${classKey}::${moduleCode}` -> { classKey, moduleCode, moduleLabel, creditsTotal, ecueCount, filiere, specialiteCode, cycle, studyYear }

  for (const doc of snap.docs) {
    const cs = doc.data();
    const classId = cleanStr(cs.classId);
    const moduleCode = cleanStr(cs.moduleCode);
    if (!classId || !moduleCode) continue;

    // Extraire les infos de la classe depuis le classId (format __)
    // classId est de type "filiere__specialiteCode__optionCode__cycle__studyYear"
    const parts = classId.split("__");
    if (parts.length < 5) continue;
    const [filiere, specialiteCode, optionCode, cycle, studyYear] = parts;

    // Construire le classKey (sans optionCode)
    const classKey = buildClassKey({ filiere, specialiteCode, studyYear, cycle });
    const key = `${classKey}::${moduleCode}`;

    if (!groups.has(key)) {
      groups.set(key, {
        classKey,
        moduleCode,
        moduleLabel: cleanStr(cs.moduleLabel) || moduleCode,
        creditsTotal: 0,
        ecueCount: 0,
        filiere,
        specialiteCode,
        cycle,
        studyYear: Number(studyYear),
      });
    }
    const group = groups.get(key);
    group.creditsTotal += Number(cs.credits ?? 0);
    group.ecueCount += 1;
  }

  console.log(`Modules uniques détectés : ${groups.size}`);

  let created = 0;
  let updated = 0;
  let skipped = 0;

  // Pour chaque groupe, créer/mettre à jour le module dans la collection "modules"
  for (const group of groups.values()) {
    const docId = moduleDocId(group.moduleCode, group.classKey);
    const ref = db.collection("modules").doc(docId);

    if (DRY_RUN) {
      console.log(`  [DRY] ${group.classKey} / ${group.moduleCode} : ${group.ecueCount} ECUE, crédits totaux=${group.creditsTotal}`);
      created++;
      continue;
    }

    const snapDoc = await ref.get();
    const now = new Date();

    const moduleData = {
      code: group.moduleCode,
      label: group.moduleLabel,
      classKey: group.classKey,
      filiere: group.filiere,
      specialiteCode: group.specialiteCode,
      studyYear: group.studyYear,
      cycle: group.cycle,
      credit: group.creditsTotal,
      updatedAt: FieldValue.serverTimestamp(),
    };

    if (!snapDoc.exists) {
      moduleData.createdAt = FieldValue.serverTimestamp();
      await ref.set(moduleData);
      created++;
      console.log(`  ✅ Créé : ${group.moduleCode} (${group.ecueCount} ECUE, ${group.creditsTotal} cr)`);
    } else {
      // Mise à jour du crédit (au cas où il aurait changé)
      await ref.update({
        credit: group.creditsTotal,
        updatedAt: FieldValue.serverTimestamp(),
      });
      updated++;
      console.log(`  🔄 Mis à jour : ${group.moduleCode} (crédits mis à jour à ${group.creditsTotal})`);
    }
  }

  console.log(`\nRésultat : ${created} modules créés, ${updated} mis à jour, ${skipped} ignorés.`);
  if (DRY_RUN) console.log("⚠️ Mode DRY RUN : aucune écriture réelle.");
}

async function main() {
  const academicYear = process.argv[2] || "2025-2026";
  await syncClassSubjectsToModules(academicYear);
}

main().catch(console.error);