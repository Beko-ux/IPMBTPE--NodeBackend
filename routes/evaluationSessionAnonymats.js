// // routes/evaluationSessionAnonymats.js
// const express = require("express");
// const router = express.Router();
// const { db } = require("../src/firebase");

// const SESS_COL = "evaluation_sessions"; // optionnel
// const ANON_COL = "evaluation_session_anonymats"; // mapping studentId <-> anonCode

// // Legacy optionnel
// const EVALS_COL = "evaluations"; // legacy: docs ECUE avec examId + isAnonymous

// // Source recommandée
// const EXAMS_COL = "evaluation_exams"; // header exam (lock, meta)
// const EVAL_ANON_COL = "evaluation_anonymats"; // ✅ source de vérité isAnonymous par subjectId
// const CLASSES_COL = "classes"; // optionnel (si tu veux résoudre classKey)

// function cleanStr(x) {
//   return (x ?? "").toString().trim();
// }
// function normalizeAcademicYear(y) {
//   const s = cleanStr(y);
//   if (!s) return "";
//   return s.replace(/[–—]/g, "-").replace(/\s*\/\s*/g, "-").replace(/\s*-\s*/g, "-");
// }
// function normalizeSemester(s) {
//   const v = cleanStr(s).toUpperCase();
//   return v === "S1" || v === "S2" ? v : "S1";
// }
// function normalizeExamType(s) {
//   const v = cleanStr(s).toUpperCase();
//   return ["CC", "SN", "EXAMEN"].includes(v) ? v : "SN";
// }
// function normalizeSessionName(s) {
//   return cleanStr(s).toUpperCase().replace(/\s+/g, " ").trim();
// }

// /** ---------- anonymat helpers ---------- */
// function padNum(n, width = 3) {
//   const s = String(n);
//   return s.length >= width ? s : "0".repeat(width - s.length) + s;
// }
// function buildAnonCode(prefix, n, width = 3) {
//   return `${prefix}${padNum(n, width)}`;
// }
// function shuffleInPlace(arr) {
//   for (let i = arr.length - 1; i > 0; i--) {
//     const j = Math.floor(Math.random() * (i + 1));
//     [arr[i], arr[j]] = [arr[j], arr[i]];
//   }
//   return arr;
// }

// /**
//  * classKeyFromClientClassId
//  * - si déjà "filiere::spec::year::cycle" -> ok
//  * - si composite "academicYear|filiere|specialiteCode|optionCode|cycle|studyYear" -> reconstruit
//  */
// function classKeyFromClientClassId(classId) {
//   const raw = cleanStr(classId);
//   if (!raw) return "";
//   if (raw.includes("::")) return raw;

//   const parts = raw.split("|");
//   if (parts.length >= 6) {
//     const [, filiere, specialiteCode, optionCode, cycle, studyYear] = parts;
//     const spec = cleanStr(optionCode) || cleanStr(specialiteCode);
//     return `${cleanStr(filiere)}::${spec}::${cleanStr(studyYear)}::${cleanStr(cycle)}`;
//   }
//   return "";
// }

// function parseClassKey(classKey) {
//   const ck = cleanStr(classKey);
//   if (!ck) return null;
//   const parts = ck.split("::").map((x) => cleanStr(x));
//   if (parts.length < 4) return null;
//   const [filiere, spec, studyYear, cycle] = parts;
//   if (!filiere || !spec || !studyYear || !cycle) return null;
//   return { filiere, spec, studyYear: Number(studyYear), cycle };
// }

// /**
//  * ✅ resolveClassKey:
//  * 1) parse direct (classId contient :: ou |)
//  * 2) lookup classes/{classId} -> classKey (ou reconstruit)
//  */
// async function resolveClassKey({ classId }) {
//   const direct = classKeyFromClientClassId(classId);
//   if (direct) return direct;

//   try {
//     const ref = db.collection(CLASSES_COL).doc(cleanStr(classId));
//     const snap = await ref.get();
//     if (snap.exists) {
//       const c = snap.data() || {};
//       if (cleanStr(c.classKey)) return cleanStr(c.classKey);

//       // fallback reconstruction si fields présents
//       const filiere = cleanStr(c.filiere);
//       const specialiteCode = cleanStr(c.specialiteCode);
//       const optionCode = cleanStr(c.optionCode);
//       const cycle = cleanStr(c.cycle);
//       const studyYear = c.studyYear !== undefined ? Number(c.studyYear) : NaN;
//       const spec = optionCode || specialiteCode;

//       if (filiere && spec && cycle && Number.isFinite(studyYear)) {
//         return `${filiere}::${spec}::${studyYear}::${cycle}`;
//       }
//     }
//   } catch (_) {}

//   return "";
// }

// /**
//  * buildExamId (stable)
//  * format: year__type__sem__classKey__sessionNameNorm
//  */
// function buildExamId(academicYear, examType, semester, classKey, sessionName) {
//   const y = normalizeAcademicYear(academicYear);
//   const t = normalizeExamType(examType);
//   const s = normalizeSemester(semester);
//   const ck = cleanStr(classKey);
//   const sn = normalizeSessionName(sessionName);
//   return `${y}__${t}__${s}__${ck}__${sn}`;
// }

