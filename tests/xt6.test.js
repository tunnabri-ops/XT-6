'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { extract, parseHtml, decodeEntities, toMarkdown } = require('../src/index');
const { handle } = require('../src/mcp');
const { createStudioServer } = require('../src/studio');

const sample = fs.readFileSync(path.join(__dirname, '..', 'examples', 'sample.html'), 'utf8');

test('extracts title, author, description and canonical URL', () => {
  const r = extract(sample);
  assert.equal(r.title, 'Why Small Tools Win — Example Blog');
  assert.equal(r.author, 'Ada Example');
  assert.match(r.description, /small, sharp tools/);
  assert.equal(r.canonicalUrl, 'https://example.com/why-small-tools-win');
  assert.equal(r.siteName, 'Example Blog');
  assert.equal(r.language, 'en');
});

test('keeps the article and drops nav, sidebar, footer and scripts', () => {
  const r = extract(sample);
  assert.match(r.markdown, /# Why Small Tools Win/);
  assert.match(r.markdown, /\*\*one thing\*\*/);
  assert.doesNotMatch(r.markdown, /newsletter/);
  assert.doesNotMatch(r.markdown, /Copyright nobody/);
  assert.doesNotMatch(r.markdown, /tracking/);
  assert.doesNotMatch(r.markdown, /About/);
});

test('resolves relative links against the base URL', () => {
  const r = extract(sample, { baseUrl: 'https://example.com/post' });
  assert.match(r.markdown, /\[full guide\]\(https:\/\/example\.com\/guide\)/);
  assert.deepEqual(r.links.map((l) => l.href), ['https://example.com/guide']);
});

test('builds an outline, word count and reading time', () => {
  const r = extract(sample);
  assert.deepEqual(r.outline, [
    { level: 1, text: 'Why Small Tools Win' },
    { level: 2, text: 'Three rules' },
  ]);
  assert.ok(r.wordCount > 30);
  assert.equal(r.readingTimeMinutes, 1);
});

test('converts lists, blockquotes, code and tables to Markdown', () => {
  const html = `<body><article><h1>T</h1>
    <p>${'word '.repeat(40)}</p>
    <ol><li>first</li><li>second<ul><li>nested</li></ul></li></ol>
    <pre><code class="language-js">const x = 1 &lt; 2;</code></pre>
    <table><tr><th>Name</th><th>Size</th></tr><tr><td>xt6</td><td>small</td></tr></table>
    </article></body>`;
  const r = extract(html);
  assert.match(r.markdown, /1\. first/);
  assert.match(r.markdown, / {2}- nested/);
  assert.match(r.markdown, /```js\nconst x = 1 < 2;\n```/);
  assert.match(r.markdown, /\| Name \| Size \|/);
  assert.match(r.markdown, /\| xt6 \| small \|/);
});

test('decodes named, decimal and hex entities', () => {
  assert.equal(decodeEntities('Fish &amp; Chips &#8212; caf&#xe9;'), 'Fish & Chips — café');
  assert.equal(decodeEntities('&unknown; stays'), '&unknown; stays');
});

test('parser survives unclosed and implicitly closed tags', () => {
  const r = extract('<body><article><h1>Hi<p>one<p>two<ul><li>a<li>b</ul></article>');
  assert.match(r.markdown, /one/);
  assert.match(r.markdown, /two/);
  assert.match(r.markdown, /- a/);
  assert.match(r.markdown, /- b/);
});

test('link-heavy boilerplate does not beat the real article', () => {
  const links = Array.from({ length: 40 }, (_, i) =>
    `<a href="/x${i}">Some navigation link number ${i} here</a>`).join(' ');
  const article = `<article><h1>Real Story</h1>${'<p>This is a genuine paragraph with enough words to matter for a reader who came here for the story itself today.</p>'.repeat(4)}</article>`;
  const r = extract(`<body><div class="link-farm">${links}</div>${article}</body>`);
  assert.match(r.markdown, /Real Story/);
  assert.doesNotMatch(r.markdown, /navigation link number 39/);
});

test('reads Open Graph and JSON-LD metadata', () => {
  const html = `<html><head><title>Fallback</title>
    <meta property="og:title" content="OG Title">
    <meta property="article:published_time" content="2026-12-22T10:00:00Z">
    <script type="application/ld+json">{"@type":"Article","author":{"name":"Json Author"}}</script>
    </head><body><article><p>${'text '.repeat(50)}</p></article></body></html>`;
  const r = extract(html);
  assert.equal(r.title, 'OG Title');
  assert.equal(r.author, 'Json Author');
  assert.equal(r.publishedAt, '2026-12-22T10:00:00Z');
});

test('collects images and skips data URIs', () => {
  const html = `<body><article><p>${'word '.repeat(40)}</p>
    <img src="/a.png" alt="A"><img src="data:image/png;base64,xx" alt="B"></article></body>`;
  const r = extract(html, { baseUrl: 'https://site.test/page' });
  assert.deepEqual(r.images, [{ alt: 'A', src: 'https://site.test/a.png' }]);
  assert.match(r.markdown, /!\[A\]\(https:\/\/site\.test\/a\.png\)/);
});

test('hidden elements are removed', () => {
  const html = `<body><article><p>${'visible '.repeat(30)}</p>
    <p style="display:none">secret promo</p><p hidden>also secret</p></article></body>`;
  const r = extract(html);
  assert.doesNotMatch(r.markdown, /secret/);
});

test('plain text output strips Markdown syntax', () => {
  const r = extract(sample);
  assert.doesNotMatch(r.text, /\*\*/);
  assert.doesNotMatch(r.text, /^#/m);
  assert.match(r.text, /Why Small Tools Win/);
});

test('empty and non-article pages return empty content, not a crash', () => {
  const r = extract('<html><body></body></html>');
  assert.equal(r.markdown, '');
  assert.equal(r.wordCount, 0);
  assert.equal(r.readingTimeMinutes, 0);
});

test('toMarkdown works directly on a parsed tree', () => {
  const root = parseHtml('<div><h2>Head</h2><p>Body <em>text</em></p></div>');
  assert.equal(toMarkdown(root), '## Head\n\nBody *text*');
});

test('MCP handler lists tools and extracts HTML', async () => {
  const list = await handle({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
  assert.deepEqual(list.result.tools.map((t) => t.name), ['extract_html', 'extract_url']);
  const call = await handle({
    jsonrpc: '2.0', id: 2, method: 'tools/call',
    params: { name: 'extract_html', arguments: { html: sample } },
  });
  const value = JSON.parse(call.result.content[0].text);
  assert.match(value.markdown, /Why Small Tools Win/);
  const bad = await handle({ jsonrpc: '2.0', id: 3, method: 'nope' });
  assert.equal(bad.error.code, -32601);
});

test('studio serves the page and the extract API', async () => {
  const server = createStudioServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const page = await fetch(base + '/');
    assert.equal(page.status, 200);
    assert.match(await page.text(), /XT-6 Studio/);
    const res = await fetch(base + '/api/extract', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ html: sample }),
    });
    const data = await res.json();
    assert.match(data.markdown, /Why Small Tools Win/);
    const bad = await fetch(base + '/api/extract', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(bad.status, 400);
  } finally {
    server.close();
  }
});
