// routes/dashboard.js
const express = require("express");
const router = express.Router();
const { db } = require("../src/firebase");

// à adapter si ton année change
const CURRENT_YEAR = "2024-2025";

/**
 * GET /dashboard/overview
 */
router.get("/overview", async (req, res) => {
  try {
    // 1) Étudiants actifs
    const studentsSnap = await db
      .collection("students")
      .where("status", "==", "Actif")
      .get();
    const activeStudents = studentsSnap.size;

    // 2) Nombre de classes pour l'année académique courante
    const classesRef = db.collection("classes");
    const classesSnap = await classesRef
      .where("academicYear", "==", CURRENT_YEAR)
      .get();
    const classCount = classesSnap.size;

    // 3) Documents générés
    const docsSnap = await db.collection("documentsLogs").get();
    const documentsCount = docsSnap.size;

    // 4) Taux d'assiduité simple
    let assiduiteRate = 0;
    const attendSnap = await db.collection("attendances").get();
    if (!attendSnap.empty) {
      let total = 0;
      let presents = 0;
      attendSnap.forEach((doc) => {
        const d = doc.data();
        total += 1;
        if (d.present === true) presents += 1;
      });
      assiduiteRate = total > 0 ? (presents * 100) / total : 0;
    }

    // 5) Activités récentes
    const activities = [];

    const lastStudentsSnap = await db
      .collection("students")
      .orderBy("createdAt", "desc")
      .limit(5)
      .get();

    lastStudentsSnap.forEach((doc) => {
      const d = doc.data();
      activities.push({
        id: `student-${doc.id}`,
        title: `Inscription de ${d.firstName} ${d.lastName}`,
        description: d.matricule
          ? `Matricule ${d.matricule}`
          : "Frais d’inscription non payés",
        time: "",
      });
    });

    const lastDocsSnap = await db
      .collection("documentsLogs")
      .orderBy("createdAt", "desc")
      .limit(5)
      .get();

    lastDocsSnap.forEach((doc) => {
      const d = doc.data();
      activities.push({
        id: `doc-${doc.id}`,
        title: `Génération ${d.type || "document"}`,
        description: d.studentName || "",
        time: "",
      });
    });

    const trimmedActivities = activities.slice(0, 10);

    res.json({
      activeStudents,
      classCount,
      assiduiteRate,
      documentsCount,
      activities: trimmedActivities,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

module.exports = router;
