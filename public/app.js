let leads = [];
let selectedIds = new Set();

// Mobile menu toggle
const menuToggle = document.getElementById('menu-toggle');
const navTabs = document.getElementById('nav-tabs');
if (menuToggle && navTabs) {
  menuToggle.addEventListener('click', () => navTabs.classList.toggle('open'));
}

// Tab switching
document.querySelectorAll('.tab-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById(`tab-${btn.dataset.tab}`).classList.add('active');
    if (navTabs) navTabs.classList.remove('open');
  });
});

async function loadLeads() {
  const res = await fetch('/api/leads');
  const data = await res.json();
  leads = data.leads || [];
  renderLeads();
  renderTracking();
}

function renderLeads() {
  const container = document.getElementById('leads-list');
  const pendingCount = leads.filter(l => l.status === 'pending').length;
  document.getElementById('badge-pending').textContent = pendingCount;

  if (leads.length === 0) {
    container.innerHTML = '<div class="card"><p class="muted">No leads yet. Go to "Discover & Draft" to find companies.</p></div>';
    return;
  }

  container.innerHTML = leads.map(lead => `
    <div class="lead-card">
      <div class="lead-header">
        <div class="lead-title">
          <input type="checkbox" class="lead-check" data-id="${lead.id}" ${selectedIds.has(lead.id) ? 'checked' : ''} />
          <div>
            <strong>${escapeHtml(lead.companyName)}</strong>
            <div class="lead-meta">
              Email: <strong>${lead.email ? escapeHtml(lead.email) : '<span style="color:var(--danger)">Not found — click Edit to add</span>'}</strong>
              | Phone: <strong>${lead.phone ? escapeHtml(lead.phone) : 'N/A'}</strong>
              | <a href="${escapeHtml(lead.website)}" target="_blank" style="color:var(--primary)">Website</a>
              | ${escapeHtml(lead.industry)} (${escapeHtml(lead.location)})
            </div>
          </div>
        </div>
        <span class="pill ${lead.status}">${lead.status}</span>
        ${lead.waStatus === 'sent' ? '<span class="pill sent" style="margin-left:4px;">WA SENT</span>' : ''}
      </div>
      <div class="lead-preview"><strong>Subject:</strong> ${escapeHtml(lead.subject)}\n\n${escapeHtml(lead.body)}</div>
      <div class="lead-actions">
        <button class="btn btn-secondary btn-sm" onclick="openEditModal('${lead.id}')">Edit Email / Content</button>
        <button class="btn btn-outline btn-sm" onclick="openIntelModal('${lead.id}')">History / 10 Details</button>
        ${lead.phone ? `<button class="btn btn-outline btn-sm" onclick="openWhatsAppDraft('${lead.id}')">${lead.waStatus === 'sent' ? 'WA Already Done (Resend)' : 'WhatsApp Draft'}</button>` : ''}
        <button class="btn btn-outline btn-sm" onclick="regenerateLead('${lead.id}')">Regenerate AI</button>
        <button class="btn btn-danger btn-sm" onclick="deleteLead('${lead.id}')">Delete</button>
      </div>
    </div>
  `).join('');

  document.querySelectorAll('.lead-check').forEach(cb => {
    cb.addEventListener('change', e => {
      if (e.target.checked) selectedIds.add(e.target.dataset.id);
      else selectedIds.delete(e.target.dataset.id);
      updateSelectedCount();
    });
  });
  updateSelectedCount();
}

function updateSelectedCount() {
  document.getElementById('selected-count').textContent = `${selectedIds.size} selected`;
}

document.getElementById('select-all-leads').addEventListener('change', e => {
  if (e.target.checked) {
    leads.filter(l => l.status === 'pending').forEach(l => selectedIds.add(l.id));
  } else {
    selectedIds.clear();
  }
  renderLeads();
});

function renderTracking() {
  document.getElementById('stat-total').textContent = leads.length;
  document.getElementById('stat-sent').textContent = leads.filter(l => l.status === 'sent').length;
  document.getElementById('stat-pending').textContent = leads.filter(l => l.status === 'pending').length;
  document.getElementById('stat-failed').textContent = leads.filter(l => l.status === 'failed').length;

  const tbody = document.getElementById('tracking-tbody');
  tbody.innerHTML = leads.map(l => `
    <tr>
      <td>${escapeHtml(l.companyName)}</td>
      <td>${escapeHtml(l.email || '-')}</td>
      <td>${escapeHtml(l.industry)} / ${escapeHtml(l.location)}</td>
      <td><span class="pill ${l.status}">${l.status}</span>${l.error ? `<div style="font-size:0.75rem;color:var(--danger)">${escapeHtml(l.error)}</div>` : ''}</td>
      <td>${l.sentAt ? new Date(l.sentAt).toLocaleString() : '-'}</td>
    </tr>
  `).join('');
}

// Suggest Industries
document.getElementById('btn-suggest-industries').addEventListener('click', async () => {
  const productScope = document.getElementById('productScope').value.trim();
  if (!productScope) return alert('Please enter your product scope first.');
  const box = document.getElementById('industry-suggestions');
  box.innerHTML = '<span class="muted">Thinking...</span>';

  const res = await fetch('/api/suggest-industries', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ productScope })
  });
  const data = await res.json();
  box.innerHTML = (data.suggestions || []).map(s =>
    `<button class="chip" onclick="selectIndustry('${escapeHtml(s.keyword || s.industry)}')">${escapeHtml(s.industry)}</button>`
  ).join('');
});

window.selectIndustry = function(val) {
  document.getElementById('industry').value = val;
};

// Custom Template Toggle
document.getElementById('use-custom-template').addEventListener('change', e => {
  document.getElementById('custom-template-box').classList.toggle('hidden', !e.target.checked);
});

// Discover Leads
document.getElementById('btn-discover').addEventListener('click', async () => {
  const productScope = document.getElementById('productScope').value.trim();
  const industry = document.getElementById('industry').value.trim();
  const location = document.getElementById('location').value.trim();
  const maxResults = document.getElementById('maxResults').value;
  const useCustomTemplate = document.getElementById('use-custom-template').checked;
  const templateBody = document.getElementById('tpl-body').value.trim();

  if (!industry || !location || (!useCustomTemplate && !productScope)) {
    return alert('Please fill in Target Industry, Location, and Product Scope (or Custom Template).');
  }

  const statusEl = document.getElementById('discover-status');
  statusEl.textContent = 'Searching new companies & scraping emails/phones... Please wait.';

  try {
    const res = await fetch('/api/discover', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        productScope,
        industry,
        location,
        maxResults,
        useCustomTemplate,
        templateBody
      })
    });
    const data = await res.json();
    const foundCount = data.added?.length || 0;
    statusEl.textContent = foundCount < Number(maxResults)
      ? `Completed! Found ${foundCount} new unique companies (requested ${maxResults}). Check "Review & Send" tab.`
      : `Done! Found ${foundCount} new companies. Check "Review & Send" tab.`;
    await loadLeads();

// Company Intel / History Modal
window.openIntelModal = async function(id) {
  document.getElementById('intel-title').textContent = 'Company History & 10 Key Details';
  document.getElementById('intel-body').textContent = 'Fetching company history, founded year & AmbitionBox-style reviews...';
  document.getElementById('intel-modal').classList.remove('hidden');

  const res = await fetch(`/api/leads/${id}/intel`);
  const data = await res.json();
  document.getElementById('intel-title').textContent = `${data.companyName || 'Company'} — 10 Key Details`;
  document.getElementById('intel-body').textContent = data.intel || 'No details found.';
};

document.getElementById('btn-close-intel').addEventListener('click', () => {
  document.getElementById('intel-modal').classList.add('hidden');
});

// Show Selected Phone Numbers
document.getElementById('btn-show-phones').addEventListener('click', () => {
  const targetLeads = selectedIds.size > 0 ? leads.filter(l => selectedIds.has(l.id)) : leads;
  const lines = targetLeads.map(l => `${l.companyName}: ${l.phone || 'Not found on website'}`);
  document.getElementById('phones-body').textContent = lines.length ? lines.join('\n') : 'No leads available.';
  document.getElementById('phones-modal').classList.remove('hidden');
});

document.getElementById('btn-close-phones').addEventListener('click', () => {
  document.getElementById('phones-modal').classList.add('hidden');
});

// Resume Upload & Status
async function loadResumeStatus() {
  const res = await fetch('/api/resume');
  const data = await res.json();
  document.getElementById('resume-status').textContent = data.hasResume
    ? `Attached: ${data.filename}`
    : 'No resume attached';
}
loadResumeStatus();

document.getElementById('resume-upload').addEventListener('change', e => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async () => {
    const base64 = reader.result.split(',')[1];
    const res = await fetch('/api/upload-resume', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filename: file.name, dataBase64: base64 })
    });
    const data = await res.json();
    if (data.ok) {
      document.getElementById('resume-status').textContent = `Attached: ${data.filename}`;
      alert(`Resume "${data.filename}" attached! It will be sent with your emails.`);
    }
  };
  reader.readAsDataURL(file);
});

