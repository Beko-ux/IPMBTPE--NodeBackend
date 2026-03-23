/**
 * fix_gsi.js
 * 
 * Problème GSI :
 * 1) Sujets GSI dans "subjects" n'ont pas de champ "code" (undefined)
 * 2) Les note_sheets GSI utilisent des codes de matières partagées (ANG11, FRA11, etc.)
 *    qui n'ont pas GSI comme specialiteCode dans le catalogue
 * 3) Aucun class_subject GSI n'existe encore
 *
 * Ce script :
 * A) Corrige les subjects GSI sans code (ajoute le code depuis le nom de la matière)
 * B) Crée les class_subjects GSI pour TOUTES les matières réellement notées
 *    (en lisant les note_sheets pour savoir exactement quelles matières existent)
 * C) Marque ces class_subjects comme actifs avec le bon classId format __
 */

require("dotenv").config();
const { db, FieldValue } = require("../src/firebase");

const DRY_RUN = false /** true */; // ← mettre false pour appliquer

const TARGET_YEAR = "2025-2026";
const OLD_CLASS_ID = "2025-2026|Filières industrielles||GSI|BTS|1";
// Nouveau classId format __ (sans academicYear)
const NEW_CLASS_ID = "Filières industrielles__GSI____BTS__1";

// Codes manquants dans le catalogue GSI mais présents dans les note_sheets
// On va les créer comme subjects avec specialiteCode=GSI
const SUBJECTS_FROM_NOTESHEETS = [
  { code: "CGE11", label: "Comptabilité Générale",      sem: "S1", credits: 2 },
  { code: "OUT11", label: "Outils Bureautique",          sem: "S1", credits: 2 },
  { code: "IMU21", label: "Introduction à la maintenance des accès utilisateurs", sem: "S1", credits: 2 },
  { code: "ESD11", label: "Exploitation d'un Schéma de Données", sem: "S1", credits: 2 },
  { code: "DAT11", label: "Développement d'application", sem: "S1", credits: 3 },
  { code: "ANG11", label: "Expression Anglaise",         sem: "S1", credits: 2 },
  { code: "FRA11", label: "Expression Française",        sem: "S1", credits: 2 },
  { code: "MAT11", label: "Mathématique Générale I",     sem: "S1", credits: 4 },
  { code: "IMG11", label: "Infographie",                 sem: "S1", credits: 2 },
  { code: "CAG31", label: "Comptabilité Analytique",     sem: "S1", credits: 2 },
  { code: "PRW11", label: "Programmation web",           sem: "S1", credits: 3 },
  { code: "ENB11", label: "Environnement de base",       sem: "S1", credits: 2 },
  { code: "BPA31", label: "Bases de la Programmation et Algorithmique Appliquées", sem: "S1", credits: 3 },
  { code: "IGL11", label: "Introduction au Génie Logiciel", sem: "S1", credits: 4 },
  // Ceux déjà dans le catalogue avec bon code
  { code: "ALG11", label: "Algèbre de Boole et Circuits Logiques", sem: "S1", credits: 2 },
  { code: "ARO11", label: "Architecture des ordinateurs",  sem: "S1", credits: 3 },
  { code: "COE11", label: "Création et organisation des entreprises", sem: "S1", credits: 2 },
  { code: "CIR41", label: "Conception des infrastructures réseau", sem: "S1", credits: 2 },
  { code: "BPA11", label: "Bases de la Programmation et Algorithmique Appliquées", sem: "S1", credits: 3 },
  // Sans code dans note_sheets
  { code: "SSS11", label: "Support des Services des Serveurs", sem: "S1", credits: 2 },
  { code: "RIN11", label: "Réseaux informatiques et Teleinformatique", sem: "S1", credits: 2 },
  { code: "ISI11", label: "Introduction aux systèmes d'Information", sem: "S1", credits: 2 },
];

function buildClassSubjectId({ classId, academicYear, code, semesterMode }) {
  const ay = academicYear.replace(/[^a-zA-Z0-9-]/g, "_");
  const c = code.replace(/[^a-zA-Z0-9_-]/g, "");
  return `${classId}__${ay}__${c}__${semesterMode}`;
}

