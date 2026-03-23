require("dotenv").config();
const { db } = require("../src/firebase");

const DRY_RUN = process.env.DRY_RUN === "1" || process.env.DRY_RUN === "true";

function cleanStr(x) {
  return (x ?? "").toString().trim();
}

/**
 * Extrait studyYear depuis classKey (format "filiere::spec::year::cycle")
 * @param {string} classKey
 * @returns {number|null}
 */
function getStudyYearFromClassKey(classKey) {
  const parts = cleanStr(classKey).split("::");
  if (parts.length < 4) return null;
  const year = parseInt(parts[2], 10);
  return isNaN(year) ? null : year;
}

/**
 * Calcule les semestres absolus à partir de studyYear
 * studyYear=1 → S1, S2
 * studyYear=2 → S3, S4
 * studyYear=3 → S5, S6
 * studyYear=4 → S7, S8
 * studyYear=5 → S9, S10
 */
function getAbsoluteSemesters(studyYear) {
  const base = (studyYear - 1) * 2;
  return [`S${base + 1}`, `S${base + 2}`];
}

/**
 * Transforme un semestre relatif (S1, S2) en semestre absolu selon studyYear
 * @param {string} relativeSemester "S1" ou "S2"
 * @param {number} studyYear
 * @returns {string}
 */
function relativeToAbsolute(relativeSemester, studyYear) {
  const [abs1, abs2] = getAbsoluteSemesters(studyYear);
  if (relativeSemester === "S1") return abs1;
  if (relativeSemester === "S2") return abs2;
  return relativeSemester; // fallback
}

/**
 * Construit la nouvelle clé du document evaluation_anonymats
 * Format original : academicYear__classKey__semester__examType__sessionName
 * Ici semester est remplacé par le semestre absolu
 */
function buildNewKey(academicYear, classKey, absoluteSemester, examType, sessionName) {
  const y = cleanStr(academicYear);
  const ck = cleanStr(classKey);
  const sem = cleanStr(absoluteSemester);
  const et = cleanStr(examType);
  const sn = cleanStr(sessionName);
  return `${y}__${ck}__${sem}__${et}__${sn}`;
}

async function migrateEvaluationAnonymats() {
  console.log("=== Migration evaluation_anonymats ===");
  const snap = await db.collection("evaluation_anonymats").get();
  console.log(`Nombre de documents trouvés : ${snap.size}`);

  let patched = 0;
  let skipped = 0;

  for (const doc of snap.docs) {
    const data = doc.data() || {};
    const oldKey = doc.id;

    // Extraire les composants de l'ancienne clé (format : y__ck__sem__et__sn)
    const parts = oldKey.split("__");
    if (parts.length < 5) {
      console.warn(`⚠️ Format de clé inattendu : ${oldKey}, ignoré.`);
      skipped++;
      continue;
    }
    const [academicYear, classKey, relativeSemester, examType, sessionName] = parts;

    // Récupérer studyYear depuis classKey
    const studyYear = getStudyYearFromClassKey(classKey);
    if (!studyYear) {
      console.warn(`⚠️ studyYear non trouvé dans classKey "${classKey}" pour ${oldKey}, ignoré.`);
      skipped++;
      continue;
    }

    const absoluteSemester = relativeToAbsolute(relativeSemester, studyYear);
    if (absoluteSemester === relativeSemester) {
      // Déjà absolu ? On vérifie (si studyYear=1, S1 reste S1)
      console.log(`⏩ Pas de changement pour ${oldKey} (semestre déjà absolu).`);
      skipped++;
      continue;
    }

    const newKey = buildNewKey(academicYear, classKey, absoluteSemester, examType, sessionName);

    console.log(`🔁 ${oldKey} → ${newKey}`);
    console.log(`   (studyYear=${studyYear}, ${relativeSemester} → ${absoluteSemester})`);

    if (!DRY_RUN) {
      // Copier le document sous la nouvelle clé
      const newRef = db.collection("evaluation_anonymats").doc(newKey);
      await newRef.set({
        ...data,
        semester: absoluteSemester,     // mettre à jour le champ semester
        updatedAt: new Date(),
        migratedFrom: oldKey,           // trace
      });
      // Supprimer l'ancien
      await doc.ref.delete();
      console.log(`   ✅ Migration effectuée.`);
    }
    patched++;
  }

  console.log(`\nRésumé : ${patched} document(s) migré(s), ${skipped} ignoré(s).`);
  if (DRY_RUN) console.log("⚠️ Mode DRY RUN : aucune écriture réelle.");
}

async function main() {
  console.log(`Mode : ${DRY_RUN ? "DRY RUN" : "PRODUCTION"}`);
  await migrateEvaluationAnonymats();
  console.log("\nMigration terminée.");
}

main().catch(console.error);