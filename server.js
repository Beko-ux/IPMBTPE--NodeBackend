
// server.js
require("dotenv").config();
const express = require("express");
const cors = require("cors");

const studentsRouter = require("./routes/students");

const app = express();

// ✅ CORS + gros body pour photoUrl base64
app.use(cors({ origin: true }));
app.use(express.json({ limit: "5mb" }));

app.get("/health", (req, res) => res.json({ ok: true }));

// ✅ on monte TON router
app.use("/students", studentsRouter);

const PORT = process.env.PORT || 4000;
app.listen(PORT, () => {
  console.log("API running on http://localhost:" + PORT);
});
