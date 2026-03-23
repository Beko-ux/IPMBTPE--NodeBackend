require("dotenv").config();
const { db } = require("../src/firebase");

const DRY_RUN = process.env.DRY_RUN === "1" || process.env.DRY_RUN === "true";

function cleanStr(x) {
  return (x ?? "").toString().trim();
}

/**
 * Extrait studyYear depuis classKey (format "filiere::spec::year::cycle")
 */
function getStudyYearFromClassKey(classKey) {
  const parts = cleanStr(classKey).split("::");
  if (parts.length < 4) return null;
  const year = parseInt(parts[2], 10);
  return isNaN(year) ? null : year;
}

/**
 * Calcule les semestres absolus à partir de studyYear
 */
function getAbsoluteSemesters(studyYear) {
  const base = (studyYear - 1) * 2;
  return [`S${base + 1}`, `S${base + 2}`];
}

/**
 * Transforme un semestre relatif (S1, S2) en semestre absolu selon studyYear
 */
function relativeToAbsolute(relativeSemester, studyYear) {
  const [abs1, abs2] = getAbsoluteSemesters(studyYear);
  if (relativeSemester === "S1") return abs1;
  if (relativeSemester === "S2") return abs2;
  return relativeSemester;
}

/**
 * Construit la nouvelle clé pour evaluation_anonymats et evaluation_exams
 * Format : academicYear__classKey__absoluteSemester__examType__sessionName
 */
function buildNewKey(academicYear, classKey, absoluteSemester, examType, sessionName) {
  return `${cleanStr(academicYear)}__${cleanStr(classKey)}__${cleanStr(absoluteSemester)}__${cleanStr(examType)}__${cleanStr(sessionName)}`;
}

/**
 * Extrait les composants d'une ancienne clé (academicYear__classKey__semester__examType__sessionName)
 */
function parseOldKey(oldKey) {
  const parts = oldKey.split("__");
  if (parts.length < 5) return null;
  const [academicYear, classKey, relativeSemester, examType, ...rest] = parts;
  const sessionName = rest.join("__");
  return { academicYear, classKey, relativeSemester, examType, sessionName };
}

// --------------------------------------------------------------
// 1. Migrer evaluation_anonymats
// --------------------------------------------------------------
async function migrateEvaluationAnonymats() {
  console.log("\n--- Migration evaluation_anonymats ---");
  const snap = await db.collection("evaluation_anonymats").get();
  console.log(`Documents trouvés : ${snap.size}`);

  let patched = 0;
  let skipped = 0;

  for (const doc of snap.docs) {
    const oldKey = doc.id;
    const parsed = parseOldKey(oldKey);
    if (!parsed) {
      console.warn(`⚠️ Clé inattendue : ${oldKey}, ignorée.`);
      skipped++;
      continue;
    }

    const { academicYear, classKey, relativeSemester, examType, sessionName } = parsed;
    const studyYear = getStudyYearFromClassKey(classKey);
    if (!studyYear) {
      console.warn(`⚠️ studyYear non trouvé dans classKey "${classKey}" pour ${oldKey}, ignoré.`);
      skipped++;
      continue;
    }

    const absoluteSemester = relativeToAbsolute(relativeSemester, studyYear);
    if (absoluteSemester === relativeSemester) {
      console.log(`⏩ Pas de changement pour ${oldKey} (semestre déjà absolu).`);
      skipped++;
      continue;
    }

    const newKey = buildNewKey(academicYear, classKey, absoluteSemester, examType, sessionName);
    console.log(`🔁 ${oldKey} → ${newKey}`);

    if (!DRY_RUN) {
      const data = doc.data();
      // Copier le document avec la nouvelle clé
      const newRef = db.collection("evaluation_anonymats").doc(newKey);
      await newRef.set({
        ...data,
        semester: absoluteSemester,
        updatedAt: new Date(),
        migratedFrom: oldKey,
      });
      // Supprimer l'ancien
      await doc.ref.delete();
      console.log(`   ✅ Migration effectuée.`);
    }
    patched++;
  }

  console.log(`Résultat : ${patched} migré(s), ${skipped} ignoré(s).`);
}

