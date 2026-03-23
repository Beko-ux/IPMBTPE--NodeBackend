/**
 * fix_all_industriel.js
 *
 * Règle TOUTES les spécialités industrielles BTS1 en une seule passe :
 *
 * Pour chaque spécialité (MEC, GSI, GTP, BAT, TPU, GLI, etc.) :
 *   A) Lit les note_sheets pour connaître la VRAIE liste des matières notées
 *   B) Pour chaque subject sans "code" dans le catalogue → ajoute le code
 *      depuis la liste des note_sheets (matching par label)
 *   C) Crée les class_subjects manquants (actifs) avec le bon classId format __
 *
 * Les note_sheets et notes ne sont PAS modifiés → données intactes.
 *
 * Usage :
//  *   DRY_RUN=true  node scripts/fix_all_industriel.js   ← simulation
 *   DRY_RUN=false node scripts/fix_all_industriel.js   ← applique
 */

require("dotenv").config();
const { db, FieldValue } = require("../src/firebase");

const DRY_RUN = false;
const TARGET_YEAR = "2025-2026";
const FILIERE = "Filières industrielles";
const CYCLE = "BTS";
const STUDY_YEAR = 1;

// ── Helpers ──────────────────────────────────────────────
function cleanStr(x) { return (x ?? "").toString().trim(); }

function normLabel(s) {
  return cleanStr(s).toLowerCase()
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/['']/g, "'").replace(/\s+/g, " ");
}

/** classId format __ (nouveau, stable) */
function buildStableClassId({ filiere, specialiteCode, optionCode, cycle, studyYear }) {
  return [filiere, specialiteCode, optionCode || "", cycle, String(studyYear)].join("__");
}

/** classId format | (ancien) — pour détecter les note_sheets existants */
function buildOldClassId({ year, filiere, optionCode, cycle, studyYear }) {
  return `${year}|${filiere}||${optionCode}|${cycle}|${studyYear}`;
}

function buildCSDocId({ classId, year, code, sem }) {
  const ay = year.replace(/[^a-zA-Z0-9-]/g, "_");
  const c = code.replace(/[^a-zA-Z0-9_-]/g, "");
  return `${classId}__${ay}__${c}__${sem}`;
}

