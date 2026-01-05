// routes/messages.js
const express = require("express");
const router = express.Router();

// ---- Firebase ----
let db, FieldValue, admin;

try {
  const fb = require("../src/firebase");
  db = fb.db;
  FieldValue = fb.FieldValue || require("firebase-admin").firestore.FieldValue;
  admin = fb.admin || require("firebase-admin");
} catch (e) {
  admin = require("firebase-admin");
  if (!admin.apps.length) admin.initializeApp();
  db = admin.firestore();
  FieldValue = admin.firestore.FieldValue;
}

// ------------------------------------------------------------
// Helpers
// ------------------------------------------------------------
function cleanStr(x) {
  return (x ?? "").toString().trim();
}
function nowServer() {
  return FieldValue.serverTimestamp();
}

/**
 * contact peut être:
 * - string
 * - objet { phone, telephone, tel, mobile, phoneNumber }
 */
function pickPhoneFromStudentDoc(d) {
  const c = d?.contact;

  if (!c) return "";
  if (typeof c === "string") return cleanStr(c);

  if (typeof c === "object") {
    return cleanStr(
      c.phone ||
        c.telephone ||
        c.tel ||
        c.mobile ||
        c.phoneNumber ||
        c.number ||
        ""
    );
  }
  return "";
}

function pickEmailFromStudentDoc(d) {
  return cleanStr(d?.email || d?.mail || "");
}

function pickFullNameFromStudentDoc(d) {
  const fullName = cleanStr(d?.fullName);
  if (fullName) return fullName;

  const firstName = cleanStr(d?.firstName);
  const lastName = cleanStr(d?.lastName);
  const combined = `${firstName} ${lastName}`.trim();
  return combined || cleanStr(d?.name || "");
}

function pickMatriculeFromStudentDoc(d) {
  return cleanStr(d?.matricule || d?.registrationNumber || "");
}

async function loadStudent(studentId) {
  const ref = db.collection("students").doc(studentId);
  const snap = await ref.get();
  if (!snap.exists) return null;
  return { id: snap.id, ...(snap.data() || {}) };
}

async function loadClass(classId) {
  const ref = db.collection("classes").doc(classId);
  const snap = await ref.get();
  if (!snap.exists) return null;
  return { id: snap.id, ...(snap.data() || {}) };
}

/**
 * On suppose users/{userId} :
 *   - fcmTokens: string[]
 */
async function loadUserTokens(userId) {
  const ref = db.collection("users").doc(userId);
  const snap = await ref.get();
  if (!snap.exists) return [];
  const d = snap.data() || {};
  const tokens = Array.isArray(d.fcmTokens) ? d.fcmTokens : [];
  return tokens.filter(Boolean);
}

async function sendPushToUser({ userId, title, body, data }) {
  const tokens = await loadUserTokens(userId);
  if (!tokens.length) return { ok: true, sent: 0, skipped: true };

  const payload = {
    tokens,
    notification: { title: title || "Nouveau message", body: body || "" },
    data: Object.fromEntries(
      Object.entries(data || {}).map(([k, v]) => [String(k), String(v)])
    ),
  };

  try {
    const resp = await admin.messaging().sendEachForMulticast(payload);

    // nettoyage tokens invalides (optionnel)
    const invalid = [];
    resp.responses.forEach((r, i) => {
      if (!r.success) {
        const code = r.error?.code || "";
        if (
          code.includes("registration-token-not-registered") ||
          code.includes("invalid-argument")
        ) {
          invalid.push(tokens[i]);
        }
      }
    });

    if (invalid.length) {
      await db
        .collection("users")
        .doc(userId)
        .set(
          {
            fcmTokens: FieldValue.arrayRemove(...invalid),
            updatedAt: nowServer(),
          },
          { merge: true }
        );
    }

    return {
      ok: true,
      sent: resp.successCount,
      failed: resp.failureCount,
      tokens: tokens.length,
    };
  } catch (e) {
    return { ok: false, error: e.message || String(e) };
  }
}

/**
 * Inbox structure:
 * messages/{messageId}  -> master
 * inbox/{userId}/items/{messageId} -> copie par utilisateur
 */
