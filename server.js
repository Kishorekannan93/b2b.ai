require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const db = require('./services/db');
const ai = require('./services/ai');
const scraper = require('./services/scraper');
const mailer = require('./services/mailer');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json({ limit: '15mb' }));
app.use(express.static(path.join(__dirname, 'public')));

async function getEffectiveConfig() {
  const saved = await db.getSettings();
  return {
    geminiApiKey: saved.geminiApiKey || process.env.GEMINI_API_KEY || '',
    serperApiKey: saved.serperApiKey || process.env.SERPER_API_KEY || '',
    smtpHost: saved.smtpHost || process.env.SMTP_HOST || 'smtp.gmail.com',
    smtpPort: saved.smtpPort || process.env.SMTP_PORT || '587',
    smtpUser: saved.smtpUser || process.env.SMTP_USER || '',
    smtpPass: saved.smtpPass || process.env.SMTP_PASS || '',
    senderName: saved.senderName || process.env.SENDER_NAME || '',
    senderCompany: saved.senderCompany || process.env.SENDER_COMPANY || ''
  };
}

app.get('/api/settings', async (req, res) => {
  const cfg = await getEffectiveConfig();
  res.json({
    ...cfg,
    geminiApiKey: cfg.geminiApiKey ? '********' : '',
    serperApiKey: cfg.serperApiKey ? '********' : '',
    smtpPass: cfg.smtpPass ? '********' : '',
    hasGeminiKey: Boolean(cfg.geminiApiKey),
    hasSerperKey: Boolean(cfg.serperApiKey),
    hasSmtpPass: Boolean(cfg.smtpPass)
  });
});

app.post('/api/settings', async (req, res) => {
  const body = req.body || {};
  const patch = {};
  if (body.geminiApiKey && body.geminiApiKey !== '********') patch.geminiApiKey = body.geminiApiKey.trim();
  if (body.serperApiKey && body.serperApiKey !== '********') patch.serperApiKey = body.serperApiKey.trim();
  if (body.smtpHost !== undefined) patch.smtpHost = body.smtpHost.trim();
  if (body.smtpPort !== undefined) patch.smtpPort = String(body.smtpPort).trim();
  if (body.smtpUser !== undefined) patch.smtpUser = body.smtpUser.trim();
  if (body.smtpPass && body.smtpPass !== '********') patch.smtpPass = body.smtpPass.trim();
  if (body.senderName !== undefined) patch.senderName = body.senderName.trim();
  if (body.senderCompany !== undefined) patch.senderCompany = body.senderCompany.trim();

  await db.saveSettings(patch);
  res.json({ ok: true });
});

app.post('/api/suggest-industries', async (req, res) => {
  const { productScope } = req.body || {};
  if (!productScope) return res.status(400).json({ error: 'productScope is required' });
  const cfg = await getEffectiveConfig();
  const suggestions = await ai.suggestIndustries(productScope, cfg.geminiApiKey);
  res.json({ suggestions });
});

app.post('/api/discover', async (req, res) => {
  const {
    productScope,
    industry,
    location,
    maxResults = 6,
    useCustomTemplate = false,
    templateSubject = '',
    templateBody = '',
    oldCompanyName = ''
  } = req.body || {};
  if (!industry || !location || (!useCustomTemplate && !productScope)) {
    return res.status(400).json({ error: 'industry, location, and productScope (or custom template) are required' });
  }

  const cfg = await getEffectiveConfig();
  const existingLeads = await db.getLeads();
  const excludeNames = existingLeads.map(l => l.companyName);
  const limit = Math.min(Number(maxResults) || 6, 50);
  const searchResults = await scraper.searchCompanies(industry, location, limit, cfg.geminiApiKey, excludeNames, cfg.serperApiKey);

  const newLeads = [];
  for (const item of searchResults) {
    const scraped = await scraper.scrapeCompanyDetails(item.website);
    if (!scraped.reachable) continue; // Skip dead/parked websites only
    const companyName = (item.title || scraped.title || item.website).split('|')[0].split('-')[0].trim();
    let emails = scraped.emails || [];
    if (emails.length === 0 && cfg.serperApiKey) {
      emails = await scraper.searchEmailViaSerper(companyName, location, cfg.serperApiKey);
    }
    const email = emails[0] || '';
    const phone = item.phone || scraped.phones?.[0] || '';
    const summary = scraped.summary || item.snippet || '';

    const draft = useCustomTemplate
      ? ai.applyCustomTemplate({
          templateSubject,
          templateBody,
          oldCompanyName,
          newCompanyName: companyName
        })
      : await ai.generateOutreachEmail({
          productScope,
          companyName,
          companySummary: summary,
          industry,
          location,
          senderName: cfg.senderName,
          senderCompany: cfg.senderCompany,
          apiKey: cfg.geminiApiKey
        });

    newLeads.push({
      id: crypto.randomUUID(),
      companyName,
      website: item.website,
      email,
      allEmails: emails,
      phone,
      allPhones: scraped.phones,
      contactUrl: scraped.contactUrl || '',
      careersUrl: scraped.careersUrl || '',
      summary,
      industry,
      location,
      productScope: productScope || 'Custom Template',
      subject: draft.subject,
      body: draft.body,
      status: 'pending',
      createdAt: new Date().toISOString(),
      sentAt: null,
      error: null
    });
  }

  const added = await db.addLeads(newLeads);
  res.json({ added, totalFound: searchResults.length });
});

