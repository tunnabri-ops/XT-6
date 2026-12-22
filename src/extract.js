'use strict';

const { parseHtml, textContent, findAll, findFirst, clone } = require('./parser');
const { toMarkdown, toPlainText, resolveUrl } = require('./markdown');

const DROP_TAGS = new Set([
  'script','style','noscript','svg','iframe','form','button','select',
  'textarea','input','nav','footer','aside','object','embed','canvas',
  'video','audio','map','dialog',
]);

const BOILERPLATE = /(^|[-_\s])(nav|navbar|menu|sidebar|footer|header|cookie|popup|modal|banner|advert|ads|promo|share|social|related|recommend|newsletter|subscribe|breadcrumb|pagination|comment|toolbar|widget|skip-link|site-header|site-footer)([-_\s]|$)/i;

function cleanTree(node) {
  if (node.type !== 'element') return node;
  node.children = node.children.filter((child) => {
    if (child.type !== 'element') return true;
    if (DROP_TAGS.has(child.tag)) return false;
    if (child.attrs.hidden !== undefined) return false;
    if ((child.attrs['aria-hidden'] || '').toLowerCase() === 'true') return false;
    const style = (child.attrs.style || '').replace(/\s/g, '').toLowerCase();
    if (style.includes('display:none') || style.includes('visibility:hidden')) return false;
    const label = `${child.attrs.class || ''} ${child.attrs.id || ''} ${child.attrs.role || ''}`;
    // Never drop the semantic containers themselves on a class-name guess.
    if (!['article','main','body'].includes(child.tag) && BOILERPLATE.test(label)) return false;
    return true;
  });
  for (const child of node.children) cleanTree(child);
  return node;
}

function visibleText(node) {
  return textContent(node).replace(/\s+/g, ' ').trim();
}

function linkDensity(node) {
  const total = visibleText(node).length;
  if (!total) return 1;
  const linkText = findAll(node, (n) => n.tag === 'a')
    .reduce((sum, a) => sum + visibleText(a).length, 0);
  return Math.min(1, linkText / total);
}

function scoreCandidate(node) {
  const text = visibleText(node);
  if (text.length < 80) return -1;
  const paragraphs = findAll(node, (n) => n.tag === 'p')
    .filter((p) => visibleText(p).length > 40).length;
  const headings = findAll(node, (n) => /^h[1-6]$/.test(n.tag)).length;
  const commas = (text.match(/[,;:]/g) || []).length;
  let score = text.length * (1 - linkDensity(node));
  score += paragraphs * 120 + headings * 60 + Math.min(commas, 50) * 4;
  if (node.tag === 'article') score *= 1.35;
  if (node.tag === 'main') score *= 1.25;
  const label = `${node.attrs.class || ''} ${node.attrs.id || ''}`;
  if (/(article|content|post|entry|story|main|text)/i.test(label)) score *= 1.2;
  return score;
}

function pickContent(body) {
  const candidates = findAll(body, (n) =>
    ['article','main','section','div','td'].includes(n.tag));
  let best = null;
  let bestScore = -1;
  for (const candidate of candidates) {
    const score = scoreCandidate(candidate);
    if (score > bestScore) { bestScore = score; best = candidate; }
  }
  // Prefer the whole body when no container clearly wins, so short pages
  // and landing pages still return everything readable.
  const bodyScore = scoreCandidate(body);
  if (!best || bestScore < bodyScore * 0.55) return body;
  return best;
}

function metaValue(root, keys) {
  for (const meta of findAll(root, (n) => n.tag === 'meta')) {
    const key = (meta.attrs.property || meta.attrs.name || meta.attrs.itemprop || '').toLowerCase();
    if (keys.includes(key) && meta.attrs.content) return meta.attrs.content.trim();
  }
  return '';
}

function jsonLd(root) {
  for (const script of findAll(root, (n) => n.tag === 'script')) {
    if (!/ld\+json/i.test(script.attrs.type || '')) continue;
    try {
      const data = JSON.parse(textContent(script));
      const items = Array.isArray(data) ? data : [data];
      for (const item of items) {
        if (item && (item.headline || item.name || item.author)) return item;
        if (item && Array.isArray(item['@graph'])) {
          const hit = item['@graph'].find((g) => g && (g.headline || g.author));
          if (hit) return hit;
        }
      }
    } catch { /* malformed JSON-LD is common; ignore it */ }
  }
  return null;
}

