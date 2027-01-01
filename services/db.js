const fs = require('fs');
const path = require('path');
const { MongoClient } = require('mongodb');

const DATA_DIR = path.join(__dirname, '..', 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');

let mongoDb = null;
async function getMongo() {
  if (mongoDb) return mongoDb;
  const uri = process.env.MONGODB_URI;
  if (!uri) return null;
  const client = new MongoClient(uri);
  await client.connect();
  mongoDb = client.db(process.env.MONGODB_DB || 'b2b_ai');
  return mongoDb;
}

function ensureDb() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(DB_FILE)) fs.writeFileSync(DB_FILE, JSON.stringify({ leads: [], settings: {} }, null, 2));
}

function readLocal() {
  ensureDb();
  try { return JSON.parse(fs.readFileSync(DB_FILE, 'utf8')); } catch { return { leads: [], settings: {} }; }
}

function writeLocal(data) {
  ensureDb();
  fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2));
}

async function getLeads() {
  const m = await getMongo();
  if (m) return await m.collection('leads').find({}).sort({ createdAt: -1 }).toArray();
  return readLocal().leads || [];
}

async function addLeads(newLeads) {
  const m = await getMongo();
  if (m) {
    const col = m.collection('leads');
    const existing = await col.find({}, { projection: { website: 1 } }).toArray();
    const existingUrls = new Set(existing.map(l => l.website));
    const toInsert = [];
    for (const lead of newLeads) {
      if (!existingUrls.has(lead.website)) {
        existingUrls.add(lead.website);
        toInsert.push(lead);
      }
    }
    if (toInsert.length > 0) await col.insertMany(toInsert);
    return toInsert;
  }
  const db = readLocal();
  const existingUrls = new Set(db.leads.map(l => l.website));
  const added = [];
  for (const lead of newLeads) {
    if (!existingUrls.has(lead.website)) {
      db.leads.unshift(lead);
      existingUrls.add(lead.website);
      added.push(lead);
    }
  }
  writeLocal(db);
  return added;
}

async function updateLead(id, patch) {
  const m = await getMongo();
  if (m) {
    await m.collection('leads').updateOne({ id }, { $set: patch });
    return await m.collection('leads').findOne({ id });
  }
  const db = readLocal();
  const idx = db.leads.findIndex(l => l.id === id);
  if (idx === -1) return null;
  db.leads[idx] = { ...db.leads[idx], ...patch };
  writeLocal(db);
  return db.leads[idx];
}

async function deleteLead(id) {
  const m = await getMongo();
  if (m) { await m.collection('leads').deleteOne({ id }); return; }
  const db = readLocal();
  db.leads = db.leads.filter(l => l.id !== id);
  writeLocal(db);
}

async function deleteLeads(ids) {
  const m = await getMongo();
  if (m) { await m.collection('leads').deleteMany({ id: { $in: ids } }); return; }
  const db = readLocal();
  const idSet = new Set(ids);
  db.leads = db.leads.filter(l => !idSet.has(l.id));
  writeLocal(db);
}

async function getSettings() {
  const m = await getMongo();
  if (m) {
    const doc = await m.collection('settings').findOne({ _id: 'app_settings' });
    return doc || {};
  }
  return readLocal().settings || {};
}

async function saveSettings(settings) {
  const m = await getMongo();
  if (m) {
    await m.collection('settings').updateOne({ _id: 'app_settings' }, { $set: settings }, { upsert: true });
    return await getSettings();
  }
  const db = readLocal();
  db.settings = { ...db.settings, ...settings };
  writeLocal(db);
  return db.settings;
}

module.exports = { getLeads, addLeads, updateLead, deleteLead, deleteLeads, getSettings, saveSettings };