app.get('/api/leads', async (req, res) => {
  res.json({ leads: await db.getLeads() });
});

app.put('/api/leads/:id', async (req, res) => {
  const { id } = req.params;
  const { email, subject, body, companyName, waStatus, waSentAt } = req.body || {};
  const patch = {};
  if (email !== undefined) patch.email = email.trim();
  if (subject !== undefined) patch.subject = ai.cleanPlainText(subject);
  if (body !== undefined) patch.body = ai.cleanPlainText(body);
  if (companyName !== undefined) patch.companyName = companyName.trim();
  if (waStatus !== undefined) patch.waStatus = waStatus;
  if (waSentAt !== undefined) patch.waSentAt = waSentAt;

  const updated = await db.updateLead(id, patch);
  if (!updated) return res.status(404).json({ error: 'Lead not found' });
  res.json({ lead: updated });
});

app.delete('/api/leads/:id', async (req, res) => {
  await db.deleteLead(req.params.id);
  res.json({ ok: true });
});

app.post('/api/leads/bulk-delete', async (req, res) => {
  const { leadIds } = req.body || {};
  if (!Array.isArray(leadIds) || leadIds.length === 0) {
    return res.status(400).json({ error: 'leadIds array is required' });
  }
  await db.deleteLeads(leadIds);
  res.json({ ok: true });
});

app.post('/api/leads/:id/regenerate', async (req, res) => {
  const leads = await db.getLeads();
  const lead = leads.find(l => l.id === req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });

  const cfg = await getEffectiveConfig();
  const draft = await ai.generateOutreachEmail({
    productScope: req.body?.productScope || lead.productScope,
    companyName: lead.companyName,
    companySummary: lead.summary,
    industry: lead.industry,
    location: lead.location,
    senderName: cfg.senderName,
    senderCompany: cfg.senderCompany,
    apiKey: cfg.geminiApiKey
  });

  const updated = await db.updateLead(lead.id, { subject: draft.subject, body: draft.body });
  res.json({ lead: updated });
});

app.get('/api/resume', async (req, res) => {
  const settings = await db.getSettings();
  if (settings.resume && settings.resume.filename && settings.resume.dataBase64) {
    return res.json({ hasResume: true, filename: settings.resume.filename });
  }
  res.json({ hasResume: false, filename: '' });
});

app.post('/api/upload-resume', async (req, res) => {
  const { filename, dataBase64 } = req.body || {};
  if (!filename || !dataBase64) return res.status(400).json({ error: 'filename and dataBase64 required' });
  const safeName = filename.replace(/[^a-zA-Z0-9._-]/g, '_');
  await db.saveSettings({ resume: { filename: safeName, dataBase64 } });
  res.json({ ok: true, filename: safeName });
});

app.post('/api/send-bulk', async (req, res) => {
  const { leadIds } = req.body || {};
  if (!Array.isArray(leadIds) || leadIds.length === 0) {
    return res.status(400).json({ error: 'Select at least one lead to send.' });
  }

  const cfg = await getEffectiveConfig();
  if (!cfg.smtpUser || !cfg.smtpPass) {
    return res.status(400).json({ error: 'Please configure your SMTP Email & App Password in Settings first.' });
  }

  const allLeads = await db.getLeads();
  const results = [];

  let attachments = [];
  const savedSettings = await db.getSettings();
  if (savedSettings.resume && savedSettings.resume.filename && savedSettings.resume.dataBase64) {
    attachments = [{
      filename: savedSettings.resume.filename,
      content: Buffer.from(savedSettings.resume.dataBase64, 'base64')
    }];
  }

  for (const id of leadIds) {
    const lead = allLeads.find(l => l.id === id);
    if (!lead) continue;
    if (!lead.email) {
      const updated = await db.updateLead(id, { status: 'failed', error: 'No email address provided' });
      results.push(updated);
      continue;
    }

    try {
      await mailer.sendEmail({
        host: cfg.smtpHost,
        port: cfg.smtpPort,
        user: cfg.smtpUser,
        pass: cfg.smtpPass,
        fromName: cfg.senderName,
        to: lead.email,
        subject: ai.cleanPlainText(lead.subject),
        body: ai.cleanPlainText(lead.body),
        attachments
      });
      const updated = await db.updateLead(id, {
        status: 'sent',
        sentAt: new Date().toISOString(),
        error: null
      });
      results.push(updated);
    } catch (err) {
      const updated = await db.updateLead(id, {
        status: 'failed',
        error: err.message
      });
      results.push(updated);
    }
  }

  res.json({ results });
});

