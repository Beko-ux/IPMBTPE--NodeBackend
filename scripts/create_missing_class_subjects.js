// scripts/create_missing_class_subjects.js
// Crée les documents class_subjects manquants pour toutes les classes, à partir des sujets existants.
// Usage :
//   node scripts/create_missing_class_subjects.js
//   DRY_RUN=1 node scripts/create_missing_class_subjects.js   (aperçu)

require("dotenv").config();
const { db, FieldValue } = require("../src/firebase");

const DRY_RUN = process.env.DRY_RUN === "1" || process.env.DRY_RUN === "true";
const ACADEMIC_YEAR = process.env.ACADEMIC_YEAR || "2025-2026";

function cleanStr(x) { return (x ?? "").toString().trim(); }

function normalizeAcademicYear(y) {
  const s = cleanStr(y);
  if (!s) return "";
  return s.replace(/[–—]/g, "-").replace(/\s*\/\s*/g, "-").replace(/\s*-\s*/g, "-");
}

function buildClassId({ filiere, specialiteCode, optionCode, cycle, studyYear }) {
  return [
    cleanStr(filiere),
    cleanStr(specialiteCode),
    cleanStr(optionCode || ""),
    cleanStr(cycle),
    cleanStr(studyYear),
  ].join("__").replace(/[\/\\]/g, "_");
}

function buildClassSubjectId({ classId, academicYear, code, semesterMode }) {
  const ay = normalizeAcademicYear(academicYear).replace(/[^a-zA-Z0-9-]/g, "_");
  const c = cleanStr(code).replace(/[^a-zA-Z0-9_-]/g, "");
  const sem = cleanStr(semesterMode).replace(/[^a-zA-Z0-9]/g, "");
  return `${cleanStr(classId)}__${ay}__${c}__${sem}`;
}

async function main() {
  console.log("=== Création des class_subjects manquants ===");
  console.log(`Année académique : ${ACADEMIC_YEAR}`);
  console.log(`Mode : ${DRY_RUN ? "DRY RUN" : "PRODUCTION"}\n`);

  // 1) Charger tous les sujets
  const snap = await db.collection("subjects").get();
  console.log(`Sujets trouvés : ${snap.size}`);

  let created = 0;
  let skipped = 0;
  let ignoredNoCode = 0;
  let errors = 0;

  // 2) Grouper les sujets par classe (filiere, specialiteCode, optionCode, cycle, studyYear)
  const subjectsByClass = new Map(); // key = classId (__)

  snap.forEach(doc => {
    const s = doc.data() || {};
    // Ignorer les sujets archivés
    if (s.isArchived) return;

    const filiere = cleanStr(s.filiere);
    const specialiteCode = cleanStr(s.specialiteCode);
    const optionCode = cleanStr(s.optionCode);
    const cycle = cleanStr(s.cycle);
    const studyYear = cleanStr(s.studyYear);

    if (!filiere || !specialiteCode || !cycle || !studyYear) {
      // Pas assez d'infos pour associer à une classe
      skipped++;
      return;
    }

    const classId = buildClassId({ filiere, specialiteCode, optionCode, cycle, studyYear });
    if (!subjectsByClass.has(classId)) subjectsByClass.set(classId, []);
    subjectsByClass.get(classId).push({ id: doc.id, data: s });
  });

  console.log(`Classes identifiées : ${subjectsByClass.size}\n`);

  // 3) Pour chaque classe, créer les class_subjects manquants
  for (const [classId, subjects] of subjectsByClass.entries()) {
    // Récupérer les class_subjects existants pour cette classe (uniquement pour vérifier)
    const existingSnap = await db.collection("class_subjects")
      .where("classId", "==", classId)
      .where("academicYear", "==", ACADEMIC_YEAR)
      .get();

    const existingCodes = new Set();
    existingSnap.forEach(d => {
      const cs = d.data();
      existingCodes.add(cleanStr(cs.code));
    });

    console.log(`\n--- Classe : ${classId} ---`);
    console.log(`  Sujets : ${subjects.length} | déjà présents : ${existingCodes.size}`);

    // Préparer les documents à créer
    const toCreate = [];
    for (const s of subjects) {
      const code = cleanStr(s.data.code || s.data.subjectCode);
      if (!code) {
        console.warn(`  ⚠️ Sujet ${s.data.label || s.id} (id: ${s.id}) ignoré : code manquant.`);
        ignoredNoCode++;
        continue;
      }
      if (!existingCodes.has(code)) {
        toCreate.push(s);
      }
    }

    if (toCreate.length === 0) {
      console.log(`  Aucun nouveau sujet à activer.`);
      continue;
    }

    console.log(`  À activer : ${toCreate.length}`);

    // Batch par lots de 400
    let batch = db.batch();
    let ops = 0;
    let createdInClass = 0;

    for (const { id: subjectId, data: s } of toCreate) {
      const code = cleanStr(s.code || s.subjectCode);
      const label = cleanStr(s.label || s.ueLabel || s.name || s.ecTitle);
      const semesterMode = cleanStr(s.semesterMode || "S1");
      const moduleCode = cleanStr(s.moduleCode || "");
      const moduleLabel = cleanStr(s.moduleLabel || "");
      const credits = s.credits != null ? Number(s.credits) : null;
      const coefficient = s.coefficient != null ? Number(s.coefficient) : 1;

      const docId = buildClassSubjectId({ classId, academicYear: ACADEMIC_YEAR, code, semesterMode });
      const ref = db.collection("class_subjects").doc(docId);

      const newDoc = {
        classId,
        academicYear: ACADEMIC_YEAR,
        subjectId,
        label,
        code,
        semesterMode,
        moduleCode,
        moduleLabel,
        credits,
        coefficient,
        active: true,
        labelOverride: null,
        codeOverride: null,
        creditsOverride: null,
        coefficientOverride: null,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      };

      if (DRY_RUN) {
        console.log(`  [DRY] ${code} → ${docId}`);
        createdInClass++;
      } else {
        batch.set(ref, newDoc);
        ops++;
        createdInClass++;

        if (ops >= 400) {
          await batch.commit();
          batch = db.batch();
          ops = 0;
        }
      }
    }

    if (!DRY_RUN && ops > 0) await batch.commit();
    created += createdInClass;
  }

  console.log("\n=== RÉSULTAT ===");
  console.log(`Documents class_subjects créés : ${created}`);
  console.log(`Sujets ignorés (infos classe manquantes) : ${skipped}`);
  console.log(`Sujets ignorés (code manquant) : ${ignoredNoCode}`);
  console.log(`Erreurs : ${errors}`);
  if (DRY_RUN) {
    console.log("⚠️ Mode DRY RUN : aucune écriture réelle. Lancez sans DRY_RUN=1 pour appliquer.");
  }
}

main().catch(console.error);