window.openWhatsAppDraft = async function(id) {
  const lead = leads.find(l => l.id === id);
  if (!lead || !lead.phone) return alert('No phone number available for this lead.');
  let num = lead.phone.replace(/[^\d]/g, '');
  if (num.length === 10) num = '91' + num;

  // Check if this phone number was already messaged on WhatsApp
  const alreadyDone = leads.some(l => l.waStatus === 'sent' && l.phone && l.phone.replace(/[^\d]/g, '').endsWith(num.slice(-10)));
  if (alreadyDone && lead.waStatus !== 'sent') {
    if (!confirm(`WhatsApp message already sent to ${lead.phone}. Send again?`)) return;
  }

  const text = `${lead.subject}\n\n${lead.body}`;
  window.open(`https://wa.me/${num}?text=${encodeURIComponent(text)}`, '_blank');

  await fetch(`/api/leads/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ waStatus: 'sent', waSentAt: new Date().toISOString() })
  });
  await loadLeads();
};

// Import Contacts (.txt / .csv)
document.getElementById('contacts-upload').addEventListener('change', e => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async () => {
    const rawText = reader.result;
    const defaultBody = document.getElementById('tpl-body')?.value.trim() || '';
    const res = await fetch('/api/import-contacts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rawText, body: defaultBody })
    });
    const data = await res.json();
    alert(`Imported ${data.added?.length || 0} contacts (${data.emailsFound} emails, ${data.phonesFound} phones).`);
    await loadLeads();
  };
  reader.readAsText(file);
});

// Upload Old Resume PDF for ATS Tailor
document.getElementById('ats-pdf-upload').addEventListener('change', e => {
  const file = e.target.files[0];
  if (!file) return;
  const statusEl = document.getElementById('ats-pdf-status');
  statusEl.textContent = 'Reading PDF...';
  const reader = new FileReader();
  reader.onload = async () => {
    const base64 = reader.result.split(',')[1];
    const res = await fetch('/api/extract-pdf', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dataBase64: base64 })
    });
    const data = await res.json();
    if (data.text) {
      document.getElementById('ats-resume-input').value = data.text;
      statusEl.textContent = `Loaded: ${file.name}`;
    } else {
      statusEl.textContent = data.error || 'Could not extract text from PDF.';
    }
  };
  reader.readAsDataURL(file);
});

// ATS Resume Tailor & Instant PDF
document.getElementById('btn-tailor-resume').addEventListener('click', async () => {
  const resumeText = document.getElementById('ats-resume-input').value.trim();
  const jobDescription = document.getElementById('ats-jd-input').value.trim();
  const adaptTechStack = document.getElementById('ats-adapt-tech').checked;
  if (!resumeText || !jobDescription) return alert('Please paste both your Base Resume and Target Job Description.');

  const btn = document.getElementById('btn-tailor-resume');
  btn.textContent = 'Tailoring Resume...';
  btn.disabled = true;

  try {
    const res = await fetch('/api/tailor-resume', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ resumeText, jobDescription, adaptTechStack })
    });
    const data = await res.json();
    const r = data.tailored;
    const linkify = (str) => {
      let s = escapeHtml(str);
      s = s.replace(/(https?:\/\/[^\s|<]+)/g, '<a href="$1" target="_blank" style="color:#1e40af;text-decoration:underline;">$1</a>');
      s = s.replace(/(^|\s)((?:linkedin\.com|github\.com|kishorekannan93\.github\.io|winstagr\.netlify\.app)[^\s|<]*)/g, '$1<a href="https://$2" target="_blank" style="color:#1e40af;text-decoration:underline;">$2</a>');
      s = s.replace(/([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/g, '<a href="mailto:$1" style="color:#1e40af;text-decoration:underline;">$1</a>');
      return s;
    };

    const skillsHtml = Array.isArray(r.skills)
      ? `<ul style="margin:4px 0 8px 18px;padding:0;">${r.skills.map(s => `<li><strong>${escapeHtml(s.category)}:</strong> ${escapeHtml(s.items)}</li>`).join('')}</ul>`
      : `<p>${escapeHtml(r.skills)}</p>`;

    const expHtml = (r.experience || []).map(e => `
      <div style="margin-bottom:8px;">
        <div style="display:flex;justify-content:space-between;font-weight:700;">
          <span>${escapeHtml(e.role)}${e.company ? ' | ' + escapeHtml(e.company) : ''}</span>
          <span style="font-style:italic;font-weight:400;">${escapeHtml(e.dates)}</span>
        </div>
        <ul style="margin:3px 0 0 18px;padding:0;">${(e.bullets || []).map(b => `<li>${linkify(b)}</li>`).join('')}</ul>
      </div>
    `).join('');

    const projHtml = (r.projects || []).map(p => `
      <div style="margin-bottom:7px;">
        <div style="font-weight:700;">${escapeHtml(p.title)}</div>
        <ul style="margin:2px 0 0 18px;padding:0;">${(p.bullets || []).map(b => `<li>${linkify(b)}</li>`).join('')}</ul>
      </div>
    `).join('');

    const edu = r.education || {};
    const html = `
      <div style="font-family:'Segoe UI',Arial,sans-serif;color:#111;font-size:10pt;line-height:1.35;">
        <div style="text-align:center;margin-bottom:8px;">
          <div style="font-size:16pt;font-weight:800;color:#1e3a8a;letter-spacing:0.5px;">${escapeHtml(r.name)}</div>
          <div style="font-size:9.5pt;font-weight:600;margin:2px 0;">${escapeHtml(r.titleLine || '')}</div>
          <div style="font-size:8.8pt;color:#1e40af;">${linkify(r.contactLine || '')}</div>
        </div>
        <div style="font-size:10pt;font-weight:800;color:#1e3a8a;border-bottom:1.5px solid #1e3a8a;padding-bottom:2px;margin:8px 0 5px;">PROFESSIONAL SUMMARY</div>
        <p style="margin:0 0 6px;">${escapeHtml(r.summary)}</p>
        <div style="font-size:10pt;font-weight:800;color:#1e3a8a;border-bottom:1.5px solid #1e3a8a;padding-bottom:2px;margin:8px 0 5px;">TECHNICAL SKILLS</div>
        ${skillsHtml}
        <div style="font-size:10pt;font-weight:800;color:#1e3a8a;border-bottom:1.5px solid #1e3a8a;padding-bottom:2px;margin:8px 0 5px;">PROFESSIONAL EXPERIENCE</div>
        ${expHtml}
        <div style="font-size:10pt;font-weight:800;color:#1e3a8a;border-bottom:1.5px solid #1e3a8a;padding-bottom:2px;margin:8px 0 5px;">PROJECTS</div>
        ${projHtml}
        <div style="font-size:10pt;font-weight:800;color:#1e3a8a;border-bottom:1.5px solid #1e3a8a;padding-bottom:2px;margin:8px 0 5px;">EDUCATION</div>
        <div style="display:flex;justify-content:space-between;font-weight:700;">
          <span>${escapeHtml(edu.degree || '')}</span>
          <span style="font-style:italic;font-weight:400;">${escapeHtml(edu.dates || '')}</span>
        </div>
        <div style="font-size:9pt;">${escapeHtml(edu.details || '')}</div>
      </div>
    `;
    document.getElementById('ats-preview-content').innerHTML = html;
    document.getElementById('ats-preview-card').classList.remove('hidden');
    document.getElementById('btn-download-ats-pdf').classList.remove('hidden');
  } finally {
    btn.textContent = 'Generate ATS Resume';
    btn.disabled = false;
  }
});

document.getElementById('btn-download-ats-pdf').addEventListener('click', () => {
  const content = document.getElementById('ats-preview-content').innerHTML;
  const win = window.open('', '_blank');
  win.document.write(`<html><head><title>Resume</title><style>@page{size:A4;margin:0;}@media print{body{-webkit-print-color-adjust:exact;}}body{margin:0;padding:0.2in 0.3in;font-family:'Segoe UI',Arial,sans-serif;font-size:7.8pt;line-height:1.15;color:#111;}</style></head><body>${content}</body></html>`);
  win.document.close();
  win.focus();
  win.print();
});

// Job Matcher (Last 15 Days, No Duplicates)
const seenJobUrls = [];
document.getElementById('btn-match-jobs').addEventListener('click', async () => {
  const resumeText = document.getElementById('job-resume').value.trim();
  const role = document.getElementById('job-role').value.trim();
  const location = document.getElementById('job-location').value.trim();
  if (!resumeText || !role || !location) return alert('Fill in Resume, Target Role, and Location.');

  const box = document.getElementById('jobs-results');
  box.innerHTML = '<div class="card"><p class="muted">Finding matching jobs from last 15 days...</p></div>';

  const res = await fetch('/api/match-jobs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ resumeText, role, location, excludeUrls: seenJobUrls })
  });
  const data = await res.json();
  const jobs = data.jobs || [];
  jobs.forEach(j => { if (j.applyUrl) seenJobUrls.push(j.applyUrl); });
  box.innerHTML = jobs.length === 0
    ? '<div class="card"><p class="muted">No more new jobs found in the last 15 days.</p></div>'
    : jobs.map(j => `
    <div class="lead-card">
      <div class="lead-header">
        <div>
          <strong>${escapeHtml(j.title)}</strong>
          <div class="lead-meta">${escapeHtml(j.company)}</div>
        </div>
        <a href="${escapeHtml(j.applyUrl)}" target="_blank" class="btn btn-primary btn-sm">View / Apply</a>
      </div>
      <p style="font-size:0.9rem;">${escapeHtml(j.matchReason)}</p>
    </div>
  `).join('');
});
  } catch (err) {
    statusEl.textContent = 'Error discovering leads: ' + err.message;
  }
});

// Edit Modal
window.openEditModal = function(id) {
  const lead = leads.find(l => l.id === id);
  if (!lead) return;
  document.getElementById('edit-lead-id').value = lead.id;
  document.getElementById('edit-company').value = lead.companyName;
  document.getElementById('edit-email').value = lead.email || '';
  document.getElementById('edit-subject').value = lead.subject;
  document.getElementById('edit-body').value = lead.body;
  document.getElementById('edit-modal').classList.remove('hidden');
};

document.getElementById('btn-close-edit').addEventListener('click', () => {
  document.getElementById('edit-modal').classList.add('hidden');
});