// function parseExamId(examId) {
//   const raw = cleanStr(examId);
//   const parts = raw.split("__");
//   if (parts.length < 5) return null;
//   const [academicYear, examType, semester, classKey, ...rest] = parts;
//   const sessionName = rest.join("__");
//   return { academicYear, examType, semester, classKey, sessionName };
// }

// /**
//  * ✅ buildAnonKey (DOIT MATCHER routes/evaluations.js)
//  * format: academicYear__classKey__semester__examType__sessionName
//  */
// function buildAnonKey({ academicYear, classKey, semester, examType, sessionName }) {
//   return `${normalizeAcademicYear(academicYear)}__${cleanStr(classKey)}__${normalizeSemester(semester)}__${normalizeExamType(
//     examType
//   )}__${normalizeSessionName(sessionName)}`;
// }

// /** ---------- loaders ---------- */
// async function loadExamHeader(examId) {
//   const ref = db.collection(EXAMS_COL).doc(cleanStr(examId));
//   const snap = await ref.get();
//   if (!snap.exists) return null;
//   return { id: snap.id, ...(snap.data() || {}) };
// }
// async function loadSessionOrNull(sessionId) {
//   const ref = db.collection(SESS_COL).doc(cleanStr(sessionId));
//   const snap = await ref.get();
//   if (!snap.exists) return null;
//   return { id: snap.id, ...(snap.data() || {}) };
// }

// /**
//  * ✅ locked = true si:
//  * - evaluation_sessions/{examId}.anonymatsLocked
//  * - ou evaluation_exams/{examId}.anonymatsLocked|lockedAnonymats
//  */
// async function getLockedState(examId) {
//   const sess = await loadSessionOrNull(examId);
//   if (sess?.anonymatsLocked) return true;

//   const header = await loadExamHeader(examId);
//   if (header) return !!(header.anonymatsLocked || header.lockedAnonymats);

//   return false;
// }

// /* ============================================================
//  * ✅ hasAnonymous (SOURCE DE VÉRITÉ = evaluation_anonymats)
//  * ============================================================ */
// async function hasAnonymousEnabledForContext({ academicYear, classKey, semester, examType, sessionName, examId }) {
//   // 1) Source de vérité: evaluation_anonymats/{anonKey}
//   try {
//     const anonKey = buildAnonKey({ academicYear, classKey, semester, examType, sessionName });
//     const snap = await db.collection(EVAL_ANON_COL).doc(anonKey).get();
//     if (snap.exists) {
//       const d = snap.data() || {};
//       const map = d?.map && typeof d.map === "object" ? d.map : {};
//       return Object.values(map).some((v) => v === true);
//     }
//   } catch (_) {}

//   // 2) fallback legacy: evaluations
//   try {
//     if (cleanStr(examId)) {
//       const snap = await db
//         .collection(EVALS_COL)
//         .where("examId", "==", cleanStr(examId))
//         .where("isAnonymous", "==", true)
//         .limit(1)
//         .get();
//       if (!snap.empty) return true;
//     }
//   } catch (_) {}

//   return false;
// }

// /**
//  * ✅ LISTE ETUDIANTS SANS students.classId/classKey
//  * On déduit la classe via classKey = filiere::spec::studyYear::cycle
//  * Puis on requête students:
//  *  - academicYear == y
//  *  - filiere == filiere
//  *  - cycle == cycle
//  *  - studyYear == studyYear (Number)
//  * Et on filtre la spécialité par:
//  *  - refKey == spec  OU optionCode == spec OU specialiteCode == spec
//  */
// async function listStudentsForClassFromClassKey({ academicYear, classKey }) {
//   const y = normalizeAcademicYear(academicYear);
//   const ck = cleanStr(classKey);
//   if (!y || !ck) return [];

//   const parsed = parseClassKey(ck);
//   if (!parsed) return [];

//   const { filiere, spec, studyYear, cycle } = parsed;
//   if (!filiere || !spec || !Number.isFinite(studyYear) || !cycle) return [];

//   // Query "large mais sûre" (évite d’avoir besoin de classId/classKey côté students)
//   // ⚠️ nécessite un index composite academicYear+filiere+cycle+studyYear (Firestore te le proposera)
//   const snap = await db
//     .collection("students")
//     .where("academicYear", "==", y)
//     .where("filiere", "==", filiere)
//     .where("cycle", "==", cycle)
//     .where("studyYear", "==", Number(studyYear))
//     .limit(5000)
//     .get();

//   const out = [];
//   snap.forEach((doc) => {
//     const s = doc.data() || {};

//     const refKey = cleanStr(s.refKey);
//     const optionCode = cleanStr(s.optionCode);
//     const specialiteCode = cleanStr(s.specialiteCode);

//     const okSpec = refKey === spec || optionCode === spec || specialiteCode === spec;
//     if (!okSpec) return;

//     const ln = cleanStr(s.lastName).toUpperCase();
//     const fn = cleanStr(s.firstName);
//     const fullName = (`${ln} ${fn}`).trim() || cleanStr(s.fullName);

//     out.push({
//       id: doc.id,
//       matricule: cleanStr(s.matricule),
//       fullName,
//       lastName: cleanStr(s.lastName),
//       firstName: cleanStr(s.firstName),
//     });
//   });

