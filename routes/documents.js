// routes/documents.js
const express = require("express");
const path = require("path");
const PDFDocument = require("pdfkit");
const { db } = require("../src/firebase");

const router = express.Router();

/**
 * Helper : charge un étudiant par id
 */
async function loadStudent(studentId) {
  const ref = db.collection("students").doc(studentId);
  const snap = await ref.get();
  if (!snap.exists) {
    const err = new Error("Étudiant introuvable");
    err.statusCode = 404;
    throw err;
  }
  return { id: snap.id, ...snap.data() };
}

/**
 * Helper : libellé année d’étude
 * 1 → "Première année", 2 → "Deuxième année", etc.
 */
function getYearLabel(studyYear) {
  const y = Number(studyYear || 0);
  switch (y) {
    case 1:
      return "Première année";
    case 2:
      return "Deuxième année";
    case 3:
      return "Troisième année";
    case 4:
      return "Quatrième année";
    case 5:
      return "Cinquième année";
    default:
      return "";
  }
}

/**
 * Helper : texte du cycle : "Cycle BTS", "Cycle Licence", etc.
 */
function getCycleLabel(cycle) {
  if (!cycle) return "";
  switch (cycle) {
    case "BTS":
      return "Cycle BTS";
    case "LICENCE":
      return "Cycle Licence";
    case "MASTER":
      return "Cycle Master";
    case "INGÉNIEUR":
    case "INGENIEUR":
      return "Cycle Ingénieur";
    default:
      return `Cycle ${cycle}`;
  }
}

/**
 * Helper : Date du jour en français, ex "15 Septembre 2025"
 */
function formatFrenchDate(d = new Date()) {
  const months = [
    "Janvier",
    "Février",
    "Mars",
    "Avril",
    "Mai",
    "Juin",
    "Juillet",
    "Août",
    "Septembre",
    "Octobre",
    "Novembre",
    "Décembre",
  ];
  const day = String(d.getDate()).padStart(2, "0");
  const month = months[d.getMonth()];
  const year = d.getFullYear();
  return `${day} ${month} ${year}`;
}

/**
 * Helper : prénom + nom pour affichage
 */
function getFullName(stu) {
  const lastName = (stu.lastName || "").toUpperCase();
  const firstName = stu.firstName || "";
  return `${lastName} ${firstName}`.trim();
}

/* ------------------------------------------------------------------ */
/*  CERTIFICAT DE SCOLARITÉ                                           */
/*  GET /documents/:studentId/certificate                             */
/* ------------------------------------------------------------------ */