document.getElementById('btn-save-edit').addEventListener('click', async () => {
  const id = document.getElementById('edit-lead-id').value;
  await fetch(`/api/leads/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      companyName: document.getElementById('edit-company').value,
      email: document.getElementById('edit-email').value,
      subject: document.getElementById('edit-subject').value,
      body: document.getElementById('edit-body').value
    })
  });
  document.getElementById('edit-modal').classList.add('hidden');
  await loadLeads();

// Company Intel / History Modal
window.openIntelModal = async function(id) {
  document.getElementById('intel-title').textContent = 'Company History & 10 Key Details';
  document.getElementById('intel-body').textContent = 'Fetching company history, founded year & AmbitionBox-style reviews...';
  document.getElementById('intel-modal').classList.remove('hidden');

  const res = await fetch(`/api/leads/${id}/intel`);
  const data = await res.json();
  document.getElementById('intel-title').textContent = `${data.companyName || 'Company'} — 10 Key Details`;
  document.getElementById('intel-body').textContent = data.intel || 'No details found.';
};

document.getElementById('btn-close-intel').addEventListener('click', () => {
  document.getElementById('intel-modal').classList.add('hidden');
});

// Show Selected Phone Numbers
document.getElementById('btn-show-phones').addEventListener('click', () => {
  const targetLeads = selectedIds.size > 0 ? leads.filter(l => selectedIds.has(l.id)) : leads;
  const lines = targetLeads.map(l => `${l.companyName}: ${l.phone || 'Not found on website'}`);
  document.getElementById('phones-body').textContent = lines.length ? lines.join('\n') : 'No leads available.';
  document.getElementById('phones-modal').classList.remove('hidden');
});

document.getElementById('btn-close-phones').addEventListener('click', () => {
  document.getElementById('phones-modal').classList.add('hidden');
});

// Resume Upload & Status
async function loadResumeStatus() {
  const res = await fetch('/api/resume');
  const data = await res.json();
  document.getElementById('resume-status').textContent = data.hasResume
    ? `Attached: ${data.filename}`
    : 'No resume attached';
}
loadResumeStatus();

document.getElementById('resume-upload').addEventListener('change', e => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async () => {
    const base64 = reader.result.split(',')[1];
    const res = await fetch('/api/upload-resume', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filename: file.name, dataBase64: base64 })
    });
    const data = await res.json();
    if (data.ok) {
      document.getElementById('resume-status').textContent = `Attached: ${data.filename}`;
      alert(`Resume "${data.filename}" attached! It will be sent with your emails.`);
    }
  };
  reader.readAsDataURL(file);
});

window.openWhatsAppDraft = async function(id) {
  const lead = leads.find(l => l.id === id);
  if (!lead || !lead.phone) return alert('No phone number available for this lead.');
  let num = lead.phone.replace(/[^\d]/g, '');
  if (num.length === 10) num = '91' + num;

  // Check if this phone number was already messaged on WhatsApp
  const alreadyDone = leads.some(l => l.waStatus === 'sent' && l.phone && l.phone.replace(/[^\d]/g, '').endsWith(num.slice(-10)));
  if (alreadyDone && lead.waStatus !== 'sent') {
    if (!confirm(`WhatsApp message already sent to ${lead.phone}. Send again?`)) return;
  }

  const text = `${lead.subject}\n\n${lead.body}`;
  window.open(`https://wa.me/${num}?text=${encodeURIComponent(text)}`, '_blank');

  await fetch(`/api/leads/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ waStatus: 'sent', waSentAt: new Date().toISOString() })
  });
  await loadLeads();
};

// Import Contacts (.txt / .csv)
document.getElementById('contacts-upload').addEventListener('change', e => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async () => {
    const rawText = reader.result;
    const defaultBody = document.getElementById('tpl-body')?.value.trim() || '';
    const res = await fetch('/api/import-contacts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rawText, body: defaultBody })
    });
    const data = await res.json();
    alert(`Imported ${data.added?.length || 0} contacts (${data.emailsFound} emails, ${data.phonesFound} phones).`);
    await loadLeads();
  };
  reader.readAsText(file);
});

// Upload Old Resume PDF for ATS Tailor
document.getElementById('ats-pdf-upload').addEventListener('change', e => {
  const file = e.target.files[0];
  if (!file) return;
  const statusEl = document.getElementById('ats-pdf-status');
  statusEl.textContent = 'Reading PDF...';
  const reader = new FileReader();
  reader.onload = async () => {
    const base64 = reader.result.split(',')[1];
    const res = await fetch('/api/extract-pdf', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dataBase64: base64 })
    });
    const data = await res.json();
    if (data.text) {
      document.getElementById('ats-resume-input').value = data.text;
      statusEl.textContent = `Loaded: ${file.name}`;
    } else {
      statusEl.textContent = data.error || 'Could not extract text from PDF.';
    }
  };
  reader.readAsDataURL(file);
});

// ATS Resume Tailor & Instant PDF
document.getElementById('btn-tailor-resume').addEventListener('click', async () => {
  const resumeText = document.getElementById('ats-resume-input').value.trim();
  const jobDescription = document.getElementById('ats-jd-input').value.trim();
  const adaptTechStack = document.getElementById('ats-adapt-tech').checked;
  if (!resumeText || !jobDescription) return alert('Please paste both your Base Resume and Target Job Description.');

  const btn = document.getElementById('btn-tailor-resume');
  btn.textContent = 'Tailoring Resume...';
  btn.disabled = true;

  try {
    const res = await fetch('/api/tailor-resume', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ resumeText, jobDescription, adaptTechStack })
    });
    const data = await res.json();
    const r = data.tailored;
    const linkify = (str) => {
      let s = escapeHtml(str);
      s = s.replace(/(https?:\/\/[^\s|<]+)/g, '<a href="$1" target="_blank" style="color:#1e40af;text-decoration:underline;">$1</a>');
      s = s.replace(/(^|\s)((?:linkedin\.com|github\.com|kishorekannan93\.github\.io|winstagr\.netlify\.app)[^\s|<]*)/g, '$1<a href="https://$2" target="_blank" style="color:#1e40af;text-decoration:underline;">$2</a>');
      s = s.replace(/([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/g, '<a href="mailto:$1" style="color:#1e40af;text-decoration:underline;">$1</a>');
      return s;
    };

    const skillsHtml = Array.isArray(r.skills)
      ? `<ul style="margin:4px 0 8px 18px;padding:0;">${r.skills.map(s => `<li><strong>${escapeHtml(s.category)}:</strong> ${escapeHtml(s.items)}</li>`).join('')}</ul>`
      : `<p>${escapeHtml(r.skills)}</p>`;

    const expHtml = (r.experience || []).map(e => `
      <div style="margin-bottom:8px;">
        <div style="display:flex;justify-content:space-between;font-weight:700;">
          <span>${escapeHtml(e.role)}${e.company ? ' | ' + escapeHtml(e.company) : ''}</span>
          <span style="font-style:italic;font-weight:400;">${escapeHtml(e.dates)}</span>
        </div>
        <ul style="margin:3px 0 0 18px;padding:0;">${(e.bullets || []).map(b => `<li>${linkify(b)}</li>`).join('')}</ul>
      </div>
    `).join('');

    const projHtml = (r.projects || []).map(p => `
      <div style="margin-bottom:7px;">
        <div style="font-weight:700;">${escapeHtml(p.title)}</div>
        <ul style="margin:2px 0 0 18px;padding:0;">${(p.bullets || []).map(b => `<li>${linkify(b)}</li>`).join('')}</ul>
      </div>
    `).join('');

    const edu = r.education || {};
    const html = `
      <div style="font-family:'Segoe UI',Arial,sans-serif;color:#111;font-size:10pt;line-height:1.35;">
        <div style="text-align:center;margin-bottom:8px;">
          <div style="font-size:16pt;font-weight:800;color:#1e3a8a;letter-spacing:0.5px;">${escapeHtml(r.name)}</div>
          <div style="font-size:9.5pt;font-weight:600;margin:2px 0;">${escapeHtml(r.titleLine || '')}</div>
          <div style="font-size:8.8pt;color:#1e40af;">${linkify(r.contactLine || '')}</div>
        </div>
        <div style="font-size:10pt;font-weight:800;color:#1e3a8a;border-bottom:1.5px solid #1e3a8a;padding-bottom:2px;margin:8px 0 5px;">PROFESSIONAL SUMMARY</div>
        <p style="margin:0 0 6px;">${escapeHtml(r.summary)}</p>
        <div style="font-size:10pt;font-weight:800;color:#1e3a8a;border-bottom:1.5px solid #1e3a8a;padding-bottom:2px;margin:8px 0 5px;">TECHNICAL SKILLS</div>
        ${skillsHtml}
        <div style="font-size:10pt;font-weight:800;color:#1e3a8a;border-bottom:1.5px solid #1e3a8a;padding-bottom:2px;margin:8px 0 5px;">PROFESSIONAL EXPERIENCE</div>
        ${expHtml}
        <div style="font-size:10pt;font-weight:800;color:#1e3a8a;border-bottom:1.5px solid #1e3a8a;padding-bottom:2px;margin:8px 0 5px;">PROJECTS</div>
        ${projHtml}
        <div style="font-size:10pt;font-weight:800;color:#1e3a8a;border-bottom:1.5px solid #1e3a8a;padding-bottom:2px;margin:8px 0 5px;">EDUCATION</div>
        <div style="display:flex;justify-content:space-between;font-weight:700;">
          <span>${escapeHtml(edu.degree || '')}</span>
          <span style="font-style:italic;font-weight:400;">${escapeHtml(edu.dates || '')}</span>
        </div>
        <div style="font-size:9pt;">${escapeHtml(edu.details || '')}</div>
      </div>
    `;
    document.getElementById('ats-preview-content').innerHTML = html;
    document.getElementById('ats-preview-card').classList.remove('hidden');
    document.getElementById('btn-download-ats-pdf').classList.remove('hidden');
  } finally {
    btn.textContent = 'Generate ATS Resume';
    btn.disabled = false;
  }
});

document.getElementById('btn-download-ats-pdf').addEventListener('click', () => {
  const content = document.getElementById('ats-preview-content').innerHTML;
  const win = window.open('', '_blank');
  win.document.write(`<html><head><title>Resume</title><style>@page{size:A4;margin:0;}@media print{body{-webkit-print-color-adjust:exact;}}body{margin:0;padding:0.2in 0.3in;font-family:'Segoe UI',Arial,sans-serif;font-size:7.8pt;line-height:1.15;color:#111;}</style></head><body>${content}</body></html>`);
  win.document.close();
  win.focus();
  win.print();
});

// Job Matcher (Last 15 Days, No Duplicates)
const seenJobUrls = [];
document.getElementById('btn-match-jobs').addEventListener('click', async () => {
  const resumeText = document.getElementById('job-resume').value.trim();
  const role = document.getElementById('job-role').value.trim();
  const location = document.getElementById('job-location').value.trim();
  if (!resumeText || !role || !location) return alert('Fill in Resume, Target Role, and Location.');

  const box = document.getElementById('jobs-results');
  box.innerHTML = '<div class="card"><p class="muted">Finding matching jobs from last 15 days...</p></div>';

  const res = await fetch('/api/match-jobs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ resumeText, role, location, excludeUrls: seenJobUrls })
  });
  const data = await res.json();
  const jobs = data.jobs || [];
  jobs.forEach(j => { if (j.applyUrl) seenJobUrls.push(j.applyUrl); });
  box.innerHTML = jobs.length === 0
    ? '<div class="card"><p class="muted">No more new jobs found in the last 15 days.</p></div>'
    : jobs.map(j => `
    <div class="lead-card">
      <div class="lead-header">
        <div>
          <strong>${escapeHtml(j.title)}</strong>
          <div class="lead-meta">${escapeHtml(j.company)}</div>
        </div>
        <a href="${escapeHtml(j.applyUrl)}" target="_blank" class="btn btn-primary btn-sm">View / Apply</a>
      </div>
      <p style="font-size:0.9rem;">${escapeHtml(j.matchReason)}</p>
    </div>
  `).join('');
});
});

window.regenerateLead = async function(id) {
  await fetch(`/api/leads/${id}/regenerate`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  await loadLeads();

// Company Intel / History Modal
window.openIntelModal = async function(id) {
  document.getElementById('intel-title').textContent = 'Company History & 10 Key Details';
  document.getElementById('intel-body').textContent = 'Fetching company history, founded year & AmbitionBox-style reviews...';
  document.getElementById('intel-modal').classList.remove('hidden');

  const res = await fetch(`/api/leads/${id}/intel`);
  const data = await res.json();
  document.getElementById('intel-title').textContent = `${data.companyName || 'Company'} — 10 Key Details`;
  document.getElementById('intel-body').textContent = data.intel || 'No details found.';
};

document.getElementById('btn-close-intel').addEventListener('click', () => {
  document.getElementById('intel-modal').classList.add('hidden');
});

// Show Selected Phone Numbers
document.getElementById('btn-show-phones').addEventListener('click', () => {
  const targetLeads = selectedIds.size > 0 ? leads.filter(l => selectedIds.has(l.id)) : leads;
  const lines = targetLeads.map(l => `${l.companyName}: ${l.phone || 'Not found on website'}`);
  document.getElementById('phones-body').textContent = lines.length ? lines.join('\n') : 'No leads available.';
  document.getElementById('phones-modal').classList.remove('hidden');
});

document.getElementById('btn-close-phones').addEventListener('click', () => {
  document.getElementById('phones-modal').classList.add('hidden');
});

// Resume Upload & Status
async function loadResumeStatus() {
  const res = await fetch('/api/resume');
  const data = await res.json();
  document.getElementById('resume-status').textContent = data.hasResume
    ? `Attached: ${data.filename}`
    : 'No resume attached';
}
loadResumeStatus();

document.getElementById('resume-upload').addEventListener('change', e => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async () => {
    const base64 = reader.result.split(',')[1];
    const res = await fetch('/api/upload-resume', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filename: file.name, dataBase64: base64 })
    });
    const data = await res.json();
    if (data.ok) {
      document.getElementById('resume-status').textContent = `Attached: ${data.filename}`;
      alert(`Resume "${data.filename}" attached! It will be sent with your emails.`);
    }
  };
  reader.readAsDataURL(file);
});

