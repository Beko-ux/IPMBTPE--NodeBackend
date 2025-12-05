// require("dotenv").config();
// const express = require("express");
// const cors = require("cors");
// const studentsService = require("./src/studentsService");

// const app = express();
// app.use(cors());
// app.use(express.json());

// app.get("/health", (req, res) => res.json({ ok: true }));

// app.get("/students", async (req, res) => {
//   const q = req.query.q || "";
//   const students = await studentsService.list(q);
//   res.json(students);
// });

// app.post("/students", async (req, res) => {
//   const { lastName, firstName } = req.body;
//   if (!lastName || !firstName) {
//     return res.status(400).json({ error: "lastName et firstName sont requis" });
//   }
//   const created = await studentsService.create(req.body);
//   res.status(201).json(created);
// });

// const PORT = process.env.PORT || 4000;
// app.listen(PORT, () => {
//   console.log("API running on http://localhost:" + PORT);
// });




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
