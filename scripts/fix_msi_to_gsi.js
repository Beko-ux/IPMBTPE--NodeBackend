// scripts/fix_msi_to_gsi.js
// Corrige les anciens matricules 25IPMSIxxx -> 25IPGSIxxx
// pour Maintenance Systèmes Informatiques (GSI).

require("dotenv").config(); // pour charger .env si tu en as un
const { db } = require("../src/firebase");
const { buildKeywords } = require("../src/validators");

async function run() {
  console.log("---- Correction des matricules MSI -> GSI ----");

  // 1) Récupérer les étudiants concernés
  // adapte "2025-2026" si besoin
  const snap = await db
    .collection("students")
    .where("academicYear", "==", "2025-2026")
    // IMPORTANT : la nouvelle option pour Maintenance SI est "GSI"
    .where("optionCode", "==", "GSI")
    .get();

  console.log(`Étudiants trouvés : ${snap.size}`);

  const batch = db.batch();
  let count = 0;

  snap.forEach((doc) => {
    const s = doc.data();
    const oldMat = s.matricule;

    if (!oldMat) {
      console.log(`- ${doc.id} : aucun matricule, ignoré`);
      return;
    }

    // On ne touche que les matricules qui ont encore "IPMSI"
    if (!oldMat.includes("IPMSI")) {
      console.log(`- ${doc.id} : ${oldMat} ne contient pas "IPMSI", ignoré`);
      return;
    }

    const newMat = oldMat.replace("IPMSI", "IPGSI");
    console.log(`- ${doc.id} : ${oldMat}  ->  ${newMat}`);

    batch.update(doc.ref, {
      matricule: newMat,
      keywords: buildKeywords({
        lastName: s.lastName,
        firstName: s.firstName,
        matricule: newMat,
      }),
      // petit updatedAt local, ce n'est pas grave si ce n'est pas serverTimestamp
      updatedAt: new Date(),
    });

    count += 1;
  });

  if (count === 0) {
    console.log("Aucun matricule à corriger.");
    process.exit(0);
  }

  await batch.commit();
  console.log(`✅ Correction terminée. Matricules modifiés : ${count}`);
  process.exit(0);
}

run().catch((err) => {
  console.error("❌ Erreur de migration MSI -> GSI :", err);
  process.exit(1);
});