window.openWhatsAppDraft = async function(id) {
  const lead = leads.find(l => l.id === id);
  if (!lead || !lead.phone) return alert('No phone number available for this lead.');
  let num = lead.phone.replace(/[^\d]/g, '');
  if (num.length === 10) num = '91' + num;

  // Check if this phone number was already messaged on WhatsApp
  const alreadyDone = leads.some(l => l.waStatus === 'sent' && l.phone && l.phone.replace(/[^\d]/g, '').endsWith(num.slice(-10)));
  if (alreadyDone && lead.waStatus !== 'sent') {
    if (!confirm(`WhatsApp message already sent to ${lead.phone}. Send again?`)) return;
  }

  const text = `${lead.subject}\n\n${lead.body}`;
  window.open(`https://wa.me/${num}?text=${encodeURIComponent(text)}`, '_blank');

  await fetch(`/api/leads/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ waStatus: 'sent', waSentAt: new Date().toISOString() })
  });
  await loadLeads();
};

// Import Contacts (.txt / .csv)
document.getElementById('contacts-upload').addEventListener('change', e => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async () => {
    const rawText = reader.result;
    const defaultBody = document.getElementById('tpl-body')?.value.trim() || '';
    const res = await fetch('/api/import-contacts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rawText, body: defaultBody })
    });
    const data = await res.json();
    alert(`Imported ${data.added?.length || 0} contacts (${data.emailsFound} emails, ${data.phonesFound} phones).`);
    await loadLeads();
  };
  reader.readAsText(file);
});

// Upload Old Resume PDF for ATS Tailor
document.getElementById('ats-pdf-upload').addEventListener('change', e => {
  const file = e.target.files[0];
  if (!file) return;
  const statusEl = document.getElementById('ats-pdf-status');
  statusEl.textContent = 'Reading PDF...';
  const reader = new FileReader();
  reader.onload = async () => {
    const base64 = reader.result.split(',')[1];
    const res = await fetch('/api/extract-pdf', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dataBase64: base64 })
    });
    const data = await res.json();
    if (data.text) {
      document.getElementById('ats-resume-input').value = data.text;
      statusEl.textContent = `Loaded: ${file.name}`;
    } else {
      statusEl.textContent = data.error || 'Could not extract text from PDF.';
    }
  };
  reader.readAsDataURL(file);
});

// ATS Resume Tailor & Instant PDF
document.getElementById('btn-tailor-resume').addEventListener('click', async () => {
  const resumeText = document.getElementById('ats-resume-input').value.trim();
  const jobDescription = document.getElementById('ats-jd-input').value.trim();
  const adaptTechStack = document.getElementById('ats-adapt-tech').checked;
  if (!resumeText || !jobDescription) return alert('Please paste both your Base Resume and Target Job Description.');

  const btn = document.getElementById('btn-tailor-resume');
  btn.textContent = 'Tailoring Resume...';
  btn.disabled = true;

  try {
    const res = await fetch('/api/tailor-resume', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ resumeText, jobDescription, adaptTechStack })
    });
    const data = await res.json();
    const r = data.tailored;
    const linkify = (str) => {
      let s = escapeHtml(str);
      s = s.replace(/(https?:\/\/[^\s|<]+)/g, '<a href="$1" target="_blank" style="color:#1e40af;text-decoration:underline;">$1</a>');
      s = s.replace(/(^|\s)((?:linkedin\.com|github\.com|kishorekannan93\.github\.io|winstagr\.netlify\.app)[^\s|<]*)/g, '$1<a href="https://$2" target="_blank" style="color:#1e40af;text-decoration:underline;">$2</a>');
      s = s.replace(/([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/g, '<a href="mailto:$1" style="color:#1e40af;text-decoration:underline;">$1</a>');
      return s;
    };

    const skillsHtml = Array.isArray(r.skills)
      ? `<ul style="margin:4px 0 8px 18px;padding:0;">${r.skills.map(s => `<li><strong>${escapeHtml(s.category)}:</strong> ${escapeHtml(s.items)}</li>`).join('')}</ul>`
      : `<p>${escapeHtml(r.skills)}</p>`;

    const expHtml = (r.experience || []).map(e => `
      <div style="margin-bottom:8px;">
        <div style="display:flex;justify-content:space-between;font-weight:700;">
          <span>${escapeHtml(e.role)}${e.company ? ' | ' + escapeHtml(e.company) : ''}</span>
          <span style="font-style:italic;font-weight:400;">${escapeHtml(e.dates)}</span>
        </div>
        <ul style="margin:3px 0 0 18px;padding:0;">${(e.bullets || []).map(b => `<li>${linkify(b)}</li>`).join('')}</ul>
      </div>
    `).join('');

    const projHtml = (r.projects || []).map(p => `
      <div style="margin-bottom:7px;">
        <div style="font-weight:700;">${escapeHtml(p.title)}</div>
        <ul style="margin:2px 0 0 18px;padding:0;">${(p.bullets || []).map(b => `<li>${linkify(b)}</li>`).join('')}</ul>
      </div>
    `).join('');

    const edu = r.education || {};
    const html = `
      <div style="font-family:'Segoe UI',Arial,sans-serif;color:#111;font-size:10pt;line-height:1.35;">
        <div style="text-align:center;margin-bottom:8px;">
          <div style="font-size:16pt;font-weight:800;color:#1e3a8a;letter-spacing:0.5px;">${escapeHtml(r.name)}</div>
          <div style="font-size:9.5pt;font-weight:600;margin:2px 0;">${escapeHtml(r.titleLine || '')}</div>
          <div style="font-size:8.8pt;color:#1e40af;">${linkify(r.contactLine || '')}</div>
        </div>
        <div style="font-size:10pt;font-weight:800;color:#1e3a8a;border-bottom:1.5px solid #1e3a8a;padding-bottom:2px;margin:8px 0 5px;">PROFESSIONAL SUMMARY</div>
        <p style="margin:0 0 6px;">${escapeHtml(r.summary)}</p>
        <div style="font-size:10pt;font-weight:800;color:#1e3a8a;border-bottom:1.5px solid #1e3a8a;padding-bottom:2px;margin:8px 0 5px;">TECHNICAL SKILLS</div>
        ${skillsHtml}
        <div style="font-size:10pt;font-weight:800;color:#1e3a8a;border-bottom:1.5px solid #1e3a8a;padding-bottom:2px;margin:8px 0 5px;">PROFESSIONAL EXPERIENCE</div>
        ${expHtml}
        <div style="font-size:10pt;font-weight:800;color:#1e3a8a;border-bottom:1.5px solid #1e3a8a;padding-bottom:2px;margin:8px 0 5px;">PROJECTS</div>
        ${projHtml}
        <div style="font-size:10pt;font-weight:800;color:#1e3a8a;border-bottom:1.5px solid #1e3a8a;padding-bottom:2px;margin:8px 0 5px;">EDUCATION</div>
        <div style="display:flex;justify-content:space-between;font-weight:700;">
          <span>${escapeHtml(edu.degree || '')}</span>
          <span style="font-style:italic;font-weight:400;">${escapeHtml(edu.dates || '')}</span>
        </div>
        <div style="font-size:9pt;">${escapeHtml(edu.details || '')}</div>
      </div>
    `;
    document.getElementById('ats-preview-content').innerHTML = html;
    document.getElementById('ats-preview-card').classList.remove('hidden');
    document.getElementById('btn-download-ats-pdf').classList.remove('hidden');
  } finally {
    btn.textContent = 'Generate ATS Resume';
    btn.disabled = false;
  }
});

document.getElementById('btn-download-ats-pdf').addEventListener('click', () => {
  const content = document.getElementById('ats-preview-content').innerHTML;
  const win = window.open('', '_blank');
  win.document.write(`<html><head><title>Resume</title><style>@page{size:A4;margin:0;}@media print{body{-webkit-print-color-adjust:exact;}}body{margin:0;padding:0.2in 0.3in;font-family:'Segoe UI',Arial,sans-serif;font-size:7.8pt;line-height:1.15;color:#111;}</style></head><body>${content}</body></html>`);
  win.document.close();
  win.focus();
  win.print();
});

// Job Matcher (Last 15 Days, No Duplicates)
const seenJobUrls = [];
document.getElementById('btn-match-jobs').addEventListener('click', async () => {
  const resumeText = document.getElementById('job-resume').value.trim();
  const role = document.getElementById('job-role').value.trim();
  const location = document.getElementById('job-location').value.trim();
  if (!resumeText || !role || !location) return alert('Fill in Resume, Target Role, and Location.');

  const box = document.getElementById('jobs-results');
  box.innerHTML = '<div class="card"><p class="muted">Finding matching jobs from last 15 days...</p></div>';

  const res = await fetch('/api/match-jobs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ resumeText, role, location, excludeUrls: seenJobUrls })
  });
  const data = await res.json();
  const jobs = data.jobs || [];
  jobs.forEach(j => { if (j.applyUrl) seenJobUrls.push(j.applyUrl); });
  box.innerHTML = jobs.length === 0
    ? '<div class="card"><p class="muted">No more new jobs found in the last 15 days.</p></div>'
    : jobs.map(j => `
    <div class="lead-card">
      <div class="lead-header">
        <div>
          <strong>${escapeHtml(j.title)}</strong>
          <div class="lead-meta">${escapeHtml(j.company)}</div>
        </div>
        <a href="${escapeHtml(j.applyUrl)}" target="_blank" class="btn btn-primary btn-sm">View / Apply</a>
      </div>
      <p style="font-size:0.9rem;">${escapeHtml(j.matchReason)}</p>
    </div>
  `).join('');
});
};