async function writeMessageToInbox({ recipients, message }) {
  const messageId = db.collection("messages").doc().id;

  const master = {
    id: messageId,
    title: message.title || "Message",
    body: message.body || "",
    meta: message.meta || {},
    from: message.from || null,
    recipients: recipients.map((r) => ({
      userId: r.userId,
      kind: r.kind || "student",
      studentId: r.studentId || null,
      parentOfStudentId: r.parentOfStudentId || null,
    })),
    createdAt: nowServer(),
    updatedAt: nowServer(),
  };

  const batch = db.batch();

  batch.set(db.collection("messages").doc(messageId), master);

  for (const r of recipients) {
    const inboxRef = db
      .collection("inbox")
      .doc(r.userId)
      .collection("items")
      .doc(messageId);

    batch.set(inboxRef, {
      id: messageId,
      title: master.title,
      body: master.body,
      meta: master.meta,
      from: master.from,
      read: false,
      createdAt: nowServer(),
    });
  }

  await batch.commit();
  return { messageId };
}

/**
 * Template: {{firstName}}, {{lastName}}, {{matricule}}
 */
function renderTemplate(str, ctx) {
  const s = String(str || "");
  return s
    .replace(/\{\{\s*firstName\s*\}\}/gi, cleanStr(ctx.firstName))
    .replace(/\{\{\s*lastName\s*\}\}/gi, cleanStr(ctx.lastName))
    .replace(/\{\{\s*matricule\s*\}\}/gi, cleanStr(ctx.matricule));
}

/**
 * class.students peut être:
 * - array d'objets { id, ... }
 * - array de strings (ids)
 * - array d'objets qui ont studentId
 */
function extractStudentIdsFromClass(cls) {
  const arr = Array.isArray(cls?.students) ? cls.students : [];
  const ids = [];

  for (const x of arr) {
    if (!x) continue;
    if (typeof x === "string") ids.push(cleanStr(x));
    else if (typeof x === "object") {
      ids.push(cleanStr(x.id || x.studentId || x.uid || ""));
    }
  }

  return Array.from(new Set(ids)).filter(Boolean);
}

/**
 * Charger plusieurs étudiants en une seule fois (évite N+1)
 */
async function loadStudentsByIds(studentIds) {
  const refs = studentIds.map((id) => db.collection("students").doc(id));
  const snaps = await db.getAll(...refs);

  const out = [];
  for (const snap of snaps) {
    if (!snap.exists) continue;
    out.push({ id: snap.id, ...(snap.data() || {}) });
  }
  return out;
}

// ------------------------------------------------------------
// ✅ NOUVEAU : GET /messages/class-recipients/:classId
// Renvoie la liste des étudiants + contact/email pour affichage UI
// ------------------------------------------------------------
router.get("/class-recipients/:classId", async (req, res) => {
  try {
    const classId = cleanStr(req.params.classId);
    if (!classId) return res.status(400).json({ error: "classId requis." });

    const cls = await loadClass(classId);
    if (!cls) return res.status(404).json({ error: "Classe introuvable." });

    let studentIds = extractStudentIdsFromClass(cls);

    // fallback si ta classe ne contient pas students[]
    if (!studentIds.length) {
      // si tu as classId dans students
      const snap = await db
        .collection("students")
        .where("classId", "==", classId)
        .limit(5000)
        .get();

      snap.forEach((d) => studentIds.push(d.id));
      studentIds = Array.from(new Set(studentIds)).filter(Boolean);
    }

    if (!studentIds.length) {
      return res.json({
        classId,
        classTitle: cls.title || cls.abbrev || cls.id,
        students: [],
      });
    }

    const students = await loadStudentsByIds(studentIds);

    const mapped = students
      .map((s) => ({
        id: s.id,
        fullName: pickFullNameFromStudentDoc(s),
        matricule: pickMatriculeFromStudentDoc(s),
        contact: pickPhoneFromStudentDoc(s) || "", // vide si absent
        email: pickEmailFromStudentDoc(s) || "", // vide si absent
      }))
      .sort((a, b) => a.fullName.localeCompare(b.fullName));

    return res.json({
      classId,
      classTitle: cls.title || cls.abbrev || cls.id,
      academicYear: cls.academicYear || null,
      count: mapped.length,
      students: mapped,
    });
  } catch (err) {
    console.error("GET /messages/class-recipients/:classId", err);
    return res.status(500).json({ error: "Erreur serveur" });
  }
});

// ------------------------------------------------------------
// POST /messages/send
// ------------------------------------------------------------
/**
 * Body attendu:
 * {
 *   mode: "person" | "class",
 *   target: { studentId?: string, parentId?: string, classId?: string },
 *   message: { title, body, templateMode? },
 *   options: { push?: boolean }
 * }
 */
