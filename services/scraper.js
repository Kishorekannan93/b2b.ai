const cheerio = require('cheerio');

const EMAIL_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const PHONE_REGEX = /(?:\+91[\s-]?)?[6-9]\d{9}|\b0\d{2,4}[\s-]?\d{6,8}\b/g;
const IGNORED_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.gif', '.svg', '.webp', '.css', '.js', '.woff', '.ttf'];

function isValidEmail(email) {
  const lower = email.toLowerCase();
  if (IGNORED_EXTENSIONS.some(ext => lower.endsWith(ext))) return false;
  if (
    lower.includes('example.com') ||
    lower.includes('sentry.io') ||
    lower.includes('wixpress.com') ||
    lower.endsWith('@google.com') ||
    lower.startsWith('noreply@') ||
    lower.startsWith('no-reply@') ||
    lower.startsWith('.com')
  ) return false;
  return true;
}

async function fetchWithTimeout(url, timeoutMs = 8000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
      }
    });
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function extractEmailsFromHtml(html) {
  if (!html) return [];
  const $ = cheerio.load(html);
  const emails = new Set();

  $('a[href^="mailto:"]').each((_, el) => {
    const href = $(el).attr('href') || '';
    const email = href.replace(/^mailto:/i, '').split('?')[0].trim();
    if (email && isValidEmail(email)) emails.add(email.toLowerCase());
  });

  const textMatches = html.match(EMAIL_REGEX) || [];
  for (const m of textMatches) {
    if (isValidEmail(m)) emails.add(m.toLowerCase());
  }

  return Array.from(emails);
}

function extractPhonesFromHtml(html) {
  if (!html) return [];
  const $ = cheerio.load(html);
  const phones = new Set();

  $('a[href^="tel:"]').each((_, el) => {
    const href = ($(el).attr('href') || '').replace(/^tel:/i, '').trim();
    if (href.length >= 8) phones.add(href);
  });

  const text = $('body').text() || '';
  const matches = text.match(PHONE_REGEX) || [];
  for (const m of matches) {
    const clean = m.trim();
    if (clean.length >= 10 && !clean.includes('9999999')) phones.add(clean);
  }
  return Array.from(phones).slice(0, 5);
}

async function scrapeCompanyDetails(websiteUrl) {
  let baseUrl = websiteUrl;
  try {
    const u = new URL(websiteUrl);
    baseUrl = `${u.protocol}//${u.host}`;
  } catch {
    return { reachable: false, emails: [], phones: [], summary: '', title: websiteUrl };
  }

  const homeHtml = await fetchWithTimeout(baseUrl);
  if (!homeHtml) {
    return { reachable: false, emails: [], phones: [], summary: '', title: baseUrl };
  }

  const lowerHtml = homeHtml.toLowerCase();
  if (
    lowerHtml.includes('domain for sale') ||
    lowerHtml.includes('buy this domain') ||
    lowerHtml.includes('godaddy.com/forsale') ||
    lowerHtml.includes('403 forbidden') ||
    lowerHtml.includes('/lander?')
  ) {
    return { reachable: false, emails: [], phones: [], summary: '', title: baseUrl };
  }

  const $ = cheerio.load(homeHtml);
  const title = $('title').text().trim() || baseUrl;
  const metaDesc = $('meta[name="description"]').attr('content') || $('meta[property="og:description"]').attr('content') || '';
  const bodySnippet = $('p').slice(0, 3).text().replace(/\s+/g, ' ').trim().slice(0, 300);
  const summary = (metaDesc || bodySnippet).trim();

  let emails = extractEmailsFromHtml(homeHtml);
  let phones = extractPhonesFromHtml(homeHtml);

  // Discover actual Career / Contact links from the homepage
  const discoveredLinks = new Set();
  $('a[href]').each((_, el) => {
    const href = ($(el).attr('href') || '').trim();
    const linkText = $(el).text().toLowerCase();
    if (/career|job|hiring|contact|reach|about/i.test(href + ' ' + linkText)) {
      try {
        const full = new URL(href, baseUrl).href;
        if (full.startsWith(baseUrl)) discoveredLinks.add(full);
      } catch { }
    }
  });

  const fallbackPaths = ['/careers', '/career', '/jobs', '/contact', '/contact-us', '/contact.html', '/about'];
  for (const p of fallbackPaths) discoveredLinks.add(`${baseUrl}${p}`);

  // Prioritize career/job links first, then contact links
  const sortedLinks = Array.from(discoveredLinks).sort((a, b) => {
    const aCareer = /career|job|hiring/i.test(a) ? 0 : 1;
    const bCareer = /career|job|hiring/i.test(b) ? 0 : 1;
    return aCareer - bCareer;
  }).slice(0, 6);

  let contactUrl = '';
  let careersUrl = '';
  for (const link of sortedLinks) {
    if (!careersUrl && /career|job|hiring/i.test(link)) careersUrl = link;
    if (!contactUrl && /contact|reach/i.test(link)) contactUrl = link;
    if (emails.length > 0 && phones.length > 0) break;
    const subHtml = await fetchWithTimeout(link, 5000);
    if (subHtml) {
      if (emails.length === 0) emails = extractEmailsFromHtml(subHtml);
      if (phones.length === 0) phones = extractPhonesFromHtml(subHtml);
    }
  }

  // Prioritize hr@, careers@, jobs@ emails if multiple found
  emails.sort((a, b) => {
    const aHr = /^(hr|career|careers|jobs|recruit|talent)@/i.test(a) ? 0 : 1;
    const bHr = /^(hr|career|careers|jobs|recruit|talent)@/i.test(b) ? 0 : 1;
    return aHr - bHr;
  });

  return { reachable: true, emails, phones, summary, title, contactUrl, careersUrl };
}

