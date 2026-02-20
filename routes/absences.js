// routes/absences.js
const express = require("express");
const router = express.Router();

const { db, FieldValue } = require("../src/firebase");

// -------------------- Helpers --------------------
function safeStr(x) {
  return (x ?? "").toString();
}
function normSpaces(s) {
  return safeStr(s).trim().replace(/\s+/g, " ");
}
function requireField(val, msg) {
  if (!val || !safeStr(val).trim()) throw new Error(msg);
}
function coerceNumber(x) {
  if (x === "" || x === null || typeof x === "undefined") return 0;
  const v = Number(String(x).replace(",", "."));
  return Number.isFinite(v) ? v : 0;
}
function compareISO(a, b) {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}
function addDaysISO(dateISO, delta) {
  const [y, m, d] = dateISO.split("-").map((n) => Number(n));
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + delta);
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}
function buildDatesInclusive(fromISO, toISO, maxDays = 366) {
  if (compareISO(fromISO, toISO) > 0) throw new Error("Période invalide: Du doit être <= Au.");
  const out = [];
  let cur = fromISO;
  while (compareISO(cur, toISO) <= 0) {
    out.push(cur);
    cur = addDaysISO(cur, 1);
    if (out.length > maxDays) break;
  }
  return out;
}

function clamp(n, a, b) {
  const x = Number(n);
  if (!Number.isFinite(x)) return a;
  return Math.max(a, Math.min(b, x));
}

// id stable: 1 justification par étudiant + date
function justifDocId({ classId, academicYear, studentKey, dateISO }) {
  const ak = normSpaces(academicYear).toLowerCase().replace(/[^a-z0-9-]/g, "_");
  const ck = safeStr(classId).replace(/[^a-zA-Z0-9|_-]/g, "_");
  const sk = safeStr(studentKey).replace(/[^a-zA-Z0-9|_-]/g, "_");
  return `JUST_${ck}__${ak}__${sk}__${safeStr(dateISO)}`;
}

// -------------------- Load justifications --------------------
async function loadJustificationsForClassRange({ classId, academicYear, from, to }) {
  // Query idéale (peut demander index composite)
  try {
    const snap = await db
      .collection("absenceJustifications")
      .where("classId", "==", classId)
      .where("academicYear", "==", academicYear)
      .where("dateISO", ">=", from)
      .where("dateISO", "<=", to)
      .limit(5000)
      .get();

    const out = [];
    snap.forEach((d) => out.push({ id: d.id, ...(d.data() || {}) }));
    return out;
  } catch (err) {
    // Fallback
    const snap2 = await db
      .collection("absenceJustifications")
      .where("classId", "==", classId)
      .where("academicYear", "==", academicYear)
      .limit(5000)
      .get();

    const out = [];
    snap2.forEach((d) => out.push({ id: d.id, ...(d.data() || {}) }));
    return out.filter((j) => safeStr(j.dateISO) >= from && safeStr(j.dateISO) <= to);
  }
}

// -------------------- GET /absences/report --------------------
/**
 * GET /absences/report?classId=...&academicYear=...&from=YYYY-MM-DD&to=YYYY-MM-DD&onlyAbsents=1&minHours=0.1
 * (Compat aussi avec periodFrom/periodTo)
 *
 * Retour:
 * {
 *   ok: true,
 *   meta: { classId, academicYear, from, to, onlyAbsents },
 *   absences: [...],
 *   rows: [...],
 *   detailsByStudent: { [studentKey]: [...] }
 * }
 */
