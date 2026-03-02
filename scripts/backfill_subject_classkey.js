// scripts/backfill_subject_classkey.js
require("dotenv").config();
const { db } = require("../src/firebase");

const clean = (x) => (x ?? "").toString().trim();

function normalizeAcademicYear(y) {
  const s = clean(y);
  if (!s) return "";
  return s.replace(/[–—]/g, "-").replace(/\s*\/\s*/g, "-").replace(/\s*-\s*/g, "-");
}

function buildClassKey({ academicYear, filiere, specialiteCode, optionCode, cycle, studyYear }) {
  return [
    clean(academicYear),
    clean(filiere),
    clean(specialiteCode),
    clean(optionCode),
    clean(cycle),
    studyYear != null ? String(studyYear).trim() : "",
  ].join("|");
}

async function run() {
  const snap = await db.collection("subjects").get();
  console.log("subjects:", snap.size);

  let patched = 0;
  let skipped = 0;

  const batchSize = 400;
  let batch = db.batch();
  let ops = 0;

  for (const doc of snap.docs) {
    const s = doc.data() || {};
    const current = clean(s.classKey);

    const academicYear = normalizeAcademicYear(s.academicYear || "");
    const filiere = s.filiere || "";
    const specialiteCode = s.specialiteCode || "";
    const optionCode = s.optionCode || "";
    const cycle = s.cycle || "";
    const studyYear = s.studyYear ?? "";

    // Si pas assez d'infos, on skip
    if (!filiere || !specialiteCode || !cycle || !studyYear) {
      skipped++;
      continue;
    }

    const computed = buildClassKey({ academicYear, filiere, specialiteCode, optionCode, cycle, studyYear });

    if (!current || current !== computed) {
      batch.set(
        doc.ref,
        { classKey: computed, updatedAt: new Date() },
        { merge: true }
      );
      patched++;
      ops++;
    } else {
      skipped++;
    }

    if (ops >= batchSize) {
      await batch.commit();
      batch = db.batch();
      ops = 0;
      console.log("committed batch… patched so far:", patched);
    }
  }

  if (ops > 0) await batch.commit();
  console.log("DONE:", { patched, skipped });
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});