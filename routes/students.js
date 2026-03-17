// // routes/students.js
// const express = require("express");
// const router = express.Router();

// const { db, FieldValue } = require("../src/firebase");
// const { resolveCatalog } = require("../src/catalog");
// const { generateMatricule, releaseMatricule } = require("../src/matricule");
// const {
//   validateRequiredStudentPayload,
//   buildKeywords,
// } = require("../src/validators");

// /**
//  * GET /students?q=...
//  * - renvoie les étudiants les plus récents d’abord (createdAt desc)
//  * - si q est fourni, filtre côté serveur sur le champ "keywords"
//  */
// router.get("/", async (req, res) => {
//   try {
//     const q = (req.query.q || "").toString().trim().toLowerCase();

//     const ref = db
//       .collection("students")
//       .orderBy("createdAt", "desc")
//       .limit(200);

//     const snap = await ref.get();
//     const out = [];

//     snap.forEach((doc) => {
//       const d = doc.data();
//       if (!q) {
//         out.push({ id: doc.id, ...d });
//       } else {
//         const ks = (d.keywords || []).join(" ").toLowerCase();
//         if (ks.includes(q)) out.push({ id: doc.id, ...d });
//       }
//     });

    
//   } catch (err) {
//     console.error(err);
//     res.status(500).json({ error: "Erreur serveur" });
//   }
// });

// /**
//  * POST /students
//  */
// router.post("/", async (req, res) => {
//   try {
//     const p = req.body || {};

//     // 1) Validation de base (champs obligatoires)
//     validateRequiredStudentPayload(p);

//     // 2) Résolution du catalogue (type de filière, codes, libellés)
//     const cat = resolveCatalog({
//       filiere: p.filiere,
//       specialite: p.specialite,
//       specialiteCode: p.specialiteCode,
//       option: p.option,
//       optionCode: p.optionCode,
//     });

//     const refKey = cat.optionCode || cat.specialiteCode || null;
//     const registrationFeePaid = !!p.registrationFeePaid;

//     // 3) Transaction pour unicité + (éventuelle) génération du matricule + création
//     await db.runTransaction(async (tx) => {
//       // 3.a) Vérifier unicité
//       const dupQuery = db
//         .collection("students")
//         .where("lastName", "==", (p.lastName || "").trim().toUpperCase())
//         .where("firstName", "==", (p.firstName || "").trim())
//         .where("birthDate", "==", p.birthDate)
//         .where("academicYear", "==", p.academicYear)
//         .where("refKey", "==", refKey)
//         .limit(1);

//       const dupSnap = await tx.get(dupQuery);
//       if (!dupSnap.empty) {
//         throw new Error(
//           "Un étudiant avec le même nom, prénom, date de naissance, année académique et spécialité/option existe déjà."
//         );
//       }

//       // 3.b) Générer le matricule UNIQUEMENT si payé
//       let matricule = null;
//       if (registrationFeePaid) {
//         matricule = await generateMatricule({
//           academicYear: p.academicYear,
//           filiereType: cat.filiereType,
//           specialiteCode: cat.specialiteCode,
//           optionCode: cat.optionCode,
//           studyYear: p.studyYear,
//           tx,
//         });
//       }

//       const now = FieldValue.serverTimestamp();
//       const studentRef = db.collection("students").doc();

//       // Document principal
//       const studentDoc = {
//         matricule: matricule || null,
//         lastName: (p.lastName || "").trim().toUpperCase(),
//         firstName: (p.firstName || "").trim(),
//         birthDate: p.birthDate,
//         contact: p.contact || null,
//         email: p.email || null,
//         photoUrl: p.photoUrl || null,

//         status: "Actif",
//         classRole: p.classRole || "Aucune",
//         schoolRole: p.schoolRole || "Aucune",

//         academicYear: p.academicYear,
//         filiere: p.filiere,

//         // ✅ IMPORTANT: stocker les libellés aussi
//         specialite: cat.specialiteName,
//         option: cat.optionName || null,

//         cycle: p.cycle,
//         studyYear: Number(p.studyYear),

