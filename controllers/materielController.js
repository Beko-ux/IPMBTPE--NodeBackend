// controllers/materielController.js
const { db } = require("../src/firebase");
const cron = require("node-cron");
const nodemailer = require("nodemailer");

const COLLECTIONS = {
  LIEUX: "materiel_lieux",
  EQUIPEMENTS: "materiel_equipements",
  POSTES: "materiel_postes",
  COMPOSITIONS: "materiel_compositions",
  ETATS_ENTREE: "materiel_etats_entree",
  PROJECTEURS: "materiel_projecteurs",
  UTILISATIONS_PROJECTEUR: "materiel_utilisations_projecteur",
  PRETS: "materiel_prets",
  REPARATIONS: "materiel_reparations",
  RAPPORTS: "materiel_rapports",
};

const LIEU_TYPES = ["salle_informatique", "salle_cours", "bureau"];
const addTimestamps = (data, isUpdate = false) => {
  const now = new Date().toISOString();
  if (!isUpdate) data.createdAt = now;
  data.updatedAt = now;
  return data;
};

// ---------- Lieux ----------
const getAllLieux = async (req, res) => {
  try {
    const snapshot = await db.collection(COLLECTIONS.LIEUX).get();
    res.json(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
  } catch (err) { res.status(500).json({ error: err.message }); }
};
const createLieu = async (req, res) => {
  try {
    const { nom, type, capacite, occupant } = req.body;
    if (!nom || !type || !LIEU_TYPES.includes(type))
      return res.status(400).json({ error: "Nom et type valide requis" });
    const data = addTimestamps({ nom, type, capacite: capacite || null, occupant: occupant || null });
    const docRef = await db.collection(COLLECTIONS.LIEUX).add(data);
    res.status(201).json({ id: docRef.id, ...data });
  } catch (err) { res.status(500).json({ error: err.message }); }
};
const updateLieu = async (req, res) => {
  try {
    const { id } = req.params;
    const { nom, type, capacite, occupant } = req.body;
    const updateData = addTimestamps({ nom, type, capacite, occupant }, true);
    await db.collection(COLLECTIONS.LIEUX).doc(id).update(updateData);
    res.json({ id, ...updateData });
  } catch (err) { res.status(500).json({ error: err.message }); }
};
const deleteLieu = async (req, res) => {
  try {
    const { id } = req.params;
    const equipSnapshot = await db.collection(COLLECTIONS.EQUIPEMENTS).where("lieu_id", "==", id).limit(1).get();
    if (!equipSnapshot.empty) return res.status(400).json({ error: "Ce lieu contient encore des équipements." });
    await db.collection(COLLECTIONS.LIEUX).doc(id).delete();
    res.status(204).send();
  } catch (err) { res.status(500).json({ error: err.message }); }
};

// ---------- Équipements ----------
const getAllEquipements = async (req, res) => {
  try {
    const snapshot = await db.collection(COLLECTIONS.EQUIPEMENTS).get();
    res.json(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
  } catch (err) { res.status(500).json({ error: err.message }); }
};
const createEquipement = async (req, res) => {
  try {
    const { type, reference, etat, date_achat, garantie_fin, lieu_id } = req.body;
    if (!type || !reference) return res.status(400).json({ error: "Type et référence requis" });
    const data = addTimestamps({ type, reference, etat: etat || "fonctionnel", date_achat: date_achat || null, garantie_fin: garantie_fin || null, lieu_id: lieu_id || null });
    const docRef = await db.collection(COLLECTIONS.EQUIPEMENTS).add(data);
    res.status(201).json({ id: docRef.id, ...data });
  } catch (err) { res.status(500).json({ error: err.message }); }
};
const updateEquipement = async (req, res) => {
  try {
    const { id } = req.params;
    const updateData = addTimestamps(req.body, true);
    await db.collection(COLLECTIONS.EQUIPEMENTS).doc(id).update(updateData);
    res.json({ id, ...updateData });
  } catch (err) { res.status(500).json({ error: err.message }); }
};
const deleteEquipement = async (req, res) => {
  try {
    const { id } = req.params;
    const compSnapshot = await db.collection(COLLECTIONS.COMPOSITIONS).where("equipement_id", "==", id).limit(1).get();
    if (!compSnapshot.empty) return res.status(400).json({ error: "Équipement associé à un poste." });
    await db.collection(COLLECTIONS.EQUIPEMENTS).doc(id).delete();
    res.status(204).send();
  } catch (err) { res.status(500).json({ error: err.message }); }
};

// ---------- Postes ----------
const getAllPostes = async (req, res) => {
  try {
    const snapshot = await db.collection(COLLECTIONS.POSTES).get();
    res.json(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
  } catch (err) { res.status(500).json({ error: err.message }); }
};
const createPoste = async (req, res) => {
  try {
    const { nom, salle_informatique_id } = req.body;
    if (!nom || !salle_informatique_id) return res.status(400).json({ error: "Nom et salle_informatique_id requis" });
    const data = addTimestamps({ nom, salle_informatique_id });
    const docRef = await db.collection(COLLECTIONS.POSTES).add(data);
    res.status(201).json({ id: docRef.id, ...data });
  } catch (err) { res.status(500).json({ error: err.message }); }
};
const updatePoste = async (req, res) => {
  try {
    const { id } = req.params;
    const updateData = addTimestamps(req.body, true);
    await db.collection(COLLECTIONS.POSTES).doc(id).update(updateData);
    res.json({ id, ...updateData });
  } catch (err) { res.status(500).json({ error: err.message }); }
};
const deletePoste = async (req, res) => {
  try {
    const { id } = req.params;
    const comps = await db.collection(COLLECTIONS.COMPOSITIONS).where("poste_id", "==", id).get();
    const batch = db.batch();
    comps.forEach(doc => batch.delete(doc.ref));
    await batch.commit();
    await db.collection(COLLECTIONS.POSTES).doc(id).delete();
    res.status(204).send();
  } catch (err) { res.status(500).json({ error: err.message }); }
};
const getPosteComposition = async (req, res) => {
  try {
    const { id } = req.params;
    const compSnapshot = await db.collection(COLLECTIONS.COMPOSITIONS).where("poste_id", "==", id).get();
    const compositions = [];
    for (const doc of compSnapshot.docs) {
      const comp = { id: doc.id, ...doc.data() };
      const equipDoc = await db.collection(COLLECTIONS.EQUIPEMENTS).doc(comp.equipement_id).get();
      if (equipDoc.exists) comp.equipement = { id: equipDoc.id, ...equipDoc.data() };
      compositions.push(comp);
    }
    res.json(compositions);
  } catch (err) { res.status(500).json({ error: err.message }); }
};
const addComposantToPoste = async (req, res) => {
  try {
    const { id: poste_id } = req.params;
    const { equipement_id, date_debut } = req.body;
    if (!equipement_id) return res.status(400).json({ error: "equipement_id requis" });
    const data = addTimestamps({ poste_id, equipement_id, date_debut: date_debut || new Date().toISOString().split("T")[0], date_fin: null });
    const docRef = await db.collection(COLLECTIONS.COMPOSITIONS).add(data);
    res.status(201).json({ id: docRef.id, ...data });
  } catch (err) { res.status(500).json({ error: err.message }); }
};
const removeComposantFromPoste = async (req, res) => {
  try {
    const { id: poste_id, composantId } = req.params;
    const compRef = db.collection(COLLECTIONS.COMPOSITIONS).doc(composantId);
    const compDoc = await compRef.get();
    if (!compDoc.exists || compDoc.data().poste_id !== poste_id) return res.status(404).json({ error: "Association non trouvée" });
    await compRef.update({ date_fin: new Date().toISOString().split("T")[0], updatedAt: new Date().toISOString() });
    res.status(204).send();
  } catch (err) { res.status(500).json({ error: err.message }); }
};
const enregistrerEtatEntree = async (req, res) => {
  try {
    const { id: poste_id } = req.params;
    const { utilisateur_id, complet, observations } = req.body;
    if (utilisateur_id === undefined) return res.status(400).json({ error: "utilisateur_id requis" });
    const data = addTimestamps({ poste_id, utilisateur_id, complet: complet === undefined ? true : complet, observations: observations || "", date_heure: new Date().toISOString() });
    const docRef = await db.collection(COLLECTIONS.ETATS_ENTREE).add(data);
    res.status(201).json({ id: docRef.id, ...data });
  } catch (err) { res.status(500).json({ error: err.message }); }
};
const verifierComplet = async (req, res) => {
  try {
    const { id } = req.params;
    const compositions = await db.collection(COLLECTIONS.COMPOSITIONS).where("poste_id", "==", id).where("date_fin", "==", null).get();
    let complet = true, manquants = [];
    for (const doc of compositions.docs) {
      const equip = await db.collection(COLLECTIONS.EQUIPEMENTS).doc(doc.data().equipement_id).get();
      if (!equip.exists || equip.data().etat !== "fonctionnel") { complet = false; manquants.push(doc.data().equipement_id); }
    }
    res.json({ poste_id: id, complet, manquants });
  } catch (err) { res.status(500).json({ error: err.message }); }
};

// ---------- Projecteurs ----------
const getAllProjecteurs = async (req, res) => {
  try {
    const snapshot = await db.collection(COLLECTIONS.PROJECTEURS).get();
    res.json(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
  } catch (err) { res.status(500).json({ error: err.message }); }
};
const createProjecteur = async (req, res) => {
  try {
    const { marque, modele, numero_serie, etat, date_installation, derniere_maintenance, lieu_id } = req.body;
    if (!marque || !modele) return res.status(400).json({ error: "Marque et modèle requis" });
    const data = addTimestamps({ marque, modele, numero_serie: numero_serie || null, etat: etat || "fonctionnel", date_installation: date_installation || null, derniere_maintenance: derniere_maintenance || null, lieu_id: lieu_id || null });
    const docRef = await db.collection(COLLECTIONS.PROJECTEURS).add(data);
    res.status(201).json({ id: docRef.id, ...data });
  } catch (err) { res.status(500).json({ error: err.message }); }
};
const updateProjecteur = async (req, res) => {
  try {
    const { id } = req.params;
    const updateData = addTimestamps(req.body, true);
    await db.collection(COLLECTIONS.PROJECTEURS).doc(id).update(updateData);
    res.json({ id, ...updateData });
  } catch (err) { res.status(500).json({ error: err.message }); }
};
const deleteProjecteur = async (req, res) => {
  try {
    const { id } = req.params;
    const utilisations = await db.collection(COLLECTIONS.UTILISATIONS_PROJECTEUR).where("projecteur_id", "==", id).limit(1).get();
    if (!utilisations.empty) return res.status(400).json({ error: "Projecteur a des utilisations." });
    await db.collection(COLLECTIONS.PROJECTEURS).doc(id).delete();
    res.status(204).send();
  } catch (err) { res.status(500).json({ error: err.message }); }
};

// ---------- Utilisations projecteurs ----------
const getAllUtilisations = async (req, res) => {
  try {
    const snapshot = await db.collection(COLLECTIONS.UTILISATIONS_PROJECTEUR).get();
    res.json(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
  } catch (err) { res.status(500).json({ error: err.message }); }
};
const createUtilisation = async (req, res) => {
  try {
    const { projecteur_id, lieu_id, utilisateur_id, date_utilisation, duree_minutes, remarques } = req.body;
    if (!projecteur_id || !lieu_id || !date_utilisation) return res.status(400).json({ error: "projecteur_id, lieu_id et date_utilisation requis" });
    const data = addTimestamps({ projecteur_id, lieu_id, utilisateur_id: utilisateur_id || null, date_utilisation, duree_minutes: duree_minutes || null, remarques: remarques || "" });
    const docRef = await db.collection(COLLECTIONS.UTILISATIONS_PROJECTEUR).add(data);
    res.status(201).json({ id: docRef.id, ...data });
  } catch (err) { res.status(500).json({ error: err.message }); }
};
const updateUtilisation = async (req, res) => {
  try {
    const { id } = req.params;
    const updateData = addTimestamps(req.body, true);
    await db.collection(COLLECTIONS.UTILISATIONS_PROJECTEUR).doc(id).update(updateData);
    res.json({ id, ...updateData });
  } catch (err) { res.status(500).json({ error: err.message }); }
};
const deleteUtilisation = async (req, res) => {
  try {
    const { id } = req.params;
    await db.collection(COLLECTIONS.UTILISATIONS_PROJECTEUR).doc(id).delete();
    res.status(204).send();
  } catch (err) { res.status(500).json({ error: err.message }); }
};

// ========== ENTRÉES / SORTIES (version robuste) ==========
const enregistrerEntreeSortie = async (req, res) => {
  try {
    const { lieu_id, type, responsable, responsableType, date, observationsAvant, observationsApres } = req.body;
    if (!lieu_id || !type || !responsable || !date) {
      return res.status(400).json({ error: "lieu_id, type, responsable et date sont requis" });
    }
    if (!["entree", "sortie"].includes(type)) {
      return res.status(400).json({ error: "type doit être 'entree' ou 'sortie'" });
    }
    if (!["enseignant", "etudiant", "personnel"].includes(responsableType)) {
      return res.status(400).json({ error: "responsableType invalide" });
    }

    const data = {
      lieu_id,
      type,
      responsable,
      responsableType,
      date: new Date(date).toISOString(), // normalisation
      observationsAvant: observationsAvant || "",
      observationsApres: (type === "sortie" && observationsApres) ? observationsApres : "",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const docRef = await db.collection("materiel_entrees_sorties").add(data);
    res.status(201).json({ id: docRef.id, ...data });
  } catch (err) {
    console.error("Erreur enregistrerEntreeSortie:", err);
    res.status(500).json({ error: err.message });
  }
};

const getEntreesSortiesByLieu = async (req, res) => {
  try {
    const { lieu_id } = req.params;
    if (!lieu_id) return res.status(400).json({ error: "lieu_id requis" });

    // Récupération sans orderBy (pour éviter l'erreur si champ date absent ou mal typé)
    const snapshot = await db.collection("materiel_entrees_sorties")
      .where("lieu_id", "==", lieu_id)
      .get();

    let entries = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
    // Tri manuel descendant par date
    entries.sort((a, b) => new Date(b.date) - new Date(a.date));
    res.json(entries);
  } catch (err) {
    console.error("Erreur getEntreesSortiesByLieu:", err);
    res.status(500).json({ error: err.message });
  }
};

// ========== GESTION DÉTAILLÉE DES POSTES ==========

// Mettre à jour l'état qualitatif et la remarque d'un composant dans un poste
const updateCompositionEtat = async (req, res) => {
  try {
    const { id: poste_id, compositionId } = req.params;
    const { etatQualitatif, remarque } = req.body;
    const compRef = db.collection(COLLECTIONS.COMPOSITIONS).doc(compositionId);
    const compDoc = await compRef.get();
    if (!compDoc.exists || compDoc.data().poste_id !== poste_id) {
      return res.status(404).json({ error: "Composition non trouvée pour ce poste" });
    }
    const updateData = {
      etatQualitatif: etatQualitatif || compDoc.data().etatQualitatif,
      remarque: remarque !== undefined ? remarque : compDoc.data().remarque,
      updatedAt: new Date().toISOString()
    };
    await compRef.update(updateData);
    res.json({ id: compositionId, ...updateData });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

// Retirer un composant d'un poste (soft delete avec localisation)
const retirerComposantPoste = async (req, res) => {
  try {
    const { id: poste_id, compositionId } = req.params;
    const { localisation, raisonRetrait } = req.body;
    if (!localisation || !["magasin", "reparateur", "test"].includes(localisation)) {
      return res.status(400).json({ error: "localisation valide requise (magasin, reparateur, test)" });
    }
    const compRef = db.collection(COLLECTIONS.COMPOSITIONS).doc(compositionId);
    const compDoc = await compRef.get();
    if (!compDoc.exists || compDoc.data().poste_id !== poste_id) {
      return res.status(404).json({ error: "Composition non trouvée" });
    }
    const updateData = {
      date_fin: new Date().toISOString().split("T")[0],
      localisation,
      raisonRetrait: raisonRetrait || "non spécifiée",
      dateRetrait: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    await compRef.update(updateData);
    // Optionnel: mettre à jour l'équipement associé pour refléter sa nouvelle localisation
    const equipId = compDoc.data().equipement_id;
    if (equipId) {
      await db.collection(COLLECTIONS.EQUIPEMENTS).doc(equipId).update({
        currentLocation: localisation,
        currentLocationId: null,
        updatedAt: new Date().toISOString()
      });
    }
    res.json({ message: "Composant retiré du poste", compositionId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

// Ajouter un composant à un poste (ex: remplacer une souris)
const ajouterComposantPoste = async (req, res) => {
  try {
    const { id: poste_id } = req.params;
    const { equipement_id, date_debut, etatQualitatif, remarque } = req.body;
    if (!equipement_id) {
      return res.status(400).json({ error: "equipement_id requis" });
    }
    const data = addTimestamps({
      poste_id,
      equipement_id,
      date_debut: date_debut || new Date().toISOString().split("T")[0],
      date_fin: null,
      etatQualitatif: etatQualitatif || "bon",
      remarque: remarque || "",
      localisation: "salle", // car ajouté dans le poste en salle
      dateRetrait: null,
      raisonRetrait: null,
    });
    const docRef = await db.collection(COLLECTIONS.COMPOSITIONS).add(data);
    // Mettre à jour l'équipement pour indiquer qu'il est utilisé dans ce poste
    await db.collection(COLLECTIONS.EQUIPEMENTS).doc(equipement_id).update({
      currentLocation: "lieu",
      currentLocationId: poste_id,
      updatedAt: new Date().toISOString()
    });
    res.status(201).json({ id: docRef.id, ...data });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

// Obtenir l'état complet d'un poste avec tous les composants actifs
const getEtatCompletPoste = async (req, res) => {
  try {
    const { id } = req.params;
    // Récupérer les compositions actives (date_fin null)
    const compSnapshot = await db.collection(COLLECTIONS.COMPOSITIONS)
      .where("poste_id", "==", id)
      .where("date_fin", "==", null)
      .get();
    
    let complet = true;
    let raisons = [];
    const composants = [];
    
    for (const doc of compSnapshot.docs) {
      const comp = { id: doc.id, ...doc.data() };
      // Récupérer les détails de l'équipement
      const equipDoc = await db.collection(COLLECTIONS.EQUIPEMENTS).doc(comp.equipement_id).get();
      const equip = equipDoc.exists ? equipDoc.data() : null;
      comp.equipement = equip ? { id: equipDoc.id, ...equip } : null;
      
      // Déterminer si ce composant est ok
      let ok = true;
      if (comp.localisation !== "salle") ok = false;
      if (comp.etatQualitatif === "défectueux") ok = false;
      if (equip && equip.etat !== "fonctionnel") ok = false;
      
      if (!ok) {
        complet = false;
        raisons.push(`${comp.equipement?.type || "Composant"} ${comp.equipement?.reference || ""} : ${comp.etatQualitatif}${comp.localisation !== "salle" ? ` (localisé ${comp.localisation})` : ""}`);
      }
      composants.push(comp);
    }
    
    // Vous pouvez définir ici la liste des types de composants requis pour un poste complet
    // Par exemple, si vous voulez qu'un poste ait au moins un écran, une souris, un clavier, un onduleur, une nappe
    const typesRequis = ["ecran", "souris", "clavier", "onduleur", "nappe"];
    const typesPresent = composants.map(c => c.equipement?.type).filter(Boolean);
    for (const type of typesRequis) {
      if (!typesPresent.includes(type)) {
        complet = false;
        raisons.push(`Composant ${type} manquant`);
      }
    }
    
    res.json({ poste_id: id, complet, raisons, composants });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

// ---------- PRÊTS ----------
const getAllPrets = async (req, res) => {
  try {
    const snapshot = await db.collection(COLLECTIONS.PRETS).get();
    res.json(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
  } catch (err) { res.status(500).json({ error: err.message }); }
};
const createPret = async (req, res) => {
  try {
    const { equipement_id, emprunteur, emprunteurType, datePret, dateRetourPrevu, remarques } = req.body;
    if (!equipement_id || !emprunteur || !datePret) return res.status(400).json({ error: "equipement_id, emprunteur et datePret requis" });
    const data = addTimestamps({ equipement_id, emprunteur, emprunteurType: emprunteurType || "etudiant", datePret, dateRetourPrevu: dateRetourPrevu || null, dateRetourEffectif: null, remarques: remarques || "" });
    const docRef = await db.collection(COLLECTIONS.PRETS).add(data);
    // Mettre à jour la localisation de l'équipement
    await db.collection(COLLECTIONS.EQUIPEMENTS).doc(equipement_id).update({ currentLocation: "loaned", currentLocationId: docRef.id, loanInfo: { borrowedToName: emprunteur, borrowedAt: datePret, expectedReturnAt: dateRetourPrevu, returnedAt: null } });
    res.status(201).json({ id: docRef.id, ...data });
  } catch (err) { res.status(500).json({ error: err.message }); }
};
const retourPret = async (req, res) => {
  try {
    const { id } = req.params;
    const pretRef = db.collection(COLLECTIONS.PRETS).doc(id);
    const pret = await pretRef.get();
    if (!pret.exists) return res.status(404).json({ error: "Prêt non trouvé" });
    const dateRetour = new Date().toISOString();
    await pretRef.update({ dateRetourEffectif: dateRetour, updatedAt: dateRetour });
    await db.collection(COLLECTIONS.EQUIPEMENTS).doc(pret.data().equipement_id).update({ currentLocation: "stock", currentLocationId: null, "loanInfo.returnedAt": dateRetour });
    res.json({ message: "Retour enregistré" });
  } catch (err) { res.status(500).json({ error: err.message }); }
};
const deletePret = async (req, res) => {
  try {
    const { id } = req.params;
    await db.collection(COLLECTIONS.PRETS).doc(id).delete();
    res.status(204).send();
  } catch (err) { res.status(500).json({ error: err.message }); }
};

// ---------- RÉPARATIONS ----------
const getAllReparations = async (req, res) => {
  try {
    const snapshot = await db.collection(COLLECTIONS.REPARATIONS).get();
    res.json(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
  } catch (err) { res.status(500).json({ error: err.message }); }
};
const createReparation = async (req, res) => {
  try {
    const { equipement_id, technicien, envoyéLe, retourPrevuLe, cout, remarques } = req.body;
    if (!equipement_id || !technicien || !envoyéLe) return res.status(400).json({ error: "equipement_id, technicien et envoyéLe requis" });
    const data = addTimestamps({ equipement_id, technicien, envoyéLe, retourPrevuLe: retourPrevuLe || null, retourEffectifLe: null, cout: cout || null, remarques: remarques || "" });
    const docRef = await db.collection(COLLECTIONS.REPARATIONS).add(data);
    await db.collection(COLLECTIONS.EQUIPEMENTS).doc(equipement_id).update({ currentLocation: "repairer", currentLocationId: docRef.id, repairInfo: { repairerName: technicien, sentAt: envoyéLe, expectedReturnAt: retourPrevuLe, cost: cout } });
    res.status(201).json({ id: docRef.id, ...data });
  } catch (err) { res.status(500).json({ error: err.message }); }
};
const retourReparation = async (req, res) => {
  try {
    const { id } = req.params;
    const repRef = db.collection(COLLECTIONS.REPARATIONS).doc(id);
    const rep = await repRef.get();
    if (!rep.exists) return res.status(404).json({ error: "Réparation non trouvée" });
    const dateRetour = new Date().toISOString();
    await repRef.update({ retourEffectifLe: dateRetour, updatedAt: dateRetour });
    await db.collection(COLLECTIONS.EQUIPEMENTS).doc(rep.data().equipement_id).update({ currentLocation: "stock", currentLocationId: null, "repairInfo.returnedAt": dateRetour, etat: "fonctionnel" });
    res.json({ message: "Retour de réparation enregistré" });
  } catch (err) { res.status(500).json({ error: err.message }); }
};
const deleteReparation = async (req, res) => {
  try {
    const { id } = req.params;
    await db.collection(COLLECTIONS.REPARATIONS).doc(id).delete();
    res.status(204).send();
  } catch (err) { res.status(500).json({ error: err.message }); }
};

// ---------- RAPPORTS ----------
const genererRapport = async (req, res) => {
  try {
    const { lieu_id, date } = req.body; // date = YYYY-MM-DD
    const start = new Date(date); start.setHours(0,0,0,0);
    const end = new Date(date); end.setHours(23,59,59,999);
    const entrees = await db.collection("materiel_entrees_sorties").where("lieu_id", "==", lieu_id).where("date", ">=", start.toISOString()).where("date", "<=", end.toISOString()).orderBy("date", "asc").get();
    const prets = await db.collection(COLLECTIONS.PRETS).where("datePret", ">=", start.toISOString()).where("datePret", "<=", end.toISOString()).get();
    let html = `<h1>Rapport du ${date} - ${lieu_id}</h1><h2>Entrées/Sorties</h2><table border="1"><tr><th>Heure</th><th>Type</th><th>Responsable</th><th>Obs. avant</th><th>Obs. après</th></tr>`;
    entrees.forEach(doc => {
      const e = doc.data();
      html += `<tr><td>${new Date(e.date).toLocaleString()}</td><td>${e.type}</td><td>${e.responsable} (${e.responsableType})</td><td>${e.observationsAvant}</td><td>${e.observationsApres}</td></tr>`;
    });
    html += `</table><h2>Prêts</h2><table border="1"><tr><th>Matériel</th><th>Emprunteur</th><th>Date prêt</th><th>Retour prévu</th><th>Retour effectif</th></tr>`;
    for (const doc of prets.docs) {
      const p = doc.data();
      const equip = await db.collection(COLLECTIONS.EQUIPEMENTS).doc(p.equipement_id).get();
      html += `<tr><td>${equip.exists ? equip.data().reference : p.equipement_id}</td><td>${p.emprunteur}</td><td>${new Date(p.datePret).toLocaleDateString()}</td><td>${p.dateRetourPrevu ? new Date(p.dateRetourPrevu).toLocaleDateString() : ""}</td><td>${p.dateRetourEffectif ? new Date(p.dateRetourEffectif).toLocaleDateString() : "En cours"}</td></tr>`;
    }
    html += `</table>`;
    const rapportData = addTimestamps({ type: "quotidien", dateDebut: start.toISOString(), dateFin: end.toISOString(), contenu: html, envoyé: false, destinataires: [] });
    const docRef = await db.collection(COLLECTIONS.RAPPORTS).add(rapportData);
    res.json({ id: docRef.id, ...rapportData });
  } catch (err) { res.status(500).json({ error: err.message }); }
};
const getRapports = async (req, res) => {
  try {
    const snapshot = await db.collection(COLLECTIONS.RAPPORTS).orderBy("dateDebut", "desc").get();
    res.json(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
  } catch (err) { res.status(500).json({ error: err.message }); }
};
const envoyerRapport = async (req, res) => {
  try {
    const { rapportId, destinataires } = req.body;
    const rapportDoc = await db.collection(COLLECTIONS.RAPPORTS).doc(rapportId).get();
    if (!rapportDoc.exists) return res.status(404).json({ error: "Rapport non trouvé" });
    const rapport = rapportDoc.data();
    // Configuration du transporteur email (à adapter avec vos identifiants)
    const transporter = nodemailer.createTransport({
      service: 'gmail',
      auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASS }
    });
    await transporter.sendMail({
      from: process.env.EMAIL_USER,
      to: destinataires.join(","),
      subject: `Rapport matériel du ${new Date(rapport.dateDebut).toLocaleDateString()}`,
      html: rapport.contenu
    });
    await db.collection(COLLECTIONS.RAPPORTS).doc(rapportId).update({ envoyé: true, destinataires, updatedAt: new Date().toISOString() });
    res.json({ message: "Rapport envoyé" });
  } catch (err) { res.status(500).json({ error: err.message }); }
};

// ---------- AGENT D'ANALYSE (s'exécute automatiquement) ----------
async function analyserEtatMateriel() {
  console.log("[AGENT] Début de l'analyse...");
  try {
    // 1. Postes incomplets
    const postes = await db.collection(COLLECTIONS.POSTES).get();
    const postesIncomplets = [];
    for (const doc of postes.docs) {
      const compositions = await db.collection(COLLECTIONS.COMPOSITIONS).where("poste_id", "==", doc.id).where("date_fin", "==", null).get();
      let complet = true;
      for (const comp of compositions.docs) {
        const equip = await db.collection(COLLECTIONS.EQUIPEMENTS).doc(comp.data().equipement_id).get();
        if (!equip.exists || equip.data().etat !== "fonctionnel") { complet = false; break; }
      }
      if (!complet) postesIncomplets.push(doc.data().nom);
    }
    // 2. Prêts en retard
    const prets = await db.collection(COLLECTIONS.PRETS).where("dateRetourEffectif", "==", null).get();
    const pretsRetard = [];
    const now = new Date();
    prets.forEach(pret => {
      if (pret.data().dateRetourPrevu && new Date(pret.data().dateRetourPrevu) < now) pretsRetard.push(pret.data());
    });
    // 3. Réparations en retard
    const reparations = await db.collection(COLLECTIONS.REPARATIONS).where("retourEffectifLe", "==", null).get();
    const reparationsRetard = [];
    reparations.forEach(rep => {
      if (rep.data().retourPrevuLe && new Date(rep.data().retourPrevuLe) < now) reparationsRetard.push(rep.data());
    });
    // 4. Envoyer un résumé par email (si configuré)
    if (process.env.ALERT_EMAIL && (postesIncomplets.length > 0 || pretsRetard.length > 0 || reparationsRetard.length > 0)) {
      const transporter = nodemailer.createTransport({
        service: 'gmail',
        auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASS }
      });
      let html = `<h2>📊 Analyse matériel du ${new Date().toLocaleDateString()}</h2>`;
      if (postesIncomplets.length) html += `<h3>Postes incomplets :</h3><ul>${postesIncomplets.map(p => `<li>${p}</li>`).join('')}</ul>`;
      if (pretsRetard.length) html += `<h3>Prêts en retard :</h3><ul>${pretsRetard.map(p => `<li>${p.emprunteur} - ${p.equipement_id}</li>`).join('')}</ul>`;
      if (reparationsRetard.length) html += `<h3>Réparations en retard :</h3><ul>${reparationsRetard.map(r => `<li>${r.equipement_id} - technicien ${r.technicien}</li>`).join('')}</ul>`;
      await transporter.sendMail({ from: process.env.EMAIL_USER, to: process.env.ALERT_EMAIL, subject: "Alerte matériel", html });
    }
    console.log("[AGENT] Analyse terminée");
  } catch (err) { console.error("[AGENT] Erreur :", err); }
}

// Planification de l'agent : tous les jours à 8h et 14h (ajustez selon besoin)
if (process.env.ENABLE_MATERIEL_ANALYSE !== "false") {
  cron.schedule("0 8,14 * * *", () => analyserEtatMateriel());
  console.log("✅ Agent d'analyse matériel activé (8h et 14h)");
}

// EXPORT
module.exports = {
  getAllLieux, createLieu, updateLieu, deleteLieu,
  getAllEquipements, createEquipement, updateEquipement, deleteEquipement,
  getAllPostes, createPoste, updatePoste, deletePoste,
  getPosteComposition, addComposantToPoste, removeComposantFromPoste,
  enregistrerEtatEntree, verifierComplet,
  getAllProjecteurs, createProjecteur, updateProjecteur, deleteProjecteur,
  getAllUtilisations, createUtilisation, updateUtilisation, deleteUtilisation,
  enregistrerEntreeSortie, getEntreesSortiesByLieu,
  getAllPrets, createPret, retourPret, deletePret,
  getAllReparations, createReparation, retourReparation, deleteReparation,
  genererRapport, getRapports, envoyerRapport,
  updateCompositionEtat, retirerComposantPoste, ajouterComposantPoste, getEtatCompletPoste,
};