async function searchCompanies(industry, location, maxResults = 8, apiKey = '', excludeNames = [], serperApiKey = '') {
  const query = `${industry} in ${location}`;
  const results = [];
  const excludeSet = new Set(excludeNames.map(n => n.toLowerCase()));

  // 0. Real Google Maps / Places via Serper.dev (Multi-query + Paginated)
  if (serperApiKey) {
    const baseQueries = [industry];
    if (/software|it\b|tech|developer/i.test(industry)) {
      baseQueries.push('IT company', 'software development company', 'IT solutions', 'software solutions', 'tech startups');
    }
    for (const qTerm of baseQueries) {
      if (results.length >= maxResults) break;
      for (let page = 1; page <= 3 && results.length < maxResults; page++) {
        try {
          const res = await fetch('https://google.serper.dev/places', {
            method: 'POST',
            headers: { 'X-API-KEY': serperApiKey, 'Content-Type': 'application/json' },
            body: JSON.stringify({ q: `${qTerm} in ${location}`, num: 20, page })
          });
      if (res.ok) {
        const data = await res.json();
        for (const place of data.places || []) {
          if (results.length >= maxResults) break;
          if (place.title && place.website && !excludeSet.has(place.title.toLowerCase())) {
            let siteUrl = place.website;
            if (siteUrl.includes('google.com/')) {
              // Resolve real official website via Serper search if Google Maps returned a google.com/goto redirect
              try {
                const sRes = await fetch('https://google.serper.dev/search', {
                  method: 'POST',
                  headers: { 'X-API-KEY': serperApiKey, 'Content-Type': 'application/json' },
                  body: JSON.stringify({ q: `${place.title} ${location} official website`, num: 3 })
                });
                if (sRes.ok) {
                  const sData = await sRes.json();
                  const real = (sData.organic || []).find(o => o.link && !o.link.includes('google.com') && !o.link.includes('justdial') && !o.link.includes('indiamart'));
                  if (real) siteUrl = real.link;
                  else continue;
                }
              } catch { continue; }
            }
            excludeSet.add(place.title.toLowerCase());
            results.push({
              title: place.title,
              website: siteUrl,
              snippet: place.address || '',
              phone: place.phoneNumber || ''
            });
          }
        }
      }
        } catch { break; }
      }
    }
  }

  // 1. Try DuckDuckGo Lite
  const ddgHtml = await fetchWithTimeout(`https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(query)}`, 10000);
  if (ddgHtml) {
    const $ = cheerio.load(ddgHtml);
    $('a.result-link').each((_, el) => {
      if (results.length >= maxResults) return false;
      const title = $(el).text().trim();
      let href = $(el).attr('href') || '';
      if (href.includes('uddg=')) {
        try {
          href = new URL('https://duckduckgo.com' + href).searchParams.get('uddg') || href;
        } catch { }
      }
      if (href.startsWith('http') && !href.includes('duckduckgo.com')) {
        results.push({ title, website: href, snippet: '' });
      }
    });
  }

  // 2. Fallback to Bing Search if DuckDuckGo returned 0
  if (results.length === 0) {
    const bingHtml = await fetchWithTimeout(`https://www.bing.com/search?q=${encodeURIComponent(query)}`, 10000);
    if (bingHtml) {
      const $ = cheerio.load(bingHtml);
      $('li.b_algo h2 a').each((_, el) => {
        if (results.length >= maxResults) return false;
        const title = $(el).text().trim();
        const href = $(el).attr('href') || '';
        if (href.startsWith('http') && !href.includes('bing.com') && !href.includes('microsoft.com')) {
          results.push({ title, website: href, snippet: '' });
        }
      });
    }
  }

  // 3. Fallback to Gemini AI to list real companies (including startups) + websites, excluding already found ones
  if (results.length === 0 && apiKey) {
    try {
      const excludeText = excludeNames.length > 0 ? `\nDO NOT include any of these already-listed companies: ${excludeNames.slice(0, 60).join(', ')}.` : '';
      const prompt = `List ${maxResults} real ${industry} companies (including small startups, mid-size firms, and agencies) in ${location} that have an official website.${excludeText}
Return ONLY a JSON array of objects with keys "title" (company name) and "website" (full https:// URL). No markdown, no code fences.`;
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${encodeURIComponent(apiKey)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] })
      });
      if (res.ok) {
        const data = await res.json();
        const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
        const parsed = JSON.parse(raw.replace(/```json|```/g, '').trim());
        if (Array.isArray(parsed)) {
          for (const item of parsed) {
            if (item.title && item.website && item.website.startsWith('http') && !excludeSet.has(item.title.toLowerCase())) {
              results.push({ title: item.title, website: item.website, snippet: '' });
            }
          }
        }
      }
    } catch { }
  }

  return results;
}

async function searchEmailViaSerper(companyName, location, serperApiKey) {
  if (!serperApiKey) return [];
  try {
    const q = `"${companyName}" ${location} email OR hr OR careers OR contact "@"`
    const res = await fetch('https://google.serper.dev/search', {
      method: 'POST',
      headers: { 'X-API-KEY': serperApiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ q, num: 5 })
    });
    if (!res.ok) return [];
    const data = await res.json();
    const found = new Set();
    for (const item of data.organic || []) {
      const text = `${item.title || ''} ${item.snippet || ''}`;
      const matches = text.match(EMAIL_REGEX) || [];
      for (const m of matches) {
        if (isValidEmail(m)) found.add(m.toLowerCase());
      }
    }
    return Array.from(found);
  } catch {
    return [];
  }
}

module.exports = {
  searchCompanies,
  scrapeCompanyDetails,
  searchEmailViaSerper
};
