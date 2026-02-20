// routes/presences.js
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
  if (x === "" || x === null || typeof x === "undefined") return null;
  const v = Number(String(x).replace(",", "."));
  return Number.isFinite(v) ? v : null;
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
  if (compareISO(fromISO, toISO) > 0) {
    throw new Error("Période invalide: 'Du' doit être <= 'Au'.");
  }
  const dates = [];
  let cur = fromISO;
  while (compareISO(cur, toISO) <= 0) {
    dates.push(cur);
    cur = addDaysISO(cur, 1);
    if (dates.length > maxDays) break;
  }
  return dates;
}
function dayLabelFR(dateISO) {
  const [y, m, d] = dateISO.split("-").map((n) => Number(n));
  const dt = new Date(Date.UTC(y, m - 1, d));
  const wd = dt.getUTCDay();
  const map = ["Dimanche", "Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi"];
  return map[wd] || "—";
}

function maxHoursPerDayForCycle(cycleRaw) {
  const c = safeStr(cycleRaw).trim().toUpperCase();
  if (c === "BTS") return 8;
  if (c === "INGENIEUR" || c === "INGENIEURS" || c === "INGÉNIEUR" || c === "INGÉNIEURS") return 7;
  if (c === "LICENCE" || c === "LICENSE") return 4;
  return 8;
}
function cycleDaysCount(cycleRaw) {
  const c = safeStr(cycleRaw).trim().toUpperCase();
  if (c === "LICENCE" || c === "LICENSE") return 6;
  return 5;
}

// clé classe identique à routes/classes.js
function buildClassKeyFromStudent(s) {
  const academicYear = safeStr(s.academicYear || "").trim();
  const filiere = safeStr(s.filiere || "").trim();
  const specialiteCode = safeStr(s.specialiteCode || "").trim();
  const optionCode = safeStr(s.optionCode || "").trim();
  const cycle = safeStr(s.cycle || "").trim();
  const studyYear = s.studyYear != null ? String(s.studyYear).trim() : "";
  return [academicYear, filiere, specialiteCode, optionCode, cycle, studyYear].join("|");
}
function getFullNameFromStudent(s) {
  const ln = (safeStr(s.lastName).trim() || "").toUpperCase();
  const fn = safeStr(s.firstName).trim();
  return `${ln} ${fn}`.trim();
}
function getClassDisplayTitleFromFirstStudent(s) {
  const option = safeStr(s.option || "").trim();
  const specialite = safeStr(s.specialite || "").trim();
  const optionCode = safeStr(s.optionCode || "").trim();
  const specialiteCode = safeStr(s.specialiteCode || "").trim();
  const refKey = optionCode || specialiteCode || "";
  const displayName = (option || specialite || refKey || "").trim();

  const cycle = safeStr(s.cycle || "").trim();
  const sy = s.studyYear != null ? String(s.studyYear).trim() : "";
  const level = cycle && sy ? `${cycle}${sy}` : "";

  return displayName ? `${displayName}${level ? ` - ${level}` : ""}` : (level || "Classe");
}

function sheetId({ classId, academicYear, periodFrom, periodTo }) {
  const ak = normSpaces(academicYear).toLowerCase();
  return `PRES_${safeStr(classId)}__${ak.replace(/[^a-z0-9-]/g, "_")}__${periodFrom}__${periodTo}`;
}

