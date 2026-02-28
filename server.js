// server.js
require("dotenv").config();
const express = require("express");
const cors = require("cors");

const studentsRouter = require("./routes/students");
const scolariteRouter = require("./routes/scolarite");
const procesVerbalRoutes = require("./routes/procesVerbal");

const app = express(); // ✅ DOIT être avant app.use()

// ✅ CORS + gros body pour photoUrl base64
app.use(cors({ origin: true }));
app.use(express.json({ limit: "5mb" }));

app.get("/health", (req, res) => res.json({ ok: true }));

// ✅ Routes
app.use("/students", studentsRouter);
app.use("/scolarite", scolariteRouter);
app.use("/proces-verbal", procesVerbalRoutes); // ✅ ICI

// ✅ 404 handler (optionnel)
app.use((req, res) => {
  return res.status(404).json({
    error: "Route introuvable",
    method: req.method,
    path: req.originalUrl,
  });
});

const PORT = process.env.PORT || 4000;
app.listen(PORT, () => {
  console.log("API running on http://localhost:" + PORT);
});