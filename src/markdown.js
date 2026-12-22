'use strict';

const { textContent } = require('./parser');

function collapse(text) {
  return String(text).replace(/[ \t\r\n\f]+/g, ' ');
}

function resolveUrl(url, baseUrl) {
  if (!url) return '';
  const trimmed = String(url).trim();
  if (!baseUrl || /^(https?:|mailto:|tel:|data:|#)/i.test(trimmed)) return trimmed;
  try { return new URL(trimmed, baseUrl).href; } catch { return trimmed; }
}

function inline(node, baseUrl) {
  if (node.type === 'text') return collapse(node.text);
  const inner = () => node.children.map((c) => inline(c, baseUrl)).join('');
  switch (node.tag) {
    case 'br': return '\n';
    case 'strong': case 'b': {
      const t = inner().trim();
      return t ? `**${t}**` : '';
    }
    case 'em': case 'i': {
      const t = inner().trim();
      return t ? `*${t}*` : '';
    }
    case 'code': {
      const t = textContent(node).trim();
      return t ? `\`${t.replace(/`/g, '\\`')}\`` : '';
    }
    case 'del': case 's': {
      const t = inner().trim();
      return t ? `~~${t}~~` : '';
    }
    case 'a': {
      const label = inner().trim() || resolveUrl(node.attrs.href, baseUrl);
      const href = resolveUrl(node.attrs.href, baseUrl);
      if (!href || href.startsWith('#')) return label;
      return `[${label}](${href})`;
    }
    case 'img': {
      const src = resolveUrl(node.attrs.src || node.attrs['data-src'], baseUrl);
      if (!src || src.startsWith('data:')) return '';
      return `![${(node.attrs.alt || '').trim()}](${src})`;
    }
    case 'script': case 'style': case 'noscript': case 'svg':
      return '';
    default:
      return inner();
  }
}

function listItems(node, baseUrl, ordered, depth) {
  const lines = [];
  let index = 1;
  for (const child of node.children) {
    if (child.type !== 'element' || child.tag !== 'li') continue;
    const nested = child.children.filter(
      (c) => c.type === 'element' && (c.tag === 'ul' || c.tag === 'ol'));
    const own = { ...child, children: child.children.filter((c) => !nested.includes(c)) };
    const marker = ordered ? `${index}.` : '-';
    const text = inline(own, baseUrl).trim();
    lines.push(`${'  '.repeat(depth)}${marker} ${text}`);
    for (const sub of nested) {
      lines.push(...listItems(sub, baseUrl, sub.tag === 'ol', depth + 1));
    }
    index++;
  }
  return lines;
}

function tableMarkdown(node, baseUrl) {
  const rows = [];
  const collectRows = (n) => {
    for (const child of n.children || []) {
      if (child.type !== 'element') continue;
      if (child.tag === 'tr') {
        const cells = child.children
          .filter((c) => c.type === 'element' && (c.tag === 'td' || c.tag === 'th'))
          .map((c) => inline(c, baseUrl).trim().replace(/\|/g, '\\|').replace(/\n/g, ' '));
        if (cells.length) rows.push(cells);
      } else if (child.tag !== 'table') collectRows(child);
    }
  };
  collectRows(node);
  if (!rows.length) return '';
  const width = Math.max(...rows.map((r) => r.length));
  const pad = (r) => [...r, ...Array(width - r.length).fill('')];
  const lines = [
    `| ${pad(rows[0]).join(' | ')} |`,
    `| ${Array(width).fill('---').join(' | ')} |`,
    ...rows.slice(1).map((r) => `| ${pad(r).join(' | ')} |`),
  ];
  return lines.join('\n');
}

function block(node, baseUrl, blocks) {
  if (node.type === 'text') {
    const t = collapse(node.text).trim();
    if (t) blocks.push(t);
    return;
  }
  switch (node.tag) {
    case 'script': case 'style': case 'noscript': case 'svg': case 'head':
    case 'nav': case 'footer': case 'form': case 'button': case 'select':
    case 'textarea': case 'input': case 'iframe':
      return;
    case 'h1': case 'h2': case 'h3': case 'h4': case 'h5': case 'h6': {
      const level = Number(node.tag[1]);
      const t = inline(node, baseUrl).trim();
      if (t) blocks.push(`${'#'.repeat(level)} ${t}`);
      return;
    }
    case 'p': {
      const t = inline(node, baseUrl).trim();
      if (t) blocks.push(t);
      return;
    }
    case 'hr':
      blocks.push('---');
      return;
    case 'blockquote': {
      const inner = [];
      for (const child of node.children) block(child, baseUrl, inner);
      const joined = inner.join('\n\n') || inline(node, baseUrl).trim();
      if (joined) blocks.push(joined.split('\n').map((l) => `> ${l}`).join('\n'));
      return;
    }
    case 'pre': {
      const codeNode = node.children.find((c) => c.type === 'element' && c.tag === 'code');
      const lang = codeNode
        ? ((codeNode.attrs.class || '').match(/language-([\w-]+)/) || [])[1] || ''
        : '';
      const code = textContent(node).replace(/\n$/, '');
      if (code.trim()) blocks.push('```' + lang + '\n' + code + '\n```');
      return;
    }
    case 'ul': case 'ol': {
      const lines = listItems(node, baseUrl, node.tag === 'ol', 0);
      if (lines.length) blocks.push(lines.join('\n'));
      return;
    }
    case 'table': {
      const t = tableMarkdown(node, baseUrl);
      if (t) blocks.push(t);
      return;
    }
    case 'figure': {
      const img = node.children.find((c) => c.type === 'element' && c.tag === 'img');
      const caption = node.children.find((c) => c.type === 'element' && c.tag === 'figcaption');
      const parts = [];
      if (img) { const md = inline(img, baseUrl).trim(); if (md) parts.push(md); }
      if (caption) { const t = inline(caption, baseUrl).trim(); if (t) parts.push(`*${t}*`); }
      if (parts.length) blocks.push(parts.join('\n\n'));
      return;
    }
    case 'img': {
      const md = inline(node, baseUrl).trim();
      if (md) blocks.push(md);
      return;
    }
    default: {
      // Container: recurse. If it holds only inline content, emit as a paragraph.
      const hasBlockChild = node.children.some(
        (c) => c.type === 'element' && BLOCK_TAGS.has(c.tag));
      if (!hasBlockChild) {
        const t = inline(node, baseUrl).trim();
        if (t) blocks.push(t);
        return;
      }
      for (const child of node.children) block(child, baseUrl, blocks);
    }
  }
}

const BLOCK_TAGS = new Set([
  'address','article','aside','blockquote','div','dl','fieldset','figure',
  'footer','form','h1','h2','h3','h4','h5','h6','header','hr','li','main',
  'nav','ol','p','pre','section','table','ul',
]);

function toMarkdown(node, options = {}) {
  const blocks = [];
  block(node, options.baseUrl || '', blocks);
  return blocks
    .map((b) => b.replace(/[ \t]+$/gm, ''))
    .filter((b) => b.trim())
    .join('\n\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function toPlainText(node, options = {}) {
  return toMarkdown(node, options)
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/[*_`~>]/g, '')
    .trim();
}

module.exports = { toMarkdown, toPlainText, resolveUrl };