router.get("/:studentId/certificate", async (req, res) => {
  try {
    const studentId = req.params.studentId;
    const s = await loadStudent(studentId);

    const studyYearLabel = getYearLabel(s.studyYear);
    const cycleLabel = getCycleLabel(s.cycle);
    const speciality =
      s.specialite ||
      s.option ||
      s.specialiteName ||
      s.optionName ||
      "…………………………";

    const town = "Ntouessong"; // tu peux changer ici
    const today = formatFrenchDate();
    const birthPlace = s.birthPlace || "…………………………";
    const matricule = s.matricule || "NON ATTRIBUÉ";

    // Set headers
    res.setHeader(
      "Content-Disposition",
      `inline; filename=certificat-${s.matricule || studentId}.pdf`
    );
    res.setHeader("Content-Type", "application/pdf");

    const doc = new PDFDocument({
      size: "A4",
      margin: 40,
    });

    doc.pipe(res);

    const pageWidth = doc.page.width;
    const centerX = pageWidth / 2;

    // Bandeau supérieur (simple, tu pourras mettre un background image si tu veux)
    doc
      .rect(40, 40, pageWidth - 80, 60)
      .fill("#e7f3ff")
      .stroke("#4b8ad0");

    doc
      .fontSize(11)
      .fillColor("#000000")
      .font("Times-Roman")
      .text(
        "Institut Polytechnique des Métiers du Bâtiment,\n" +
          "des Travaux Publics et de l’Entrepreneuriat",
        50,
        48,
        { width: pageWidth - 100, align: "left", lineGap: 2 }
      );

    doc
      .fontSize(8)
      .fillColor("#333333")
      .text(
        "Votre carrière commence ici\n" +
          "BP : 15398 Mfou / Tél : (+237) 690 79 58 05 - 672 83 80 04\n" +
          "Site Web : www.ipmbtpe.com  |  E-mail : ipmbtpe@gmail.com",
        50,
        78,
        { width: pageWidth - 100, align: "left" }
      );

    // Petite ligne verte en bas de l'entête
    doc
      .moveTo(40, 110)
      .lineTo(pageWidth - 40, 110)
      .strokeColor("#26a69a")
      .lineWidth(3)
      .stroke();

    // Bloc adresse / lieu-date
    doc
      .font("Times-Roman")
      .fontSize(10)
      .fillColor("#000")
      .text("Direction des Affaires Académiques", 50, 125)
      .text(cycleLabel, 50, 138)
      .text("Réf : ……/……/DAAC/……/202…", 50, 152);

    doc
      .text(`${town}, le ${today}`, pageWidth - 250, 125, {
        align: "left",
        width: 200,
      });

    // Titre "CERTIFICAT DE SCOLARITÉ"
    doc
      .roundedRect(70, 190, pageWidth - 140, 40, 8)
      .lineWidth(1.5)
      .strokeColor("#777777")
      .fillAndStroke("#f5f5f5", "#777777");

    doc
      .font("Times-Bold")
      .fontSize(16)
      .fillColor("#000000")
      .text("CERTIFICAT DE SCOLARITÉ", 70, 200, {
        width: pageWidth - 140,
        align: "center",
      });

    let y = 250;

    doc
      .font("Times-Roman")
      .fontSize(11)
      .fillColor("#000000")
      .text(
        "Nous soussignés, …………………………………… le Directeur, certifions que :",
        50,
        y
      );

    y += 35;

    doc
      .font("Times-Roman")
      .text("L’étudiant(e) : ", 50, y)
      .font("Times-Bold")
      .text(getFullName(s), 140, y);

    y += 25;

    const birthDateText = s.birthDate || "…………………………";
    doc
      .font("Times-Roman")
      .text("Né(e) le : ", 50, y)
      .font("Times-Bold")
      .text(`${birthDateText} à ${birthPlace}`, 110, y);

    y += 25;

    doc
      .font("Times-Roman")
      .text("Est inscrit(e) en ", 50, y)
      .font("Times-Bold")
      .text(`${studyYearLabel} ${cycleLabel}`, 130, y);

    y += 25;

    doc
      .font("Times-Roman")
      .text("Spécialité : ", 50, y)
      .font("Times-Bold")
      .text(speciality, 115, y);

    y += 25;

    doc
      .font("Times-Roman")
      .text("Année académique : ", 50, y)
      .font("Times-Bold")
      .text(s.academicYear || "………………", 155, y);

    y += 25;

    doc
      .font("Times-Roman")
      .text("Matricule : ", 50, y)
      .font("Times-Bold")
      .text(matricule, 110, y);

    y += 40;

    doc
      .font("Times-Roman")
      .fontSize(11)
      .text(
        "En foi de quoi, le présent certificat lui est délivré pour servir et valoir ce que de droit.",
        50,
        y,
        { width: pageWidth - 100, align: "left" }
      );

    // Signatures
    const bottomY = 700;
    doc
      .font("Times-Roman")
      .fontSize(11)
      .text("Le Directeur des Affaires Académiques", 50, bottomY);
    doc.text("LE DIRECTEUR", pageWidth - 200, bottomY);

    // Bandeau inférieur
    doc
      .moveTo(40, doc.page.height - 40)
      .lineTo(pageWidth - 40, doc.page.height - 40)
      .strokeColor("#26a69a")
      .lineWidth(3)
      .stroke();

    doc.end();
  } catch (err) {
    console.error(err);
    res
      .status(err.statusCode || 500)
      .json({ error: err.message || "Erreur serveur" });
  }
});