window.deleteLead = async function(id) {
  await fetch(`/api/leads/${id}`, { method: 'DELETE' });
  selectedIds.delete(id);
  await loadLeads();

// Company Intel / History Modal
window.openIntelModal = async function(id) {
  document.getElementById('intel-title').textContent = 'Company History & 10 Key Details';
  document.getElementById('intel-body').textContent = 'Fetching company history, founded year & AmbitionBox-style reviews...';
  document.getElementById('intel-modal').classList.remove('hidden');

  const res = await fetch(`/api/leads/${id}/intel`);
  const data = await res.json();
  document.getElementById('intel-title').textContent = `${data.companyName || 'Company'} — 10 Key Details`;
  document.getElementById('intel-body').textContent = data.intel || 'No details found.';
};

document.getElementById('btn-close-intel').addEventListener('click', () => {
  document.getElementById('intel-modal').classList.add('hidden');
});

// Show Selected Phone Numbers
document.getElementById('btn-show-phones').addEventListener('click', () => {
  const targetLeads = selectedIds.size > 0 ? leads.filter(l => selectedIds.has(l.id)) : leads;
  const lines = targetLeads.map(l => `${l.companyName}: ${l.phone || 'Not found on website'}`);
  document.getElementById('phones-body').textContent = lines.length ? lines.join('\n') : 'No leads available.';
  document.getElementById('phones-modal').classList.remove('hidden');
});

document.getElementById('btn-close-phones').addEventListener('click', () => {
  document.getElementById('phones-modal').classList.add('hidden');
});

// Resume Upload & Status
async function loadResumeStatus() {
  const res = await fetch('/api/resume');
  const data = await res.json();
  document.getElementById('resume-status').textContent = data.hasResume
    ? `Attached: ${data.filename}`
    : 'No resume attached';
}
loadResumeStatus();

document.getElementById('resume-upload').addEventListener('change', e => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async () => {
    const base64 = reader.result.split(',')[1];
    const res = await fetch('/api/upload-resume', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filename: file.name, dataBase64: base64 })
    });
    const data = await res.json();
    if (data.ok) {
      document.getElementById('resume-status').textContent = `Attached: ${data.filename}`;
      alert(`Resume "${data.filename}" attached! It will be sent with your emails.`);
    }
  };
  reader.readAsDataURL(file);
});

window.openWhatsAppDraft = async function(id) {
  const lead = leads.find(l => l.id === id);
  if (!lead || !lead.phone) return alert('No phone number available for this lead.');
  let num = lead.phone.replace(/[^\d]/g, '');
  if (num.length === 10) num = '91' + num;

  // Check if this phone number was already messaged on WhatsApp
  const alreadyDone = leads.some(l => l.waStatus === 'sent' && l.phone && l.phone.replace(/[^\d]/g, '').endsWith(num.slice(-10)));
  if (alreadyDone && lead.waStatus !== 'sent') {
    if (!confirm(`WhatsApp message already sent to ${lead.phone}. Send again?`)) return;
  }

  const text = `${lead.subject}\n\n${lead.body}`;
  window.open(`https://wa.me/${num}?text=${encodeURIComponent(text)}`, '_blank');

  await fetch(`/api/leads/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ waStatus: 'sent', waSentAt: new Date().toISOString() })
  });
  await loadLeads();
};

// Import Contacts (.txt / .csv)
document.getElementById('contacts-upload').addEventListener('change', e => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async () => {
    const rawText = reader.result;
    const defaultBody = document.getElementById('tpl-body')?.value.trim() || '';
    const res = await fetch('/api/import-contacts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rawText, body: defaultBody })
    });
    const data = await res.json();
    alert(`Imported ${data.added?.length || 0} contacts (${data.emailsFound} emails, ${data.phonesFound} phones).`);
    await loadLeads();
  };
  reader.readAsText(file);
});

// Upload Old Resume PDF for ATS Tailor
document.getElementById('ats-pdf-upload').addEventListener('change', e => {
  const file = e.target.files[0];
  if (!file) return;
  const statusEl = document.getElementById('ats-pdf-status');
  statusEl.textContent = 'Reading PDF...';
  const reader = new FileReader();
  reader.onload = async () => {
    const base64 = reader.result.split(',')[1];
    const res = await fetch('/api/extract-pdf', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dataBase64: base64 })
    });
    const data = await res.json();
    if (data.text) {
      document.getElementById('ats-resume-input').value = data.text;
      statusEl.textContent = `Loaded: ${file.name}`;
    } else {
      statusEl.textContent = data.error || 'Could not extract text from PDF.';
    }
  };
  reader.readAsDataURL(file);
});

// ATS Resume Tailor & Instant PDF
document.getElementById('btn-tailor-resume').addEventListener('click', async () => {
  const resumeText = document.getElementById('ats-resume-input').value.trim();
  const jobDescription = document.getElementById('ats-jd-input').value.trim();
  const adaptTechStack = document.getElementById('ats-adapt-tech').checked;
  if (!resumeText || !jobDescription) return alert('Please paste both your Base Resume and Target Job Description.');

  const btn = document.getElementById('btn-tailor-resume');
  btn.textContent = 'Tailoring Resume...';
  btn.disabled = true;

  try {
    const res = await fetch('/api/tailor-resume', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ resumeText, jobDescription, adaptTechStack })
    });
    const data = await res.json();
    const r = data.tailored;
    const linkify = (str) => {
      let s = escapeHtml(str);
      s = s.replace(/(https?:\/\/[^\s|<]+)/g, '<a href="$1" target="_blank" style="color:#1e40af;text-decoration:underline;">$1</a>');
      s = s.replace(/(^|\s)((?:linkedin\.com|github\.com|kishorekannan93\.github\.io|winstagr\.netlify\.app)[^\s|<]*)/g, '$1<a href="https://$2" target="_blank" style="color:#1e40af;text-decoration:underline;">$2</a>');
      s = s.replace(/([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/g, '<a href="mailto:$1" style="color:#1e40af;text-decoration:underline;">$1</a>');
      return s;
    };

    const skillsHtml = Array.isArray(r.skills)
      ? `<ul style="margin:4px 0 8px 18px;padding:0;">${r.skills.map(s => `<li><strong>${escapeHtml(s.category)}:</strong> ${escapeHtml(s.items)}</li>`).join('')}</ul>`
      : `<p>${escapeHtml(r.skills)}</p>`;

    const expHtml = (r.experience || []).map(e => `
      <div style="margin-bottom:8px;">
        <div style="display:flex;justify-content:space-between;font-weight:700;">
          <span>${escapeHtml(e.role)}${e.company ? ' | ' + escapeHtml(e.company) : ''}</span>
          <span style="font-style:italic;font-weight:400;">${escapeHtml(e.dates)}</span>
        </div>
        <ul style="margin:3px 0 0 18px;padding:0;">${(e.bullets || []).map(b => `<li>${linkify(b)}</li>`).join('')}</ul>
      </div>
    `).join('');

    const projHtml = (r.projects || []).map(p => `
      <div style="margin-bottom:7px;">
        <div style="font-weight:700;">${escapeHtml(p.title)}</div>
        <ul style="margin:2px 0 0 18px;padding:0;">${(p.bullets || []).map(b => `<li>${linkify(b)}</li>`).join('')}</ul>
      </div>
    `).join('');

    const edu = r.education || {};
    const html = `
      <div style="font-family:'Segoe UI',Arial,sans-serif;color:#111;font-size:10pt;line-height:1.35;">
        <div style="text-align:center;margin-bottom:8px;">
          <div style="font-size:16pt;font-weight:800;color:#1e3a8a;letter-spacing:0.5px;">${escapeHtml(r.name)}</div>
          <div style="font-size:9.5pt;font-weight:600;margin:2px 0;">${escapeHtml(r.titleLine || '')}</div>
          <div style="font-size:8.8pt;color:#1e40af;">${linkify(r.contactLine || '')}</div>
        </div>
        <div style="font-size:10pt;font-weight:800;color:#1e3a8a;border-bottom:1.5px solid #1e3a8a;padding-bottom:2px;margin:8px 0 5px;">PROFESSIONAL SUMMARY</div>
        <p style="margin:0 0 6px;">${escapeHtml(r.summary)}</p>
        <div style="font-size:10pt;font-weight:800;color:#1e3a8a;border-bottom:1.5px solid #1e3a8a;padding-bottom:2px;margin:8px 0 5px;">TECHNICAL SKILLS</div>
        ${skillsHtml}
        <div style="font-size:10pt;font-weight:800;color:#1e3a8a;border-bottom:1.5px solid #1e3a8a;padding-bottom:2px;margin:8px 0 5px;">PROFESSIONAL EXPERIENCE</div>
        ${expHtml}
        <div style="font-size:10pt;font-weight:800;color:#1e3a8a;border-bottom:1.5px solid #1e3a8a;padding-bottom:2px;margin:8px 0 5px;">PROJECTS</div>
        ${projHtml}
        <div style="font-size:10pt;font-weight:800;color:#1e3a8a;border-bottom:1.5px solid #1e3a8a;padding-bottom:2px;margin:8px 0 5px;">EDUCATION</div>
        <div style="display:flex;justify-content:space-between;font-weight:700;">
          <span>${escapeHtml(edu.degree || '')}</span>
          <span style="font-style:italic;font-weight:400;">${escapeHtml(edu.dates || '')}</span>
        </div>
        <div style="font-size:9pt;">${escapeHtml(edu.details || '')}</div>
      </div>
    `;
    document.getElementById('ats-preview-content').innerHTML = html;
    document.getElementById('ats-preview-card').classList.remove('hidden');
    document.getElementById('btn-download-ats-pdf').classList.remove('hidden');
  } finally {
    btn.textContent = 'Generate ATS Resume';
    btn.disabled = false;
  }
});

document.getElementById('btn-download-ats-pdf').addEventListener('click', () => {
  const content = document.getElementById('ats-preview-content').innerHTML;
  const win = window.open('', '_blank');
  win.document.write(`<html><head><title>Resume</title><style>@page{size:A4;margin:0;}@media print{body{-webkit-print-color-adjust:exact;}}body{margin:0;padding:0.2in 0.3in;font-family:'Segoe UI',Arial,sans-serif;font-size:7.8pt;line-height:1.15;color:#111;}</style></head><body>${content}</body></html>`);
  win.document.close();
  win.focus();
  win.print();
});

// Job Matcher (Last 15 Days, No Duplicates)
const seenJobUrls = [];
document.getElementById('btn-match-jobs').addEventListener('click', async () => {
  const resumeText = document.getElementById('job-resume').value.trim();
  const role = document.getElementById('job-role').value.trim();
  const location = document.getElementById('job-location').value.trim();
  if (!resumeText || !role || !location) return alert('Fill in Resume, Target Role, and Location.');

  const box = document.getElementById('jobs-results');
  box.innerHTML = '<div class="card"><p class="muted">Finding matching jobs from last 15 days...</p></div>';

  const res = await fetch('/api/match-jobs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ resumeText, role, location, excludeUrls: seenJobUrls })
  });
  const data = await res.json();
  const jobs = data.jobs || [];
  jobs.forEach(j => { if (j.applyUrl) seenJobUrls.push(j.applyUrl); });
  box.innerHTML = jobs.length === 0
    ? '<div class="card"><p class="muted">No more new jobs found in the last 15 days.</p></div>'
    : jobs.map(j => `
    <div class="lead-card">
      <div class="lead-header">
        <div>
          <strong>${escapeHtml(j.title)}</strong>
          <div class="lead-meta">${escapeHtml(j.company)}</div>
        </div>
        <a href="${escapeHtml(j.applyUrl)}" target="_blank" class="btn btn-primary btn-sm">View / Apply</a>
      </div>
      <p style="font-size:0.9rem;">${escapeHtml(j.matchReason)}</p>
    </div>
  `).join('');
});
};