//   return out;
// }

// async function loadExistingMap(examId) {
//   const snap = await db.collection(ANON_COL).where("sessionId", "==", cleanStr(examId)).limit(8000).get();

//   const byStudentId = new Map(); // studentId -> anonCode
//   const byAnonCode = new Map(); // anonCode -> studentId

//   snap.forEach((d) => {
//     const x = d.data() || {};
//     const studentId = cleanStr(x.studentId);
//     const anonCode = cleanStr(x.anonCode);
//     if (studentId) byStudentId.set(studentId, anonCode);
//     if (anonCode) byAnonCode.set(anonCode, studentId);
//   });

//   return { byStudentId, byAnonCode };
// }

// /* ============================================================
//  * GET /evaluation-session-anonymats/context
//  * ============================================================ */
// router.get("/context", async (req, res) => {
//   try {
//     const academicYear = req.query.academicYear;
//     const classId = req.query.classId;
//     const semester = req.query.semester;
//     const examType = req.query.examType;
//     const sessionName = req.query.sessionName;

//     if (!academicYear || !classId || !semester || !examType || !sessionName) {
//       return res.status(400).json({ error: "Paramètres manquants." });
//     }

//     const y = normalizeAcademicYear(academicYear);
//     const sem = normalizeSemester(semester);
//     const type = normalizeExamType(examType);
//     const sn = normalizeSessionName(sessionName);

//     // session optionnelle
//     let sess = null;
//     try {
//       const snap = await db
//         .collection(SESS_COL)
//         .where("academicYear", "==", y)
//         .where("classId", "==", cleanStr(classId))
//         .where("semester", "==", sem)
//         .where("examType", "==", type)
//         .where("name", "==", cleanStr(sessionName))
//         .limit(1)
//         .get();

//       if (!snap.empty) {
//         const d = snap.docs[0];
//         sess = { id: d.id, ...(d.data() || {}) };
//       }
//     } catch (_) {}

//     const classKey = await resolveClassKey({ classId });
//     const computedExamId = buildExamId(y, type, sem, classKey, sn);
//     const examId = sess?.id || computedExamId;

//     const locked = sess?.id ? !!sess.anonymatsLocked : await getLockedState(examId);

//     // existence = header exam OU doc evaluation_anonymats OU legacy evaluations
//     const header = await loadExamHeader(examId);

//     let existsAnonDoc = false;
//     if (classKey) {
//       const anonKey = buildAnonKey({ academicYear: y, classKey, semester: sem, examType: type, sessionName: sn });
//       const anonSnap = await db.collection(EVAL_ANON_COL).doc(anonKey).get();
//       existsAnonDoc = anonSnap.exists;
//     }

//     let existsLegacy = false;
//     try {
//       const snap = await db.collection(EVALS_COL).where("examId", "==", examId).limit(1).get();
//       existsLegacy = !snap.empty;
//     } catch (_) {}

//     const exists = !!header || existsAnonDoc || existsLegacy;

//     if (!exists) {
//       return res.json({ exists: false, examId: null, locked: false, hasAnonymous: false });
//     }

//     const parsed = parseExamId(examId);
//     const academicYear2 = parsed?.academicYear || header?.academicYear || y;
//     const classKey2 = parsed?.classKey || header?.classKey || classKey;
//     const semester2 = parsed?.semester || header?.semester || sem;
//     const examType2 = parsed?.examType || header?.examType || type;
//     const sessionName2 = parsed?.sessionName || header?.sessionName || header?.name || sn;

//     const hasAnonymous = await hasAnonymousEnabledForContext({
//       academicYear: academicYear2,
//       classKey: classKey2,
//       semester: semester2,
//       examType: examType2,
//       sessionName: sessionName2,
//       examId,
//     });

//     return res.json({ exists: true, examId, locked: !!locked, hasAnonymous: !!hasAnonymous });
//   } catch (e) {
//     console.error("GET /evaluation-session-anonymats/context error", e);
//     return res.status(500).json({ error: e.message || "Erreur serveur." });
//   }
// });

// /* ============================================================
//  * GET /evaluation-session-anonymats?examId=...&includeStudents=0|1
//  * ============================================================ */
// router.get("/", async (req, res) => {
//   try {
//     const examId = cleanStr(req.query.examId);
//     const includeStudents =
//       req.query.includeStudents === "1" || req.query.includeStudents === "true" || req.query.includeStudents === "yes";

//     if (!examId) return res.status(400).json({ error: "examId requis." });

//     const locked = await getLockedState(examId);

//     const snap = await db.collection(ANON_COL).where("sessionId", "==", examId).limit(8000).get();

//     const rows = [];
//     const studentIds = [];

//     snap.forEach((d) => {
//       const x = d.data() || {};
//       const anonCode = cleanStr(x.anonCode);
//       const studentId = cleanStr(x.studentId);
//       if (!anonCode) return;
//       rows.push({ anonCode, studentId: studentId || null });
//       if (includeStudents && studentId) studentIds.push(studentId);
//     });

//     rows.sort((a, b) => String(a.anonCode).localeCompare(String(b.anonCode)));

//     if (!includeStudents) return res.json({ anonymats: rows, locked });