//         specialiteCode: cat.specialiteCode || null,
//         optionCode: cat.optionCode || null,
//         refKey,

//         registrationFeePaid,

//         // === CHAMPS DE LA FICHE D’INSCRIPTION ===
//         livingLanguage: p.livingLanguage || null,
//         bacSerie: p.bacSerie || null,
//         birthPlace: p.birthPlace || null,
//         quartierHabitation: p.quartierHabitation || null,
//         regionOrigine: p.regionOrigine || null,
//         departementOrigine: p.departementOrigine || null,
//         canal: p.canal || null,
//         hasJob: !!p.hasJob,
//         jobDetail: p.jobDetail || null,
//         hasDisease: !!p.hasDisease,
//         diseaseDetail: p.diseaseDetail || null,
//         emergencyName: p.emergencyName || null,
//         emergencyAddress: p.emergencyAddress || null,
//         emergencyPhone: p.emergencyPhone || null,
//         emergencyProfession: p.emergencyProfession || null,
//         emergencyRelation: p.emergencyRelation || null,
//         lastSchool: p.lastSchool || null,
//         lastDiplomaYear: p.lastDiplomaYear || null,
//         diplomaPresented: p.diplomaPresented || null,

//         createdAt: now,
//         updatedAt: now,

//         keywords: buildKeywords({
//           lastName: p.lastName,
//           firstName: p.firstName,
//           matricule,
//         }),

//         address: p.address || null,
//         nationality: p.nationality || null,
//         sex: p.sex || null,
//         notes: p.notes || null,
//       };

//       // Sous-document enrollment
//       const enrollmentDoc = {
//         academicYear: p.academicYear,
//         cycle: p.cycle,
//         studyYear: Number(p.studyYear),
//         filiere: p.filiere,
//         specialite: cat.specialiteName,
//         specialiteCode: cat.specialiteCode || null,
//         option: cat.optionName || null,
//         optionCode: cat.optionCode || null,
//         registrationFeePaid,
//         matricule: matricule || null,
//         createdAt: now,
//         updatedAt: now,
//       };

//       tx.set(studentRef, studentDoc);
//       const enrRef = studentRef.collection("enrollments").doc();
//       tx.set(enrRef, enrollmentDoc);

//       res.locals.createdStudent = {
//         id: studentRef.id,
//         matricule: matricule || null,
//       };
//     });

//     const created = res.locals.createdStudent;
//     return res.status(201).json({
//       id: created.id,
//       matricule: created.matricule,
//     });
//   } catch (err) {
//     console.error(err);
//     res.status(400).json({ error: err.message || "Bad Request" });
//   }
// });

// /**
//  * PUT /students/:id
//  */
// router.put("/:id", async (req, res) => {
//   try {
//     const id = req.params.id;
//     const p = req.body || {};

//     if (!id) {
//       return res.status(400).json({ error: "ID obligatoire" });
//     }

//     await db.runTransaction(async (tx) => {
//       const studentRef = db.collection("students").doc(id);

//       const snap = await tx.get(studentRef);
//       if (!snap.exists) throw new Error("Étudiant introuvable.");
//       const existing = snap.data();

//       const academicYear = existing.academicYear;

//       const enrQuery = studentRef
//         .collection("enrollments")
//         .where("academicYear", "==", academicYear)
//         .limit(1);
//       const enrSnap = await tx.get(enrQuery);

//       // Identité figée
//       const lastName = existing.lastName;
//       const firstName = existing.firstName;
//       const birthDate = existing.birthDate;

//       // Champs modifiables
//       const filiere = p.filiere || existing.filiere;
//       const specialite = p.specialite || existing.specialite;
//       const specialiteCode = p.specialiteCode || existing.specialiteCode;
//       const option = p.option || existing.option;
//       const optionCode = p.optionCode || existing.optionCode;

//       const cycle = p.cycle || existing.cycle;
//       const studyYear =
//         typeof p.studyYear !== "undefined"
//           ? Number(p.studyYear)
//           : existing.studyYear;