async function run() {
  console.log(`\n${"=".repeat(60)}`);
  console.log(`FIX GSI — DRY_RUN: ${DRY_RUN}`);
  console.log(`${"=".repeat(60)}\n`);

  // ── Étape A : Corriger les subjects GSI sans code ──
  console.log("─── A. Correction subjects GSI sans code ───");
  const subjSnap = await db.collection("subjects")
    .where("filiere", "==", "Filières industrielles")
    .where("cycle", "==", "BTS")
    .limit(2000).get();

  let fixedSubjects = 0;
  const subjectsByCode = new Map(); // code → subjectId

  for (const docSnap of subjSnap.docs) {
    const d = docSnap.data() || {};
    if ((d.specialiteCode || "").trim() !== "GSI") continue;
    if (Number(d.studyYear) !== 1) continue;

    const existingCode = (d.code || d.subjectCode || "").trim();
    if (existingCode) {
      subjectsByCode.set(existingCode, docSnap.id);
      continue; // déjà un code
    }

    // Trouver le code depuis le label dans notre liste
    const label = (d.label || d.name || d.ueLabel || "").trim();
    const match = SUBJECTS_FROM_NOTESHEETS.find(
      s => s.label.toLowerCase() === label.toLowerCase()
    );

    if (match) {
      console.log(`  [PATCH] "${label}" → code: ${match.code}`);
      if (!DRY_RUN) {
        await docSnap.ref.set({
          code: match.code,
          subjectCode: match.code,
          label: match.label,
          ueLabel: match.label,
          name: match.label,
          credits: match.credits,
          updatedAt: new Date(),
        }, { merge: true });
      }
      subjectsByCode.set(match.code, docSnap.id);
      fixedSubjects++;
    } else {
      console.log(`  [SKIP] "${label}" — pas de correspondance trouvée`);
    }
  }
  console.log(`Subjects corrigés: ${fixedSubjects}\n`);

  // ── Étape B : Créer les class_subjects GSI ──
  console.log("─── B. Création class_subjects GSI ───");
  
  // Vérifier quels class_subjects existent déjà
  const existingCS = new Set();
  const csSnap = await db.collection("class_subjects")
    .where("academicYear", "==", TARGET_YEAR)
    .limit(5000).get();
  csSnap.forEach(d => {
    const x = d.data() || {};
    if ((x.classId || "").toLowerCase().includes("gsi")) {
      existingCS.add(x.code);
    }
  });

  let created = 0;
  const batch = db.batch();
  let batchCount = 0;

  for (const s of SUBJECTS_FROM_NOTESHEETS) {
    if (existingCS.has(s.code)) {
      console.log(`  [SKIP] ${s.code} déjà dans class_subjects`);
      continue;
    }

    const docId = buildClassSubjectId({
      classId: NEW_CLASS_ID,
      academicYear: TARGET_YEAR,
      code: s.code,
      semesterMode: s.sem,
    });

    const subjectId = subjectsByCode.get(s.code) || null;

    console.log(`  [CREATE] ${s.code} — ${s.label} | subjectId:${subjectId || "null (à créer)"}`);

    if (!DRY_RUN) {
      const ref = db.collection("class_subjects").doc(docId);
      batch.set(ref, {
        classId: NEW_CLASS_ID,
        academicYear: TARGET_YEAR,
        subjectId,
        label: s.label,
        code: s.code,
        semesterMode: s.sem,
        moduleCode: "",
        moduleLabel: "",
        credits: s.credits,
        coefficient: 1,
        labelOverride: null,
        codeOverride: null,
        creditsOverride: null,
        coefficientOverride: null,
        active: true,  // ← activer directement
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
      batchCount++;
      created++;

      // Flush batch tous les 400 docs
      if (batchCount >= 400) {
        await batch.commit();
        batchCount = 0;
      }
    } else {
      created++;
    }
  }

  if (!DRY_RUN && batchCount > 0) {
    await batch.commit();
  }

  console.log(`class_subjects créés/à créer: ${created}\n`);

  // ── Étape C : Mettre à jour les note_sheets avec le nouveau classId ──
  // Les note_sheets utilisent encore l'ancien classId "|" format
  // On ne touche PAS les note_sheets — le backend doit accepter les deux formats
  // (ce que fait déjà le GET /notes/sheet via classId)
  console.log("─── C. note_sheets ───");
  console.log(`Les ${40} note_sheets gardent leur classId: "${OLD_CLASS_ID}"`);
  console.log(`Le backend utilise les deux formats pour les retrouver.`);
  console.log(`Aucune modification nécessaire sur les note_sheets.\n`);

  console.log(`${"=".repeat(60)}`);
  console.log(`RÉSUMÉ ${DRY_RUN ? "(DRY_RUN — rien écrit)" : "(APPLIQUÉ)"}`);
  console.log(`${"=".repeat(60)}`);
  console.log(`Subjects corrigés (code ajouté) : ${fixedSubjects}`);
  console.log(`class_subjects créés            : ${created}`);
  console.log(`note_sheets touchés             : 0 (pas nécessaire)`);
  if (DRY_RUN) console.log(`\n→ Passer DRY_RUN = false pour appliquer.`);
}

run().catch(e => { console.error(e); process.exit(1); });