//     // join students
//     const studentsMap = new Map();
//     for (let i = 0; i < studentIds.length; i += 400) {
//       const chunk = studentIds.slice(i, i + 400);
//       const refs = chunk.map((id) => db.collection("students").doc(id));
//       const snaps = await db.getAll(...refs);

//       for (const sSnap of snaps) {
//         if (!sSnap.exists) continue;
//         const s = sSnap.data() || {};
//         const ln = cleanStr(s.lastName).toUpperCase();
//         const fn = cleanStr(s.firstName);
//         const fullName = (`${ln} ${fn}`).trim() || cleanStr(s.fullName);

//         studentsMap.set(sSnap.id, { fullName, matricule: cleanStr(s.matricule) });
//       }
//     }

//     const out = rows.map((r) => ({
//       anonCode: r.anonCode,
//       studentId: r.studentId,
//       fullName: studentsMap.get(r.studentId)?.fullName || null,
//       matricule: studentsMap.get(r.studentId)?.matricule || null,
//     }));

//     return res.json({ anonymats: out, locked });
//   } catch (e) {
//     console.error("GET /evaluation-session-anonymats error", e);
//     return res.status(500).json({ error: e.message || "Erreur serveur." });
//   }
// });

// /* ============================================================
//  * POST /evaluation-session-anonymats/generate
//  * ============================================================ */
// router.post("/generate", async (req, res) => {
//   try {
//     const b = req.body || {};
//     const examId = cleanStr(b.examId);
//     const prefix = cleanStr(b.prefix) || "AT";
//     const force = !!b.force;
//     const startAt = b.startAt !== undefined && b.startAt !== "" ? Number(b.startAt) : 101;
//     const width = b.width !== undefined && b.width !== "" ? Number(b.width) : 3;
//     const mode = cleanStr(b.mode || "RANDOM").toUpperCase(); // RANDOM|ASC|DESC
//     const by = cleanStr(b.by || "NAME").toUpperCase(); // NAME|MATRICULE

//     if (!examId) return res.status(400).json({ error: "examId requis." });
//     if (!Number.isFinite(startAt) || startAt < 0) return res.status(400).json({ error: "startAt invalide." });
//     if (!Number.isFinite(width) || width < 1 || width > 6) return res.status(400).json({ error: "width invalide." });

//     const locked = await getLockedState(examId);
//     if (locked) return res.status(423).json({ error: "Anonymats verrouillés. Impossible de générer.", locked: true });

//     // Contexte (header > parse)
//     const header = await loadExamHeader(examId);
//     const parsed = parseExamId(examId);

//     const academicYear = normalizeAcademicYear(header?.academicYear || parsed?.academicYear || "");
//     const semester = normalizeSemester(header?.semester || parsed?.semester || "");
//     const examType = normalizeExamType(header?.examType || parsed?.examType || "");
//     const sessionName = normalizeSessionName(header?.sessionName || header?.name || parsed?.sessionName || "");
//     const classKey = cleanStr(header?.classKey || parsed?.classKey || "");

//     if (!academicYear || !semester || !examType || !sessionName || !classKey) {
//       return res.status(400).json({
//         error:
//           "Contexte incomplet: impossible d’inférer academicYear/semester/examType/sessionName/classKey depuis examId. Assure-toi que examId suit le format buildExamId (year__type__sem__classKey__sessionName).",
//         details: { academicYear, semester, examType, sessionName, classKey },
//       });
//     }

//     // Vérifier anonymat actif (SOURCE = evaluation_anonymats)
//     const hasAnon = await hasAnonymousEnabledForContext({
//       academicYear,
//       classKey,
//       semester,
//       examType,
//       sessionName,
//       examId,
//     });

//     if (!hasAnon) {
//       return res.status(400).json({
//         error:
//           "Exam trouvé, mais aucune ECUE n'est en mode ANONYME (selon `evaluation_anonymats`). Va dans Évaluations et active l’anonymat puis Enregistrer.",
//       });
//     }

//     // ✅ Liste étudiants basée sur ton vrai modèle students.js
//     const students = await listStudentsForClassFromClassKey({ academicYear, classKey });

//     if (!students.length) {
//       return res.status(400).json({
//         error:
//           "Aucun étudiant trouvé pour cette classe. Vérifie que les étudiants ont bien academicYear + filiere + cycle + studyYear + (refKey/optionCode/specialiteCode).",
//         details: { academicYear, classKey },
//       });
//     }

//     const { byStudentId, byAnonCode } = await loadExistingMap(examId);

//     // ordre
//     let ordered = [...students];
//     if (mode === "RANDOM") {
//       ordered = shuffleInPlace(ordered);
//     } else {
//       const keyFn =
//         by === "MATRICULE"
//           ? (s) => cleanStr(s.matricule).toUpperCase()
//           : (s) => cleanStr(s.fullName).toUpperCase();
//       ordered.sort((a, b) => keyFn(a).localeCompare(keyFn(b)));
//       if (mode === "DESC") ordered.reverse();
//     }

//     // assign
//     const assignments = [];
//     let seq = 0;

//     for (const s of ordered) {
//       let code = byStudentId.get(s.id) || "";