// récupère la "classe" depuis students (pas depuis collection classes)
async function getClassGroupOrThrow({ classId, academicYear }) {
  requireField(classId, "classId obligatoire");
  requireField(academicYear, "academicYear obligatoire");

  const studentsCol = db.collection("students");

  let snap;
  try {
    snap = await studentsCol
      .where("academicYear", "==", academicYear)
      .orderBy("createdAt", "desc")
      .limit(5000)
      .get();
  } catch (err) {
    snap = await studentsCol.where("academicYear", "==", academicYear).limit(5000).get();
  }

  const students = [];
  snap.forEach((doc) => {
    const d = doc.data() || {};
    const fullName = getFullNameFromStudent(d) || safeStr(d.fullName || "").trim();
    students.push({
      id: doc.id,
      matricule: safeStr(d.matricule || "").trim(),
      fullName,
      lastName: safeStr(d.lastName || "").trim(),
      firstName: safeStr(d.firstName || "").trim(),
      academicYear: safeStr(d.academicYear || "").trim(),
      filiere: safeStr(d.filiere || "").trim(),
      specialite: safeStr(d.specialite || "").trim(),
      specialiteCode: safeStr(d.specialiteCode || "").trim(),
      option: safeStr(d.option || "").trim(),
      optionCode: safeStr(d.optionCode || "").trim(),
      cycle: safeStr(d.cycle || "").trim(),
      studyYear: d.studyYear ?? "",
    });
  });

  const members = students.filter((s) => buildClassKeyFromStudent(s) === classId);

  if (!members.length) {
    throw new Error("Classe introuvable (aucun étudiant ne correspond à cette classe).");
  }

  members.sort((a, b) => {
    const na = (a.fullName || "").toUpperCase();
    const nb = (b.fullName || "").toUpperCase();
    if (na !== nb) return na.localeCompare(nb);
    return (a.matricule || "").localeCompare(b.matricule || "");
  });

  const first = members[0];
  const title = getClassDisplayTitleFromFirstStudent(first);

  return {
    id: classId,
    key: classId,
    title,
    academicYear,
    cycle: safeStr(first.cycle || "BTS").trim() || "BTS",
    studyYear: first.studyYear ?? null,
    students: members.map((m) => ({
      id: m.id,
      matricule: m.matricule || "",
      fullName: m.fullName || "",
      lastName: m.lastName || "",
      firstName: m.firstName || "",
    })),
  };
}

// ----- fiche hebdo (cycle) : validations -----
function validateHoursEntries(entries, dates, maxHoursPerDay) {
  const allowedDates = new Set(dates);

  for (const e of entries || []) {
    const days = e?.days || {};
    for (const [dateISO, raw] of Object.entries(days)) {
      if (!allowedDates.has(dateISO)) {
        throw new Error(`Date invalide (${dateISO}) pour ${e.studentKey || "un étudiant"}.`);
      }
      const num = coerceNumber(raw);
      if (num === null) continue;
      if (num < 0) throw new Error(`Heures négatives interdites (${dateISO}).`);
      if (num > maxHoursPerDay) {
        throw new Error(`Heures > max/jour (${maxHoursPerDay}) sur ${dateISO}.`);
      }
    }
  }
}

function validatePeriodAgainstCycle(periodFrom, periodTo, cycleRaw) {
  const count = cycleDaysCount(cycleRaw);
  const dates = buildDatesInclusive(periodFrom, periodTo, 31);

  if (dates.length !== count) {
    throw new Error(
      `Période invalide: pour le cycle ${cycleRaw || "BTS"}, l'intervalle doit être exactement de ${count} jours.`
    );
  }

  const startLabel = dayLabelFR(periodFrom);
  if (startLabel !== "Lundi") throw new Error("Période invalide: la date 'Du' doit être un Lundi.");

  const endLabel = dayLabelFR(periodTo);
  const expectedEnd = count === 6 ? "Samedi" : "Vendredi";
  if (endLabel !== expectedEnd) {
    throw new Error(`Période invalide: la date 'Au' doit être un ${expectedEnd}.`);
  }

  return dates;
}

// -------------------- Justifications helpers --------------------
function justifDocId({ classId, academicYear, studentKey, dateISO }) {
  const ak = normSpaces(academicYear).toLowerCase().replace(/[^a-z0-9-]/g, "_");
  return `JUS_${safeStr(classId)}__${ak}__${safeStr(studentKey)}__${safeStr(dateISO)}`;
}

