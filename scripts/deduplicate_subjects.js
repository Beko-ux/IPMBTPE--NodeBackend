require("dotenv").config();
const { db, FieldValue } = require("../src/firebase");

const DRY_RUN = process.env.DRY_RUN === "1";
const ARCHIVE_DUPLICATES = true; // mettre à false pour supprimer carrément

async function deduplicate() {
  console.log("🔍 Recherche des doublons dans subjects...");
  const snap = await db.collection("subjects").get();
  const map = new Map(); // clé : "code__semesterMode"

  snap.forEach(doc => {
    const data = doc.data();
    const code = (data.code || data.subjectCode || "").toString().trim().toUpperCase();
    const sem = (data.semesterMode || "S1").toString().trim();
    if (!code) return;

    const key = `${code}__${sem}`;
    if (!map.has(key)) map.set(key, []);
    map.get(key).push({ id: doc.id, data, ref: doc.ref });
  });

  let toArchive = [];
  for (const [key, docs] of map.entries()) {
    if (docs.length > 1) {
      console.log(`⚠️ Doublon pour ${key} : ${docs.length} documents`);
      // Garder le premier (le plus récent ou celui qui a le plus de champs)
      docs.sort((a, b) => (b.data.updatedAt?.toMillis() || 0) - (a.data.updatedAt?.toMillis() || 0));
      const keep = docs[0];
      const duplicates = docs.slice(1);
      for (const dup of duplicates) {
        toArchive.push(dup);
        console.log(`   → archiver ${dup.id} (garder ${keep.id})`);
      }
    }
  }

  if (toArchive.length === 0) {
    console.log("✅ Aucun doublon trouvé.");
    return;
  }

  if (DRY_RUN) {
    console.log(`📋 Mode DRY : ${toArchive.length} document(s) seraient archivés.`);
    return;
  }

  console.log(`📦 Archivage de ${toArchive.length} documents...`);
  const batch = db.batch();
  for (const dup of toArchive) {
    if (ARCHIVE_DUPLICATES) {
      batch.set(dup.ref, {
        isArchived: true,
        archivedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      }, { merge: true });
    } else {
      batch.delete(dup.ref);
    }
  }
  await batch.commit();
  console.log("✅ Doublons traités.");
}

deduplicate().catch(console.error);