//       if (force || !code) {
//         let n = startAt + seq;
//         code = buildAnonCode(prefix, n, width);

//         while (byAnonCode.has(code) && byAnonCode.get(code) !== s.id) {
//           seq++;
//           n = startAt + seq;
//           code = buildAnonCode(prefix, n, width);
//         }
//       }

//       byStudentId.set(s.id, code);
//       byAnonCode.set(code, s.id);
//       assignments.push({ studentId: s.id, anonCode: code });
//       seq++;
//     }

//     // batch writes
//     let saved = 0;
//     for (let i = 0; i < assignments.length; i += 450) {
//       const chunk = assignments.slice(i, i + 450);
//       const batch = db.batch();

//       for (const a of chunk) {
//         const docId = `${examId}__${a.studentId}`;
//         const ref = db.collection(ANON_COL).doc(docId);

//         batch.set(
//           ref,
//           {
//             sessionId: examId,
//             classKey: classKey || null,
//             studentId: a.studentId,
//             anonCode: a.anonCode,
//             updatedAt: new Date(),
//             createdAt: new Date(),
//           },
//           { merge: true }
//         );
//         saved++;
//       }

//       await batch.commit();
//     }

//     // créer/merge un header minimal exam (utile pour lock/meta)
//     try {
//       await db
//         .collection(EXAMS_COL)
//         .doc(examId)
//         .set(
//           {
//             academicYear,
//             classKey,
//             semester,
//             examType,
//             sessionName,
//             updatedAt: new Date(),
//             createdAt: new Date(),
//           },
//           { merge: true }
//         );
//     } catch (_) {}

//     return res.json({
//       ok: true,
//       examId,
//       totalStudents: ordered.length,
//       saved,
//       force,
//       prefix,
//       startAt,
//       width,
//       mode,
//       by,
//     });
//   } catch (e) {
//     console.error("POST /evaluation-session-anonymats/generate error", e);
//     return res.status(500).json({ error: e.message || "Erreur serveur." });
//   }
// });

// /* ============================================================
//  * POST /evaluation-session-anonymats/set
//  * ============================================================ */
// router.post("/set", async (req, res) => {
//   try {
//     const examId = cleanStr(req.body?.examId);
//     const items = Array.isArray(req.body?.items) ? req.body.items : [];

//     if (!examId) return res.status(400).json({ error: "examId requis." });
//     if (!items.length) return res.status(400).json({ error: "items requis." });

//     const locked = await getLockedState(examId);
//     if (locked) return res.status(423).json({ error: "Anonymats verrouillés. Impossible d’enregistrer.", locked: true });

//     const { byAnonCode } = await loadExistingMap(examId);

//     const seenCodes = new Set();
//     const plannedByStudentId = new Map();

//     for (const it of items) {
//       const studentId = cleanStr(it.studentId);
//       const anonCode = cleanStr(it.anonCode);
//       if (!studentId || !anonCode) return res.status(400).json({ error: "studentId et anonCode requis." });
//       if (seenCodes.has(anonCode)) return res.status(400).json({ error: `Code en double: ${anonCode}` });
//       seenCodes.add(anonCode);
//       plannedByStudentId.set(studentId, anonCode);
//     }

//     for (const [studentId, anonCode] of plannedByStudentId.entries()) {
//       const existingHolder = byAnonCode.get(anonCode);
//       if (!existingHolder) continue;
//       if (existingHolder === studentId) continue;

//       const holderPlanned = plannedByStudentId.get(existingHolder);
//       const holderWillMoveAway = holderPlanned && holderPlanned !== anonCode;

//       if (!holderWillMoveAway) return res.status(400).json({ error: `Code déjà utilisé: ${anonCode}` });
//     }

//     let saved = 0;
//     for (let i = 0; i < items.length; i += 450) {
//       const chunk = items.slice(i, i + 450);
//       const batch = db.batch();

//       for (const it of chunk) {
//         const studentId = cleanStr(it.studentId);
//         const anonCode = cleanStr(it.anonCode);

//         const docId = `${examId}__${studentId}`;
//         const ref = db.collection(ANON_COL).doc(docId);

//         batch.set(
//           ref,
//           {
//             sessionId: examId,
//             studentId,
//             anonCode,
//             updatedAt: new Date(),
//             createdAt: new Date(),
//           },
//           { merge: true }
//         );
//         saved++;
//       }

//       await batch.commit();
//     }

//     return res.json({ ok: true, saved });
//   } catch (e) {
//     console.error("POST /evaluation-session-anonymats/set error", e);
//     return res.status(500).json({ error: e.message || "Erreur serveur." });
//   }
// });

// /* ============================================================
//  * POST /evaluation-session-anonymats/lock
//  * ============================================================ */
// router.post("/lock", async (req, res) => {
//   try {
//     const examId = cleanStr(req.body?.examId);
//     const lock = req.body?.lock !== undefined ? !!req.body.lock : true;

//     if (!examId) return res.status(400).json({ error: "examId requis." });

//     const sessRef = db.collection(SESS_COL).doc(examId);
//     const sessSnap = await sessRef.get();

//     if (sessSnap.exists) {
//       await sessRef.set({ anonymatsLocked: lock, anonymatsLockedAt: lock ? new Date() : null }, { merge: true });
//       return res.json({ ok: true, examId, locked: lock });
//     }

