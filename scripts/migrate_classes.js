// scripts/migrate_classes.js
// ✅ Migration : peuple la collection "classes" depuis les étudiants existants
// ✅ Peuple "class_subjects" depuis les subjects existants
//
// Usage :
//   DRY_RUN=1 node scripts/migrate_classes.js     ← aperçu sans écriture
//   node scripts/migrate_classes.js               ← migration réelle

require("dotenv").config();
const { db, FieldValue } = require("../src/firebase");

const DRY_RUN = process.env.DRY_RUN === "1" || process.env.DRY_RUN === "true";

function cleanStr(x) {
  return (x ?? "").toString().trim();
}
function normalizeAcademicYear(y) {
  const s = cleanStr(y);
  if (!s) return "";
  return s.replace(/[–—]/g, "-").replace(/\s*\/\s*/g, "-").replace(/\s*-\s*/g, "-");
}
function normalizeSemester(v) {
  const s = cleanStr(v).toUpperCase();
  if (s === "S1" || s === "S2" || s === "S1S2") return s;
  if (s === "1" || s === "SEM1") return "S1";
  if (s === "2" || s === "SEM2") return "S2";
  return "S1";
}

function buildClassDocId({ filiere, specialiteCode, optionCode, cycle, studyYear }) {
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
  const sem = normalizeSemester(semesterMode);
  return `${cleanStr(classId)}__${ay}__${c}__${sem}`;
}

