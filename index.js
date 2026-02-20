// index.js
require('dotenv').config();

const express = require('express');
const cors = require('cors');

const app = express();
const documentsRoutes = require("./routes/documents");
const classesRoutes = require("./routes/classes");
const dashboardRoutes = require("./routes/dashboard");
const notesRoutes = require("./routes/notes");
const subjectsRouter = require("./routes/subjects");
const classReportsRoutes = require("./routes/classReports");
const presencesRoutes = require("./routes/presences");
const absencesRoutes = require("./routes/absences");
const PORT = Number(process.env.PORT || 4000);

app.use(express.json({ limit: '2mb' }));
app.use(cors({
  origin: process.env.CORS_ORIGIN?.split(',') || '*',
}));

app.get('/health', (_req, res) => res.json({ ok: true }));
app.use("/documents", documentsRoutes);
app.use('/students', require('./routes/students'));
app.use("/dashboard", dashboardRoutes);
app.use("/notes", notesRoutes);
app.use("/classes", classesRoutes);
app.use("/subjects", subjectsRouter);
app.use("/class-reports", classReportsRoutes);
app.use("/presences", presencesRoutes);
app.use("/absences", require("./routes/absences"));

app.listen(PORT, () => {
  console.log(`API running on http://localhost:${PORT}`);
});
