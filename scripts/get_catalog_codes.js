// scripts/get_catalog_codes.js
require("dotenv").config();
const { db } = require("../src/firebase");

const cleanStr = (x) => (x ?? "").toString().trim();

async function getCatalogCodes() {
  const filiere = "Filières de gestion";
  const specialiteCode = "GRH";
  const cycle = "LICENCE";
  const studyYear = 3;

  const snap = await db.collection("subjects")
    .where("filiere", "==", filiere)
    .where("specialiteCode", "==", specialiteCode)
    .where("cycle", "==", cycle)
    .where("studyYear", "==", studyYear)
    .get();

  const codes = new Set();
  snap.forEach(doc => {
    const data = doc.data();
    const code = cleanStr(data.code || data.subjectCode);
    if (code) codes.add(code);
  });

  console.log(`📚 Catalogue ECUE pour GRH-LICENCE3 : ${codes.size} codes`);
  console.log(Array.from(codes).sort());
}

getCatalogCodes().catch(console.error);