// Bulk WhatsApp Drafts (Sequential Queue — never blocked by pop-up blocker)
document.getElementById('btn-bulk-whatsapp').addEventListener('click', async () => {
  if (selectedIds.size === 0) return alert('Select at least one lead first.');
  const targets = leads.filter(l => selectedIds.has(l.id) && l.phone && l.waStatus !== 'sent');
  if (targets.length === 0) return alert('No pending phone numbers in your selection.');

  for (let i = 0; i < targets.length; i++) {
    const lead = targets[i];
    const proceed = i === 0 ? true : confirm(`(${i + 1}/${targets.length}) Open WhatsApp for ${lead.companyName} (${lead.phone})? Click Cancel to stop.`);
    if (!proceed) break;

    let num = lead.phone.replace(/[^\d]/g, '');
    if (num.length === 10) num = '91' + num;
    const text = `${lead.subject}\n\n${lead.body}`;
    window.open(`https://wa.me/${num}?text=${encodeURIComponent(text)}`, '_blank');
    await fetch(`/api/leads/${lead.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ waStatus: 'sent', waSentAt: new Date().toISOString() })
    });
  }
  await loadLeads();
});

// Bulk Delete
document.getElementById('btn-bulk-delete').addEventListener('click', async () => {
  if (selectedIds.size === 0) return alert('Select at least one lead to delete.');
  if (!confirm(`Delete ${selectedIds.size} selected leads?`)) return;
  await fetch('/api/leads/bulk-delete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ leadIds: Array.from(selectedIds) })
  });
  selectedIds.clear();
  await loadLeads();
});

// Bulk Send
document.getElementById('btn-send-selected').addEventListener('click', async () => {
  if (selectedIds.size === 0) return alert('Select at least one lead first.');
  if (!confirm(`Send emails to ${selectedIds.size} selected companies?`)) return;

  const res = await fetch('/api/send-bulk', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ leadIds: Array.from(selectedIds) })
  });
  const data = await res.json();
  if (data.error) return alert(data.error);

  selectedIds.clear();
  await loadLeads();

// Company Intel / History Modal
window.openIntelModal = async function(id) {
  document.getElementById('intel-title').textContent = 'Company History & 10 Key Details';
  document.getElementById('intel-body').textContent = 'Fetching company history, founded year & AmbitionBox-style reviews...';
  document.getElementById('intel-modal').classList.remove('hidden');

  const res = await fetch(`/api/leads/${id}/intel`);
  const data = await res.json();
  document.getElementById('intel-title').textContent = `${data.companyName || 'Company'} — 10 Key Details`;
  document.getElementById('intel-body').textContent = data.intel || 'No details found.';
};

document.getElementById('btn-close-intel').addEventListener('click', () => {
  document.getElementById('intel-modal').classList.add('hidden');
});

// Show Selected Phone Numbers
document.getElementById('btn-show-phones').addEventListener('click', () => {
  const targetLeads = selectedIds.size > 0 ? leads.filter(l => selectedIds.has(l.id)) : leads;
  const lines = targetLeads.map(l => `${l.companyName}: ${l.phone || 'Not found on website'}`);
  document.getElementById('phones-body').textContent = lines.length ? lines.join('\n') : 'No leads available.';
  document.getElementById('phones-modal').classList.remove('hidden');
});

document.getElementById('btn-close-phones').addEventListener('click', () => {
  document.getElementById('phones-modal').classList.add('hidden');
});

// Resume Upload & Status
async function loadResumeStatus() {
  const res = await fetch('/api/resume');
  const data = await res.json();
  document.getElementById('resume-status').textContent = data.hasResume
    ? `Attached: ${data.filename}`
    : 'No resume attached';
}
loadResumeStatus();

document.getElementById('resume-upload').addEventListener('change', e => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async () => {
    const base64 = reader.result.split(',')[1];
    const res = await fetch('/api/upload-resume', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filename: file.name, dataBase64: base64 })
    });
    const data = await res.json();
    if (data.ok) {
      document.getElementById('resume-status').textContent = `Attached: ${data.filename}`;
      alert(`Resume "${data.filename}" attached! It will be sent with your emails.`);
    }
  };
  reader.readAsDataURL(file);
});

window.openWhatsAppDraft = async function(id) {
  const lead = leads.find(l => l.id === id);
  if (!lead || !lead.phone) return alert('No phone number available for this lead.');
  let num = lead.phone.replace(/[^\d]/g, '');
  if (num.length === 10) num = '91' + num;

  // Check if this phone number was already messaged on WhatsApp
  const alreadyDone = leads.some(l => l.waStatus === 'sent' && l.phone && l.phone.replace(/[^\d]/g, '').endsWith(num.slice(-10)));
  if (alreadyDone && lead.waStatus !== 'sent') {
    if (!confirm(`WhatsApp message already sent to ${lead.phone}. Send again?`)) return;
  }

  const text = `${lead.subject}\n\n${lead.body}`;
  window.open(`https://wa.me/${num}?text=${encodeURIComponent(text)}`, '_blank');

  await fetch(`/api/leads/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ waStatus: 'sent', waSentAt: new Date().toISOString() })
  });
  await loadLeads();
};

// Import Contacts (.txt / .csv)
document.getElementById('contacts-upload').addEventListener('change', e => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async () => {
    const rawText = reader.result;
    const defaultBody = document.getElementById('tpl-body')?.value.trim() || '';
    const res = await fetch('/api/import-contacts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rawText, body: defaultBody })
    });
    const data = await res.json();
    alert(`Imported ${data.added?.length || 0} contacts (${data.emailsFound} emails, ${data.phonesFound} phones).`);
    await loadLeads();
  };
  reader.readAsText(file);
});

// Upload Old Resume PDF for ATS Tailor
document.getElementById('ats-pdf-upload').addEventListener('change', e => {
  const file = e.target.files[0];
  if (!file) return;
  const statusEl = document.getElementById('ats-pdf-status');
  statusEl.textContent = 'Reading PDF...';
  const reader = new FileReader();
  reader.onload = async () => {
    const base64 = reader.result.split(',')[1];
    const res = await fetch('/api/extract-pdf', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dataBase64: base64 })
    });
    const data = await res.json();
    if (data.text) {
      document.getElementById('ats-resume-input').value = data.text;
      statusEl.textContent = `Loaded: ${file.name}`;
    } else {
      statusEl.textContent = data.error || 'Could not extract text from PDF.';
    }
  };
  reader.readAsDataURL(file);
});

// ATS Resume Tailor & Instant PDF
document.getElementById('btn-tailor-resume').addEventListener('click', async () => {
  const resumeText = document.getElementById('ats-resume-input').value.trim();
  const jobDescription = document.getElementById('ats-jd-input').value.trim();
  const adaptTechStack = document.getElementById('ats-adapt-tech').checked;
  if (!resumeText || !jobDescription) return alert('Please paste both your Base Resume and Target Job Description.');

  const btn = document.getElementById('btn-tailor-resume');
  btn.textContent = 'Tailoring Resume...';
  btn.disabled = true;

  try {
    const res = await fetch('/api/tailor-resume', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ resumeText, jobDescription, adaptTechStack })
    });
    const data = await res.json();
    const r = data.tailored;
    const linkify = (str) => {
      let s = escapeHtml(str);
      s = s.replace(/(https?:\/\/[^\s|<]+)/g, '<a href="$1" target="_blank" style="color:#1e40af;text-decoration:underline;">$1</a>');
      s = s.replace(/(^|\s)((?:linkedin\.com|github\.com|kishorekannan93\.github\.io|winstagr\.netlify\.app)[^\s|<]*)/g, '$1<a href="https://$2" target="_blank" style="color:#1e40af;text-decoration:underline;">$2</a>');
      s = s.replace(/([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/g, '<a href="mailto:$1" style="color:#1e40af;text-decoration:underline;">$1</a>');
      return s;
    };

    const skillsHtml = Array.isArray(r.skills)
      ? `<ul style="margin:4px 0 8px 18px;padding:0;">${r.skills.map(s => `<li><strong>${escapeHtml(s.category)}:</strong> ${escapeHtml(s.items)}</li>`).join('')}</ul>`
      : `<p>${escapeHtml(r.skills)}</p>`;

    const expHtml = (r.experience || []).map(e => `
      <div style="margin-bottom:8px;">
        <div style="display:flex;justify-content:space-between;font-weight:700;">
          <span>${escapeHtml(e.role)}${e.company ? ' | ' + escapeHtml(e.company) : ''}</span>
          <span style="font-style:italic;font-weight:400;">${escapeHtml(e.dates)}</span>
        </div>
        <ul style="margin:3px 0 0 18px;padding:0;">${(e.bullets || []).map(b => `<li>${linkify(b)}</li>`).join('')}</ul>
      </div>
    `).join('');

    const projHtml = (r.projects || []).map(p => `
      <div style="margin-bottom:7px;">
        <div style="font-weight:700;">${escapeHtml(p.title)}</div>
        <ul style="margin:2px 0 0 18px;padding:0;">${(p.bullets || []).map(b => `<li>${linkify(b)}</li>`).join('')}</ul>
      </div>
    `).join('');

    const edu = r.education || {};
    const html = `
      <div style="font-family:'Segoe UI',Arial,sans-serif;color:#111;font-size:10pt;line-height:1.35;">
        <div style="text-align:center;margin-bottom:8px;">
          <div style="font-size:16pt;font-weight:800;color:#1e3a8a;letter-spacing:0.5px;">${escapeHtml(r.name)}</div>
          <div style="font-size:9.5pt;font-weight:600;margin:2px 0;">${escapeHtml(r.titleLine || '')}</div>
          <div style="font-size:8.8pt;color:#1e40af;">${linkify(r.contactLine || '')}</div>
        </div>
        <div style="font-size:10pt;font-weight:800;color:#1e3a8a;border-bottom:1.5px solid #1e3a8a;padding-bottom:2px;margin:8px 0 5px;">PROFESSIONAL SUMMARY</div>
        <p style="margin:0 0 6px;">${escapeHtml(r.summary)}</p>
        <div style="font-size:10pt;font-weight:800;color:#1e3a8a;border-bottom:1.5px solid #1e3a8a;padding-bottom:2px;margin:8px 0 5px;">TECHNICAL SKILLS</div>
        ${skillsHtml}
        <div style="font-size:10pt;font-weight:800;color:#1e3a8a;border-bottom:1.5px solid #1e3a8a;padding-bottom:2px;margin:8px 0 5px;">PROFESSIONAL EXPERIENCE</div>
        ${expHtml}
        <div style="font-size:10pt;font-weight:800;color:#1e3a8a;border-bottom:1.5px solid #1e3a8a;padding-bottom:2px;margin:8px 0 5px;">PROJECTS</div>
        ${projHtml}
        <div style="font-size:10pt;font-weight:800;color:#1e3a8a;border-bottom:1.5px solid #1e3a8a;padding-bottom:2px;margin:8px 0 5px;">EDUCATION</div>
        <div style="display:flex;justify-content:space-between;font-weight:700;">
          <span>${escapeHtml(edu.degree || '')}</span>
          <span style="font-style:italic;font-weight:400;">${escapeHtml(edu.dates || '')}</span>
        </div>
        <div style="font-size:9pt;">${escapeHtml(edu.details || '')}</div>
      </div>
    `;
    document.getElementById('ats-preview-content').innerHTML = html;
    document.getElementById('ats-preview-card').classList.remove('hidden');
    document.getElementById('btn-download-ats-pdf').classList.remove('hidden');
  } finally {
    btn.textContent = 'Generate ATS Resume';
    btn.disabled = false;
  }
});

document.getElementById('btn-download-ats-pdf').addEventListener('click', () => {
  const content = document.getElementById('ats-preview-content').innerHTML;
  const win = window.open('', '_blank');
  win.document.write(`<html><head><title>Resume</title><style>@page{size:A4;margin:0;}@media print{body{-webkit-print-color-adjust:exact;}}body{margin:0;padding:0.2in 0.3in;font-family:'Segoe UI',Arial,sans-serif;font-size:7.8pt;line-height:1.15;color:#111;}</style></head><body>${content}</body></html>`);
  win.document.close();
  win.focus();
  win.print();
});

// Job Matcher (Last 15 Days, No Duplicates)
const seenJobUrls = [];
document.getElementById('btn-match-jobs').addEventListener('click', async () => {
  const resumeText = document.getElementById('job-resume').value.trim();
  const role = document.getElementById('job-role').value.trim();
  const location = document.getElementById('job-location').value.trim();
  if (!resumeText || !role || !location) return alert('Fill in Resume, Target Role, and Location.');

  const box = document.getElementById('jobs-results');
  box.innerHTML = '<div class="card"><p class="muted">Finding matching jobs from last 15 days...</p></div>';

  const res = await fetch('/api/match-jobs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ resumeText, role, location, excludeUrls: seenJobUrls })
  });
  const data = await res.json();
  const jobs = data.jobs || [];
  jobs.forEach(j => { if (j.applyUrl) seenJobUrls.push(j.applyUrl); });
  box.innerHTML = jobs.length === 0
    ? '<div class="card"><p class="muted">No more new jobs found in the last 15 days.</p></div>'
    : jobs.map(j => `
    <div class="lead-card">
      <div class="lead-header">
        <div>
          <strong>${escapeHtml(j.title)}</strong>
          <div class="lead-meta">${escapeHtml(j.company)}</div>
        </div>
        <a href="${escapeHtml(j.applyUrl)}" target="_blank" class="btn btn-primary btn-sm">View / Apply</a>
      </div>
      <p style="font-size:0.9rem;">${escapeHtml(j.matchReason)}</p>
    </div>
  `).join('');
});
  alert('Bulk send completed! Check the Tracking tab for status.');
});

// Chat Support
document.getElementById('btn-send-chat').addEventListener('click', sendChat);
document.getElementById('chat-input').addEventListener('keypress', e => {
  if (e.key === 'Enter') sendChat();
});

let chatHistory = [];

async function sendChat() {
  const input = document.getElementById('chat-input');
  const message = input.value.trim();
  if (!message) return;
  input.value = '';

  const box = document.getElementById('chat-messages');
  box.innerHTML += `<div class="msg user">${escapeHtml(message)}</div>`;
  chatHistory.push(`User: ${message}`);
  const typingId = 'typing-' + Date.now();
  box.innerHTML += `<div id="${typingId}" class="msg bot">Thinking...</div>`;
  box.scrollTop = box.scrollHeight;

  const res = await fetch('/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message,
      history: chatHistory,
      context: {
        productScope: document.getElementById('productScope').value,
        industry: document.getElementById('industry').value,
        location: document.getElementById('location').value,
        totalLeads: leads.length,
        sentLeads: leads.filter(l => l.status === 'sent').length
      }
    })
  });
  const data = await res.json();
  chatHistory.push(`AI: ${data.reply}`);
  const typingEl = document.getElementById(typingId);
  if (typingEl) typingEl.textContent = data.reply;
  box.scrollTop = box.scrollHeight;
}

