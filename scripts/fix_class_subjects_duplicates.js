/**
 * fix_class_subjects_duplicates.js
 * 
 * Problème : pour certaines classes (ex: BFA-LICENCE3), des class_subjects
 * en doublon ont été créés — un depuis le catalogue (S5) et un "Manuel" (S1)
 * pour le même code ECUE.
 * 
 * Ce script :
 * 1. Charge tous les class_subjects d'une classe+année
 * 2. Groupe par code ECUE
 * 3. Si doublon : garde le plus récent / le plus complet, supprime l'autre
 * 4. Met à jour le semesterMode du doc gardé avec la bonne valeur (depuis le catalogue)
 * 
 * Usage :
 *   node scripts/fix_class_subjects_duplicates.js
 * 
 * Variables à ajuster ci-dessous :
 */

require("dotenv").config();
const { db } = require("../src/firebase");

// ── À AJUSTER ──────────────────────────────────
const DRY_RUN = true; // false pour vraiment écrire
// Laisser vide = toutes les classes, ou mettre un classId précis
const FILTER_CLASS_ID = ""; 
const FILTER_ACADEMIC_YEAR = "2025-2026";
// ───────────────────────────────────────────────

async function run() {
  console.log(`\n=== fix_class_subjects_duplicates ===`);
  console.log(`DRY_RUN: ${DRY_RUN}`);
  console.log(`Année: ${FILTER_ACADEMIC_YEAR}\n`);

  let q = db.collection("class_subjects").where("academicYear", "==", FILTER_ACADEMIC_YEAR);
  if (FILTER_CLASS_ID) q = q.where("classId", "==", FILTER_CLASS_ID);
  
  const snap = await q.limit(10000).get();
  console.log(`${snap.size} class_subjects chargés`);

  // Grouper par classId + code
  const groups = new Map(); // key: "classId__code" → [{doc, data}]
  snap.forEach(doc => {
    const d = doc.data() || {};
    const code = (d.code || "").trim();
    if (!code) return;
    const key = `${d.classId}||${code}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ id: doc.id, ref: doc.ref, data: d });
  });

  let duplicateGroups = 0;
  let deleted = 0;
  let updated = 0;

  for (const [key, docs] of groups.entries()) {
    if (docs.length <= 1) continue;
    duplicateGroups++;
    const [classId, code] = key.split("||");
    
    // Trier : actif > non actif, puis par updatedAt desc
    docs.sort((a, b) => {
      if (a.data.active && !b.data.active) return -1;
      if (!a.data.active && b.data.active) return 1;
      const ta = a.data.updatedAt?.toMillis?.() || 0;
      const tb = b.data.updatedAt?.toMillis?.() || 0;
      return tb - ta;
    });

    const keep = docs[0];
    const toDelete = docs.slice(1);

    // Trouver le bon semestre depuis le catalogue
    let catalogSem = null;
    try {
      const subSnap = await db.collection("subjects")
        .where("code", "==", code)
        .limit(5).get();
      if (!subSnap.empty) {
        subSnap.forEach(d => {
          const sm = (d.data().semesterMode || "").trim();
          if (sm && sm !== "S1") catalogSem = sm; // préférer un semestre non-S1
        });
        if (!catalogSem) {
          catalogSem = subSnap.docs[0].data().semesterMode || null;
        }
      }
    } catch (_) {}

    console.log(`\nDOUBLON: ${classId} | code: ${code}`);
    docs.forEach((d, i) => {
      console.log(`  [${i === 0 ? "GARDER" : "SUPPR."}] ${d.id} | sem: ${d.data.semesterMode} | active: ${d.data.active}`);
    });
    if (catalogSem && keep.data.semesterMode !== catalogSem) {
      console.log(`  → Corriger semesterMode: ${keep.data.semesterMode} → ${catalogSem}`);
    }

    if (!DRY_RUN) {
      // Supprimer les doublons
      for (const doc of toDelete) {
        await doc.ref.delete();
        deleted++;
      }
      // Corriger le semestre du doc gardé si besoin
      if (catalogSem && keep.data.semesterMode !== catalogSem) {
        await keep.ref.set({ 
          semesterMode: catalogSem, 
          updatedAt: new Date() 
        }, { merge: true });
        updated++;
      }
    }
  }

  console.log(`\n=== RÉSULTAT ===`);
  console.log(`Groupes en doublon trouvés : ${duplicateGroups}`);
  if (DRY_RUN) {
    console.log(`Mode DRY_RUN — aucune écriture. Passer DRY_RUN = false pour appliquer.`);
  } else {
    console.log(`Supprimés : ${deleted}`);
    console.log(`Semestres corrigés : ${updated}`);
  }
}

run().catch(e => { console.error(e); process.exit(1); });