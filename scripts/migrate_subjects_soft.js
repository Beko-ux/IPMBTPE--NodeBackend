/**
 * scripts/migrate_subjects_soft.js
 *
 * Migration douce Firestore:
 * - Parcourt subjects
 * - Ecrit uniquement les champs manquants (label, subjectCode, alias legacy)
 * - Ne touche pas aux autres champs => compatibilité legacy
 *
 * Usage:
 *  DRY_RUN=1 node scripts/migrate_subjects_soft.js
 *  DRY_RUN=0 node scripts/migrate_subjects_soft.js
 *
 * Auth (choisis UNE option):
 *  A) GOOGLE_APPLICATION_CREDENTIALS=/path/serviceAccount.json
 *  B) FIREBASE_SERVICE_ACCOUNT_JSON='{"type":"service_account", ... }'
 */

const admin = require("firebase-admin");

/* -------------------- Helpers -------------------- */
function cleanStr(x) {
  return (x ?? "").toString().trim();
}

function stripDiacritics(s) {
  return cleanStr(s)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function slugify(s) {
  const base = stripDiacritics(s).toLowerCase();
  return base
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48); // limite douce
}

function pickLabel(d) {
  // ordre: label (canon) > ueLabel > name > ecTitle
  return cleanStr(d.label || d.ueLabel || d.name || d.ecTitle);
}

function pickSubjectCode(d, docId) {
  // ordre: subjectCode (canon) > ecueCode > code > id > slug(label)
  const direct =
    cleanStr(d.subjectCode) ||
    cleanStr(d.ecueCode) ||
    cleanStr(d.code) ||
    cleanStr(docId);

  if (direct) return direct;

  const label = pickLabel(d);
  const sl = slugify(label);
  return sl || cleanStr(docId) || "";
}

/* -------------------- Init Admin -------------------- */
function initAdmin() {
  if (admin.apps.length) return;

  // Option B: JSON dans env
  const json = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (json) {
    const sa = JSON.parse(json);
    admin.initializeApp({
      credential: admin.credential.cert(sa),
    });
    return;
  }

  // Option A: GOOGLE_APPLICATION_CREDENTIALS
  // firebase-admin détecte automatiquement si GOOGLE_APPLICATION_CREDENTIALS est set
  admin.initializeApp({
    credential: admin.credential.applicationDefault(),
  });
}

async function main() {
  initAdmin();

  const db = admin.firestore();

  const DRY_RUN =
    process.env.DRY_RUN === "1" ||
    process.env.DRY_RUN === "true" ||
    process.env.DRY_RUN === "yes";

  const LIMIT = Number(process.env.LIMIT || "0"); // 0 = no limit
  const BATCH_SIZE = Number(process.env.BATCH_SIZE || "400"); // <= 500 safe

  console.log("=== migrate_subjects_soft ===");
  console.log("DRY_RUN:", DRY_RUN);
  console.log("LIMIT:", LIMIT || "∞");
  console.log("BATCH_SIZE:", BATCH_SIZE);

  const col = db.collection("subjects");

  // On lit par pages pour éviter de charger 5000 d'un coup si tu veux.
  // Simplicité: on prend tout. Tu peux ajouter orderBy si nécessaire.
  const snap = await col.limit(LIMIT > 0 ? LIMIT : 1000000).get();

  console.log("Docs trouvés:", snap.size);

  let batch = db.batch();
  let pending = 0;

  let scanned = 0;
  let patched = 0;
  let skipped = 0;

  for (const docSnap of snap.docs) {
    scanned++;
    const id = docSnap.id;
    const d = docSnap.data() || {};

    const wantLabel = pickLabel(d);
    const wantCode = pickSubjectCode(d, id);

    // PATCH DOUX: seulement si manquant
    const patch = {};

    // label canon
    if (!cleanStr(d.label) && wantLabel) patch.label = wantLabel;

    // subjectCode canon
    if (!cleanStr(d.subjectCode) && wantCode) patch.subjectCode = wantCode;

    // alias legacy utiles (OPTIONNEL mais pratique):
    // si ueLabel manque, on le met = label (sans écraser)
    if (!cleanStr(d.ueLabel) && wantLabel) patch.ueLabel = wantLabel;

    // si name manque, on le met = label (sans écraser)
    if (!cleanStr(d.name) && wantLabel) patch.name = wantLabel;

    // timestamps doux
    // (ne touche pas createdAt, seulement updatedAt)
    if (Object.keys(patch).length) {
      patch.updatedAt = new Date();

      patched++;
      if (DRY_RUN) {
        console.log(`[DRY_RUN] ${id} =>`, patch);
      } else {
        batch.set(col.doc(id), patch, { merge: true });
        pending++;

        if (pending >= BATCH_SIZE) {
          await batch.commit();
          batch = db.batch();
          pending = 0;
        }
      }
    } else {
      skipped++;
    }
  }

  if (!DRY_RUN && pending > 0) {
    await batch.commit();
  }

  console.log("=== DONE ===");
  console.log("scanned:", scanned);
  console.log("patched:", patched);
  console.log("skipped:", skipped);
  console.log(DRY_RUN ? "Mode: DRY_RUN (aucune écriture)" : "Mode: COMMIT (écritures effectuées)");
}

main().catch((e) => {
  console.error("❌ Migration failed:", e);
  process.exit(1);
});