async function loadJustificationsForClassRange({ classId, academicYear, from, to }) {
  // Essayez requête "idéale" (peut demander index composite)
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
    // Fallback sans range (plus large) puis filtre Node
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

// -------------------- Routes --------------------

// --------- (A) FICHE SAISIE HEBDO: /sheet + /sheet/save ---------

router.get("/sheet", async (req, res) => {
  try {
    const classId = safeStr(req.query.classId).trim();
    const academicYear = normSpaces(req.query.academicYear);
    const periodFrom = safeStr(req.query.periodFrom).trim();
    const periodTo = safeStr(req.query.periodTo).trim();

    requireField(classId, "classId obligatoire");
    requireField(academicYear, "academicYear obligatoire");
    requireField(periodFrom, "periodFrom obligatoire");
    requireField(periodTo, "periodTo obligatoire");

    const classGroup = await getClassGroupOrThrow({ classId, academicYear });
    const cycle = safeStr(classGroup.cycle || "BTS").trim() || "BTS";

    const dates = validatePeriodAgainstCycle(periodFrom, periodTo, cycle);
    const dayLabels = dates.map((d) => dayLabelFR(d));
    const maxHoursPerDay = maxHoursPerDayForCycle(cycle);

    const id = sheetId({ classId, academicYear, periodFrom, periodTo });
    const ref = db.collection("presenceSheets").doc(id);
    const snap = await ref.get();

    const students = Array.isArray(classGroup.students) ? classGroup.students : [];

    const baseSheet = {
      id,
      classId,
      academicYear,
      periodFrom,
      periodTo,
      cycle,
      dates,
      dayLabels,
      maxHoursPerDay,
      locked: false,
      createdAt: null,
      updatedAt: null,
      entries: {},
    };

    if (!snap.exists) {
      const entries = {};
      for (const s of students) {
        const k = safeStr(s.id).trim() || safeStr(s.matricule).trim();
        if (!k) continue;

        const daysObj = {};
        for (const dateISO of dates) daysObj[dateISO] = 0;

        entries[k] = {
          studentId: safeStr(s.id || "") || null,
          matricule: safeStr(s.matricule || "") || null,
          fullName: safeStr(s.fullName || "") || "",
          days: daysObj,
        };
      }

      return res.json({
        sheet: { ...baseSheet, entries },
        students,
        maxHoursPerDay,
        class: {
          id: classGroup.id,
          academicYear,
          title: classGroup.title || "",
          cycle,
          studyYear: classGroup.studyYear || null,
        },
      });
    }

    const data = snap.data() || {};
    const entries = { ...(data.entries || {}) };

    for (const s of students) {
      const k = safeStr(s.id).trim() || safeStr(s.matricule).trim();
      if (!k) continue;

      if (!entries[k]) {
        const daysObj = {};
        for (const dateISO of dates) daysObj[dateISO] = 0;
        entries[k] = {
          studentId: safeStr(s.id || "") || null,
          matricule: safeStr(s.matricule || "") || null,
          fullName: safeStr(s.fullName || "") || "",
          days: daysObj,
        };
      } else {
        const d = entries[k].days || {};
        for (const dateISO of dates) {
          if (typeof d[dateISO] === "undefined") d[dateISO] = 0;
        }
        entries[k] = {
          ...entries[k],
          studentId: entries[k].studentId || (safeStr(s.id || "") || null),
          matricule: entries[k].matricule || (safeStr(s.matricule || "") || null),
          fullName: entries[k].fullName || safeStr(s.fullName || ""),
          days: d,
        };
      }
    }

    return res.json({
      sheet: {
        id: snap.id,
        classId: data.classId || classId,
        academicYear: data.academicYear || academicYear,
        periodFrom: data.periodFrom || periodFrom,
        periodTo: data.periodTo || periodTo,
        cycle: data.cycle || cycle,
        dates,
        dayLabels,
        maxHoursPerDay: Number.isFinite(Number(data.maxHoursPerDay))
          ? Number(data.maxHoursPerDay)
          : maxHoursPerDay,
        locked: !!data.locked,
        createdAt: data.createdAt || null,
        updatedAt: data.updatedAt || null,
        entries,
      },
      students,
      maxHoursPerDay,
      class: {
        id: classGroup.id,
        academicYear,
        title: classGroup.title || "",
        cycle,
        studyYear: classGroup.studyYear || null,
      },
    });
  } catch (err) {
    console.error(err);
    return res.status(400).json({ error: err?.message || "Bad Request" });
  }
});

router.post("/sheet/save", async (req, res) => {
  try {
    const body = req.body || {};
    const classId = safeStr(body.classId).trim();
    const academicYear = normSpaces(body.academicYear);
    const periodFrom = safeStr(body.periodFrom).trim();
    const periodTo = safeStr(body.periodTo).trim();

    requireField(classId, "classId obligatoire");
    requireField(academicYear, "academicYear obligatoire");
    requireField(periodFrom, "periodFrom obligatoire");
    requireField(periodTo, "periodTo obligatoire");

    const classGroup = await getClassGroupOrThrow({ classId, academicYear });
    const cycle = safeStr(classGroup.cycle || "BTS").trim() || "BTS";

    const dates = validatePeriodAgainstCycle(periodFrom, periodTo, cycle);
    const dayLabels = dates.map((d) => dayLabelFR(d));
    const maxHoursPerDay = maxHoursPerDayForCycle(cycle);

    const entriesArr = Array.isArray(body.entries) ? body.entries : null;
    if (!entriesArr) throw new Error("entries obligatoire (array)");

    validateHoursEntries(entriesArr, dates, maxHoursPerDay);

    const id = sheetId({ classId, academicYear, periodFrom, periodTo });
    const ref = db.collection("presenceSheets").doc(id);
    const now = FieldValue.serverTimestamp();

    const cleanedEntries = {};
    for (const e of entriesArr) {
      const sk = safeStr(e?.studentKey).trim();
      if (!sk) continue;

      const daysObj = {};
      for (const dateISO of dates) {
        const num = coerceNumber(e?.days?.[dateISO]);
        daysObj[dateISO] = num === null ? 0 : num;
      }

      cleanedEntries[sk] = {
        studentId: safeStr(e?.studentId || "") || null,
        matricule: safeStr(e?.matricule || "") || null,
        fullName: safeStr(e?.fullName || "") || "",
        days: daysObj,
        updatedAt: now,
      };
    }

    await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) {
        tx.set(ref, {
          classId,
          academicYear,
          periodFrom,
          periodTo,
          cycle,
          dates,
          dayLabels,
          maxHoursPerDay,
          locked: false,
          createdAt: now,
          updatedAt: now,
          entries: cleanedEntries,
        });
      } else {
        const existing = snap.data() || {};
        if (existing.locked) throw new Error("Feuille verrouillée.");

        tx.set(
          ref,
          {
            classId,
            academicYear,
            periodFrom,
            periodTo,
            cycle: existing.cycle || cycle,
            dates,
            dayLabels,
            maxHoursPerDay:
              Number.isFinite(Number(existing.maxHoursPerDay))
                ? Number(existing.maxHoursPerDay)
                : maxHoursPerDay,
            updatedAt: now,
            entries: {
              ...(existing.entries || {}),
              ...cleanedEntries,
            },
          },
          { merge: true }
        );
      }
    });

    const snap2 = await ref.get();
    const data2 = snap2.data() || {};

    return res.json({
      ok: true,
      sheet: {
        id: snap2.id,
        classId: data2.classId,
        academicYear: data2.academicYear,
        periodFrom: data2.periodFrom,
        periodTo: data2.periodTo,
        cycle: data2.cycle,
        dates: data2.dates || dates,
        dayLabels: data2.dayLabels || dayLabels,
        maxHoursPerDay: data2.maxHoursPerDay || maxHoursPerDay,
        locked: !!data2.locked,
        createdAt: data2.createdAt || null,
        updatedAt: data2.updatedAt || null,
        entries: data2.entries || {},
      },
    });
  } catch (err) {
    console.error(err);
    return res.status(400).json({ error: err?.message || "Bad Request" });
  }
});

