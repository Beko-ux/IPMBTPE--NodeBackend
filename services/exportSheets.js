// backend/services/exportSheets.js
const { google } = require('googleapis');
const admin = require('firebase-admin');
const fs = require('fs');
const path = require('path');
const axios = require('axios');

const keyPath = process.env.FIREBASE_KEY_PATH || './firebase-key.json';
const keyData = JSON.parse(fs.readFileSync(path.resolve(keyPath), 'utf8'));

const auth = new google.auth.GoogleAuth({
  credentials: keyData,
  scopes: ['https://www.googleapis.com/auth/spreadsheets'],
});

const sheets = google.sheets({ version: 'v4', auth });

/* ────────────────────────────────────────────────────────────── */
/* Helpers                                                        */
/* ────────────────────────────────────────────────────────────── */
function cleanStr(x) {
  return (x ?? "").toString().trim();
}

function normalizeAcademicYear(y) {
  const s = cleanStr(y);
  if (!s) return "";
  return s.replace(/[–—]/g, "-").replace(/\s*\/\s*/g, "-").replace(/\s*-\s*/g, "-");
}

/**
 * Construit l'ID d'une classe (format __) à partir des données d'un étudiant.
 * Copié de routes/classes.js.
 */
function buildClassDocIdFromStudent(student) {
  const filiere = cleanStr(student.filiere || "");
  const specialiteCode = cleanStr(student.specialiteCode || "");
  const optionCode = cleanStr(student.optionCode || "");
  const cycle = cleanStr(student.cycle || "");
  const studyYear = student.studyYear ?? "";
  return [
    filiere,
    specialiteCode,
    optionCode,
    cycle,
    cleanStr(studyYear),
  ].join("__").replace(/[\/\\]/g, "_");
}

/**
 * Nettoie un nom d'onglet (remplace les caractères interdits).
 */
function sanitizeSheetName(name) {
  return name.replace(/[^a-zA-Z0-9_\-]/g, "_").slice(0, 100);
}

/**
 * Vérifie si un onglet existe, le crée si nécessaire.
 */
async function ensureSheetExists(spreadsheetId, sheetName) {
  try {
    const res = await sheets.spreadsheets.get({ spreadsheetId });
    const sheetsList = res.data.sheets;
    const exists = sheetsList.some(s => s.properties.title === sheetName);
    if (!exists) {
      await sheets.spreadsheets.batchUpdate({
        spreadsheetId,
        resource: {
          requests: [{
            addSheet: {
              properties: { title: sheetName }
            }
          }]
        }
      });
      console.log(`✅ Onglet "${sheetName}" créé.`);
    }
  } catch (err) {
    console.error(`Erreur vérification/création onglet ${sheetName}:`, err.message);
    throw err;
  }
}

/**
 * Écrit un tableau de données dans une feuille spécifique (écrase l'ancien contenu)
 */
async function writeSheet(spreadsheetId, sheetName, rows) {
  if (!rows.length) return;
  await ensureSheetExists(spreadsheetId, sheetName);
  const range = `${sheetName}!A1`;
  try {
    await sheets.spreadsheets.values.clear({ spreadsheetId, range });
    await sheets.spreadsheets.values.update({
      spreadsheetId,
      range,
      valueInputOption: 'RAW',
      resource: { values: rows },
    });
    console.log(`✅ ${sheetName} : ${rows.length} lignes écrites.`);
  } catch (err) {
    console.error(`Erreur écriture feuille ${sheetName}:`, err.message);
    throw err;
  }
}

/* ────────────────────────────────────────────────────────────── */
/* Exports spécifiques                                             */
/* ────────────────────────────────────────────────────────────── */

async function exportStudentsToSheet(spreadsheetId) {
  const snap = await admin.firestore().collection('students').get();
  const students = [];
  snap.forEach(doc => {
    const d = doc.data();
    const filiere = d.filiere || '';
    const isIndustriel = filiere === 'Filières industrielles';
    // Pour l'affichage : optionCode pour les industriels, specialiteCode pour les autres
    const displaySpecialite = isIndustriel ? (d.optionCode || '') : (d.specialiteCode || '');
    students.push({
      id: doc.id,
      lastName: d.lastName || '',
      firstName: d.firstName || '',
      matricule: d.matricule || '',
      email: d.email || '',
      cycle: d.cycle || '',
      filiere,
      displaySpecialite,
      studyYear: d.studyYear || '',
      classId: buildClassDocIdFromStudent(d),
    });
  });

  // Ignorer les étudiants sans filière (classId vide)
  const validStudents = students.filter(s => s.filiere && s.classId);

  // Grouper par classId
  const groups = new Map();
  for (const s of validStudents) {
    if (!groups.has(s.classId)) groups.set(s.classId, []);
    groups.get(s.classId).push(s);
  }

  const header = ['ID', 'Nom', 'Prénom', 'Matricule', 'Email', 'Cycle', 'Filière', 'Spécialité', 'Année'];

  // Feuille par classe
  for (const [classId, classStudents] of groups) {
    const rows = [header];
    classStudents.forEach(s => {
      rows.push([
        s.id,
        s.lastName,
        s.firstName,
        s.matricule,
        s.email,
        s.cycle,
        s.filiere,
        s.displaySpecialite,
        s.studyYear,
      ]);
    });
    let sheetName = classId.replace(/__/g, '_');
    if (sheetName.length > 80) sheetName = sheetName.slice(0, 80);
    sheetName = sanitizeSheetName(sheetName);
    await writeSheet(spreadsheetId, sheetName, rows);
  }

  // Feuille récapitulative des classes
  const classRows = [['ClassId', 'Nombre d\'étudiants', 'Filière', 'Spécialité', 'Cycle', 'Année']];
  for (const [classId, classStudents] of groups) {
    const first = classStudents[0];
    classRows.push([
      classId,
      classStudents.length,
      first.filiere,
      first.displaySpecialite,
      first.cycle,
      first.studyYear,
    ]);
  }
  await writeSheet(spreadsheetId, 'classes', classRows);
}

