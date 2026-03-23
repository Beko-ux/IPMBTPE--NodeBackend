/**
 * diagnose_gsi.js
 * Diagnostic complet pour la spécialité GSI (Gestion des Systèmes Informatiques)
 * Affiche : subjects, class_subjects, note_sheets, notes
 */
require("dotenv").config();
const { db } = require("../src/firebase");

const TARGET_SPECIALITE = "GSI";     // optionCode ou specialiteCode
const TARGET_YEAR = "2025-2026";
const TARGET_CYCLE = "BTS";
const TARGET_STUDY_YEAR = 1;

async function run() {
  console.log(`\n${"=".repeat(60)}`);
  console.log(`DIAGNOSTIC GSI — ${TARGET_YEAR}`);
  console.log(`${"=".repeat(60)}\n`);

  // ── 1. SUBJECTS (catalogue) ──
  console.log("─── 1. SUBJECTS (catalogue) ───");
  const subjSnap = await db.collection("subjects")
    .where("filiere", "==", "Filières industrielles")
    .where("cycle", "==", TARGET_CYCLE)
    .limit(2000).get();

  const gsiSubjects = [];
  const allInduBTS1 = [];
  subjSnap.forEach(d => {
    const x = d.data() || {};
    if (Number(x.studyYear) !== TARGET_STUDY_YEAR) return;
    const sc = (x.specialiteCode || "").trim();
    const oc = (x.optionCode || "").trim();
    allInduBTS1.push({ id: d.id, label: x.label, code: x.code || x.subjectCode, sc, oc, sem: x.semesterMode });
    if (sc === TARGET_SPECIALITE || oc === TARGET_SPECIALITE) gsiSubjects.push({ id: d.id, label: x.label, code: x.code || x.subjectCode, sc, oc, sem: x.semesterMode });
  });

  console.log(`Total filières industrielles BTS1 dans subjects: ${allInduBTS1.length}`);
  console.log(`  → Avec specialiteCode/optionCode = "${TARGET_SPECIALITE}": ${gsiSubjects.length}`);
  if (gsiSubjects.length > 0) {
    gsiSubjects.forEach(s => console.log(`    [${s.code}] ${s.label} | sem:${s.sem} | sc:${s.sc} | oc:${s.oc}`));
  }

  // Quelles spécialités uniques existent en BTS1 industriel ?
  const uniqueSpecs = new Set(allInduBTS1.map(s => `sc:${s.sc}|oc:${s.oc}`));
  console.log(`\nSpécialités uniques trouvées dans subjects BTS1 industriel:`);
  uniqueSpecs.forEach(s => console.log(`  ${s}`));

  // ── 2. CLASS_SUBJECTS ──
  console.log("\n─── 2. CLASS_SUBJECTS ───");
  const csSnap = await db.collection("class_subjects")
    .where("academicYear", "==", TARGET_YEAR)
    .limit(5000).get();

  const gsiCS = [];
  csSnap.forEach(d => {
    const x = d.data() || {};
    const cid = (x.classId || "").toLowerCase();
    if (cid.includes("gsi")) {
      gsiCS.push({ id: d.id, classId: x.classId, code: x.code, label: x.label, active: x.active, sem: x.semesterMode });
    }
  });
  console.log(`class_subjects avec "gsi" dans classId: ${gsiCS.length}`);
  if (gsiCS.length > 0) {
    // Grouper par classId
    const byClass = {};
    gsiCS.forEach(cs => {
      byClass[cs.classId] = byClass[cs.classId] || [];
      byClass[cs.classId].push(cs);
    });
    Object.entries(byClass).forEach(([cid, items]) => {
      console.log(`\n  classId: "${cid}" (${items.length} docs)`);
      items.forEach(i => console.log(`    [${i.code}] ${i.label} | active:${i.active} | sem:${i.sem}`));
    });
  } else {
    console.log("  → Aucun class_subject trouvé pour GSI");
  }

  // ── 3. NOTE_SHEETS ──
  console.log("\n─── 3. NOTE_SHEETS ───");
  const nsSnap = await db.collection("note_sheets")
    .where("academicYear", "==", TARGET_YEAR)
    .limit(5000).get();

  const gsiNS = [];
  nsSnap.forEach(d => {
    const x = d.data() || {};
    const cid = (x.classId || "").toLowerCase();
    if (cid.includes("gsi")) {
      const entries = x.entries || {};
      const filledEntries = Object.values(entries).filter(e => e.main !== null && e.main !== undefined);
      gsiNS.push({
        id: d.id,
        classId: x.classId,
        subjectCode: x.subjectCode || x.ecueCode,
        subjectLabel: x.subjectLabel,
        semester: x.semester,
        examType: x.examType || x.exam,
        totalEntries: Object.keys(entries).length,
        filledEntries: filledEntries.length,
        locked: x.locked,
      });
    }
  });
  console.log(`note_sheets avec "gsi" dans classId: ${gsiNS.length}`);
  if (gsiNS.length > 0) {
    // Grouper par classId
    const byClass = {};
    gsiNS.forEach(ns => {
      byClass[ns.classId] = byClass[ns.classId] || [];
      byClass[ns.classId].push(ns);
    });
    Object.entries(byClass).forEach(([cid, sheets]) => {
      console.log(`\n  classId: "${cid}" (${sheets.length} fiches)`);
      sheets.forEach(s => console.log(
        `    [${s.subjectCode}] ${s.subjectLabel || "?"} | sem:${s.semester} | exam:${s.examType} | entries:${s.filledEntries}/${s.totalEntries} | locked:${s.locked}`
      ));
    });
  }

  // ── 4. NOTES ──
  console.log("\n─── 4. NOTES ───");
  const notesSnap = await db.collection("notes")
    .where("academicYear", "==", TARGET_YEAR)
    .limit(5000).get();

  const gsiNotes = [];
  notesSnap.forEach(d => {
    const x = d.data() || {};
    const cid = (x.classId || "").toLowerCase();
    if (cid.includes("gsi")) {
      gsiNotes.push({ classId: x.classId, code: x.subjectCode, exam: x.exam, session: x.session, value: x.value });
    }
  });

  const byCodeExam = {};
  gsiNotes.forEach(n => {
    const k = `${n.subjectCode}|${n.exam}|${n.session}`;
    byCodeExam[k] = (byCodeExam[k] || 0) + 1;
  });

  console.log(`notes avec "gsi" dans classId: ${gsiNotes.length}`);
  if (gsiNotes.length > 0) {
    // Grouper par classId unique
    const classIds = new Set(gsiNotes.map(n => n.classId));
    console.log(`  classIds uniques: ${[...classIds].join(", ")}`);
    console.log(`\n  Notes par matière/examen:`);
    Object.entries(byCodeExam)
      .sort((a,b) => a[0].localeCompare(b[0]))
      .forEach(([k, count]) => console.log(`    ${k} → ${count} note(s)`));
  }

  // ── RÉSUMÉ ──
  console.log(`\n${"=".repeat(60)}`);
  console.log("RÉSUMÉ");
  console.log(`${"=".repeat(60)}`);
  console.log(`Subjects GSI dans catalogue   : ${gsiSubjects.length}`);
  console.log(`class_subjects GSI activés    : ${gsiCS.filter(c => c.active).length}`);
  console.log(`note_sheets GSI (avec notes)  : ${gsiNS.filter(n => n.filledEntries > 0).length}`);
  console.log(`notes GSI au total            : ${gsiNotes.length}`);

  if (gsiNS.filter(n => n.filledEntries > 0).length > 0) {
    const codesWithNotes = new Set(gsiNS.filter(n => n.filledEntries > 0).map(n => n.subjectCode));
    const codesInCatalog = new Set(gsiSubjects.map(s => s.code));
    const notInCatalog = [...codesWithNotes].filter(c => !codesInCatalog.has(c));
    if (notInCatalog.length > 0) {
      console.log(`\n⚠️  Codes dans note_sheets MAIS ABSENTS du catalogue GSI:`);
      notInCatalog.forEach(c => console.log(`   ${c}`));
    }
  }
}

run().catch(e => { console.error(e); process.exit(1); });