// ── Main ──────────────────────────────────────────────────
async function run() {
  console.log(`\n${"=".repeat(65)}`);
  console.log(`FIX ALL INDUSTRIEL BTS1 — DRY_RUN: ${DRY_RUN}`);
  console.log(`${"=".repeat(65)}\n`);

  // ── 1. Charger TOUS les subjects industriels BTS1 ──
  const subjSnap = await db.collection("subjects")
    .where("filiere", "==", FILIERE)
    .where("cycle", "==", CYCLE)
    .limit(3000).get();

  const subjectsBySpec = new Map(); // spec → [{id, label, code, credits, sem}]
  const allSubjects = [];

  subjSnap.forEach(d => {
    const x = d.data() || {};
    if (Number(x.studyYear) !== STUDY_YEAR) return;
    const sc = cleanStr(x.specialiteCode);
    const oc = cleanStr(x.optionCode);
    const spec = oc || sc;
    if (!spec) return;

    const item = {
      id: d.id,
      ref: d.ref,
      label: cleanStr(x.label || x.name || x.ueLabel || ""),
      code: cleanStr(x.code || x.subjectCode || ""),
      credits: x.credits ?? null,
      sem: cleanStr(x.semesterMode || "S1"),
      specialiteCode: sc,
      optionCode: oc,
    };
    if (!subjectsBySpec.has(spec)) subjectsBySpec.set(spec, []);
    subjectsBySpec.get(spec).push(item);
    allSubjects.push({ ...item, spec });
  });

  console.log(`Subjects industriels BTS1 chargés: ${allSubjects.length}`);
  console.log(`Spécialités trouvées: ${[...subjectsBySpec.keys()].join(", ")}\n`);

  // ── 2. Charger TOUS les note_sheets industriels BTS1 ──
  const nsSnap = await db.collection("note_sheets")
    .where("academicYear", "==", TARGET_YEAR)
    .limit(5000).get();

  // Grouper par spécialité (extraire de classId)
  // classId format: "2025-2026|Filières industrielles||SPEC|BTS|1"
  const noteSheetsBySpec = new Map(); // spec → [{subjectCode, subjectLabel, filled}]

  nsSnap.forEach(d => {
    const x = d.data() || {};
    const cid = cleanStr(x.classId);
    if (!cid.includes(FILIERE) && !cid.toLowerCase().includes("industrielles")) return;

    // Extraire la spécialité depuis le classId
    let spec = "";
    if (cid.includes("|")) {
      // format: "2025-2026|Filières industrielles||SPEC|BTS|1"
      const parts = cid.split("|");
      spec = cleanStr(parts[3]); // index 3 = optionCode/spec
    } else if (cid.includes("__")) {
      // format: "Filières industrielles__SPEC____BTS__1"
      const parts = cid.split("__");
      spec = cleanStr(parts[1]);
    }
    if (!spec) return;

    const entries = x.entries || {};
    const filled = Object.values(entries).filter(e =>
      e.main !== null && e.main !== undefined
    ).length;

    if (!noteSheetsBySpec.has(spec)) noteSheetsBySpec.set(spec, new Map());
    const specMap = noteSheetsBySpec.get(spec);

    // Clé = subjectCode ou subjectId (pour dédupliquer CC+SN)
    const code = cleanStr(x.subjectCode || x.ecueCode || "");
    const label = cleanStr(x.subjectLabel || "");
    const key = code || label;
    if (!key) return;

    if (!specMap.has(key) || filled > (specMap.get(key).filled || 0)) {
      specMap.set(key, {
        subjectCode: code,
        subjectLabel: label,
        subjectId: cleanStr(x.subjectId || ""),
        sem: cleanStr(x.semester || "S1"),
        filled,
      });
    }
  });

  console.log(`Spécialités trouvées dans note_sheets: ${[...noteSheetsBySpec.keys()].join(", ")}\n`);

  // ── 3. Charger les class_subjects existants ──
  const csSnap = await db.collection("class_subjects")
    .where("academicYear", "==", TARGET_YEAR)
    .limit(5000).get();

  const existingCSBySpec = new Map(); // spec → Set(code)
  csSnap.forEach(d => {
    const x = d.data() || {};
    const cid = cleanStr(x.classId);
    if (!cid.toLowerCase().includes("industrielles") &&
        !cid.includes(FILIERE)) return;

    // Extraire spec
    let spec = "";
    if (cid.includes("__")) {
      const parts = cid.split("__");
      spec = cleanStr(parts[1]);
    } else if (cid.includes("|")) {
      const parts = cid.split("|");
      spec = cleanStr(parts[3]);
    }
    if (!spec) return;
    if (!existingCSBySpec.has(spec)) existingCSBySpec.set(spec, new Set());
    existingCSBySpec.get(spec).add(cleanStr(x.code));
  });

  // ── 4. Pour chaque spécialité dans note_sheets → créer ce qui manque ──
  let totalSubjectFixed = 0;
  let totalCSCreated = 0;

  for (const [spec, nsMap] of noteSheetsBySpec.entries()) {
    const specSubjects = subjectsBySpec.get(spec) || [];
    const existingCodes = existingCSBySpec.get(spec) || new Set();
    const newClassId = buildStableClassId({
      filiere: FILIERE,
      specialiteCode: spec,
      optionCode: "",
      cycle: CYCLE,
      studyYear: STUDY_YEAR,
    });

    // Construire un index label → code depuis les note_sheets
    const nsArray = [...nsMap.values()];
    const codeByLabel = new Map();
    nsArray.forEach(ns => {
      if (ns.subjectCode && ns.subjectLabel) {
        codeByLabel.set(normLabel(ns.subjectLabel), ns.subjectCode);
      }
    });

    console.log(`─── ${spec} (${nsArray.length} matières dans note_sheets, ${specSubjects.length} dans catalogue) ───`);

    // A) Corriger subjects sans code
    const subjectFixBatch = db.batch();
    let batchA = 0;
    for (const s of specSubjects) {
      if (s.code) continue; // déjà un code
      const found = codeByLabel.get(normLabel(s.label));
      if (found) {
        console.log(`  [PATCH subject] "${s.label}" → ${found}`);
        if (!DRY_RUN) {
          subjectFixBatch.set(s.ref, {
            code: found, subjectCode: found, updatedAt: new Date()
          }, { merge: true });
          batchA++;
        }
        totalSubjectFixed++;
      } else {
        console.log(`  [WARN] Subject sans correspondance: "${s.label}"`);
      }
    }
    if (!DRY_RUN && batchA > 0) await subjectFixBatch.commit();

    // B) Créer les class_subjects manquants
    // Source de vérité = note_sheets (ce qui a vraiment été noté)
    const csBatch = db.batch();
    let batchB = 0;

    for (const ns of nsArray) {
      const code = ns.subjectCode;
      if (!code) continue;
      if (existingCodes.has(code)) {
        console.log(`  [SKIP cs] ${code} déjà existant`);
        continue;
      }

      // Trouver le subjectId dans le catalogue
      const catalogMatch = specSubjects.find(s =>
        s.code === code ||
        normLabel(s.label) === normLabel(ns.subjectLabel)
      );
      const subjectId = catalogMatch?.id || (ns.subjectId && ns.subjectId !== code ? ns.subjectId : null);
      const credits = catalogMatch?.credits ?? null;
      const sem = ns.sem || catalogMatch?.sem || "S1";

      const docId = buildCSDocId({ classId: newClassId, year: TARGET_YEAR, code, sem });

      console.log(`  [CREATE cs] ${code} — ${ns.subjectLabel} | sem:${sem} | credits:${credits ?? "?"} | subjectId:${subjectId || "null"}`);

      if (!DRY_RUN) {
        csBatch.set(db.collection("class_subjects").doc(docId), {
          classId: newClassId,
          academicYear: TARGET_YEAR,
          subjectId: subjectId || null,
          label: ns.subjectLabel || code,
          code,
          semesterMode: sem,
          moduleCode: "",
          moduleLabel: "",
          credits,
          coefficient: 1,
          labelOverride: null,
          codeOverride: null,
          creditsOverride: null,
          coefficientOverride: null,
          active: true,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
        batchB++;
        totalCSCreated++;

        if (batchB >= 400) {
          await csBatch.commit();
          batchB = 0;
        }
      } else {
        totalCSCreated++;
      }
    }
    if (!DRY_RUN && batchB > 0) await csBatch.commit();
    console.log("");
  }

  // ── RÉSUMÉ ──
  console.log(`${"=".repeat(65)}`);
  console.log(`RÉSUMÉ ${DRY_RUN ? "(DRY_RUN)" : "(APPLIQUÉ)"}`);
  console.log(`${"=".repeat(65)}`);
  console.log(`Subjects corrigés (code ajouté) : ${totalSubjectFixed}`);
  console.log(`class_subjects créés            : ${totalCSCreated}`);
  console.log(`note_sheets/notes touchés       : 0 (données intactes)`);
  if (DRY_RUN) {
    console.log(`\n→ Lancer avec DRY_RUN=false pour appliquer:`);
    console.log(`  DRY_RUN=false node scripts/fix_all_industriel.js`);
  }
}

run().catch(e => { console.error(e); process.exit(1); });