// Settings Modal
document.getElementById('btn-open-settings').addEventListener('click', async () => {
  const res = await fetch('/api/settings');
  const cfg = await res.json();
  document.getElementById('set-gemini').value = cfg.geminiApiKey || '';
  document.getElementById('set-serper').value = cfg.serperApiKey || '';
  document.getElementById('set-smtp-host').value = cfg.smtpHost || 'smtp.gmail.com';
  document.getElementById('set-smtp-port').value = cfg.smtpPort || '587';
  document.getElementById('set-smtp-user').value = cfg.smtpUser || '';
  document.getElementById('set-smtp-pass').value = cfg.smtpPass || '';
  document.getElementById('set-sender-name').value = cfg.senderName || '';
  document.getElementById('set-sender-company').value = cfg.senderCompany || '';
  document.getElementById('settings-modal').classList.remove('hidden');
});

document.getElementById('btn-close-settings').addEventListener('click', () => {
  document.getElementById('settings-modal').classList.add('hidden');
});

document.getElementById('btn-save-settings').addEventListener('click', async () => {
  await fetch('/api/settings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      geminiApiKey: document.getElementById('set-gemini').value,
      serperApiKey: document.getElementById('set-serper').value,
      smtpHost: document.getElementById('set-smtp-host').value,
      smtpPort: document.getElementById('set-smtp-port').value,
      smtpUser: document.getElementById('set-smtp-user').value,
      smtpPass: document.getElementById('set-smtp-pass').value,
      senderName: document.getElementById('set-sender-name').value,
      senderCompany: document.getElementById('set-sender-company').value
    })
  });
  document.getElementById('settings-modal').classList.add('hidden');
  alert('Settings saved!');
});

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// AI Voice Call Simulator (100% Free Browser Web Speech + Gemini)
let recognition = null;
let callActive = false;
let callHistory = [];

function speakText(text, gender) {
  return new Promise(resolve => {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    const voices = window.speechSynthesis.getVoices();
    const preferred = voices.find(v =>
      gender === 'male'
        ? /male|david|mark|daniel|george/i.test(v.name)
        : /female|zira|samantha|victoria|karen|hazel/i.test(v.name)
    );
    if (preferred) utter.voice = preferred;
    utter.rate = 1.0;
    utter.onend = resolve;
    utter.onerror = resolve;
    window.speechSynthesis.speak(utter);
  });
}

document.getElementById('btn-start-call').addEventListener('click', async () => {
  const shopName = document.getElementById('voice-shop').value.trim() || 'Our Shop';
  const offerText = document.getElementById('voice-offer').value.trim() || 'Special weekly offers';
  const gender = document.getElementById('voice-gender').value;
  const numbers = document.getElementById('voice-numbers').value.trim().split('\n').filter(Boolean);

  callActive = true;
  callHistory = [];
  document.getElementById('btn-start-call').disabled = true;
  document.getElementById('btn-end-call').disabled = false;
  document.getElementById('voice-status').textContent = `Calling ${numbers[0] || 'Customer'}...`;

  const transcript = document.getElementById('voice-transcript');
  transcript.innerHTML = '';

  const greeting = `Hello! I am calling from ${shopName}. We have a special offer this week: ${offerText}. Would you like to hear more details?`;
  transcript.innerHTML += `<div class="msg bot">AI: ${escapeHtml(greeting)}</div>`;
  callHistory.push(`AI: ${greeting}`);
  await speakText(greeting, gender);

  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRec) {
    document.getElementById('voice-status').textContent = 'SpeechRecognition not supported in this browser. Use Chrome or Edge.';
    return;
  }

  recognition = new SpeechRec();
  recognition.lang = 'en-IN';
  recognition.continuous = false;
  recognition.interimResults = false;

  recognition.onresult = async e => {
    if (!callActive) return;
    const userText = e.results[0][0].transcript;
    transcript.innerHTML += `<div class="msg user">Customer: ${escapeHtml(userText)}</div>`;
    transcript.scrollTop = transcript.scrollHeight;
    callHistory.push(`Customer: ${userText}`);

    document.getElementById('voice-status').textContent = 'AI thinking...';
    const res = await fetch('/api/voice-reply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ customerSpeech: userText, shopName, offerText, history: callHistory })
    });
    const data = await res.json();
    transcript.innerHTML += `<div class="msg bot">AI: ${escapeHtml(data.reply)}</div>`;
    transcript.scrollTop = transcript.scrollHeight;
    callHistory.push(`AI: ${data.reply}`);

    document.getElementById('voice-status').textContent = 'AI speaking...';
    await speakText(data.reply, gender);
    if (callActive) {
      document.getElementById('voice-status').textContent = 'Listening to customer...';
      try { recognition.start(); } catch {}
    }
  };

  recognition.onerror = () => {
    if (callActive) {
      try { recognition.start(); } catch {}
    }
  };

  if (callActive) {
    document.getElementById('voice-status').textContent = 'Listening to customer...';
    try { recognition.start(); } catch {}
  }
});

document.getElementById('btn-end-call').addEventListener('click', () => {
  callActive = false;
  if (recognition) { try { recognition.stop(); } catch {} }
  window.speechSynthesis.cancel();
  document.getElementById('btn-start-call').disabled = false;
  document.getElementById('btn-end-call').disabled = true;
  document.getElementById('voice-status').textContent = 'Call ended.';
});

loadLeads();

// Company Intel / History Modal
window.openIntelModal = async function(id) {
  document.getElementById('intel-title').textContent = 'Company History & 10 Key Details';
  document.getElementById('intel-body').textContent = 'Fetching company history, founded year & AmbitionBox-style reviews...';
  document.getElementById('intel-modal').classList.remove('hidden');

  const res = await fetch(`/api/leads/${id}/intel`);
  const data = await res.json();
  document.getElementById('intel-title').textContent = `${data.companyName || 'Company'} — 10 Key Details`;
  document.getElementById('intel-body').textContent = data.intel || 'No details found.';
};

document.getElementById('btn-close-intel').addEventListener('click', () => {
  document.getElementById('intel-modal').classList.add('hidden');
});