//       const contact =
//         typeof p.contact !== "undefined" ? p.contact : existing.contact;
//       const email =
//         typeof p.email !== "undefined" ? p.email : existing.email;

//       // ✅ AJOUT : photoUrl aussi
//       const photoUrl =
//         typeof p.photoUrl !== "undefined" ? p.photoUrl : existing.photoUrl;

//       const classRole = p.classRole || existing.classRole || "Aucune";
//       const schoolRole = p.schoolRole || existing.schoolRole || "Aucune";

//       const cat = resolveCatalog({
//         filiere,
//         specialite,
//         specialiteCode,
//         option,
//         optionCode,
//       });
//       const refKey = cat.optionCode || cat.specialiteCode || null;

//       const prevRefKey =
//         existing.optionCode || existing.specialiteCode || null;
//       const refKeyHasChanged =
//         prevRefKey && refKey && prevRefKey !== refKey;

//       const prevPaid = !!existing.registrationFeePaid;
//       let registrationFeePaid = prevPaid ? true : !!p.registrationFeePaid;

//       let matricule = existing.matricule || null;

//       if (!prevPaid && registrationFeePaid && !matricule) {
//         matricule = await generateMatricule({
//           academicYear,
//           filiereType: cat.filiereType,
//           specialiteCode: cat.specialiteCode,
//           optionCode: cat.optionCode,
//           studyYear,
//           tx,
//         });
//       } else if (prevPaid && matricule && refKeyHasChanged) {
//         await releaseMatricule({ matricule, tx });

//         matricule = await generateMatricule({
//           academicYear,
//           filiereType: cat.filiereType,
//           specialiteCode: cat.specialiteCode,
//           optionCode: cat.optionCode,
//           studyYear,
//           tx,
//         });
//       }

//       const now = FieldValue.serverTimestamp();

//       // merge champs fiche inscription
//       const livingLanguage =
//         typeof p.livingLanguage !== "undefined"
//           ? p.livingLanguage
//           : existing.livingLanguage || null;
//       const bacSerie =
//         typeof p.bacSerie !== "undefined"
//           ? p.bacSerie
//           : existing.bacSerie || null;
//       const birthPlace =
//         typeof p.birthPlace !== "undefined"
//           ? p.birthPlace
//           : existing.birthPlace || null;
//       const quartierHabitation =
//         typeof p.quartierHabitation !== "undefined"
//           ? p.quartierHabitation
//           : existing.quartierHabitation || null;
//       const regionOrigine =
//         typeof p.regionOrigine !== "undefined"
//           ? p.regionOrigine
//           : existing.regionOrigine || null;
//       const departementOrigine =
//         typeof p.departementOrigine !== "undefined"
//           ? p.departementOrigine
//           : existing.departementOrigine || null;
//       const canal =
//         typeof p.canal !== "undefined" ? p.canal : existing.canal || null;
//       const hasJob =
//         typeof p.hasJob === "boolean" ? p.hasJob : !!existing.hasJob;
//       const jobDetail =
//         typeof p.jobDetail !== "undefined"
//           ? p.jobDetail
//           : existing.jobDetail || null;
//       const hasDisease =
//         typeof p.hasDisease === "boolean"
//           ? p.hasDisease
//           : !!existing.hasDisease;
//       const diseaseDetail =
//         typeof p.diseaseDetail !== "undefined"
//           ? p.diseaseDetail
//           : existing.diseaseDetail || null;
//       const emergencyName =
//         typeof p.emergencyName !== "undefined"
//           ? p.emergencyName
//           : existing.emergencyName || null;
//       const emergencyAddress =
//         typeof p.emergencyAddress !== "undefined"
//           ? p.emergencyAddress
//           : existing.emergencyAddress || null;
//       const emergencyPhone =
//         typeof p.emergencyPhone !== "undefined"
//           ? p.emergencyPhone
//           : existing.emergencyPhone || null;
//       const emergencyProfession =
//         typeof p.emergencyProfession !== "undefined"
//           ? p.emergencyProfession
//           : existing.emergencyProfession || null;
//       const emergencyRelation =
//         typeof p.emergencyRelation !== "undefined"
//           ? p.emergencyRelation
//           : existing.emergencyRelation || null;
//       const lastSchool =
//         typeof p.lastSchool !== "undefined"
//           ? p.lastSchool
//           : existing.lastSchool || null;
//       const lastDiplomaYear =
//         typeof p.lastDiplomaYear !== "undefined"
//           ? p.lastDiplomaYear
//           : existing.lastDiplomaYear || null;
//       const diplomaPresented =
//         typeof p.diplomaPresented !== "undefined"
//           ? p.diplomaPresented
//           : existing.diplomaPresented || null;