function authorName(value) {
  if (!value) return '';
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(authorName).filter(Boolean).join(', ');
  return value.name || '';
}

function extractMetadata(root, baseUrl) {
  const titleNode = findFirst(root, (n) => n.tag === 'title');
  const ld = jsonLd(root) || {};
  const canonicalNode = findFirst(root, (n) =>
    n.tag === 'link' && /(^|\s)canonical(\s|$)/i.test(n.attrs.rel || ''));
  const htmlNode = findFirst(root, (n) => n.tag === 'html');
  const timeNode = findFirst(root, (n) => n.tag === 'time' && n.attrs.datetime);

  return {
    title: metaValue(root, ['og:title','twitter:title'])
      || (titleNode ? visibleText(titleNode) : '')
      || ld.headline || ld.name || '',
    description: metaValue(root, ['description','og:description','twitter:description'])
      || ld.description || '',
    author: metaValue(root, ['author','article:author']) || authorName(ld.author),
    publishedAt: metaValue(root, ['article:published_time','date','datepublished'])
      || ld.datePublished || (timeNode ? timeNode.attrs.datetime : ''),
    siteName: metaValue(root, ['og:site_name']) || '',
    language: (htmlNode && htmlNode.attrs.lang) || metaValue(root, ['og:locale']) || '',
    canonicalUrl: resolveUrl(
      (canonicalNode && canonicalNode.attrs.href)
        || metaValue(root, ['og:url']) || baseUrl || '', baseUrl),
    image: resolveUrl(metaValue(root, ['og:image','twitter:image']), baseUrl),
  };
}

function collectLinks(content, baseUrl) {
  const seen = new Set();
  const links = [];
  for (const a of findAll(content, (n) => n.tag === 'a')) {
    const href = resolveUrl(a.attrs.href, baseUrl);
    if (!href || href.startsWith('#') || seen.has(href)) continue;
    seen.add(href);
    links.push({ text: visibleText(a), href });
  }
  return links;
}

function collectImages(content, baseUrl) {
  const seen = new Set();
  const images = [];
  for (const img of findAll(content, (n) => n.tag === 'img')) {
    const src = resolveUrl(img.attrs.src || img.attrs['data-src'], baseUrl);
    if (!src || src.startsWith('data:') || seen.has(src)) continue;
    seen.add(src);
    images.push({ alt: (img.attrs.alt || '').trim(), src });
  }
  return images;
}

/**
 * Extract the readable article from an HTML string.
 * Returns metadata, Markdown, plain text, outline, links and images.
 */
function extract(html, options = {}) {
  const baseUrl = options.baseUrl || options.url || '';
  const root = parseHtml(html);
  const metadata = extractMetadata(root, baseUrl);

  const bodyNode = findFirst(root, (n) => n.tag === 'body') || root;
  const cleaned = cleanTree(clone(bodyNode));
  const content = pickContent(cleaned);

  const markdown = toMarkdown(content, { baseUrl });
  const text = toPlainText(content, { baseUrl });
  const words = text ? text.split(/\s+/).filter(Boolean).length : 0;

  const outline = findAll(content, (n) => /^h[1-6]$/.test(n.tag))
    .map((h) => ({ level: Number(h.tag[1]), text: visibleText(h) }))
    .filter((h) => h.text);

  if (!metadata.title && outline.length) metadata.title = outline[0].text;

  return {
    ...metadata,
    markdown,
    text,
    outline,
    links: collectLinks(content, baseUrl),
    images: collectImages(content, baseUrl),
    wordCount: words,
    readingTimeMinutes: words ? Math.max(1, Math.round(words / 200)) : 0,
  };
}

async function extractUrl(url, options = {}) {
  const parsed = new URL(url);
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error(`Unsupported URL protocol: ${parsed.protocol}`);
  }
  const timeoutMs = options.timeoutMs || 15000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(parsed.href, {
      signal: controller.signal,
      redirect: 'follow',
      headers: {
        'user-agent': options.userAgent || 'XT-6/1.0 (+https://github.com/tunnabri-ops/XT-6)',
        accept: 'text/html,application/xhtml+xml',
      },
    });
    if (!response.ok) throw new Error(`Fetch failed: HTTP ${response.status} for ${parsed.href}`);
    const html = await response.text();
    return { ...extract(html, { baseUrl: response.url || parsed.href }), sourceUrl: response.url || parsed.href };
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { extract, extractUrl, extractMetadata };
