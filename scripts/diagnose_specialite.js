/**
 * diagnose_specialite.js
 * Diagnostic générique pour n'importe quelle spécialité industrielle
 * Usage: TARGET_SPECIALITE=MEC node scripts/diagnose_specialite.js
 */
require("dotenv").config();
const { db } = require("../src/firebase");

const TARGET_SPECIALITE = process.env.TARGET_SPECIALITE || "MEC";
const TARGET_YEAR = "2025-2026";
const TARGET_CYCLE = "BTS";
const TARGET_STUDY_YEAR = 1;

async function run() {
  console.log(`\n${"=".repeat(60)}`);
  console.log(`DIAGNOSTIC ${TARGET_SPECIALITE} — ${TARGET_YEAR}`);
  console.log(`${"=".repeat(60)}\n`);

  // ── 1. SUBJECTS ──
  console.log("─── 1. SUBJECTS (catalogue) ───");
  const subjSnap = await db.collection("subjects")
    .where("filiere", "==", "Filières industrielles")
    .where("cycle", "==", TARGET_CYCLE)
    .limit(2000).get();

  const specSubjects = [];
  subjSnap.forEach(d => {
    const x = d.data() || {};
    if (Number(x.studyYear) !== TARGET_STUDY_YEAR) return;
    const sc = (x.specialiteCode || "").trim();
    const oc = (x.optionCode || "").trim();
    if (sc === TARGET_SPECIALITE || oc === TARGET_SPECIALITE) {
      specSubjects.push({
        id: d.id,
        label: x.label || x.name || x.ueLabel || "?",
        code: x.code || x.subjectCode || undefined,
        sc, oc, sem: x.semesterMode, credits: x.credits
      });
    }
  });

  console.log(`Subjects avec sc/oc = "${TARGET_SPECIALITE}": ${specSubjects.length}`);
  const withCode = specSubjects.filter(s => s.code && s.code !== "undefined");
  const withoutCode = specSubjects.filter(s => !s.code || s.code === "undefined");
  console.log(`  → Avec code   : ${withCode.length}`);
  console.log(`  → Sans code   : ${withoutCode.length}`);
  if (withoutCode.length > 0) {
    console.log(`  → Labels sans code:`);
    withoutCode.forEach(s => console.log(`    "${s.label}"`));
  }

  // ── 2. CLASS_SUBJECTS ──
  console.log("\n─── 2. CLASS_SUBJECTS ───");
  const csSnap = await db.collection("class_subjects")
    .where("academicYear", "==", TARGET_YEAR).limit(5000).get();
  const specCS = [];
  csSnap.forEach(d => {
    const x = d.data() || {};
    if ((x.classId || "").toLowerCase().includes(TARGET_SPECIALITE.toLowerCase()))
      specCS.push({ classId: x.classId, code: x.code, label: x.label, active: x.active });
  });
  console.log(`class_subjects "${TARGET_SPECIALITE}": ${specCS.length}`);
  if (specCS.length > 0) {
    const classIds = new Set(specCS.map(c => c.classId));
    classIds.forEach(cid => {
      const items = specCS.filter(c => c.classId === cid);
      console.log(`  classId: "${cid}" (${items.length} docs, ${items.filter(i=>i.active).length} actifs)`);
      items.forEach(i => console.log(`    [${i.code}] ${i.label} | active:${i.active}`));
    });
  } else {
    console.log(`  → Aucun class_subject trouvé`);
  }

  // ── 3. NOTE_SHEETS ──
  console.log("\n─── 3. NOTE_SHEETS (avec notes) ───");
  const nsSnap = await db.collection("note_sheets")
    .where("academicYear", "==", TARGET_YEAR).limit(5000).get();
  const specNS = [];
  nsSnap.forEach(d => {
    const x = d.data() || {};
    if (!(x.classId || "").toLowerCase().includes(TARGET_SPECIALITE.toLowerCase())) return;
    const entries = x.entries || {};
    const filled = Object.values(entries).filter(e => e.main !== null && e.main !== undefined).length;
    specNS.push({
      classId: x.classId, subjectCode: x.subjectCode || x.ecueCode,
      subjectLabel: x.subjectLabel, semester: x.semester,
      exam: x.examType || x.exam, filled, total: Object.keys(entries).length,
    });
  });
  console.log(`note_sheets "${TARGET_SPECIALITE}": ${specNS.length}`);
  if (specNS.length > 0) {
    const classIds = new Set(specNS.map(n => n.classId));
    classIds.forEach(cid => {
      const sheets = specNS.filter(n => n.classId === cid);
      console.log(`\n  classId: "${cid}" (${sheets.length} fiches)`);
      // Dédupliquer par code pour résumé
      const byCodCC = sheets.filter(s => s.exam === "CC");
      byCodCC.forEach(s => console.log(
        `    [${s.subjectCode || "???"}] ${s.subjectLabel || "?"} | CC: ${s.filled}/${s.total}`
      ));
    });
  }

  // ── 4. NOTES ──
  const notesSnap = await db.collection("notes")
    .where("academicYear", "==", TARGET_YEAR).limit(5000).get();
  const specNotes = [];
  notesSnap.forEach(d => {
    const x = d.data() || {};
    if ((x.classId || "").toLowerCase().includes(TARGET_SPECIALITE.toLowerCase()))
      specNotes.push({ classId: x.classId, code: x.subjectCode });
  });
  console.log(`\nNotes "${TARGET_SPECIALITE}" au total: ${specNotes.length}`);
  if (specNotes.length > 0) {
    const classIds = new Set(specNotes.map(n => n.classId));
    console.log(`  classIds: ${[...classIds].join(" | ")}`);
  }

  // ── RÉSUMÉ ──
  const codesWithNotes = new Set(specNS.filter(n => n.filled > 0).map(n => n.subjectCode).filter(Boolean));
  const codesInCatalog = new Set(withCode.map(s => s.code));
  const missing = [...codesWithNotes].filter(c => !codesInCatalog.has(c));

  console.log(`\n${"=".repeat(60)}`);
  console.log(`RÉSUMÉ ${TARGET_SPECIALITE}`);
  console.log(`${"=".repeat(60)}`);
  console.log(`Subjects catalogue (avec code) : ${withCode.length}`);
  console.log(`Subjects sans code             : ${withoutCode.length}`);
  console.log(`class_subjects actifs          : ${specCS.filter(c=>c.active).length}`);
  console.log(`note_sheets avec notes         : ${specNS.filter(n=>n.filled>0).length}`);
  console.log(`notes total                    : ${specNotes.length}`);
  if (missing.length > 0) {
    console.log(`\n⚠️  Codes dans note_sheets ABSENTS du catalogue:`);
    missing.forEach(c => {
      const label = specNS.find(n => n.subjectCode === c)?.subjectLabel || "?";
      console.log(`   ${c} — ${label}`);
    });
  }
  console.log(`\nCodes présents dans note_sheets (CC):`);
  [...codesWithNotes].sort().forEach(c => {
    const s = specNS.find(n => n.subjectCode === c && n.exam === "CC");
    console.log(`  ${c} — ${s?.subjectLabel || "?"} (${s?.filled || 0} notes)`);
  });
}

run().catch(e => { console.error(e); process.exit(1); });