router.post("/send", async (req, res) => {
  try {
    const b = req.body || {};
    const mode = cleanStr(b.mode);
    const target = b.target || {};
    const msg = b.message || {};
    const options = b.options || {};

    const title = cleanStr(msg.title) || "Message";
    const body = cleanStr(msg.body);
    const templateMode = !!msg.templateMode;
    const push = options.push !== undefined ? !!options.push : true;

    if (!mode || !["person", "class"].includes(mode)) {
      return res.status(400).json({ error: "mode invalide (person|class)." });
    }
    if (!body) return res.status(400).json({ error: "message.body requis." });

    const from = b.from || null;

    // -------------------------
    // 1) mode: person
    // -------------------------
    if (mode === "person") {
      const studentId = cleanStr(target.studentId);
      const parentId = cleanStr(target.parentId);

      if (!studentId && !parentId) {
        return res
          .status(400)
          .json({ error: "target.studentId ou target.parentId requis." });
      }

      // (A) étudiant
      if (studentId) {
        const s = await loadStudent(studentId);
        if (!s) return res.status(404).json({ error: "Étudiant introuvable." });

        const renderedBody = templateMode ? renderTemplate(body, s) : body;

        const recipients = [
          { userId: studentId, kind: "student", studentId },
        ];

        const { messageId } = await writeMessageToInbox({
          recipients,
          message: {
            title,
            body: renderedBody,
            from,
            meta: { mode: "person", studentId },
          },
        });

        let pushResult = null;
        if (push) {
          pushResult = await sendPushToUser({
            userId: studentId,
            title,
            body: renderedBody.slice(0, 120),
            data: { messageId, mode: "person" },
          });
        }

        return res.json({
          ok: true,
          messageId,
          recipients: recipients.length,
          push: pushResult,
        });
      }

      // (B) parent (si tu utilises users = parentId)
      if (parentId) {
        const recipients = [
          { userId: parentId, kind: "parent", parentOfStudentId: null },
        ];

        const { messageId } = await writeMessageToInbox({
          recipients,
          message: {
            title,
            body,
            from,
            meta: { mode: "person", parentId },
          },
        });

        let pushResult = null;
        if (push) {
          pushResult = await sendPushToUser({
            userId: parentId,
            title,
            body: body.slice(0, 120),
            data: { messageId, mode: "person" },
          });
        }

        return res.json({
          ok: true,
          messageId,
          recipients: recipients.length,
          push: pushResult,
        });
      }
    }

    // -------------------------
    // 2) mode: class
    // -------------------------
    if (mode === "class") {
      const classId = cleanStr(target.classId);
      if (!classId)
        return res.status(400).json({ error: "target.classId requis." });

      const cls = await loadClass(classId);
      if (!cls) return res.status(404).json({ error: "Classe introuvable." });

      let studentIds = extractStudentIdsFromClass(cls);

      // fallback si cls.students vide
      if (!studentIds.length) {
        const snap = await db
          .collection("students")
          .where("classId", "==", classId)
          .limit(5000)
          .get();
        snap.forEach((d) => studentIds.push(d.id));
        studentIds = Array.from(new Set(studentIds)).filter(Boolean);
      }

      if (!studentIds.length) {
        return res
          .status(400)
          .json({ error: "Aucun étudiant trouvé pour cette classe." });
      }

      // ⚡ Chargement en batch (pas une boucle loadStudent)
      const students = await loadStudentsByIds(studentIds);

      const results = [];

      // 1 message par étudiant (chacun reçoit uniquement son message)
      for (const s of students) {
        const studentId = s.id;
        const renderedBody = templateMode ? renderTemplate(body, s) : body;

        const recipients = [
          { userId: studentId, kind: "student", studentId },
        ];

        const { messageId } = await writeMessageToInbox({
          recipients,
          message: {
            title,
            body: renderedBody,
            from,
            meta: { mode: "class", classId, studentId },
          },
        });

        let pushResult = null;
        if (push) {
          pushResult = await sendPushToUser({
            userId: studentId,
            title,
            body: renderedBody.slice(0, 120),
            data: { messageId, mode: "class", classId },
          });
        }

        results.push({ studentId, messageId, push: pushResult });
      }

      return res.json({
        ok: true,
        mode: "class",
        classId,
        attempted: studentIds.length,
        sent: results.length,
        results,
      });
    }

    return res.status(400).json({ error: "Requête invalide." });
  } catch (err) {
    console.error("POST /messages/send error:", err);
    return res.status(500).json({ error: err.message || "Erreur serveur" });
  }
});

module.exports = router;