//       const updateDoc = {
//         lastName,
//         firstName,
//         birthDate,
//         academicYear,

//         contact: contact || null,
//         email: email || null,
//         photoUrl: photoUrl || null,

//         filiere,
//         cycle,
//         studyYear: Number(studyYear),

//         // ✅ IMPORTANT: stocker libellés aussi
//         specialite: cat.specialiteName,
//         option: cat.optionName || null,

//         specialiteCode: cat.specialiteCode || null,
//         optionCode: cat.optionCode || null,
//         refKey,

//         classRole,
//         schoolRole,

//         registrationFeePaid,
//         matricule: matricule || null,

//         livingLanguage,
//         bacSerie,
//         birthPlace,
//         quartierHabitation,
//         regionOrigine,
//         departementOrigine,
//         canal,
//         hasJob,
//         jobDetail,
//         hasDisease,
//         diseaseDetail,
//         emergencyName,
//         emergencyAddress,
//         emergencyPhone,
//         emergencyProfession,
//         emergencyRelation,
//         lastSchool,
//         lastDiplomaYear,
//         diplomaPresented,

//         updatedAt: now,

//         keywords: buildKeywords({
//           lastName,
//           firstName,
//           matricule,
//         }),
//       };

//       tx.update(studentRef, updateDoc);

//       if (!enrSnap.empty) {
//         const enrRef = enrSnap.docs[0].ref;
//         tx.update(enrRef, {
//           cycle,
//           studyYear: Number(studyYear),
//           filiere,
//           specialite: cat.specialiteName,
//           specialiteCode: cat.specialiteCode || null,
//           option: cat.optionName || null,
//           optionCode: cat.optionCode || null,
//           registrationFeePaid,
//           matricule: matricule || null,
//           updatedAt: now,
//         });
//       }
//     });

//     return res.json({ ok: true });
//   } catch (err) {
//     console.error(err);
//     res.status(400).json({ error: err.message || "Bad Request" });
//   }
// });

// module.exports = router;




// routes/students.js
const express = require("express");
const router = express.Router();

const { db, FieldValue } = require("../src/firebase");
const { resolveCatalog } = require("../src/catalog");
const { generateMatricule, releaseMatricule } = require("../src/matricule");
const {
  validateRequiredStudentPayload,
  buildKeywords,
} = require("../src/validators");

/**
 * GET /students?q=...
 * - renvoie les étudiants les plus récents d’abord (createdAt desc)
 * - si q est fourni, filtre côté serveur sur le champ "keywords"
 */
router.get("/", async (req, res) => {
  try {
    const q = (req.query.q || "").toString().trim().toLowerCase();

    const ref = db
      .collection("students")
      .orderBy("createdAt", "desc")
      .limit(200);

    const snap = await ref.get();
    const out = [];

    snap.forEach((doc) => {
      const d = doc.data();

      if (!q) {
        out.push({ id: doc.id, ...d });
        return;
      }

      const ks = Array.isArray(d.keywords)
        ? d.keywords.join(" ").toLowerCase()
        : "";

      if (ks.includes(q)) {
        out.push({ id: doc.id, ...d });
      }
    });

    return res.json(out);
  } catch (err) {
    console.error("GET /students error:", err);
    return res.status(500).json({ error: "Erreur serveur" });
  }
});

/**
 * POST /students
 */