// --------- (B) RAPPORT ABSENCES (période libre) ---------

router.get("/report", async (req, res) => {
  try {
    const classId = safeStr(req.query.classId).trim();
    const academicYear = normSpaces(req.query.academicYear);
    const from = safeStr(req.query.from).trim();
    const to = safeStr(req.query.to).trim();
    const onlyAbsents = safeStr(req.query.onlyAbsents).trim() === "1";

    requireField(classId, "classId obligatoire");
    requireField(academicYear, "academicYear obligatoire");
    requireField(from, "from obligatoire (YYYY-MM-DD)");
    requireField(to, "to obligatoire (YYYY-MM-DD)");

    const wantedDates = buildDatesInclusive(from, to, 366);
    const wantedSet = new Set(wantedDates);

    const classGroup = await getClassGroupOrThrow({ classId, academicYear });

    // 1) Lire les feuilles hebdo de la classe
    const sheetsSnap = await db
      .collection("presenceSheets")
      .where("classId", "==", classId)
      .where("academicYear", "==", academicYear)
      .limit(500)
      .get();

    // 2) Lire les justifications confirmées dans la période
    const justifs = await loadJustificationsForClassRange({ classId, academicYear, from, to });

    const justifByStudentDate = new Map(); // key = studentKey|dateISO -> {hoursJustified, reason, status}
    for (const j of justifs) {
      const studentKey = safeStr(j.studentKey).trim();
      const dateISO = safeStr(j.dateISO).trim();
      if (!studentKey || !dateISO) continue;
      // on ne retire du total QUE si confirmé
      const status = safeStr(j.status).trim().toUpperCase() || "CONFIRMED";
      const hoursJustified = Math.max(0, coerceNumber(j.hoursJustified) ?? 0);
      justifByStudentDate.set(`${studentKey}|${dateISO}`, {
        hoursJustified,
        reason: safeStr(j.reason || "").trim(),
        status,
      });
    }

    // agrégats bruts (heures saisies)
    const rawTotalByKey = new Map();
    const impactedDaysRawByKey = new Map();
    const detailsByKey = new Map(); // studentKey -> [{dateISO, hours, justifiedHours, reason, status, netHours}]

    sheetsSnap.forEach((doc) => {
      const sh = doc.data() || {};
      const entries = sh.entries || {};

      for (const [studentKey, entry] of Object.entries(entries)) {
        const days = entry?.days || {};
        for (const [dateISO, rawHours] of Object.entries(days)) {
          if (!wantedSet.has(dateISO)) continue;

          const h = coerceNumber(rawHours) ?? 0;
          if (h <= 0) continue;

          rawTotalByKey.set(studentKey, (rawTotalByKey.get(studentKey) || 0) + h);

          if (!impactedDaysRawByKey.has(studentKey)) impactedDaysRawByKey.set(studentKey, new Set());
          impactedDaysRawByKey.get(studentKey).add(dateISO);

          const j = justifByStudentDate.get(`${studentKey}|${dateISO}`) || null;
          const justified = j && j.status === "CONFIRMED" ? Math.min(h, j.hoursJustified || 0) : 0;
          const net = Math.max(0, h - justified);

          if (!detailsByKey.has(studentKey)) detailsByKey.set(studentKey, []);
          detailsByKey.get(studentKey).push({
            dateISO,
            hours: h,
            justifiedHours: justified,
            reason: j ? j.reason : "",
            status: j ? j.status : "",
            netHours: net,
          });
        }
      }
    });

    // totaux justifiés + nets
    const justifiedTotalByKey = new Map();
    const netTotalByKey = new Map();
    const daysImpactedNetByKey = new Map();

    for (const [studentKey, arr] of detailsByKey.entries()) {
      let jSum = 0;
      let nSum = 0;
      const setNet = new Set();
      for (const it of arr) {
        jSum += it.justifiedHours || 0;
        nSum += it.netHours || 0;
        if ((it.netHours || 0) > 0) setNet.add(it.dateISO);
      }
      justifiedTotalByKey.set(studentKey, jSum);
      netTotalByKey.set(studentKey, nSum);
      daysImpactedNetByKey.set(studentKey, setNet.size);
    }

    // lignes rapport (sur membres classe)
    const rows = [];
    for (const stu of classGroup.students || []) {
      const studentKey = safeStr(stu.id).trim() || safeStr(stu.matricule).trim();
      if (!studentKey) continue;

      const rawTotal = rawTotalByKey.get(studentKey) || 0;
      const justifiedTotal = justifiedTotalByKey.get(studentKey) || 0;
      const netTotal = netTotalByKey.get(studentKey) || 0;

      const daysRaw = impactedDaysRawByKey.get(studentKey)?.size || 0;
      const daysNet = daysImpactedNetByKey.get(studentKey) || 0;

      if (onlyAbsents && netTotal <= 0) continue;

      rows.push({
        studentKey,
        studentId: stu.id || null,
        matricule: stu.matricule || "",
        fullName: (stu.fullName || "").trim(),

        totalHoursRaw: rawTotal,
        totalHoursJustified: justifiedTotal,
        totalHoursNet: netTotal,

        daysImpactedRaw: daysRaw,
        daysImpactedNet: daysNet,
      });
    }

    // tri: net desc puis nom
    rows.sort((a, b) => {
      if (b.totalHoursNet !== a.totalHoursNet) return b.totalHoursNet - a.totalHoursNet;
      return (a.fullName || "").localeCompare(b.fullName || "");
    });

    // numérotation
    rows.forEach((r, i) => (r.n = i + 1));

    // détails triés
    const detailsByStudent = {};
    for (const r of rows) {
      const arr = detailsByKey.get(r.studentKey) || [];
      arr.sort((a, b) => (a.dateISO < b.dateISO ? -1 : a.dateISO > b.dateISO ? 1 : 0));
      detailsByStudent[r.studentKey] = arr;
    }

    return res.json({
      ok: true,
      generatedAt: new Date().toISOString(),
      class: {
        id: classGroup.id,
        title: classGroup.title,
        academicYear: classGroup.academicYear,
        cycle: classGroup.cycle,
        studyYear: classGroup.studyYear,
      },
      period: { from, to, datesCount: wantedDates.length },
      onlyAbsents,
      rows,
      detailsByStudent,
    });
  } catch (err) {
    console.error(err);
    return res.status(400).json({ error: err?.message || "Bad Request" });
  }
});