async function exportSubjectsToSheet(spreadsheetId) {
  const snap = await admin.firestore().collection('subjects').get();
  const rows = [['ID', 'Code', 'Label', 'Crédits', 'Semestre', 'ModuleCode', 'ModuleLabel']];
  snap.forEach(doc => {
    const d = doc.data();
    if (d.isArchived) return;
    rows.push([
      doc.id,
      d.code || '',
      d.label || '',
      d.credits || '',
      d.semesterMode || '',
      d.moduleCode || '',
      d.moduleLabel || '',
    ]);
  });
  await writeSheet(spreadsheetId, 'subjects', rows);
}

async function exportClassSubjectsToSheet(spreadsheetId, academicYear) {
  const snap = await admin.firestore()
    .collection('class_subjects')
    .where('academicYear', '==', normalizeAcademicYear(academicYear))
    .get();
  const rows = [['ClassId', 'Code', 'Label', 'ModuleCode', 'ModuleLabel', 'Crédits', 'Semestre', 'Active']];
  snap.forEach(doc => {
    const d = doc.data();
    rows.push([
      d.classId || '',
      d.code || '',
      d.label || '',
      d.moduleCode || '',
      d.moduleLabel || '',
      d.credits ?? '',
      d.semesterMode || '',
      d.active ? 'Oui' : 'Non',
    ]);
  });
  await writeSheet(spreadsheetId, `class_subjects_${academicYear}`, rows);
}

async function exportNotesToSheet(spreadsheetId, academicYear, semester, examType, session) {
  const snap = await admin.firestore()
    .collection('notes')
    .where('academicYear', '==', normalizeAcademicYear(academicYear))
    .where('semester', '==', semester)
    .where('exam', '==', examType)
    .where('session', '==', session)
    .limit(50000)
    .get();

  const rows = [['StudentId', 'Matricule', 'ECUECode', 'Value']];
  for (const doc of snap.docs) {
    const d = doc.data();
    const studentId = d.studentId;
    let matricule = '';
    if (studentId) {
      const studentDoc = await admin.firestore().collection('students').doc(studentId).get();
      if (studentDoc.exists) matricule = studentDoc.data().matricule || '';
    }
    rows.push([studentId, matricule, d.subjectCode || '', d.value ?? '']);
  }
  const sheetName = `notes_${academicYear}_${semester}_${examType}_${session}`;
  await writeSheet(spreadsheetId, sheetName, rows);
}

async function exportMatrixToSheet(spreadsheetId, classId, academicYear, semester, session) {
  const url = `http://localhost:${process.env.PORT || 4000}/proces-verbal/matrix?academicYear=${academicYear}&classId=${encodeURIComponent(classId)}&semester=${semester}&session=${session}`;
  const response = await axios.get(url);
  const matrix = response.data;
  const students = matrix.students || [];
  const subjects = matrix.subjects || [];
  const values = matrix.values || {};

  const header = ['Matricule', 'Nom', ...subjects.map(s => s.code)];
  const rows = [header];
  students.forEach(student => {
    const sid = student.id;
    const row = [
      student.matricule || '',
      student.fullName || '',
      ...subjects.map(subj => {
        const noteObj = values[sid]?.[subj.code];
        return noteObj?.nf !== null && noteObj?.nf !== undefined ? noteObj.nf : '';
      }),
    ];
    rows.push(row);
  });
  const sheetName = `${classId.replace(/[^a-zA-Z0-9]/g, '_')}_${semester}_${session}`;
  await writeSheet(spreadsheetId, sheetName, rows);
}

module.exports = {
  exportStudentsToSheet,
  exportSubjectsToSheet,
  exportClassSubjectsToSheet,
  exportNotesToSheet,
  exportMatrixToSheet,
};