/* ─────────────────────────────────────────────
   ÉTAPE 1 : Créer les classes depuis les étudiants
───────────────────────────────────────────── */
async function migrateClasses() {
  console.log("\n=== ÉTAPE 1 : Migration collection 'classes' ===");
  const snap = await db.collection("students").limit(10000).get();
  console.log(`Étudiants trouvés : ${snap.size}`);

  const seen = new Map(); // classDocId -> données
  snap.forEach((doc) => {
    const s = doc.data() || {};
    if (!s.filiere || !s.cycle) return;
    const cid = buildClassDocId({
      filiere: s.filiere,
      specialiteCode: s.specialiteCode,
      optionCode: s.optionCode,
      cycle: s.cycle,
      studyYear: s.studyYear,
    });
    if (!seen.has(cid)) {
      const displayName = cleanStr(s.option || s.specialite || s.optionCode || s.specialiteCode || "");
      seen.set(cid, {
        filiere: cleanStr(s.filiere),
        specialite: cleanStr(s.specialite || ""),
        specialiteCode: cleanStr(s.specialiteCode || ""),
        option: cleanStr(s.option || ""),
        optionCode: cleanStr(s.optionCode || ""),
        cycle: cleanStr(s.cycle),
        studyYear: s.studyYear ?? null,
        displayName,
      });
    }
  });

  console.log(`Classes uniques détectées : ${seen.size}`);
  let created = 0, skipped = 0;

  const entries = Array.from(seen.entries());
  const CHUNK = 400;

  for (let i = 0; i < entries.length; i += CHUNK) {
    const chunk = entries.slice(i, i + CHUNK);
    if (DRY_RUN) {
      chunk.forEach(([cid, data]) => {
        console.log(`  [DRY_RUN] Classe : ${cid} →`, JSON.stringify(data));
      });
      created += chunk.length;
      continue;
    }
    const batch = db.batch();
    for (const [cid, data] of chunk) {
      const ref = db.collection("classes").doc(cid);
      const existing = await ref.get();
      if (existing.exists) { skipped++; continue; }
      batch.set(ref, {
        ...data,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
      created++;
    }
    await batch.commit();
  }

  console.log(`✅ Classes : ${created} créée(s), ${skipped} déjà existante(s)`);
  return seen;
}

/* ─────────────────────────────────────────────
   ÉTAPE 2 : Créer les class_subjects depuis subjects
───────────────────────────────────────────── */
async function migrateClassSubjects(classesSeen) {
  console.log("\n=== ÉTAPE 2 : Migration collection 'class_subjects' ===");

  const subjectsSnap = await db.collection("subjects").limit(10000).get();
  console.log(`Subjects trouvés : ${subjectsSnap.size}`);

  let created = 0, skipped = 0, ignored = 0;
  const CHUNK = 400;
  const toCreate = [];

  subjectsSnap.forEach((docSnap) => {
    const s = docSnap.data() || {};
    if (s.isArchived) { ignored++; return; }

    const label = cleanStr(s.label || s.ueLabel || s.name || "");
    const code = cleanStr(s.subjectCode || s.ecueCode || s.code || "");
    if (!label || !code) { ignored++; return; }

    const filiere = cleanStr(s.filiere || "");
    const specialiteCode = cleanStr(s.specialiteCode || "");
    const optionCode = cleanStr(s.optionCode || "");
    const cycle = cleanStr(s.cycle || "");
    const studyYear = s.studyYear ?? null;
    const semesterMode = normalizeSemester(s.semesterMode || s.semester || "S1");

    if (!filiere || !cycle || studyYear === null) { ignored++; return; }

    // Trouver la classe correspondante
    const classId = buildClassDocId({ filiere, specialiteCode, optionCode, cycle, studyYear });

    // On ne crée des class_subjects que pour les classes connues
    // ET pour les années académiques connues
    // Ici on prend l'année académique de la subject si présente, sinon on skippe
    const academicYear = normalizeAcademicYear(s.academicYear || "");
    if (!academicYear) { ignored++; return; }

    toCreate.push({
      classId,
      academicYear,
      subjectId: docSnap.id,
      label,
      code,
      semesterMode,
      moduleCode: cleanStr(s.moduleCode || ""),
      moduleLabel: cleanStr(s.moduleLabel || ""),
      credits: s.credits != null ? Number(s.credits) : null,
      coefficient: s.coefficient !== undefined ? Number(s.coefficient) : 1,
    });
  });

  console.log(`class_subjects à créer : ${toCreate.length} (${ignored} ignorés)`);

  for (let i = 0; i < toCreate.length; i += CHUNK) {
    const chunk = toCreate.slice(i, i + CHUNK);
    if (DRY_RUN) {
      chunk.forEach((item) => {
        console.log(`  [DRY_RUN] class_subject : ${item.classId} / ${item.academicYear} / ${item.code}`);
      });
      created += chunk.length;
      continue;
    }
    const batch = db.batch();
    for (const item of chunk) {
      const docId = buildClassSubjectId({
        classId: item.classId,
        academicYear: item.academicYear,
        code: item.code,
        semesterMode: item.semesterMode,
      });
      const ref = db.collection("class_subjects").doc(docId);
      const existing = await ref.get();
      if (existing.exists) { skipped++; continue; }
      batch.set(ref, {
        ...item,
        labelOverride: null,
        codeOverride: null,
        creditsOverride: null,
        coefficientOverride: null,
        active: true,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
      created++;
    }
    await batch.commit();
    console.log(`  Progress: ${Math.min(i + CHUNK, toCreate.length)}/${toCreate.length}`);
  }

  console.log(`✅ class_subjects : ${created} créé(s), ${skipped} déjà existant(s), ${ignored} ignoré(s)`);
}

/* ─────────────────────────────────────────────
   Main
───────────────────────────────────────────── */
async function main() {
  console.log("====================================================");
  console.log("  Migration IPMBTPE — classes + class_subjects");
  console.log(`  Mode : ${DRY_RUN ? "DRY RUN (aucune écriture)" : "PRODUCTION"}`);
  console.log("====================================================");

  const classesSeen = await migrateClasses();
  await migrateClassSubjects(classesSeen);

  console.log("\n====================================================");
  console.log("  Migration terminée !");
  if (DRY_RUN) {
    console.log("  ⚠️  Mode DRY RUN : rien n'a été écrit.");
    console.log("  Relance sans DRY_RUN=1 pour appliquer.");
  }
  console.log("====================================================");
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("❌ Erreur migration :", err);
    process.exit(1);
  });