// --------- (C) JUSTIFIER / CONFIRMER DES HEURES ---------

/**
 * POST /presences/justify
 * Body:
 * {
 *   classId, academicYear,
 *   studentKey, studentId,
 *   dateISO, hoursJustified,
 *   reason, status ("CONFIRMED" par défaut)
 * }
 */
router.post("/justify", async (req, res) => {
  try {
    const b = req.body || {};
    const classId = safeStr(b.classId).trim();
    const academicYear = normSpaces(b.academicYear);
    const studentKey = safeStr(b.studentKey).trim();
    const studentId = safeStr(b.studentId).trim() || null;
    const dateISO = safeStr(b.dateISO).trim();
    const reason = safeStr(b.reason || "").trim();
    const status = safeStr(b.status || "CONFIRMED").trim().toUpperCase();

    requireField(classId, "classId obligatoire");
    requireField(academicYear, "academicYear obligatoire");
    requireField(studentKey, "studentKey obligatoire");
    requireField(dateISO, "dateISO obligatoire (YYYY-MM-DD)");

    const hj = Math.max(0, coerceNumber(b.hoursJustified) ?? 0);

    // status limité
    const finalStatus = status === "PENDING" ? "PENDING" : "CONFIRMED";

    const id = justifDocId({ classId, academicYear, studentKey, dateISO });
    const ref = db.collection("absenceJustifications").doc(id);
    const now = FieldValue.serverTimestamp();

    await ref.set(
      {
        classId,
        academicYear,
        studentKey,
        studentId,
        dateISO,
        hoursJustified: hj,
        reason,
        status: finalStatus,
        updatedAt: now,
        confirmedAt: finalStatus === "CONFIRMED" ? now : null,
      },
      { merge: true }
    );

    const snap = await ref.get();
    return res.json({ ok: true, justif: { id: snap.id, ...(snap.data() || {}) } });
  } catch (err) {
    console.error(err);
    return res.status(400).json({ error: err?.message || "Bad Request" });
  }
});

module.exports = router;