// Show Selected Phone Numbers
document.getElementById('btn-show-phones').addEventListener('click', () => {
  const targetLeads = selectedIds.size > 0 ? leads.filter(l => selectedIds.has(l.id)) : leads;
  const lines = targetLeads.map(l => `${l.companyName}: ${l.phone || 'Not found on website'}`);
  document.getElementById('phones-body').textContent = lines.length ? lines.join('\n') : 'No leads available.';
  document.getElementById('phones-modal').classList.remove('hidden');
});

document.getElementById('btn-close-phones').addEventListener('click', () => {
  document.getElementById('phones-modal').classList.add('hidden');
});

// Resume Upload & Status
async function loadResumeStatus() {
  const res = await fetch('/api/resume');
  const data = await res.json();
  document.getElementById('resume-status').textContent = data.hasResume
    ? `Attached: ${data.filename}`
    : 'No resume attached';
}
loadResumeStatus();

document.getElementById('resume-upload').addEventListener('change', e => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async () => {
    const base64 = reader.result.split(',')[1];
    const res = await fetch('/api/upload-resume', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filename: file.name, dataBase64: base64 })
    });
    const data = await res.json();
    if (data.ok) {
      document.getElementById('resume-status').textContent = `Attached: ${data.filename}`;
      alert(`Resume "${data.filename}" attached! It will be sent with your emails.`);
    }
  };
  reader.readAsDataURL(file);
});

window.openWhatsAppDraft = async function(id) {
  const lead = leads.find(l => l.id === id);
  if (!lead || !lead.phone) return alert('No phone number available for this lead.');
  let num = lead.phone.replace(/[^\d]/g, '');
  if (num.length === 10) num = '91' + num;

  // Check if this phone number was already messaged on WhatsApp
  const alreadyDone = leads.some(l => l.waStatus === 'sent' && l.phone && l.phone.replace(/[^\d]/g, '').endsWith(num.slice(-10)));
  if (alreadyDone && lead.waStatus !== 'sent') {
    if (!confirm(`WhatsApp message already sent to ${lead.phone}. Send again?`)) return;
  }

  const text = `${lead.subject}\n\n${lead.body}`;
  window.open(`https://wa.me/${num}?text=${encodeURIComponent(text)}`, '_blank');

  await fetch(`/api/leads/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ waStatus: 'sent', waSentAt: new Date().toISOString() })
  });
  await loadLeads();
};

// Import Contacts (.txt / .csv)
document.getElementById('contacts-upload').addEventListener('change', e => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async () => {
    const rawText = reader.result;
    const defaultBody = document.getElementById('tpl-body')?.value.trim() || '';
    const res = await fetch('/api/import-contacts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rawText, body: defaultBody })
    });
    const data = await res.json();
    alert(`Imported ${data.added?.length || 0} contacts (${data.emailsFound} emails, ${data.phonesFound} phones).`);
    await loadLeads();
  };
  reader.readAsText(file);
});

// Upload Old Resume PDF for ATS Tailor
document.getElementById('ats-pdf-upload').addEventListener('change', e => {
  const file = e.target.files[0];
  if (!file) return;
  const statusEl = document.getElementById('ats-pdf-status');
  statusEl.textContent = 'Reading PDF...';
  const reader = new FileReader();
  reader.onload = async () => {
    const base64 = reader.result.split(',')[1];
    const res = await fetch('/api/extract-pdf', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dataBase64: base64 })
    });
    const data = await res.json();
    if (data.text) {
      document.getElementById('ats-resume-input').value = data.text;
      statusEl.textContent = `Loaded: ${file.name}`;
    } else {
      statusEl.textContent = data.error || 'Could not extract text from PDF.';
    }
  };
  reader.readAsDataURL(file);
});

// ATS Resume Tailor & Instant PDF
document.getElementById('btn-tailor-resume').addEventListener('click', async () => {
  const resumeText = document.getElementById('ats-resume-input').value.trim();
  const jobDescription = document.getElementById('ats-jd-input').value.trim();
  const adaptTechStack = document.getElementById('ats-adapt-tech').checked;
  if (!resumeText || !jobDescription) return alert('Please paste both your Base Resume and Target Job Description.');

  const btn = document.getElementById('btn-tailor-resume');
  btn.textContent = 'Tailoring Resume...';
  btn.disabled = true;

  try {
    const res = await fetch('/api/tailor-resume', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ resumeText, jobDescription, adaptTechStack })
    });
    const data = await res.json();
    const r = data.tailored;
    const linkify = (str) => {
      let s = escapeHtml(str);
      s = s.replace(/(https?:\/\/[^\s|<]+)/g, '<a href="$1" target="_blank" style="color:#1e40af;text-decoration:underline;">$1</a>');
      s = s.replace(/(^|\s)((?:linkedin\.com|github\.com|kishorekannan93\.github\.io|winstagr\.netlify\.app)[^\s|<]*)/g, '$1<a href="https://$2" target="_blank" style="color:#1e40af;text-decoration:underline;">$2</a>');
      s = s.replace(/([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/g, '<a href="mailto:$1" style="color:#1e40af;text-decoration:underline;">$1</a>');
      return s;
    };

    const skillsHtml = Array.isArray(r.skills)
      ? `<ul style="margin:4px 0 8px 18px;padding:0;">${r.skills.map(s => `<li><strong>${escapeHtml(s.category)}:</strong> ${escapeHtml(s.items)}</li>`).join('')}</ul>`
      : `<p>${escapeHtml(r.skills)}</p>`;

    const expHtml = (r.experience || []).map(e => `
      <div style="margin-bottom:8px;">
        <div style="display:flex;justify-content:space-between;font-weight:700;">
          <span>${escapeHtml(e.role)}${e.company ? ' | ' + escapeHtml(e.company) : ''}</span>
          <span style="font-style:italic;font-weight:400;">${escapeHtml(e.dates)}</span>
        </div>
        <ul style="margin:3px 0 0 18px;padding:0;">${(e.bullets || []).map(b => `<li>${linkify(b)}</li>`).join('')}</ul>
      </div>
    `).join('');

    const projHtml = (r.projects || []).map(p => `
      <div style="margin-bottom:7px;">
        <div style="font-weight:700;">${escapeHtml(p.title)}</div>
        <ul style="margin:2px 0 0 18px;padding:0;">${(p.bullets || []).map(b => `<li>${linkify(b)}</li>`).join('')}</ul>
      </div>
    `).join('');

    const edu = r.education || {};
    const html = `
      <div style="font-family:'Segoe UI',Arial,sans-serif;color:#111;font-size:10pt;line-height:1.35;">
        <div style="text-align:center;margin-bottom:8px;">
          <div style="font-size:16pt;font-weight:800;color:#1e3a8a;letter-spacing:0.5px;">${escapeHtml(r.name)}</div>
          <div style="font-size:9.5pt;font-weight:600;margin:2px 0;">${escapeHtml(r.titleLine || '')}</div>
          <div style="font-size:8.8pt;color:#1e40af;">${linkify(r.contactLine || '')}</div>
        </div>
        <div style="font-size:10pt;font-weight:800;color:#1e3a8a;border-bottom:1.5px solid #1e3a8a;padding-bottom:2px;margin:8px 0 5px;">PROFESSIONAL SUMMARY</div>
        <p style="margin:0 0 6px;">${escapeHtml(r.summary)}</p>
        <div style="font-size:10pt;font-weight:800;color:#1e3a8a;border-bottom:1.5px solid #1e3a8a;padding-bottom:2px;margin:8px 0 5px;">TECHNICAL SKILLS</div>
        ${skillsHtml}
        <div style="font-size:10pt;font-weight:800;color:#1e3a8a;border-bottom:1.5px solid #1e3a8a;padding-bottom:2px;margin:8px 0 5px;">PROFESSIONAL EXPERIENCE</div>
        ${expHtml}
        <div style="font-size:10pt;font-weight:800;color:#1e3a8a;border-bottom:1.5px solid #1e3a8a;padding-bottom:2px;margin:8px 0 5px;">PROJECTS</div>
        ${projHtml}
        <div style="font-size:10pt;font-weight:800;color:#1e3a8a;border-bottom:1.5px solid #1e3a8a;padding-bottom:2px;margin:8px 0 5px;">EDUCATION</div>
        <div style="display:flex;justify-content:space-between;font-weight:700;">
          <span>${escapeHtml(edu.degree || '')}</span>
          <span style="font-style:italic;font-weight:400;">${escapeHtml(edu.dates || '')}</span>
        </div>
        <div style="font-size:9pt;">${escapeHtml(edu.details || '')}</div>
      </div>
    `;
    document.getElementById('ats-preview-content').innerHTML = html;
    document.getElementById('ats-preview-card').classList.remove('hidden');
    document.getElementById('btn-download-ats-pdf').classList.remove('hidden');
  } finally {
    btn.textContent = 'Generate ATS Resume';
    btn.disabled = false;
  }
});

document.getElementById('btn-download-ats-pdf').addEventListener('click', () => {
  const content = document.getElementById('ats-preview-content').innerHTML;
  const win = window.open('', '_blank');
  win.document.write(`<html><head><title>Resume</title><style>@page{size:A4;margin:0;}@media print{body{-webkit-print-color-adjust:exact;}}body{margin:0;padding:0.2in 0.3in;font-family:'Segoe UI',Arial,sans-serif;font-size:7.8pt;line-height:1.15;color:#111;}</style></head><body>${content}</body></html>`);
  win.document.close();
  win.focus();
  win.print();
});

// Job Matcher (Last 15 Days, No Duplicates)
const seenJobUrls = [];
document.getElementById('btn-match-jobs').addEventListener('click', async () => {
  const resumeText = document.getElementById('job-resume').value.trim();
  const role = document.getElementById('job-role').value.trim();
  const location = document.getElementById('job-location').value.trim();
  if (!resumeText || !role || !location) return alert('Fill in Resume, Target Role, and Location.');

  const box = document.getElementById('jobs-results');
  box.innerHTML = '<div class="card"><p class="muted">Finding matching jobs from last 15 days...</p></div>';

  const res = await fetch('/api/match-jobs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ resumeText, role, location, excludeUrls: seenJobUrls })
  });
  const data = await res.json();
  const jobs = data.jobs || [];
  jobs.forEach(j => { if (j.applyUrl) seenJobUrls.push(j.applyUrl); });
  box.innerHTML = jobs.length === 0
    ? '<div class="card"><p class="muted">No more new jobs found in the last 15 days.</p></div>'
    : jobs.map(j => `
    <div class="lead-card">
      <div class="lead-header">
        <div>
          <strong>${escapeHtml(j.title)}</strong>
          <div class="lead-meta">${escapeHtml(j.company)}</div>
        </div>
        <a href="${escapeHtml(j.applyUrl)}" target="_blank" class="btn btn-primary btn-sm">View / Apply</a>
      </div>
      <p style="font-size:0.9rem;">${escapeHtml(j.matchReason)}</p>
    </div>
  `).join('');
});
