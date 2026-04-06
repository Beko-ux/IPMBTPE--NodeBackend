// scripts/check_ecue_modules.js
require("dotenv").config();
const { db } = require("../src/firebase");

const cleanStr = (x) => (x ?? "").toString().trim();

async function check() {
  const academicYear = "2025-2026";
  const classId = "Filières de gestion__GRH____LICENCE__3";

  const snap = await db.collection("class_subjects")
    .where("classId", "==", classId)
    .where("academicYear", "==", academicYear)
    .get();

  console.log(`📚 ECUE trouvés : ${snap.size}`);
  let missing = 0;
  snap.forEach(doc => {
    const data = doc.data();
    const code = cleanStr(data.code);
    const moduleCode = cleanStr(data.moduleCode);
    if (!moduleCode) {
      console.log(`   ❌ ${code} → moduleCode manquant`);
      missing++;
    } else {
      console.log(`   ✅ ${code} → moduleCode = ${moduleCode}`);
    }
  });
  console.log(`\nTotal sans moduleCode : ${missing}`);
}

check().catch(console.error);