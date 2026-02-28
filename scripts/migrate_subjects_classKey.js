// scripts/migrate_subjects_classKey.js
const { db } = require("../src/firebase");

const cleanStr = (x) => (x ?? "").toString().trim();

function buildClassKey(d) {
  return [
    cleanStr(d.academicYear || ""),         // si tu n'as pas academicYear sur subjects, tu peux laisser ""
    cleanStr(d.filiere || ""),
    cleanStr(d.specialiteCode || ""),
    cleanStr(d.optionCode || ""),
    cleanStr(d.cycle || ""),
    d.studyYear != null ? String(d.studyYear).trim() : "",
  ].join("|");
}

(async () => {
  const snap = await db.collection("subjects").limit(5000).get();

  let batch = db.batch();
  let n = 0;
  let total = 0;

  for (const doc of snap.docs) {
    const d = doc.data() || {};
    if (d.classKey) continue;

    const classKey = buildClassKey(d);

    // évite d'écrire une clé vide
    if (!classKey || classKey === "|||||") continue;

    batch.set(doc.ref, { classKey }, { merge: true });
    n++;
    total++;

    if (n >= 400) {
      await batch.commit();
      batch = db.batch();
      n = 0;
    }
  }

  if (n > 0) await batch.commit();
  console.log("✅ Migration terminée. total:", total);
  process.exit(0);
})().catch((e) => {
  console.error("❌ Migration error:", e);
  process.exit(1);
});