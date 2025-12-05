const db = require("./firebase");

const COLLECTION = "students";

module.exports = {
  async list(query = "") {
    const snapshot = await db.collection(COLLECTION).get();
    const all = snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }));

    if (!query) return all;

    const q = query.toLowerCase();
    return all.filter(
      (s) =>
        (s.matricule || "").toLowerCase().includes(q) ||
        (s.lastName || "").toLowerCase().includes(q) ||
        (s.firstName || "").toLowerCase().includes(q)
    );
  },

  async create(payload) {
    const data = {
      matricule: payload.matricule || "",
      lastName: payload.lastName || "",
      firstName: payload.firstName || "",
      program: payload.program || "",
      level: payload.level || "",
      status: payload.status || "ACTIF",
      createdAt: new Date().toISOString(),
    };

    const docRef = await db.collection(COLLECTION).add(data);
    return { id: docRef.id, ...data };
  },
};