app.post('/api/chat', async (req, res) => {
  const { message, context, history } = req.body || {};
  if (!message) return res.status(400).json({ error: 'message is required' });
  const cfg = await getEffectiveConfig();
  const reply = await ai.chatAssistant(message, context, cfg.geminiApiKey, history || []);
  res.json({ reply });
});

app.get('/api/leads/:id/intel', async (req, res) => {
  const lead = (await db.getLeads()).find(l => l.id === req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  const cfg = await getEffectiveConfig();
  const intel = await ai.getCompanyIntel({
    companyName: lead.companyName,
    website: lead.website,
    location: lead.location,
    industry: lead.industry,
    apiKey: cfg.geminiApiKey
  });
  const headerLinks = [
    `Website: ${lead.website}`,
    lead.contactUrl ? `Contact Page: ${lead.contactUrl}` : null,
    lead.careersUrl ? `Careers Page: ${lead.careersUrl}` : null,
    lead.phone ? `Phone: ${lead.phone}` : null,
    lead.email ? `Email: ${lead.email}` : null
  ].filter(Boolean).join('\n');

  res.json({ companyName: lead.companyName, intel: `${headerLinks}\n\n${intel}` });
});

app.post('/api/match-jobs', async (req, res) => {
  const { resumeText, role, location, excludeUrls = [] } = req.body || {};
  if (!resumeText || !role || !location) {
    return res.status(400).json({ error: 'resumeText, role, and location are required' });
  }
  const cfg = await getEffectiveConfig();
  const excludeSet = new Set(excludeUrls);
  let jobs = [];

  if (cfg.serperApiKey) {
    try {
      const q = `(site:in.indeed.com OR site:linkedin.com/jobs) "${role}" "${location}"`;
      const sRes = await fetch('https://google.serper.dev/search', {
        method: 'POST',
        headers: { 'X-API-KEY': cfg.serperApiKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ q, num: 15, tbs: 'qdr:d15' })
      });
      if (sRes.ok) {
        const data = await sRes.json();
        for (const item of data.organic || []) {
          if (item.link && !excludeSet.has(item.link)) {
            jobs.push({
              company: item.link.includes('linkedin.com') ? 'LinkedIn Jobs (Last 15 Days)' : 'Indeed India (Last 15 Days)',
              title: item.title || role,
              matchReason: item.snippet || `Matches ${role} in ${location}`,
              applyUrl: item.link
            });
          }
        }
      }
    } catch {}
  }

  if (jobs.length === 0) {
    jobs = await ai.matchJobs({ resumeText, role, location, apiKey: cfg.geminiApiKey });
  }
  res.json({ jobs });
});

app.post('/api/voice-reply', async (req, res) => {
  const { customerSpeech, shopName, offerText, history = [] } = req.body || {};
  const cfg = await getEffectiveConfig();
  const prompt = `You are a friendly AI phone caller representing "${shopName || 'our shop'}".
Weekly Offer / Details: "${offerText || 'Special discounts this week'}".
Recent conversation: ${history.slice(-4).join(' | ')}
Customer just said: "${customerSpeech || 'Hello?'}"

Reply naturally in 1 to 2 short spoken sentences (plain text only, no asterisks, no markdown). Answer their question clearly based on the offer.`;

  let reply = `Hello! We are calling from ${shopName || 'our shop'} regarding our special offer: ${offerText || 'great discounts this week'}. Would you like to know more?`;
  if (cfg.geminiApiKey) {
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${encodeURIComponent(cfg.geminiApiKey)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] })
      });
      if (r.ok) {
        const data = await r.json();
        const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (text) reply = ai.cleanPlainText(text);
      }
    } catch {}
  }
  res.json({ reply });
});

