// backend/routes/export.js
const express = require('express');
const {
  exportStudentsToSheet,
  exportSubjectsToSheet,
  exportClassSubjectsToSheet,
  exportNotesToSheet,
  exportMatrixToSheet,
} = require('../services/exportSheets');

const router = express.Router();

router.post('/students', async (req, res) => {
  const { spreadsheetId } = req.body;
  if (!spreadsheetId) return res.status(400).json({ error: 'spreadsheetId requis' });
  try {
    await exportStudentsToSheet(spreadsheetId);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/subjects', async (req, res) => {
  const { spreadsheetId } = req.body;
  if (!spreadsheetId) return res.status(400).json({ error: 'spreadsheetId requis' });
  try {
    await exportSubjectsToSheet(spreadsheetId);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/class-subjects', async (req, res) => {
  const { spreadsheetId, academicYear } = req.body;
  if (!spreadsheetId || !academicYear) return res.status(400).json({ error: 'spreadsheetId et academicYear requis' });
  try {
    await exportClassSubjectsToSheet(spreadsheetId, academicYear);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/notes', async (req, res) => {
  const { spreadsheetId, academicYear, semester, examType, session } = req.body;
  if (!spreadsheetId || !academicYear || !semester || !examType || !session) {
    return res.status(400).json({ error: 'Paramètres manquants' });
  }
  try {
    await exportNotesToSheet(spreadsheetId, academicYear, semester, examType, session);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/matrix', async (req, res) => {
  const { spreadsheetId, classId, academicYear, semester, session } = req.body;
  if (!spreadsheetId || !classId || !academicYear || !semester || !session) {
    return res.status(400).json({ error: 'Paramètres manquants' });
  }
  try {
    await exportMatrixToSheet(spreadsheetId, classId, academicYear, semester, session);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;