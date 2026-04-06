// routes/materiel.js
const express = require("express");
const router = express.Router();
const materielController = require("../controllers/materielController");

// Lieux
router.get("/lieux", materielController.getAllLieux);
router.post("/lieu", materielController.createLieu);
router.put("/lieu/:id", materielController.updateLieu);
router.delete("/lieu/:id", materielController.deleteLieu);

// Équipements
router.get("/equipements", materielController.getAllEquipements);
router.post("/equipement", materielController.createEquipement);
router.put("/equipement/:id", materielController.updateEquipement);
router.delete("/equipement/:id", materielController.deleteEquipement);

// Postes de travail
router.get("/postes-travail", materielController.getAllPostes);
router.post("/poste", materielController.createPoste);
router.put("/poste/:id", materielController.updatePoste);
router.delete("/poste/:id", materielController.deletePoste);
router.get("/poste/:id/composition", materielController.getPosteComposition);
router.post("/poste/:id/composition", materielController.addComposantToPoste);
router.delete("/poste/:id/composition/:composantId", materielController.removeComposantFromPoste);
router.post("/poste/:id/etat-entree", materielController.enregistrerEtatEntree);
router.get("/poste/:id/verifier-complet", materielController.verifierComplet);

// Projecteurs
router.get("/projecteurs", materielController.getAllProjecteurs);
router.post("/projecteur", materielController.createProjecteur);
router.put("/projecteur/:id", materielController.updateProjecteur);
router.delete("/projecteur/:id", materielController.deleteProjecteur);

// Utilisations projecteurs
router.get("/utilisations-projecteur", materielController.getAllUtilisations);
router.post("/utilisation-projecteur", materielController.createUtilisation);
router.put("/utilisation-projecteur/:id", materielController.updateUtilisation);
router.delete("/utilisation-projecteur/:id", materielController.deleteUtilisation);

// Entrées / Sorties des salles
router.post("/entree-sortie", materielController.enregistrerEntreeSortie);
router.get("/entrees-sorties/:lieu_id", materielController.getEntreesSortiesByLieu);

// PRÊTS
router.get("/prets", materielController.getAllPrets);
router.post("/pret", materielController.createPret);
router.put("/pret/:id/retour", materielController.retourPret);
router.delete("/pret/:id", materielController.deletePret);

// RÉPARATIONS
router.get("/reparations", materielController.getAllReparations);
router.post("/reparation", materielController.createReparation);
router.put("/reparation/:id/retour", materielController.retourReparation);
router.delete("/reparation/:id", materielController.deleteReparation);

// RAPPORTS
router.post("/rapports/generer", materielController.genererRapport);
router.get("/rapports", materielController.getRapports);
router.post("/rapports/envoyer", materielController.envoyerRapport);

// Composition détaillée
router.put("/poste/:id/composition/:compositionId", materielController.updateCompositionEtat);
router.post("/poste/:id/composition/:compositionId/retirer", materielController.retirerComposantPoste);
router.post("/poste/:id/composition", materielController.ajouterComposantPoste);
router.get("/poste/:id/etat-complet", materielController.getEtatCompletPoste);

module.exports = router;