router.post("/", async (req, res) => {
  try {
    const p = req.body || {};

    // 1) Validation de base (champs obligatoires)
    validateRequiredStudentPayload(p);

    // 2) Résolution du catalogue (type de filière, codes, libellés)
    const cat = resolveCatalog({
      filiere: p.filiere,
      specialite: p.specialite,
      specialiteCode: p.specialiteCode,
      option: p.option,
      optionCode: p.optionCode,
    });

    const refKey = cat.optionCode || cat.specialiteCode || null;
    const registrationFeePaid = !!p.registrationFeePaid;

    // 3) Transaction pour unicité + (éventuelle) génération du matricule + création
    await db.runTransaction(async (tx) => {
      // 3.a) Vérifier unicité
      const dupQuery = db
        .collection("students")
        .where("lastName", "==", (p.lastName || "").trim().toUpperCase())
        .where("firstName", "==", (p.firstName || "").trim())
        .where("birthDate", "==", p.birthDate)
        .where("academicYear", "==", p.academicYear)
        .where("refKey", "==", refKey)
        .limit(1);

      const dupSnap = await tx.get(dupQuery);
      if (!dupSnap.empty) {
        throw new Error(
          "Un étudiant avec le même nom, prénom, date de naissance, année académique et spécialité/option existe déjà."
        );
      }

      // 3.b) Générer le matricule UNIQUEMENT si payé
      let matricule = null;
      if (registrationFeePaid) {
        matricule = await generateMatricule({
          academicYear: p.academicYear,
          filiereType: cat.filiereType,
          specialiteCode: cat.specialiteCode,
          optionCode: cat.optionCode,
          studyYear: Number(p.studyYear),
          tx,
        });
      }

      const now = FieldValue.serverTimestamp();
      const studentRef = db.collection("students").doc();

      // Document principal
      const studentDoc = {
        matricule: matricule || null,
        lastName: (p.lastName || "").trim().toUpperCase(),
        firstName: (p.firstName || "").trim(),
        birthDate: p.birthDate,
        contact: p.contact || null,
        email: p.email || null,
        photoUrl: p.photoUrl || null,

        status: "Actif",
        classRole: p.classRole || "Aucune",
        schoolRole: p.schoolRole || "Aucune",

        academicYear: p.academicYear,
        filiere: p.filiere,

        // stocker les libellés aussi
        specialite: cat.specialiteName,
        option: cat.optionName || null,

        cycle: p.cycle,
        studyYear: Number(p.studyYear),

        specialiteCode: cat.specialiteCode || null,
        optionCode: cat.optionCode || null,
        refKey,

        registrationFeePaid,

        // Fiche d’inscription
        livingLanguage: p.livingLanguage || null,
        bacSerie: p.bacSerie || null,
        birthPlace: p.birthPlace || null,
        quartierHabitation: p.quartierHabitation || null,
        regionOrigine: p.regionOrigine || null,
        departementOrigine: p.departementOrigine || null,
        canal: p.canal || null,
        hasJob: !!p.hasJob,
        jobDetail: p.jobDetail || null,
        hasDisease: !!p.hasDisease,
        diseaseDetail: p.diseaseDetail || null,
        emergencyName: p.emergencyName || null,
        emergencyAddress: p.emergencyAddress || null,
        emergencyPhone: p.emergencyPhone || null,
        emergencyProfession: p.emergencyProfession || null,
        emergencyRelation: p.emergencyRelation || null,
        lastSchool: p.lastSchool || null,
        lastDiplomaYear: p.lastDiplomaYear || null,
        diplomaPresented: p.diplomaPresented || null,

        createdAt: now,
        updatedAt: now,

        keywords: buildKeywords({
          lastName: p.lastName,
          firstName: p.firstName,
          matricule,
        }),

        address: p.address || null,
        nationality: p.nationality || null,
        sex: p.sex || null,
        notes: p.notes || null,
      };

      // Sous-document enrollment
      const enrollmentDoc = {
        academicYear: p.academicYear,
        cycle: p.cycle,
        studyYear: Number(p.studyYear),
        filiere: p.filiere,
        specialite: cat.specialiteName,
        specialiteCode: cat.specialiteCode || null,
        option: cat.optionName || null,
        optionCode: cat.optionCode || null,
        registrationFeePaid,
        matricule: matricule || null,
        createdAt: now,
        updatedAt: now,
      };

      tx.set(studentRef, studentDoc);

      const enrRef = studentRef.collection("enrollments").doc();
      tx.set(enrRef, enrollmentDoc);

      res.locals.createdStudent = {
        id: studentRef.id,
        matricule: matricule || null,
      };
    });

    const created = res.locals.createdStudent;
    return res.status(201).json({
      id: created.id,
      matricule: created.matricule,
    });
  } catch (err) {
    console.error("POST /students error:", err);
    return res.status(400).json({ error: err.message || "Bad Request" });
  }
});

