// index.js (UNIQUE serveur)
require("dotenv").config();

const express = require("express");
const cors = require("cors");
const cron = require("node-cron");

// Routes
const documentsRoutes = require("./routes/documents");
const classesRoutes = require("./routes/classes");
const dashboardRoutes = require("./routes/dashboard");
const notesRoutes = require("./routes/notes");
const subjectsRouter = require("./routes/subjects");
const classReportsRoutes = require("./routes/classReports");
const presencesRoutes = require("./routes/presences");
const absencesRoutes = require("./routes/absences");
const ecuesAdminRoutes = require("./routes/ecues-admin");

const studentsRoutes = require("./routes/students");
const scolariteRoutes = require("./routes/scolarite");
const procesVerbalRoutes = require("./routes/procesVerbal");

const modulesRoutes = require("./routes/modules");
const modulesAdminRoutes = require("./routes/modules-admin");

const evaluationsRoutes = require("./routes/evaluations");
const evaluationSessionsRoutes = require("./routes/evaluationSessions");
const evaluationSessionItemsRoutes = require("./routes/evaluationSessionItems");
const evaluationSessionAnonymatsRoutes = require("./routes/evaluationSessionAnonymats");
const presencesExamensRoutes = require("./routes/presencesExamens");
const classSubjectsRoutes = require("./routes/classSubjects");
const materielRoutes = require("./routes/materiel");

// Export Google Sheets
const exportRoutes = require("./routes/export");
const {
  exportStudentsToSheet,
  exportSubjectsToSheet,
  exportClassSubjectsToSheet,
  exportNotesToSheet,
  exportMatrixToSheet,
} = require("./services/exportSheets");

const app = express();
const PORT = Number(process.env.PORT || 4000);

/* ───────────────────────── Body parser ─────────────────────────
   IMPORTANT: tu avais 5mb dans server.js (photoUrl base64).
   On garde 5mb ici pour éviter les erreurs payload trop gros.
*/
app.use(express.json({ limit: process.env.JSON_LIMIT || "5mb" }));

/* ───────────────────────── CORS ─────────────────────────
   - Si CORS_ORIGIN absent -> on autorise tout (*)
   - Sinon, liste séparée par virgule
*/
const allowedOrigins = process.env.CORS_ORIGIN
  ? process.env.CORS_ORIGIN.split(",").map((x) => x.trim()).filter(Boolean)
  : ["*"];

app.use(
  cors({
    origin: (origin, cb) => {
      if (!origin) return cb(null, true);
      if (allowedOrigins.includes("*")) return cb(null, true);
      if (allowedOrigins.includes(origin)) return cb(null, true);
      return cb(new Error(`CORS blocked for origin: ${origin}`), false);
    },
    credentials: true,
  })
);

/* ───────────────────────── Health ───────────────────────── */
app.get("/health", (_req, res) => res.json({ ok: true }));

/* ───────────────────────── Routes ───────────────────────── */
app.use("/documents", documentsRoutes);
app.use("/dashboard", dashboardRoutes);
app.use("/notes", notesRoutes);

app.use("/students", studentsRoutes);
app.use("/scolarite", scolariteRoutes);
app.use("/proces-verbal", procesVerbalRoutes);

app.use("/classes", classesRoutes);
app.use("/subjects",  (req, res, next) => {
  console.log("[DEBUG /subjects] query:", req.query);
  next();
}, subjectsRouter);
app.use("/class-reports", classReportsRoutes);

app.use("/presences", presencesRoutes);
app.use("/absences", absencesRoutes);
app.use("/ecues-admin", ecuesAdminRoutes);

// ✅ MODULES
app.use("/modules", modulesRoutes);
app.use("/modules-admin", modulesAdminRoutes);

// ✅ EVALUATIONS (nouveau flux)
app.use("/evaluations", evaluationsRoutes);
app.use("/evaluation-sessions", evaluationSessionsRoutes);
app.use("/evaluation-session-items", evaluationSessionItemsRoutes);
app.use("/evaluation-session-anonymats", evaluationSessionAnonymatsRoutes);

app.use("/presences-examens", presencesExamensRoutes);
app.use("/class-subjects", classSubjectsRoutes);
app.use("/materiel", materielRoutes);

// ✅ EXPORT VERS GOOGLE SHEETS
app.use("/export", exportRoutes);

/* ───────────────────────── CRON SYNCHRONISATION ───────────────────────── */
if (process.env.ENABLE_SYNC === "true" && process.env.MAIN_SHEET_ID) {
  const mainSheetId = process.env.MAIN_SHEET_ID;

  // Planification : tous les jours à 2h du matin
  cron.schedule("0 2 * * *", async () => {
    console.log("🔄 [CRON] Début synchronisation Firestore → Google Sheets");

    try {
      // Export des étudiants
      await exportStudentsToSheet(mainSheetId);
      // Export du catalogue des ECUE
      await exportSubjectsToSheet(mainSheetId);
      // Export des matières activées pour l'année en cours (2025-2026)
      await exportClassSubjectsToSheet(mainSheetId, "2025-2026");
      // (Optionnel) Export des notes pour une session type – à ajuster selon besoin
      // await exportNotesToSheet(mainSheetId, "2025-2026", "S1", "CC", "Principale");
      // (Optionnel) Export de matrices de notes pour des classes précises – à paramétrer

      console.log("✅ [CRON] Synchronisation terminée avec succès");
    } catch (err) {
      console.error("❌ [CRON] Erreur lors de la synchronisation :", err.message);
    }
  });

  console.log("⏰ Cron synchronisation activée (tous les jours à 02:00)");
} else {
  if (process.env.ENABLE_SYNC !== "true")
    console.log("ℹ️ Synchronisation automatique désactivée (ENABLE_SYNC = false)");
  else if (!process.env.MAIN_SHEET_ID)
    console.log("ℹ️ Synchronisation automatique désactivée (MAIN_SHEET_ID manquant)");
}

/* ───────────────────────── 404 handler ───────────────────────── */
app.use((req, res) => {
  return res.status(404).json({
    error: "Route introuvable",
    method: req.method,
    path: req.originalUrl,
  });
});

/* ───────────────────────── Error handler ───────────────────────── */
app.use((err, _req, res, _next) => {
  console.error("Server error:", err);
  return res.status(500).json({ error: err.message || "Erreur serveur" });
});

app.listen(PORT, () => {
  console.log(`API running on http://localhost:${PORT}`);
});