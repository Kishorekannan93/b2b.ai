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
    ? 'Adapt and highlight the tech stack, tools, and keywords to match the Job Description while keeping the candidate experience realistic.'
    : 'Keep the candidate\'s original tech stack, only rewording bullets to be ATS-friendly for the Job Description.';

  const prompt = `You are an expert ATS Resume Writer.
Base Resume:
"${resumeText}"

Target Job Description:
"${jobDescription}"

RULES:
- Rewrite the resume content to be 100% ATS-friendly and tailored to the Job Description.
- ${techInstruction}
- Output ONLY valid JSON with keys:
  "name": string,
  "contactLine": string,
  "summary": string,
  "skills": string (comma-separated),
  "experience": array of strings (bullet points),
  "projects": array of strings (bullet points),
  "education": string
- No markdown asterisks (* or **). Plain clean text only.`;

  const raw = await callGemini(prompt, apiKey);
  if (raw) {
    try {
      const parsed = JSON.parse(raw.replace(/```json|```/g, '').trim());
      if (parsed.summary) return parsed;
    } catch {}
  }

  return {
    name: 'Candidate Name',
    contactLine: 'Email | Phone | Location',
    summary: cleanPlainText(resumeText).slice(0, 300),
    skills: 'Java, Spring Boot, React.js, Node.js, SQL, REST APIs',
    experience: ['Tailored experience matching the target job description.'],
    projects: ['Full-stack project aligned with role requirements.'],
    education: 'B.E. / B.Tech in Computer Science'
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
