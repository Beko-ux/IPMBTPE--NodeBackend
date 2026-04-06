// scripts/normalize_ecue_codes.js
require("dotenv").config();
const { db, FieldValue } = require("../src/firebase");

const cleanStr = (x) => (x ?? "").toString().trim();

async function normalizeEcueCodes() {
  const academicYear = "2025-2026";
  // Adaptez l'ID de classe si nécessaire (par ex pour GLI, BAT...)
  const classId = "Filières de gestion__GRH____LICENCE__3";

  // Récupérer tous les ECUE activés pour cette classe, avec moduleCode
  const ecueSnap = await db.collection("class_subjects")
    .where("classId", "==", classId)
    .where("academicYear", "==", academicYear)
    .where("active", "==", true)
    .get();

  const ueMap = new Map(); // moduleCode -> [{id, oldCode}]
  ecueSnap.forEach(doc => {
    const data = doc.data();
    const ecueCode = cleanStr(data.code);
    const moduleCode = cleanStr(data.moduleCode);
    if (!ecueCode || !moduleCode) return;
    if (!ueMap.has(moduleCode)) ueMap.set(moduleCode, []);
    ueMap.get(moduleCode).push({ id: doc.id, oldCode: ecueCode });
  });

  const batch = db.batch();
  let ops = 0;
  for (const [moduleCode, ecues] of ueMap.entries()) {
    // Trier les ECUE par ordre alphabétique
    ecues.sort((a, b) => a.oldCode.localeCompare(b.oldCode));
    ecues.forEach((ecue, idx) => {
      const newCode = `${moduleCode}${idx + 1}`; // ex: LPGRH541, LPGRH542...
      if (ecue.oldCode === newCode) return;
      console.log(`   ${ecue.oldCode} → ${newCode}`);
      batch.update(db.collection("class_subjects").doc(ecue.id), {
        code: newCode,
        codeOverride: newCode,
        updatedAt: FieldValue.serverTimestamp(),
      });
      ops++;
    });
  }

  if (ops === 0) {
    console.log("✅ Aucun ECUE à renommer.");
    return;
  }

  const CHUNK = 450;
  for (let i = 0; i < ops; i += CHUNK) {
    await batch.commit();
    console.log(`Commit ${i + CHUNK}...`);
  }
  console.log(`✅ ${ops} ECUE renommés.`);
}

normalizeEcueCodes().catch(console.error);