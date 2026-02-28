// routes/scolarite.js
const express = require("express");
const router = express.Router();
const { db } = require("../src/firebase");

/**
 * Statuts possibles:
 * - "A_JOUR"
 * - "EN_RETARD"
 * - "PARTIEL"
 * - "INCONNU"
 */
const ALLOWED_STATUS = new Set(["A_JOUR", "EN_RETARD", "PARTIEL", "INCONNU"]);

function cleanStr(x) {
  return (x ?? "").toString().trim();
}

function upperTrim(x) {
  return cleanStr(x).toUpperCase();
}

/**
 * GET /scolarite/classes?year=2025-2026
 * Retour:
 * [
 *   {
 *     id, key, title, displayName, filiere, specialiteCode, optionCode, cycle, studyYear, academicYear,
 *     students: [
 *       { id, matricule, fullName, lastName, firstName, classRole, schoolRole, contact, scolariteStatus }
 *     ]
 *   }
 * ]
 */
router.get("/classes", async (req, res) => {
  try {
    const year = cleanStr(req.query.year);
    if (!year) return res.json([]);

    const studentsCol = db.collection("students");

    // 1) Query principale (comme /classes) + fallback si index
    let snap;
    try {
      snap = await studentsCol
        .where("academicYear", "==", year)
        .orderBy("createdAt", "desc")
        .limit(5000)
        .get();
    } catch (err) {
      console.warn(
        "[GET /scolarite/classes] Fallback sans orderBy(createdAt) (index manquant ?):",
        err?.message || err
      );
      snap = await studentsCol.where("academicYear", "==", year).limit(5000).get();
    }

    // 2) Charger les statuts de scolarité pour l’année
    //    (On fait 1 requête pour tous les statuts de l’année)
    const statusSnap = await db
      .collection("scolarite_status")
      .where("academicYear", "==", year)
      .limit(5000)
      .get();

    const statusMap = new Map(); // studentId -> statusDoc
    statusSnap.forEach((d) => {
      const x = d.data() || {};
      const sid = cleanStr(x.studentId);
      if (!sid) return;
      statusMap.set(sid, {
        id: d.id,
        academicYear: cleanStr(x.academicYear),
        studentId: sid,
        status: cleanStr(x.status) || "INCONNU",
        note: cleanStr(x.note) || "",
        updatedAt: x.updatedAt || null,
        createdAt: x.createdAt || null,
      });
    });

    // 3) Normaliser étudiants
    const students = [];
    snap.forEach((doc) => {
      const s = doc.data() || {};

      const ln = upperTrim(s.lastName);
      const fn = cleanStr(s.firstName);
      const fullName = `${ln} ${fn}`.trim() || cleanStr(s.fullName);

      const st = statusMap.get(doc.id);
      const scolariteStatus = st?.status || "INCONNU";

      students.push({
        id: doc.id,
        matricule: cleanStr(s.matricule),
        fullName,

        lastName: cleanStr(s.lastName),
        firstName: cleanStr(s.firstName),
        academicYear: cleanStr(s.academicYear),

        filiere: cleanStr(s.filiere),
        specialite: cleanStr(s.specialite),
        specialiteCode: cleanStr(s.specialiteCode),
        option: cleanStr(s.option),
        optionCode: cleanStr(s.optionCode),
        cycle: cleanStr(s.cycle),
        studyYear: s.studyYear ?? "",

        classRole: cleanStr(s.classRole || "Aucune") || "Aucune",
        schoolRole: cleanStr(s.schoolRole || "Aucune") || "Aucune",
        contact: cleanStr(s.contact),

        createdAt: s.createdAt || null,

        // ✅ AJOUT SCOLARITÉ
        scolariteStatus,
      });
    });

    // tri Node (robuste)
    students.sort((a, b) => {
      const ta = a.createdAt?.toMillis ? a.createdAt.toMillis() : 0;
      const tb = b.createdAt?.toMillis ? b.createdAt.toMillis() : 0;
      if (tb !== ta) return tb - ta;

      const na = upperTrim(a.fullName);
      const nb = upperTrim(b.fullName);
      if (na !== nb) return na.localeCompare(nb);

      return upperTrim(a.matricule).localeCompare(upperTrim(b.matricule));
    });

    // 4) Regrouper en classes (même clé que /classes)
    const map = new Map();

    for (const s of students) {
      const key = [
        s.academicYear || "",
        s.filiere || "",
        s.specialiteCode || "",
        s.optionCode || "",
        s.cycle || "",
        s.studyYear != null ? String(s.studyYear).trim() : "",
      ].join("|");

      if (!map.has(key)) {
        const refKey = s.optionCode || s.specialiteCode || "";
        const level =
          s.cycle && s.studyYear !== "" && s.studyYear != null
            ? `${s.cycle}${String(s.studyYear)}`
            : "";

        const displayName = (s.option || s.specialite || refKey || "")
          .toString()
          .trim();

        map.set(key, {
          id: key,
          key,
          academicYear: s.academicYear || "",
          filiere: s.filiere || "",
          specialite: s.specialite || "",
          specialiteCode: s.specialiteCode || "",
          option: s.option || "",
          optionCode: s.optionCode || "",
          cycle: s.cycle || "",
          studyYear: s.studyYear ?? "",
          level,
          displayName,
          title: displayName
            ? `${displayName}${level ? ` - ${level}` : ""}`
            : key,
          students: [],
        });
      }

      map.get(key).students.push({
        id: s.id,
        matricule: s.matricule || "",
        fullName: s.fullName || "",
        lastName: s.lastName || "",
        firstName: s.firstName || "",
        classRole: s.classRole || "Aucune",
        schoolRole: s.schoolRole || "Aucune",
        contact: s.contact || "",

        // ✅ statut scolarité côté UI
        scolariteStatus: s.scolariteStatus || "INCONNU",
      });
    }

    const out = Array.from(map.values());

    // trier élèves par nom
    out.forEach((c) => {
      c.students.sort((a, b) => {
        const na = upperTrim(a.fullName);
        const nb = upperTrim(b.fullName);
        if (na !== nb) return na.localeCompare(nb);
        return upperTrim(a.matricule).localeCompare(upperTrim(b.matricule));
      });
    });

    // trier classes
    out.sort((a, b) => String(a.title).localeCompare(String(b.title)));

    return res.json(out);
  } catch (err) {
    console.error("Erreur GET /scolarite/classes", err);
    return res.status(500).json({ error: err.message || "Erreur serveur" });
  }
});

