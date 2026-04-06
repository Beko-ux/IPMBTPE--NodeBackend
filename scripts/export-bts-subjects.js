// scripts/export-bts-subjects.js
require("dotenv").config();
const admin = require("firebase-admin");
const fs = require("fs");
const path = require("path");

// Charger la clé Firebase Admin
const keyPath = process.env.FIREBASE_KEY_PATH || "./firebase-key.json";
const serviceAccount = JSON.parse(fs.readFileSync(path.resolve(keyPath), "utf8"));

if (!admin.apps.length) {
  admin.initializeApp({ credential: admin.credential.cert(serviceAccount) });
}
const db = admin.firestore();

const cleanStr = (x) => (x ?? "").toString().trim();

// Options cibles
const options = ["GLI", "GSI"];
const cycle = "BTS";

async function exportSubjects() {
  const allDocs = [];

  for (const opt of options) {
    // Récupérer les classes BTS 1ère et 2ème année pour l'option
    // La structure classId est : Filières industrielles____OPTION__BTS__ANNEE
    // Exemple : "Filières industrielles____GLI__BTS__1"
    const query1 = db.collection("class_subjects")
      .where("classId", "==", `Filières industrielles____${opt}__${cycle}__1`);
    const query2 = db.collection("class_subjects")
      .where("classId", "==", `Filières industrielles____${opt}__${cycle}__2`);

    const snap1 = await query1.get();
    const snap2 = await query2.get();
    snap1.forEach(doc => allDocs.push({ id: doc.id, ...doc.data() }));
    snap2.forEach(doc => allDocs.push({ id: doc.id, ...doc.data() }));
  }

  // Construire le tableau CSV
  const rows = [["Classe", "Code ECUE", "Intitulé", "Crédits", "Semestre", "UE Code", "UE Libellé", "Actif"]];

  for (const doc of allDocs) {
    const classId = cleanStr(doc.classId);
    const code = cleanStr(doc.codeOverride || doc.code || "");
    const label = cleanStr(doc.labelOverride || doc.label || "");
    const credits = doc.creditsOverride ?? doc.credits ?? "";
    const semester = cleanStr(doc.semesterMode || "");
    const moduleCode = cleanStr(doc.moduleCode || "");
    const moduleLabel = cleanStr(doc.moduleLabel || "");
    const active = doc.active ? "Oui" : "Non";

    // Ignorer les entrées sans code ou sans intitulé
    if (!code || !label) continue;

    rows.push([classId, code, label, credits, semester, moduleCode, moduleLabel, active]);
  }

  // Trier par classe, puis par code
  rows.sort((a, b) => {
    const aClass = a[0];
    const bClass = b[0];
    if (aClass !== bClass) return aClass.localeCompare(bClass);
    return a[1].localeCompare(b[1]);
  });

  // Générer le fichier CSV
  const csvContent = rows.map(row =>
    row.map(cell => `"${String(cell).replace(/"/g, '""')}"`).join(",")
  ).join("\n");

  const outputDir = path.resolve(__dirname, "../exports");
  if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir);
  const filename = `bts_${options.join("_")}_subjects_${new Date().toISOString().slice(0, 10)}.csv`;
  const filePath = path.join(outputDir, filename);
  fs.writeFileSync(filePath, csvContent, "utf8");

  console.log(`✅ Export terminé : ${filePath}`);
  console.log(`Total matières : ${rows.length - 1}`);
}

exportSubjects().catch(console.error);