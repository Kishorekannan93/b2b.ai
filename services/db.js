const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '..', 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');

function ensureDb() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(DB_FILE)) {
    fs.writeFileSync(DB_FILE, JSON.stringify({ leads: [], settings: {} }, null, 2));
  }
}

function readDb() {
  ensureDb();
  try {
    return JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  } catch {
    return { leads: [], settings: {} };
  }
}

function writeDb(data) {
  ensureDb();
  fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2));
}

function getLeads() {
  return readDb().leads || [];
}

function addLeads(newLeads) {
  const db = readDb();
  const existingUrls = new Set(db.leads.map(l => l.website));
  const added = [];
  for (const lead of newLeads) {
    if (!existingUrls.has(lead.website)) {
      db.leads.unshift(lead);
      existingUrls.add(lead.website);
      added.push(lead);
    }
  }
  writeDb(db);
  return added;
}

function updateLead(id, patch) {
  const db = readDb();
  const idx = db.leads.findIndex(l => l.id === id);
  if (idx === -1) return null;
  db.leads[idx] = { ...db.leads[idx], ...patch };
  writeDb(db);
  return db.leads[idx];
}

function deleteLead(id) {
  const db = readDb();
  db.leads = db.leads.filter(l => l.id !== id);
  writeDb(db);
}

function deleteLeads(ids) {
  const db = readDb();
  const idSet = new Set(ids);
  db.leads = db.leads.filter(l => !idSet.has(l.id));
  writeDb(db);
}

function getSettings() {
  return readDb().settings || {};
}

function saveSettings(settings) {
  const db = readDb();
  db.settings = { ...db.settings, ...settings };
  writeDb(db);
  return db.settings;
}

module.exports = {
  getLeads,
  addLeads,
  updateLead,
  deleteLead,
  deleteLeads,
  getSettings,
  saveSettings
};