/**
 * PUT /students/:id
 */
router.put("/:id", async (req, res) => {
  try {
    const id = req.params.id;
    const p = req.body || {};

    if (!id) {
      return res.status(400).json({ error: "ID obligatoire" });
    }

    await db.runTransaction(async (tx) => {
      const studentRef = db.collection("students").doc(id);

      const snap = await tx.get(studentRef);
      if (!snap.exists) {
        throw new Error("Étudiant introuvable.");
      }

      const existing = snap.data();
      const academicYear = existing.academicYear;

      const enrQuery = studentRef
        .collection("enrollments")
        .where("academicYear", "==", academicYear)
        .limit(1);

      const enrSnap = await tx.get(enrQuery);

      // Identité figée
      const lastName = existing.lastName;
      const firstName = existing.firstName;
      const birthDate = existing.birthDate;

      // Champs modifiables
      const filiere = p.filiere || existing.filiere;
      const specialite = p.specialite || existing.specialite;
      const specialiteCode = p.specialiteCode || existing.specialiteCode;
      const option = p.option || existing.option;
      const optionCode = p.optionCode || existing.optionCode;

      const cycle = p.cycle || existing.cycle;
      const studyYear =
        typeof p.studyYear !== "undefined"
          ? Number(p.studyYear)
          : existing.studyYear;

      const contact =
        typeof p.contact !== "undefined" ? p.contact : existing.contact;
      const email =
        typeof p.email !== "undefined" ? p.email : existing.email;
      const photoUrl =
        typeof p.photoUrl !== "undefined" ? p.photoUrl : existing.photoUrl;

      const classRole = p.classRole || existing.classRole || "Aucune";
      const schoolRole = p.schoolRole || existing.schoolRole || "Aucune";

      const cat = resolveCatalog({
        filiere,
        specialite,
        specialiteCode,
        option,
        optionCode,
      });

      const refKey = cat.optionCode || cat.specialiteCode || null;

      const prevRefKey = existing.optionCode || existing.specialiteCode || null;
      const refKeyHasChanged =
        !!prevRefKey && !!refKey && prevRefKey !== refKey;

      const prevPaid = !!existing.registrationFeePaid;
      const registrationFeePaid = prevPaid ? true : !!p.registrationFeePaid;

      let matricule = existing.matricule || null;

      if (!prevPaid && registrationFeePaid && !matricule) {
        matricule = await generateMatricule({
          academicYear,
          filiereType: cat.filiereType,
          specialiteCode: cat.specialiteCode,
          optionCode: cat.optionCode,
          studyYear,
          tx,
        });
      } else if (prevPaid && matricule && refKeyHasChanged) {
        await releaseMatricule({ matricule, tx });

        matricule = await generateMatricule({
          academicYear,
          filiereType: cat.filiereType,
          specialiteCode: cat.specialiteCode,
          optionCode: cat.optionCode,
          studyYear,
          tx,
        });
      }

      const now = FieldValue.serverTimestamp();

      // Merge champs fiche inscription
      const livingLanguage =
        typeof p.livingLanguage !== "undefined"
          ? p.livingLanguage
          : existing.livingLanguage || null;

      const bacSerie =
        typeof p.bacSerie !== "undefined"
          ? p.bacSerie
          : existing.bacSerie || null;

      const birthPlace =
        typeof p.birthPlace !== "undefined"
          ? p.birthPlace
          : existing.birthPlace || null;

      const quartierHabitation =
        typeof p.quartierHabitation !== "undefined"
          ? p.quartierHabitation
          : existing.quartierHabitation || null;

      const regionOrigine =
        typeof p.regionOrigine !== "undefined"
          ? p.regionOrigine
          : existing.regionOrigine || null;

      const departementOrigine =
        typeof p.departementOrigine !== "undefined"
          ? p.departementOrigine
          : existing.departementOrigine || null;

      const canal =
        typeof p.canal !== "undefined" ? p.canal : existing.canal || null;

      const hasJob =
        typeof p.hasJob === "boolean" ? p.hasJob : !!existing.hasJob;

      const jobDetail =
        typeof p.jobDetail !== "undefined"
          ? p.jobDetail
          : existing.jobDetail || null;

      const hasDisease =
        typeof p.hasDisease === "boolean"
          ? p.hasDisease
          : !!existing.hasDisease;

      const diseaseDetail =
        typeof p.diseaseDetail !== "undefined"
          ? p.diseaseDetail
          : existing.diseaseDetail || null;

      const emergencyName =
        typeof p.emergencyName !== "undefined"
          ? p.emergencyName
          : existing.emergencyName || null;

      const emergencyAddress =
        typeof p.emergencyAddress !== "undefined"
          ? p.emergencyAddress
          : existing.emergencyAddress || null;

      const emergencyPhone =
        typeof p.emergencyPhone !== "undefined"
          ? p.emergencyPhone
          : existing.emergencyPhone || null;

      const emergencyProfession =
        typeof p.emergencyProfession !== "undefined"
          ? p.emergencyProfession
          : existing.emergencyProfession || null;

      const emergencyRelation =
        typeof p.emergencyRelation !== "undefined"
          ? p.emergencyRelation
          : existing.emergencyRelation || null;

      const lastSchool =
        typeof p.lastSchool !== "undefined"
          ? p.lastSchool
          : existing.lastSchool || null;

      const lastDiplomaYear =
        typeof p.lastDiplomaYear !== "undefined"
          ? p.lastDiplomaYear
          : existing.lastDiplomaYear || null;

      const diplomaPresented =
        typeof p.diplomaPresented !== "undefined"
          ? p.diplomaPresented
          : existing.diplomaPresented || null;

      const updateDoc = {
        lastName,
        firstName,
        birthDate,
        academicYear,

        contact: contact || null,
        email: email || null,
        photoUrl: photoUrl || null,

        filiere,
        cycle,
        studyYear: Number(studyYear),

        specialite: cat.specialiteName,
        option: cat.optionName || null,

        specialiteCode: cat.specialiteCode || null,
        optionCode: cat.optionCode || null,
        refKey,

        classRole,
        schoolRole,

        registrationFeePaid,
        matricule: matricule || null,

        livingLanguage,
        bacSerie,
        birthPlace,
        quartierHabitation,
        regionOrigine,
        departementOrigine,
        canal,
        hasJob,
        jobDetail,
        hasDisease,
        diseaseDetail,
        emergencyName,
        emergencyAddress,
        emergencyPhone,
        emergencyProfession,
        emergencyRelation,
        lastSchool,
        lastDiplomaYear,
        diplomaPresented,

        updatedAt: now,

        keywords: buildKeywords({
          lastName,
          firstName,
          matricule,
        }),
      };

      tx.update(studentRef, updateDoc);

      if (!enrSnap.empty) {
        const enrRef = enrSnap.docs[0].ref;
        tx.update(enrRef, {
          cycle,
          studyYear: Number(studyYear),
          filiere,
          specialite: cat.specialiteName,
          specialiteCode: cat.specialiteCode || null,
          option: cat.optionName || null,
          optionCode: cat.optionCode || null,
          registrationFeePaid,
          matricule: matricule || null,
          updatedAt: now,
        });
      }
    });

    return res.json({ ok: true });
  } catch (err) {
    console.error("PUT /students/:id error:", err);
    return res.status(400).json({ error: err.message || "Bad Request" });
  }
});

module.exports = router;