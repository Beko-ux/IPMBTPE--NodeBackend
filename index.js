// index.js
require("dotenv").config();

const express = require("express");
const cors = require("cors");

const documentsRoutes = require("./routes/documents");
const classesRoutes = require("./routes/classes");
const dashboardRoutes = require("./routes/dashboard");
const notesRoutes = require("./routes/notes");
const subjectsRouter = require("./routes/subjects");
const classReportsRoutes = require("./routes/classReports");
const presencesRoutes = require("./routes/presences");
const modulesRoutes = require("./routes/modules");
const modulesAdminRoutes = require("./routes/modules-admin");
const procesVerbalRoutes = require("./routes/procesVerbal");
const evaluationsRoutes = require("./routes/evaluations");

const evaluationAnonymatsRoutes = require("./routes/evaluationAnonymats"); // alias -> evaluationSessionAnonymats
const evaluationSessionsRoutes = require("./routes/evaluationSessions");
const evaluationSessionItemsRoutes = require("./routes/evaluationSessionItems");
const evaluationSessionAnonymatsRoutes = require("./routes/evaluationSessionAnonymats");

const app = express();
const PORT = Number(process.env.PORT || 4000);

// body parser
app.use(express.json({ limit: "2mb" }));

// CORS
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
  })
);

// Health check
app.get("/health", (_req, res) => res.json({ ok: true }));

/* ───────────────────────── Routes ───────────────────────── */
app.use("/documents", documentsRoutes);
app.use("/students", require("./routes/students"));
app.use("/dashboard", dashboardRoutes);
app.use("/notes", notesRoutes);
app.use("/classes", classesRoutes);
app.use("/subjects", subjectsRouter);
app.use("/class-reports", classReportsRoutes);
app.use("/presences", presencesRoutes);
app.use("/absences", require("./routes/absences"));
app.use("/ecues-admin", require("./routes/ecues-admin"));

// ✅ MODULES
app.use("/modules", modulesRoutes);
app.use("/modules-admin", modulesAdminRoutes);

// ✅ SCOLARITE
const scolariteRoutes = require("./routes/scolarite");
app.use("/scolarite", scolariteRoutes);

// ✅ PROCES VERBAL
app.use("/proces-verbal", procesVerbalRoutes);

// ✅ EVALUATIONS
app.use("/evaluations", evaluationsRoutes);

// ✅ ANONYMATS (compat + new)
app.use("/evaluation-anonymats", evaluationAnonymatsRoutes);
app.use("/evaluation-session-anonymats", evaluationSessionAnonymatsRoutes);

// ✅ Sessions
app.use("/evaluation-sessions", evaluationSessionsRoutes);
app.use("/evaluation-session-items", evaluationSessionItemsRoutes);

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