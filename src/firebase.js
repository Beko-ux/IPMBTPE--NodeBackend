// src/firebase.js
const admin = require('firebase-admin');
const fs = require('fs');
const path = require('path');

const keyPath = process.env.FIREBASE_KEY_PATH || './firebase-key.json';

// Charge proprement la clé service account
const serviceAccount = JSON.parse(
  fs.readFileSync(path.resolve(keyPath), 'utf8')
);

if (!admin.apps.length) {
  admin.initializeApp({
    credential: admin.credential.cert(serviceAccount),
  });
}

const db = admin.firestore();
const FieldValue = admin.firestore.FieldValue;

module.exports = { admin, db, FieldValue };