router.get("/report", async (req, res) => {
  try {
    const classId = safeStr(req.query.classId).trim();
    const academicYear = normSpaces(req.query.academicYear);

    const from = safeStr(req.query.from || req.query.periodFrom).trim();
    const to = safeStr(req.query.to || req.query.periodTo).trim();

    const onlyAbsents = safeStr(req.query.onlyAbsents).trim() === "1";
    const minHours = Number(req.query.minHours ?? 0);

    requireField(classId, "classId obligatoire");
    requireField(academicYear, "academicYear obligatoire");
    requireField(from, "from obligatoire (YYYY-MM-DD)");
    requireField(to, "to obligatoire (YYYY-MM-DD)");

    const wantedDates = buildDatesInclusive(from, to, 366);
    const wantedSet = new Set(wantedDates);

    // lire les sheets de la classe + année
    const sheetsSnap = await db
      .collection("presenceSheets")
      .where("classId", "==", classId)
      .where("academicYear", "==", academicYear)
      .limit(500)
      .get();

    if (sheetsSnap.empty) {
      return res.status(404).json({ error: "Aucune fiche de présence trouvée pour cette classe/année." });
    }

    // justifications confirmées => retirées du net
    const justifs = await loadJustificationsForClassRange({ classId, academicYear, from, to });
    const justifByStudentDate = new Map(); // studentKey|dateISO -> {hoursJustified, reason, status}

    for (const j of justifs) {
      const studentKey = safeStr(j.studentKey).trim();
      const dateISO = safeStr(j.dateISO).trim();
      if (!studentKey || !dateISO) continue;

      const status = safeStr(j.status || "CONFIRMED").trim().toUpperCase();
      const hoursJustified = Math.max(0, coerceNumber(j.hoursJustified));
      if (hoursJustified <= 0) continue; // sécurité: si 0, on ignore (cas résiduel)

      justifByStudentDate.set(`${studentKey}|${dateISO}`, {
        hoursJustified,
        reason: safeStr(j.reason || "").trim(),
        status,
      });
    }

    // agg par étudiant
    const agg = new Map(); // studentKey -> summary + detailsByStudent

    sheetsSnap.forEach((doc) => {
      const sh = doc.data() || {};
      const entries = sh.entries || {};

      for (const [studentKey, rec] of Object.entries(entries)) {
        const days = rec?.days || {};

        for (const [dateISO, raw] of Object.entries(days)) {
          if (!wantedSet.has(dateISO)) continue;

          const h = coerceNumber(raw);
          if (h <= 0) continue;

          const j = justifByStudentDate.get(`${studentKey}|${dateISO}`) || null;
          const confirmed = !!j && safeStr(j.status).toUpperCase() === "CONFIRMED";
          const justified = confirmed ? Math.min(h, coerceNumber(j.hoursJustified)) : 0;
          const net = Math.max(0, h - justified);

          if (!agg.has(studentKey)) {
            agg.set(studentKey, {
              studentKey,
              studentId: rec.studentId || studentKey,
              matricule: rec.matricule || "",
              fullName: rec.fullName || "",
              totalHoursRaw: 0,
              totalHoursJustified: 0,
              totalHoursNet: 0,
              daysImpactedRaw: 0,
              daysImpactedNet: 0,
              _rawDaysSet: new Set(),
              _netDaysSet: new Set(),
              details: [],
            });
          }

          const row = agg.get(studentKey);
          row.totalHoursRaw += h;
          row.totalHoursJustified += justified;
          row.totalHoursNet += net;

          row._rawDaysSet.add(dateISO);
          if (net > 0) row._netDaysSet.add(dateISO);

          row.details.push({
            dateISO,
            hours: h,
            justifiedHours: justified,
            netHours: net,
            reason: j ? j.reason : "",
            status: j ? j.status : "",
          });
        }
      }
    });

    // finalise
    const absences = Array.from(agg.values()).map((r) => {
      r.daysImpactedRaw = r._rawDaysSet.size;
      r.daysImpactedNet = r._netDaysSet.size;
      delete r._rawDaysSet;
      delete r._netDaysSet;
      r.details.sort((a, b) => (a.dateISO < b.dateISO ? -1 : a.dateISO > b.dateISO ? 1 : 0));
      return r;
    });

    const min = Number.isFinite(minHours) ? minHours : 0;
    const filtered = absences.filter((r) => {
      if (r.totalHoursNet < min) return false;
      if (onlyAbsents) return r.totalHoursNet > 0;
      return true;
    });

    // tri: net desc, puis nom
    filtered.sort((a, b) => {
      if (b.totalHoursNet !== a.totalHoursNet) return b.totalHoursNet - a.totalHoursNet;
      return (a.fullName || "").toUpperCase().localeCompare((b.fullName || "").toUpperCase());
    });

    const rows = filtered.map((r, idx) => ({
      n: idx + 1,
      studentKey: r.studentKey,
      studentId: r.studentId,
      matricule: r.matricule,
      fullName: r.fullName,
      totalHoursRaw: r.totalHoursRaw,
      totalHoursJustified: r.totalHoursJustified,
      totalHoursNet: r.totalHoursNet,
      daysImpactedRaw: r.daysImpactedRaw,
      daysImpactedNet: r.daysImpactedNet,
    }));

    const detailsByStudent = {};
    for (const r of filtered) detailsByStudent[r.studentKey] = r.details;

    return res.json({
      ok: true,
      meta: { classId, academicYear, from, to, onlyAbsents },
      absences: filtered,
      rows,
      detailsByStudent,
    });
  } catch (err) {
    console.error("[GET /absences/report]", err);
    return res.status(400).json({ error: err?.message || "Bad Request" });
  }
});

// -------------------- POST /absences/justify --------------------
/**
 * POST /absences/justify
 * Body:
 * {
 *   classId, academicYear,
 *   studentKey, studentId?,
 *   dateISO,
 *   hoursJustified,
 *   reason,
 *   status
 * }
 *
 * ✅ NOUVELLE RÈGLE:
 * Si hoursJustified <= 0  => reset complet (suppression doc)
 */
router.post("/justify", async (req, res) => {
  try {
    const body = req.body || {};

    const classId = safeStr(body.classId).trim();
    const academicYear = normSpaces(body.academicYear);
    const studentKey = safeStr(body.studentKey).trim();
    const studentId = safeStr(body.studentId || "").trim() || null;
    const dateISO = safeStr(body.dateISO).trim();

    requireField(classId, "classId obligatoire");
    requireField(academicYear, "academicYear obligatoire");
    requireField(studentKey, "studentKey obligatoire");
    requireField(dateISO, "dateISO obligatoire");

    const hoursJustified = clamp(body.hoursJustified, 0, 24);
    const reason = safeStr(body.reason || "").trim();
    const status = safeStr(body.status || "CONFIRMED").trim().toUpperCase();

    const id = justifDocId({ classId, academicYear, studentKey, dateISO });
    const ref = db.collection("absenceJustifications").doc(id);

    // ✅ RESET: si 0 => on supprime la justification (retour valeur par défaut 0)
    if (hoursJustified <= 0) {
      await ref.delete().catch(() => {});
      return res.json({ ok: true, id, reset: true });
    }

    const now = FieldValue?.serverTimestamp ? FieldValue.serverTimestamp() : new Date().toISOString();

    await ref.set(
      {
        classId,
        academicYear,
        studentKey,
        studentId,
        dateISO,
        hoursJustified,
        reason,
        status: status || "CONFIRMED",
        updatedAt: now,
        createdAt: now,
      },
      { merge: true }
    );

    return res.json({ ok: true, id, reset: false });
  } catch (err) {
    console.error("[POST /absences/justify]", err);
    return res.status(400).json({ error: err?.message || "Bad Request" });
  }
});

module.exports = router;