/* ------------------------------------------------------------------ */
/*  CARTE D'ÉTUDIANT (format ID-1 dans une page A4)                    */
/*  GET /documents/:studentId/card                                     */
/* ------------------------------------------------------------------ */

router.get("/:studentId/card", async (req, res) => {
  try {
    const studentId = req.params.studentId;
    const s = await loadStudent(studentId);

    res.setHeader(
      "Content-Disposition",
      `inline; filename=carte-${s.matricule || studentId}.pdf`
    );
    res.setHeader("Content-Type", "application/pdf");

    const doc = new PDFDocument({ size: "A4", margin: 40 });
    doc.pipe(res);

    // Taille carte type ID-1 ~ 86 x 54 mm ≈ 244 x 153 points
    const cardWidth = 244;
    const cardHeight = 153;
    const x = (doc.page.width - cardWidth) / 2;
    const y = 140;

    // Fond de carte
    doc
      .roundedRect(x, y, cardWidth, cardHeight, 12)
      .fill("#f7fbff")
      .strokeColor("#26a69a")
      .lineWidth(1.5)
      .stroke();

    // Bandeau couleur haut
    doc
      .rect(x, y, cardWidth, 32)
      .fill("#26a69a");

    doc
      .fillColor("#ffffff")
      .font("Helvetica-Bold")
      .fontSize(12)
      .text("CARTE D'ÉTUDIANT", x + 10, y + 10, {
        width: cardWidth - 20,
      });

    // Bloc identité
    const innerX = x + 14;
    let innerY = y + 40;

    doc
      .font("Helvetica-Bold")
      .fontSize(10)
      .fillColor("#000000")
      .text(getFullName(s), innerX, innerY, {
        width: cardWidth - 120,
      });

    innerY += 18;
    doc
      .font("Helvetica")
      .fontSize(9)
      .text(`Matricule : ${s.matricule || "NON ATTRIBUÉ"}`, innerX, innerY);

    innerY += 14;
    const cycleLabel = getCycleLabel(s.cycle);
    const speciality =
      s.specialite ||
      s.option ||
      s.specialiteName ||
      s.optionName ||
      "………………";
    doc.text(`${cycleLabel}`, innerX, innerY);
    innerY += 14;
    doc.text(`Spécialité : ${speciality}`, innerX, innerY, {
      width: cardWidth - 120,
    });

    innerY += 14;
    doc.text(`Année acad. : ${s.academicYear || "………………"}`, innerX, innerY);

    innerY += 14;
    const birthDateText = s.birthDate || "………………";
    const birthPlace = s.birthPlace || "………………";
    doc.text(`Né(e) le : ${birthDateText} à ${birthPlace}`, innerX, innerY, {
      width: cardWidth - 120,
    });

    // Emplacement photo
    const photoSize = 70;
    const photoX = x + cardWidth - photoSize - 14;
    const photoY = y + 40;

    doc
      .rect(photoX, photoY, photoSize, photoSize)
      .strokeColor("#999999")
      .lineWidth(1)
      .dash(3, { space: 2 })
      .stroke()
      .undash();

    doc
      .fontSize(7)
      .fillColor("#777777")
      .text("Photo 4x4", photoX, photoY + photoSize / 2 - 5, {
        width: photoSize,
        align: "center",
      });

    // Code / QR (placeholder)
    doc
      .fontSize(7)
      .fillColor("#333333")
      .text(
        "Code de vérification :",
        innerX,
        y + cardHeight - 26,
        { width: cardWidth - 28 }
      );

    // Signature bas à droite
    doc
      .fontSize(8)
      .fillColor("#000000")
      .text("Le Directeur", x + cardWidth - 90, y + cardHeight - 26);

    doc.end();
  } catch (err) {
    console.error(err);
    res
      .status(err.statusCode || 500)
      .json({ error: err.message || "Erreur serveur" });
  }
});