// --------------------------------------------------------------
// 2. Migrer evaluation_exams
// --------------------------------------------------------------
async function migrateEvaluationExams() {
  console.log("\n--- Migration evaluation_exams ---");
  const snap = await db.collection("evaluation_exams").get();
  console.log(`Documents trouvés : ${snap.size}`);

  let patched = 0;
  let skipped = 0;

  for (const doc of snap.docs) {
    const oldKey = doc.id;
    const parsed = parseOldKey(oldKey);
    if (!parsed) {
      console.warn(`⚠️ Clé inattendue : ${oldKey}, ignorée.`);
      skipped++;
      continue;
    }

    const { academicYear, classKey, relativeSemester, examType, sessionName } = parsed;
    const studyYear = getStudyYearFromClassKey(classKey);
    if (!studyYear) {
      console.warn(`⚠️ studyYear non trouvé dans classKey "${classKey}" pour ${oldKey}, ignoré.`);
      skipped++;
      continue;
    }

    const absoluteSemester = relativeToAbsolute(relativeSemester, studyYear);
    if (absoluteSemester === relativeSemester) {
      console.log(`⏩ Pas de changement pour ${oldKey} (semestre déjà absolu).`);
      skipped++;
      continue;
    }

    const newKey = buildNewKey(academicYear, classKey, absoluteSemester, examType, sessionName);
    console.log(`🔁 ${oldKey} → ${newKey}`);

    if (!DRY_RUN) {
      const data = doc.data();
      const newRef = db.collection("evaluation_exams").doc(newKey);
      await newRef.set({
        ...data,
        semester: absoluteSemester,
        updatedAt: new Date(),
        migratedFrom: oldKey,
      });
      await doc.ref.delete();
      console.log(`   ✅ Migration effectuée.`);
    }
    patched++;
  }

  console.log(`Résultat : ${patched} migré(s), ${skipped} ignoré(s).`);
}

// --------------------------------------------------------------
// 3. Migrer evaluation_session_anonymats
// --------------------------------------------------------------
async function migrateEvaluationSessionAnonymats() {
  console.log("\n--- Migration evaluation_session_anonymats ---");
  const snap = await db.collection("evaluation_session_anonymats").get();
  console.log(`Documents trouvés : ${snap.size}`);

  let updatedDocs = 0;
  let skipped = 0;

  // On va collecter les mappings entre anciens sessionId et nouveaux sessionId
  const sessionIdMap = new Map();

  // D'abord, récupérer les nouvelles clés depuis evaluation_anonymats ou evaluation_exams
  // Pour cela, on peut recalculer à partir de chaque document dans evaluation_session_anonymats
  // Mais il faut pouvoir identifier la session. On va parser le sessionId actuel.

  for (const doc of snap.docs) {
    const data = doc.data();
    const oldSessionId = data.sessionId;
    if (!oldSessionId) {
      console.warn(`⚠️ Document ${doc.id} sans sessionId, ignoré.`);
      skipped++;
      continue;
    }

    const parsed = parseOldKey(oldSessionId);
    if (!parsed) {
      console.warn(`⚠️ sessionId inattendu : ${oldSessionId}, ignoré.`);
      skipped++;
      continue;
    }

    const { academicYear, classKey, relativeSemester, examType, sessionName } = parsed;
    const studyYear = getStudyYearFromClassKey(classKey);
    if (!studyYear) {
      console.warn(`⚠️ studyYear non trouvé dans classKey "${classKey}" pour session ${oldSessionId}, ignoré.`);
      skipped++;
      continue;
    }

    const absoluteSemester = relativeToAbsolute(relativeSemester, studyYear);
    if (absoluteSemester === relativeSemester) {
      console.log(`⏩ Pas de changement pour session ${oldSessionId} (déjà absolu).`);
      skipped++;
      continue;
    }

    const newSessionId = buildNewKey(academicYear, classKey, absoluteSemester, examType, sessionName);
    sessionIdMap.set(oldSessionId, newSessionId);
  }

  // Maintenant, mettre à jour chaque document avec le nouveau sessionId
  for (const doc of snap.docs) {
    const data = doc.data();
    const oldSessionId = data.sessionId;
    const newSessionId = sessionIdMap.get(oldSessionId);
    if (!newSessionId) {
      // pas de changement nécessaire pour ce doc
      continue;
    }

    const oldDocId = doc.id;
    const studentId = data.studentId;
    if (!studentId) {
      console.warn(`⚠️ Document ${oldDocId} sans studentId, ignoré.`);
      continue;
    }

    const newDocId = `${newSessionId}__${studentId}`;

    console.log(`🔁 Document ${oldDocId} → ${newDocId}`);
    console.log(`   sessionId: ${oldSessionId} → ${newSessionId}`);

    if (!DRY_RUN) {
      const newRef = db.collection("evaluation_session_anonymats").doc(newDocId);
      await newRef.set({
        ...data,
        sessionId: newSessionId,
        updatedAt: new Date(),
        migratedFrom: oldDocId,
      });
      await doc.ref.delete();
      console.log(`   ✅ Document migré.`);
    }
    updatedDocs++;
  }

  console.log(`Résultat : ${updatedDocs} document(s) migré(s), ${skipped} ignoré(s).`);
}

// --------------------------------------------------------------
// Main
// --------------------------------------------------------------
async function main() {
  console.log("====================================================");
  console.log("Migration des semestres vers les semestres absolus");
  console.log(`Mode : ${DRY_RUN ? "DRY RUN" : "PRODUCTION"}`);
  console.log("====================================================");

  await migrateEvaluationAnonymats();
  await migrateEvaluationExams();
  await migrateEvaluationSessionAnonymats();

  console.log("\n✅ Migration terminée.");
  if (DRY_RUN) {
    console.log("⚠️ Aucune donnée n'a été modifiée. Relancez sans DRY_RUN=1 pour appliquer.");
  }
}

main().catch(console.error);