/**
 * PATCH /scolarite/status
 * body: { academicYear, studentId, status, note? }
 * -> enregistre / met à jour le statut "à jour / en retard / partiel"
 */
router.patch("/status", async (req, res) => {
  try {
    const academicYear = cleanStr(req.body?.academicYear);
    const studentId = cleanStr(req.body?.studentId);
    const status = cleanStr(req.body?.status || "INCONNU");
    const note = cleanStr(req.body?.note);

    if (!academicYear) return res.status(400).json({ error: "academicYear requis." });
    if (!studentId) return res.status(400).json({ error: "studentId requis." });
    if (!ALLOWED_STATUS.has(status)) {
      return res.status(400).json({ error: "status invalide. (A_JOUR, EN_RETARD, PARTIEL, INCONNU)" });
    }

    const docId = `${academicYear}__${studentId}`;
    const ref = db.collection("scolarite_status").doc(docId);
    const snap = await ref.get();

    const payload = {
      academicYear,
      studentId,
      status,
      note: note || "",
      updatedAt: new Date(),
    };

    if (!snap.exists) {
      payload.createdAt = new Date();
    }

    await ref.set(payload, { merge: true });

    const after = await ref.get();
    return res.json({ id: after.id, ...(after.data() || {}) });
  } catch (err) {
    console.error("Erreur PATCH /scolarite/status", err);
    return res.status(500).json({ error: err.message || "Erreur serveur" });
  }
});

module.exports = router;