/* ------------------------------------------------------------------ */
/*  BADGES ÉTUDIANT (4 par page A4)                                   */
/*  GET /documents/:studentId/badges                                  */
/* ------------------------------------------------------------------ */

router.get("/:studentId/badges", async (req, res) => {
  try {
    const studentId = req.params.studentId;
    const s = await loadStudent(studentId);

    res.setHeader(
      "Content-Disposition",
      `inline; filename=badges-${s.matricule || studentId}.pdf`
    );
    res.setHeader("Content-Type", "application/pdf");

    const doc = new PDFDocument({ size: "A4", margin: 40 });
    doc.pipe(res);

    const pageWidth = doc.page.width;
    const pageHeight = doc.page.height;

    // 2 colonnes x 2 lignes
    const cols = 2;
    const rows = 2;

    const gapX = 20;
    const gapY = 20;

    const badgeWidth = (pageWidth - 80 - gapX) / cols; // 40 margin each side
    const badgeHeight = (pageHeight - 80 - gapY) / rows;

    const cycleLabel = getCycleLabel(s.cycle);
    const speciality =
      s.specialite ||
      s.option ||
      s.specialiteName ||
      s.optionName ||
      "………………";

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const x = 40 + c * (badgeWidth + gapX);
        const y = 40 + r * (badgeHeight + gapY);

        // contour
        doc
          .roundedRect(x, y, badgeWidth, badgeHeight, 10)
          .strokeColor("#26a69a")
          .lineWidth(1)
          .stroke();

        // bandeau haut
        doc
          .rect(x, y, badgeWidth, 26)
          .fill("#26a69a");

        doc
          .font("Helvetica-Bold")
          .fontSize(10)
          .fillColor("#ffffff")
          .text("BADGE ÉTUDIANT", x + 8, y + 8, {
            width: badgeWidth - 16,
          });

        // contenu
        let yy = y + 34;
        const innerX = x + 10;

        doc
          .font("Helvetica-Bold")
          .fontSize(9)
          .fillColor("#000000")
          .text(getFullName(s), innerX, yy, {
            width: badgeWidth - 80,
          });

        yy += 16;
        doc
          .font("Helvetica")
          .fontSize(8)
          .text(`Matricule : ${s.matricule || "NON ATTRIBUÉ"}`, innerX, yy);

        yy += 12;
        doc.text(`${cycleLabel}`, innerX, yy);

        yy += 12;
        doc.text(`Spécialité : ${speciality}`, innerX, yy, {
          width: badgeWidth - 80,
        });

        yy += 12;
        doc.text(`Année : ${s.academicYear || "………………"}`, innerX, yy);

        // petit bloc photo
        const photoW = 50;
        const photoH = 60;
        const photoX = x + badgeWidth - photoW - 10;
        const photoY = y + 40;

        doc
          .rect(photoX, photoY, photoW, photoH)
          .strokeColor("#999999")
          .lineWidth(1)
          .dash(3, { space: 2 })
          .stroke()
          .undash();

        doc
          .fontSize(6)
          .fillColor("#777777")
          .text("Photo 4x4", photoX, photoY + photoH / 2 - 4, {
            width: photoW,
            align: "center",
          });

        // mini signature bas
        doc
          .fontSize(7)
          .fillColor("#000000")
          .text("IPMBTPE", innerX, y + badgeHeight - 18);
      }
    }

    doc.end();
  } catch (err) {
    console.error(err);
    res
      .status(err.statusCode || 500)
      .json({ error: err.message || "Erreur serveur" });
  }
});

module.exports = router;