//     await db
//       .collection(EXAMS_COL)
//       .doc(examId)
//       .set(
//         {
//           anonymatsLocked: lock,
//           anonymatsLockedAt: lock ? new Date() : null,
//           updatedAt: new Date(),
//           createdAt: new Date(),
//         },
//         { merge: true }
//       );

//     return res.json({ ok: true, examId, locked: lock });
//   } catch (e) {
//     console.error("POST /evaluation-session-anonymats/lock error", e);
//     return res.status(500).json({ error: e.message || "Erreur serveur." });
//   }
// });

// module.exports = router;



// routes/evaluationSessionAnonymats.js
const express = require("express");
const router = express.Router();
const { db } = require("../src/firebase");
const {
  cleanStr,
  normalizeAcademicYear,
  normalizeSemester,
  normalizeExamType,
  normalizeSessionName,
  classKeyFromClassId,
} = require("../utils/helpers");

const ANON_COL = "evaluation_session_anonymats";
const EXAMS_COL = "evaluation_exams";
const EVAL_ANON_COL = "evaluation_anonymats";

function padNum(n, width = 3) {
  const s = String(n);
  return s.length >= width ? s : "0".repeat(width - s.length) + s;
}
function buildAnonCode(prefix, n, width) {
  return `${prefix}${padNum(n, width)}`;
}
function shuffleInPlace(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function buildExamId(academicYear, examType, semester, classKey, sessionName) {
  const y = normalizeAcademicYear(academicYear);
  const t = normalizeExamType(examType);
  const s = normalizeSemester(semester);
  const ck = cleanStr(classKey);
  const sn = normalizeSessionName(sessionName);
  return `${y}__${t}__${s}__${ck}__${sn}`;
}

function parseExamId(examId) {
  const raw = cleanStr(examId);
  const parts = raw.split("__");
  if (parts.length < 5) return null;
  const [academicYear, examType, semester, classKey, ...rest] = parts;
  const sessionName = rest.join("__");
  return { academicYear, examType, semester, classKey, sessionName };
}

function buildAnonKey(academicYear, classKey, semester, examType, sessionName) {
  return `${normalizeAcademicYear(academicYear)}__${cleanStr(classKey)}__${normalizeSemester(semester)}__${normalizeExamType(examType)}__${normalizeSessionName(sessionName)}`;
}

async function hasAnonymousEnabledForContext({ academicYear, classKey, semester, examType, sessionName, examId }) {
  const anonKey = buildAnonKey(academicYear, classKey, semester, examType, sessionName);
  const snap = await db.collection(EVAL_ANON_COL).doc(anonKey).get();
  if (snap.exists) {
    const d = snap.data() || {};
    const map = d?.map && typeof d.map === "object" ? d.map : {};
    return Object.values(map).some(v => v === true);
  }
  // fallback legacy evaluations
  if (cleanStr(examId)) {
    const legacySnap = await db.collection("evaluations").where("examId", "==", examId).limit(1).get();
    if (!legacySnap.empty) return true;
  }
  return false;
}

async function getLockedState(examId) {
  const header = await db.collection(EXAMS_COL).doc(examId).get();
  if (header.exists) return !!header.data()?.anonymatsLocked;
  const legacy = await db.collection("evaluations").where("examId", "==", examId).limit(1).get();
  if (!legacy.empty) return !!legacy.docs[0].data()?.locked;
  return false;
}

async function listStudentsForClass(classId, academicYear) {
  // Déduire les critères depuis le classId
  const classKey = classKeyFromClassId(classId);
  if (!classKey) return [];

  const [filiere, spec, studyYear, cycle] = classKey.split("::");
  if (!filiere || !spec || !studyYear || !cycle) return [];

  const snap = await db
    .collection("students")
    .where("academicYear", "==", normalizeAcademicYear(academicYear))
    .where("filiere", "==", filiere)
    .where("cycle", "==", cycle)
    .where("studyYear", "==", Number(studyYear))
    .limit(5000)
    .get();

  const out = [];
  snap.forEach(doc => {
    const s = doc.data();
    const refKey = cleanStr(s.refKey);
    const optionCode = cleanStr(s.optionCode);
    const specialiteCode = cleanStr(s.specialiteCode);
    if (!(refKey === spec || optionCode === spec || specialiteCode === spec)) return;

    out.push({
      id: doc.id,
      matricule: cleanStr(s.matricule),
      fullName: `${cleanStr(s.lastName).toUpperCase()} ${cleanStr(s.firstName)}`.trim() || cleanStr(s.fullName),
    });
  });
  return out;
}

async function loadExistingMap(examId) {
  const snap = await db.collection(ANON_COL).where("sessionId", "==", examId).limit(8000).get();
  const byStudentId = new Map();
  const byAnonCode = new Map();
  snap.forEach(d => {
    const x = d.data();
    const studentId = cleanStr(x.studentId);
    const anonCode = cleanStr(x.anonCode);
    if (studentId) byStudentId.set(studentId, anonCode);
    if (anonCode) byAnonCode.set(anonCode, studentId);
  });
  return { byStudentId, byAnonCode };
}

// ================== ROUTES ==================
router.get("/context", async (req, res) => {
  try {
    const academicYear = req.query.academicYear;
    const classId = req.query.classId;
    const semester = req.query.semester;
    const examType = req.query.examType;
    const sessionName = req.query.sessionName;

    if (!academicYear || !classId || !semester || !examType || !sessionName) {
      return res.status(400).json({ error: "Paramètres manquants." });
    }

    const y = normalizeAcademicYear(academicYear);
    const sem = normalizeSemester(semester);
    const type = normalizeExamType(examType);
    const sn = normalizeSessionName(sessionName);

    const classKey = classKeyFromClassId(classId);
    if (!classKey) return res.status(400).json({ error: "classId invalide." });

    const examId = buildExamId(y, type, sem, classKey, sn);
    const locked = await getLockedState(examId);

    // existence : header exam ou evaluation_anonymats
    const header = await db.collection(EXAMS_COL).doc(examId).get();
    const anonKey = buildAnonKey(y, classKey, sem, type, sn);
    const anonDoc = await db.collection(EVAL_ANON_COL).doc(anonKey).get();
    const exists = header.exists || anonDoc.exists;

    if (!exists) {
      return res.json({ exists: false, examId: null, locked: false, hasAnonymous: false });
    }

    const hasAnonymous = await hasAnonymousEnabledForContext({
      academicYear: y,
      classKey,
      semester: sem,
      examType: type,
      sessionName: sn,
      examId,
    });

    return res.json({ exists: true, examId, locked, hasAnonymous });
  } catch (e) {
    console.error("GET /evaluation-session-anonymats/context error", e);
    return res.status(500).json({ error: e.message });
  }
});

router.get("/", async (req, res) => {
  try {
    const examId = cleanStr(req.query.examId);
    const includeStudents = req.query.includeStudents === "1";

    if (!examId) return res.status(400).json({ error: "examId requis." });

    const locked = await getLockedState(examId);

    const snap = await db.collection(ANON_COL).where("sessionId", "==", examId).limit(8000).get();

    const rows = [];
    const studentIds = [];
    snap.forEach(d => {
      const x = d.data();
      const anonCode = cleanStr(x.anonCode);
      const studentId = cleanStr(x.studentId);
      if (!anonCode) return;
      rows.push({ anonCode, studentId: studentId || null });
      if (includeStudents && studentId) studentIds.push(studentId);
    });

    rows.sort((a, b) => String(a.anonCode).localeCompare(String(b.anonCode)));

    if (!includeStudents) return res.json({ anonymats: rows, locked });

    const studentsMap = new Map();
    for (let i = 0; i < studentIds.length; i += 400) {
      const chunk = studentIds.slice(i, i + 400);
      const refs = chunk.map(id => db.collection("students").doc(id));
      const snaps = await db.getAll(...refs);
      for (const sSnap of snaps) {
        if (!sSnap.exists) continue;
        const s = sSnap.data();
        studentsMap.set(sSnap.id, {
          fullName: `${cleanStr(s.lastName).toUpperCase()} ${cleanStr(s.firstName)}`.trim() || cleanStr(s.fullName),
          matricule: cleanStr(s.matricule),
        });
      }
    }

    const out = rows.map(r => ({
      anonCode: r.anonCode,
      studentId: r.studentId,
      fullName: studentsMap.get(r.studentId)?.fullName || null,
      matricule: studentsMap.get(r.studentId)?.matricule || null,
    }));

    return res.json({ anonymats: out, locked });
  } catch (e) {
    console.error("GET /evaluation-session-anonymats error", e);
    return res.status(500).json({ error: e.message });
  }
});

router.post("/generate", async (req, res) => {
  try {
    const b = req.body || {};
    const examId = cleanStr(b.examId);
    const prefix = cleanStr(b.prefix) || "AT";
    const force = !!b.force;
    const startAt = Number(b.startAt) || 101;
    const width = Number(b.width) || 3;
    const mode = cleanStr(b.mode || "RANDOM").toUpperCase();
    const by = cleanStr(b.by || "NAME").toUpperCase();

    if (!examId) return res.status(400).json({ error: "examId requis." });
    if (!Number.isFinite(startAt) || startAt < 0) return res.status(400).json({ error: "startAt invalide." });
    if (!Number.isFinite(width) || width < 1 || width > 6) return res.status(400).json({ error: "width invalide." });

    const locked = await getLockedState(examId);
    if (locked) return res.status(423).json({ error: "Anonymats verrouillés.", locked: true });

    // Récupérer le contexte depuis examId
    const parsed = parseExamId(examId);
    if (!parsed) return res.status(400).json({ error: "examId invalide." });

    const { academicYear, examType, semester, classKey, sessionName } = parsed;
    if (!academicYear || !examType || !semester || !classKey || !sessionName) {
      return res.status(400).json({ error: "Contexte incomplet." });
    }

    // Vérifier que l’anonymat est activé pour cette session
    const hasAnon = await hasAnonymousEnabledForContext({
      academicYear,
      classKey,
      semester,
      examType,
      sessionName,
      examId,
    });
    if (!hasAnon) {
      return res.status(400).json({ error: "Aucune ECUE en mode ANONYME." });
    }

    // Récupérer les étudiants de la classe
    const students = await listStudentsForClass(classKey, academicYear);
    if (!students.length) {
      return res.status(400).json({ error: "Aucun étudiant trouvé." });
    }

    const { byStudentId, byAnonCode } = await loadExistingMap(examId);

    // Ordonner
    let ordered = [...students];
    if (mode === "RANDOM") {
      ordered = shuffleInPlace(ordered);
    } else {
      const keyFn = by === "MATRICULE" ? s => s.matricule.toUpperCase() : s => s.fullName.toUpperCase();
      ordered.sort((a, b) => keyFn(a).localeCompare(keyFn(b)));
      if (mode === "DESC") ordered.reverse();
    }

    const assignments = [];
    let seq = 0;
    for (const s of ordered) {
      let code = byStudentId.get(s.id) || "";
      if (force || !code) {
        let n = startAt + seq;
        code = buildAnonCode(prefix, n, width);
        while (byAnonCode.has(code) && byAnonCode.get(code) !== s.id) {
          seq++;
          n = startAt + seq;
          code = buildAnonCode(prefix, n, width);
        }
      }
      assignments.push({ studentId: s.id, anonCode: code });
      seq++;
    }

    // Écriture en batch
    let saved = 0;
    for (let i = 0; i < assignments.length; i += 450) {
      const chunk = assignments.slice(i, i + 450);
      const batch = db.batch();
      for (const a of chunk) {
        const docId = `${examId}__${a.studentId}`;
        const ref = db.collection(ANON_COL).doc(docId);
        batch.set(ref, {
          sessionId: examId,
          studentId: a.studentId,
          anonCode: a.anonCode,
          updatedAt: new Date(),
          createdAt: new Date(),
        }, { merge: true });
        saved++;
      }
      await batch.commit();
    }

    // Créer/mettre à jour le header examen
    await db.collection(EXAMS_COL).doc(examId).set({
      academicYear,
      examType,
      semester,
      classKey,
      sessionName,
      updatedAt: new Date(),
      createdAt: new Date(),
    }, { merge: true });

    return res.json({ ok: true, examId, totalStudents: ordered.length, saved });
  } catch (e) {
    console.error("POST /evaluation-session-anonymats/generate error", e);
    return res.status(500).json({ error: e.message });
  }
});

router.post("/set", async (req, res) => {
  try {
    const examId = cleanStr(req.body?.examId);
    const items = Array.isArray(req.body?.items) ? req.body.items : [];

    if (!examId) return res.status(400).json({ error: "examId requis." });
    if (!items.length) return res.status(400).json({ error: "items requis." });

    const locked = await getLockedState(examId);
    if (locked) return res.status(423).json({ error: "Anonymats verrouillés.", locked: true });

    const { byAnonCode } = await loadExistingMap(examId);
    const seenCodes = new Set();
    const plannedByStudentId = new Map();

    for (const it of items) {
      const studentId = cleanStr(it.studentId);
      const anonCode = cleanStr(it.anonCode);
      if (!studentId || !anonCode) return res.status(400).json({ error: "studentId et anonCode requis." });
      if (seenCodes.has(anonCode)) return res.status(400).json({ error: `Code en double: ${anonCode}` });
      seenCodes.add(anonCode);
      plannedByStudentId.set(studentId, anonCode);
    }

    for (const [studentId, anonCode] of plannedByStudentId) {
      const existingHolder = byAnonCode.get(anonCode);
      if (!existingHolder) continue;
      if (existingHolder === studentId) continue;
      const holderPlanned = plannedByStudentId.get(existingHolder);
      if (!holderPlanned || holderPlanned === anonCode) {
        return res.status(400).json({ error: `Code déjà utilisé: ${anonCode}` });
      }
    }

    let saved = 0;
    for (let i = 0; i < items.length; i += 450) {
      const chunk = items.slice(i, i + 450);
      const batch = db.batch();
      for (const it of chunk) {
        const studentId = cleanStr(it.studentId);
        const anonCode = cleanStr(it.anonCode);
        const docId = `${examId}__${studentId}`;
        const ref = db.collection(ANON_COL).doc(docId);
        batch.set(ref, {
          sessionId: examId,
          studentId,
          anonCode,
          updatedAt: new Date(),
          createdAt: new Date(),
        }, { merge: true });
        saved++;
      }
      await batch.commit();
    }

    return res.json({ ok: true, saved });
  } catch (e) {
    console.error("POST /evaluation-session-anonymats/set error", e);
    return res.status(500).json({ error: e.message });
  }
});

router.post("/lock", async (req, res) => {
  try {
    const examId = cleanStr(req.body?.examId);
    const lock = req.body?.lock !== undefined ? !!req.body.lock : true;
    if (!examId) return res.status(400).json({ error: "examId requis." });

    await db.collection(EXAMS_COL).doc(examId).set({
      anonymatsLocked: lock,
      anonymatsLockedAt: lock ? new Date() : null,
      updatedAt: new Date(),
    }, { merge: true });

    return res.json({ ok: true, examId, locked: lock });
  } catch (e) {
    console.error("POST /evaluation-session-anonymats/lock error", e);
    return res.status(500).json({ error: e.message });
  }
});

module.exports = router;