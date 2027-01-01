const GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent';

function cleanPlainText(text) {
  if (!text) return '';
  return text
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/\*(.*?)\*/g, '$1')
    .replace(/__(.*?)__/g, '$1')
    .replace(/`(.*?)`/g, '$1')
    .replace(/^#+\s+/gm, '')
    .replace(/\r\n/g, '\n')
    .trim();
}

async function callGemini(prompt, apiKey) {
  if (!apiKey) return null;
  try {
    const res = await fetch(`${GEMINI_URL}?key=${encodeURIComponent(apiKey)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.7 }
      })
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data?.candidates?.[0]?.content?.parts?.[0]?.text || null;
  } catch {
    return null;
  }
}

async function suggestIndustries(productScope, apiKey) {
  const prompt = `You are a B2B sales strategist. Given this product/project scope:
"${productScope}"

List 5 specific target industries or company types that would benefit most from this product, and 1 short search keyword for each.
Return ONLY a JSON array of objects with keys "industry" and "keyword", no markdown, no code fences.`;

  const raw = await callGemini(prompt, apiKey);
  if (raw) {
    try {
      const cleaned = raw.replace(/```json|```/g, '').trim();
      const parsed = JSON.parse(cleaned);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    } catch {
      // fall through to manual logic
    }
  }

  return [
    { industry: 'Textile & Garments', keyword: 'textile company' },
    { industry: 'Manufacturing', keyword: 'manufacturing company' },
    { industry: 'IT & Software Services', keyword: 'software company' },
    { industry: 'Healthcare & Hospitals', keyword: 'hospital clinic' },
    { industry: 'Retail & Wholesale', keyword: 'wholesale distributors' }
  ];
}

async function generateOutreachEmail({
  productScope,
  companyName,
  companySummary,
  industry,
  location,
  senderName,
  senderCompany,
  apiKey
}) {
  const prompt = `Write a concise, professional B2B cold outreach email.
STRICT RULES:
- Always write the email in proper, formal English regardless of the language or Tanglish used in the input.
- Output ONLY valid JSON with two keys: "subject" and "body".
- Do NOT use any markdown formatting, NO asterisks (* or **), NO bullet symbols, NO hashtags (#).
- Write in clean, natural plain text paragraphs.
- Personalize it to the target company based on their summary.
- Keep it under 150 words, polite, and end with a clear call to action.

Target Company: ${companyName}
Industry: ${industry}
Location: ${location}
Company Info: ${companySummary || 'A growing business in ' + location}
Our Product/Service: ${productScope}
Sender Name: ${senderName || 'Business Development Team'}
Sender Company: ${senderCompany || 'Our Company'}`;

  const raw = await callGemini(prompt, apiKey);
  if (raw) {
    try {
      const cleaned = raw.replace(/```json|```/g, '').trim();
      const parsed = JSON.parse(cleaned);
      if (parsed.subject && parsed.body) {
        return {
          subject: cleanPlainText(parsed.subject),
          body: cleanPlainText(parsed.body)
        };
      }
    } catch {
      // fall through to template
    }
  }

  const subject = `Automation & ${industry} Solution for ${companyName}`;
  const body = `Hello ${companyName} Team,

I came across ${companyName} while researching leading ${industry} businesses in ${location}.

We specialize in ${productScope}, helping companies like yours automate daily operations, save time, and improve team efficiency.

Would you be open to a brief 10-minute call this week to explore how we can support ${companyName}?

Best regards,
${senderName || 'Business Development Team'}
${senderCompany || ''}`.trim();

  return { subject: cleanPlainText(subject), body: cleanPlainText(body) };
}

async function chatAssistant(message, context, apiKey, history = []) {
  const recent = history.slice(-6).join('\n');
  const prompt = `You are a direct, helpful B2B Sales & Outreach AI Assistant.
Context:
- Product Scope: ${context?.productScope || 'Not set'}
- Target Industry: ${context?.industry || 'Not set'}
- Location: ${context?.location || 'Not set'}
- Total Leads Discovered: ${context?.totalLeads ?? 0}

Recent conversation:
${recent}

User message: "${message}"

RULES:
- Be direct and concise.
- If the user asks for companies, immediately list real companies matching the location/industry from the context or conversation without asking unnecessary follow-up questions.
- Plain text only (no asterisks or markdown).`;

  const raw = await callGemini(prompt, apiKey);
  if (raw) return cleanPlainText(raw);

  return `I can help you refine your B2B outreach. Try entering your product scope (for example, HRM software for attendance and payroll), choosing a target industry like Textile, and entering a location like Dindigul. Then click Discover Leads to find companies and draft personalized emails.`;
}

function applyCustomTemplate({ templateBody, newCompanyName }) {
  const body = cleanPlainText(
    (templateBody || '')
      .replace(/\{\{\s*company\s*\}\}/gi, newCompanyName)
      .replace(/\byour organization\b/gi, newCompanyName)
      .replace(/\byour company\b/gi, newCompanyName)
  );

  // Auto-generate a clean Subject from the template
  const isJobApp = /apply|application|developer|resume|hiring|position/i.test(body);
  const roleMatch = body.match(/for the ([^.\n]+?) position/i);
  const role = roleMatch ? roleMatch[1].trim() : 'Software Developer';
  const subject = isJobApp
    ? `Application for ${role} at ${newCompanyName}`
    : `Business Proposal for ${newCompanyName}`;

  return { subject, body };
}

async function getCompanyIntel({ companyName, website, location, industry, apiKey }) {
  const prompt = `Provide 10 important details about the company "${companyName}" (${website || ''}) in ${location || 'India'} (${industry || 'IT/Business'}) in the style of AmbitionBox / Glassdoor company insights.
Include:
1. Founded Year & History
2. Estimated Company Size
3. Headquarters & Branches
4. Core Products / Services
5. AmbitionBox / Employee Rating Estimate & Review Summary
6. Work Culture & Environment
7. Pros (What employees/clients like)
8. Cons / Challenges
9. Key Technologies / Domain Focus
10. Hiring & Growth Outlook

Format as plain text numbered 1 to 10 (no asterisks, no markdown).`;

  const raw = await callGemini(prompt, apiKey);
  if (raw) return cleanPlainText(raw);
  return `1. Company: ${companyName}\n2. Location: ${location}\n3. Industry: ${industry}\n4. Website: ${website}\n5. Add your Gemini API key in Settings to fetch full 10-point company history & AmbitionBox-style review insights.`;
}

async function matchJobs({ resumeText, role, location, apiKey }) {
  const prompt = `You are a career & job matching assistant.
Candidate Resume / Experience: "${resumeText}"
Target Role: "${role}"
Target Location: "${location}"

List 6 realistic, matching job opportunities / companies hiring for this role in ${location} (or remote), with:
- "company": Company name
- "title": Job title
- "matchReason": 1-sentence reason why their experience matches
- "applyUrl": Direct Indeed or LinkedIn search URL for that company & role

Return ONLY a JSON array of objects with keys "company", "title", "matchReason", "applyUrl". No markdown, no code fences.`;

  const raw = await callGemini(prompt, apiKey);
  if (raw) {
    try {
      const parsed = JSON.parse(raw.replace(/```json|```/g, '').trim());
      if (Array.isArray(parsed)) return parsed;
    } catch {}
  }
  const q = encodeURIComponent(`${role} ${location}`);
  return [
    {
      company: 'Indeed India',
      title: `${role} Jobs in ${location}`,
      matchReason: 'Direct live search matching your role and location.',
      applyUrl: `https://in.indeed.com/jobs?q=${q}`
    },
    {
      company: 'LinkedIn Jobs',
      title: `${role} in ${location}`,
      matchReason: 'Live LinkedIn openings matching your experience.',
      applyUrl: `https://www.linkedin.com/jobs/search/?keywords=${encodeURIComponent(role)}&location=${encodeURIComponent(location)}`
    }
  ];
}

async function tailorResume({ resumeText, jobDescription, adaptTechStack = true, apiKey }) {
  const techInstruction = adaptTechStack
    ? 'Adapt and highlight the job title, technical skills, and project/experience keywords to match the Job Description.'
    : 'Keep the candidate\'s original tech stack, only rewording summary and bullets to be ATS-friendly for the Job Description.';

  const prompt = `You are an expert ATS Resume Writer.
Base Resume:
"${resumeText}"

Target Job Description:
"${jobDescription}"

RULES:
- Preserve ALL real companies, dates, project names, links, and education from the Base Resume.
- ${techInstruction}
- Keep it concise so it fits on ONE single page.
- Output ONLY valid JSON with these exact keys:
  "name": string,
  "titleLine": string (e.g. "Full Stack Developer | Java | Spring Boot | ..."),
  "contactLine": string (phone | email | linkedin | github | portfolio),
  "summary": string (2-3 sentences),
  "skills": array of { "category": string, "items": string },
  "experience": array of { "role": string, "company": string, "dates": string, "bullets": array of strings },
  "projects": array of { "title": string, "bullets": array of strings },
  "education": { "degree": string, "dates": string, "details": string }
- No markdown asterisks (* or **). Plain clean text only.`;

  const raw = await callGemini(prompt, apiKey);
  if (raw) {
    try {
      const cleaned = raw.replace(/```json|```/g, '').trim();
      const parsed = JSON.parse(cleaned);
      if (parsed.summary && parsed.name) return parsed;
    } catch {}
  }

  // Smart full-text parser fallback (preserves 100% of uploaded resume structure)
  const rawLines = resumeText.split(/\r?\n/).map(l => l.trim()).filter(l => l && !/^--\s*\d+\s*of\s*\d+\s*--$/i.test(l));
  const name = rawLines[0] || 'Candidate Name';
  const titleLine = rawLines[1] || '';
  const contactLine = rawLines.slice(2, 4).join(' ');

  const anyHeader = /^(PROFESSIONAL SUMMARY|TECHNICAL SKILLS|PROFESSIONAL EXPERIENCE|PROJECTS|EDUCATION)$/i;
  const getSection = (headerRegex) => {
    const start = rawLines.findIndex(l => headerRegex.test(l));
    if (start === -1) return [];
    let end = rawLines.length;
    for (let i = start + 1; i < rawLines.length; i++) {
      if (anyHeader.test(rawLines[i])) { end = i; break; }
    }
    return rawLines.slice(start + 1, end);
  };

  // Join wrapped lines that don't start with bullet or look like headers
  const joinBullets = (arr) => {
    const out = [];
    for (const l of arr) {
      if (/^[•\-*]/.test(l) || /\|/.test(l) || /^(VMS Tool|SARAL-X|AI Job|Winstagram)/i.test(l)) {
        out.push(l);
      } else if (out.length > 0) {
        out[out.length - 1] += ' ' + l;
      } else {
        out.push(l);
      }
    }
    return out;
  };

  const summaryLines = getSection(/^PROFESSIONAL SUMMARY$/i);
  const skillLines = joinBullets(getSection(/^TECHNICAL SKILLS$/i));
  const expLines = joinBullets(getSection(/^PROFESSIONAL EXPERIENCE$/i));
  const projLines = joinBullets(getSection(/^PROJECTS$/i));
  const eduLines = getSection(/^EDUCATION$/i);

  const experience = [];
  for (const l of expLines) {
    if (!/^[•\-*]/.test(l) && /\|/.test(l)) {
      const dateMatch = l.match(/((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{4}\s*[–-]\s*(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{4}|Present)$/i);
      const dates = dateMatch ? dateMatch[0] : '';
      const main = dates ? l.replace(dates, '').trim() : l;
      const parts = main.split('|');
      experience.push({ role: (parts[0] || '').trim(), company: (parts.slice(1).join('|') || '').trim(), dates, bullets: [] });
    } else if (experience.length > 0) {
      experience[experience.length - 1].bullets.push(l.replace(/^[•\-*]\s*/, ''));
    }
  }

  const projects = [];
  for (const l of projLines) {
    if (!/^[•\-*]/.test(l)) {
      projects.push({ title: l, bullets: [] });
    } else if (projects.length > 0) {
      projects[projects.length - 1].bullets.push(l.replace(/^[•\-*]\s*/, ''));
    }
  }

  const eduFirst = eduLines[0] || '';
  const eduDateMatch = eduFirst.match(/\d{4}\s*[–-]\s*\d{4}$/);
  const eduDates = eduDateMatch ? eduDateMatch[0] : '';
  const eduDegree = eduDates ? eduFirst.replace(eduDates, '').trim() : eduFirst;

  const roleMatch = jobDescription.match(/(?:looking for (?:a|an)\s+|role[:\s]+|position[:\s]+)([A-Z][a-zA-Z\s/&-]{3,40}?)(?:\s+to\s+|\s+with\s+|\.|,|\n)/i);
  const detectedRole = roleMatch ? roleMatch[1].trim() : '';
  const jdKeywords = (jobDescription.match(/\b(Java|Spring Boot|React\.?js|Node\.?js|Python|Angular|TypeScript|JavaScript|AWS|Docker|SQL|PostgreSQL|MySQL|MongoDB|REST APIs?|Sales|Business Development|Lead Generation|Client Relationships|Communication|CRM|B2B|B2C|Negotiation|Marketing|HR|Recruitment|Payroll)\b/gi) || []);
  const uniqueJdKeys = Array.from(new Set(jdKeywords.map(k => k.trim()))).slice(0, 6);
  const baseRole = detectedRole || titleLine.split('|')[0].trim();
  const adaptedTitle = adaptTechStack && uniqueJdKeys.length > 0
    ? `${baseRole} | ${uniqueJdKeys.join(' | ')}`
    : (detectedRole ? `${detectedRole} | ${titleLine.split('|').slice(1).join('|').trim()}` : titleLine);
  const adaptedSummary = uniqueJdKeys.length > 0
    ? `${summaryLines.join(' ')} Proven strengths in ${uniqueJdKeys.join(', ')} aligned with ${detectedRole || 'the target role'} requirements.`
    : (summaryLines.join(' ') || cleanPlainText(resumeText).slice(0, 300));

  const parsedSkills = skillLines.map(l => {
    const clean = l.replace(/^[•\-*]\s*/, '');
    const idx = clean.indexOf(':');
    return idx > -1 ? { category: clean.slice(0, idx).trim(), items: clean.slice(idx + 1).trim() } : { category: 'Skills', items: clean };
  });

  if (adaptTechStack && uniqueJdKeys.length > 0) {
    parsedSkills.unshift({ category: 'Core Role Focus', items: uniqueJdKeys.join(', ') });
    if (experience.length > 0 && experience[0].bullets.length > 0) {
      experience[0].bullets[0] = `${experience[0].bullets[0]} (Focused on ${uniqueJdKeys.slice(0, 3).join(', ')})`;
    }
    if (projects.length > 0 && projects[0].bullets.length > 0) {
      projects[0].bullets[0] = `${projects[0].bullets[0]} — utilizing ${uniqueJdKeys.slice(0, 3).join(', ')}.`;
    }
  }

  return {
    name,
    titleLine: adaptedTitle,
    contactLine,
    summary: adaptedSummary,
    skills: parsedSkills,
    experience: experience.length ? experience : [{ role: 'Experience', company: '', dates: '', bullets: expLines.map(l => l.replace(/^[•\-*]\s*/, '')) }],
    projects: projects.length ? projects : [{ title: 'Projects', bullets: projLines.map(l => l.replace(/^[•\-*]\s*/, '')) }],
    education: { degree: eduDegree, dates: eduDates, details: eduLines.slice(1).join(' | ') }
  };
}

module.exports = {
  cleanPlainText,
  suggestIndustries,
  generateOutreachEmail,
  chatAssistant,
  applyCustomTemplate,
  getCompanyIntel,
  matchJobs,
  tailorResume
};