app.get('/api/leads/:id/intel', async (req, res) => {
  const lead = db.getLeads().find(l => l.id === req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  const cfg = await getEffectiveConfig();
  const intel = await ai.getCompanyIntel({
    companyName: lead.companyName,
    website: lead.website,
    location: lead.location,
    industry: lead.industry,
    apiKey: cfg.geminiApiKey
  });
  const headerLinks = [
    `Website: ${lead.website}`,
    lead.contactUrl ? `Contact Page: ${lead.contactUrl}` : null,
    lead.careersUrl ? `Careers Page: ${lead.careersUrl}` : null,
    lead.phone ? `Phone: ${lead.phone}` : null,
    lead.email ? `Email: ${lead.email}` : null
  ].filter(Boolean).join('\n');

  res.json({ companyName: lead.companyName, intel: `${headerLinks}\n\n${intel}` });
});

app.post('/api/match-jobs', async (req, res) => {
  const { resumeText, role, location, excludeUrls = [] } = req.body || {};
  if (!resumeText || !role || !location) {
    return res.status(400).json({ error: 'resumeText, role, and location are required' });
  }
  const cfg = await getEffectiveConfig();
  const excludeSet = new Set(excludeUrls);
  let jobs = [];

  if (cfg.serperApiKey) {
    try {
      const q = `(site:in.indeed.com OR site:linkedin.com/jobs) "${role}" "${location}"`;
      const sRes = await fetch('https://google.serper.dev/search', {
        method: 'POST',
        headers: { 'X-API-KEY': cfg.serperApiKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ q, num: 15, tbs: 'qdr:d15' })
      });
      if (sRes.ok) {
        const data = await sRes.json();
        for (const item of data.organic || []) {
          if (item.link && !excludeSet.has(item.link)) {
            jobs.push({
              company: item.link.includes('linkedin.com') ? 'LinkedIn Jobs (Last 15 Days)' : 'Indeed India (Last 15 Days)',
              title: item.title || role,
              matchReason: item.snippet || `Matches ${role} in ${location}`,
              applyUrl: item.link
            });
          }
        }
      }
    } catch {}
  }

  if (jobs.length === 0) {
    jobs = await ai.matchJobs({ resumeText, role, location, apiKey: cfg.geminiApiKey });
  }
  res.json({ jobs });
});

app.post('/api/extract-pdf', async (req, res) => {
  const { dataBase64 } = req.body || {};
  if (!dataBase64) return res.status(400).json({ error: 'dataBase64 is required' });
  try {
    if (!global.DOMMatrix) global.DOMMatrix = class {};
    const pdfParse = require('pdf-parse');
    const buffer = Buffer.from(dataBase64, 'base64');
    let text = '';
    if (typeof pdfParse === 'function') {
      const parsed = await pdfParse(buffer);
      text = parsed.text || '';
    } else if (pdfParse && typeof pdfParse.PDFParse === 'function') {
      const parser = new pdfParse.PDFParse({ data: buffer });
      const parsed = await parser.getText();
      text = parsed.text || '';
    } else if (pdfParse && typeof pdfParse.default === 'function') {
      const parsed = await pdfParse.default(buffer);
      text = parsed.text || '';
    }
    res.json({ text: text.trim() });
  } catch (err) {
    res.status(500).json({ error: 'Failed to read PDF: ' + err.message });
  }
});

app.post('/api/tailor-resume', async (req, res) => {
  const { resumeText, jobDescription, adaptTechStack = true } = req.body || {};
  if (!resumeText || !jobDescription) {
    return res.status(400).json({ error: 'resumeText and jobDescription are required' });
  }
  const cfg = await getEffectiveConfig();
  const tailored = await ai.tailorResume({
    resumeText,
    jobDescription,
    adaptTechStack,
    apiKey: cfg.geminiApiKey
  });
  res.json({ tailored });
});

app.post('/api/import-contacts', async (req, res) => {
  const { rawText, subject = 'Business / Job Inquiry', body = '' } = req.body || {};
  if (!rawText) return res.status(400).json({ error: 'rawText is required' });

  const emailRegex = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
  const phoneRegex = /(?:\+91[\s-]?)?[6-9]\d{9}/g;

  const emails = Array.from(new Set(rawText.match(emailRegex) || []));
  const phones = Array.from(new Set((rawText.match(phoneRegex) || []).map(p => p.replace(/\s+/g, ''))));

  const newLeads = [];
  const maxLen = Math.max(emails.length, phones.length);
  for (let i = 0; i < maxLen; i++) {
    const email = emails[i] || '';
    const phone = phones[i] || '';
    const label = email ? email.split('@')[1] || email : phone;
    newLeads.push({
      id: crypto.randomUUID(),
      companyName: `Imported Contact (${label})`,
      website: `imported://${label}-${i}`,
      email,
      allEmails: email ? [email] : [],
      phone,
      allPhones: phone ? [phone] : [],
      summary: 'Imported from file',
      industry: 'Imported',
      location: '-',
      productScope: 'Imported',
      subject: ai.cleanPlainText(subject),
      body: ai.cleanPlainText(body || 'Hello,\n\nPlease find my details attached.\n\nBest regards'),
      status: 'pending',
      createdAt: new Date().toISOString(),
      sentAt: null,
      error: null
    });
  }

  const added = await db.addLeads(newLeads);
  res.json({ added, emailsFound: emails.length, phonesFound: phones.length });
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`B2B AI Outreach server running at http://localhost:${PORT}`);
  });
}

module.exports = app;
