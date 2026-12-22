'use strict';

const VOID = new Set(['area','base','br','col','embed','hr','img','input','link','meta','param','source','track','wbr']);
const RAW = new Set(['script','style','textarea','title','noscript']);
const BLOCK_STARTERS = ['p','div','section','article','header','footer','ul','ol','table','blockquote','pre','h1','h2','h3','h4','h5','h6','hr','figure','main','aside','nav'];
const IMPLICIT_CLOSE = {
  p: new Set(BLOCK_STARTERS),
  h1: new Set(BLOCK_STARTERS), h2: new Set(BLOCK_STARTERS),
  h3: new Set(BLOCK_STARTERS), h4: new Set(BLOCK_STARTERS),
  h5: new Set(BLOCK_STARTERS), h6: new Set(BLOCK_STARTERS),
  li: new Set(['li']),
  tr: new Set(['tr']),
  td: new Set(['td','th','tr']),
  th: new Set(['td','th','tr']),
  option: new Set(['option']),
  dt: new Set(['dt','dd']),
  dd: new Set(['dt','dd']),
};

const ENTITIES = {
  amp:'&', lt:'<', gt:'>', quot:'"', apos:"'", nbsp:' ', copy:'©', reg:'®',
  trade:'™', hellip:'…', mdash:'—', ndash:'–', lsquo:'‘', rsquo:'’',
  ldquo:'“', rdquo:'”', laquo:'«', raquo:'»', deg:'°', middot:'·',
  bull:'•', dagger:'†', euro:'€', pound:'£', yen:'¥', cent:'¢',
  eacute:'é', egrave:'è', agrave:'à', ccedil:'ç', ouml:'ö', uuml:'ü',
  auml:'ä', szlig:'ß', ntilde:'ñ', oslash:'ø', aring:'å',
};

function decodeEntities(text) {
  return String(text).replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]+);/g, (m, body) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' || body[1] === 'X'
        ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      if (Number.isFinite(code) && code > 0 && code < 0x110000) {
        try { return String.fromCodePoint(code); } catch { return m; }
      }
      return m;
    }
    return Object.prototype.hasOwnProperty.call(ENTITIES, body) ? ENTITIES[body] : m;
  });
}

function parseAttrs(source) {
  const attrs = {};
  const re = /([^\s"'<>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>=`]+)))?/g;
  let m;
  while ((m = re.exec(source)) !== null) {
    const name = m[1].toLowerCase();
    const value = m[2] !== undefined ? m[2] : m[3] !== undefined ? m[3] : m[4] !== undefined ? m[4] : '';
    attrs[name] = decodeEntities(value);
  }
  return attrs;
}

/**
 * Parse HTML into a lightweight tree.
 * Element: { type:'element', tag, attrs, children }
 * Text:    { type:'text', text }
 * This is a forgiving parser for extraction, not a spec-complete DOM.
 */
function parseHtml(html) {
  const root = { type: 'element', tag: '#root', attrs: {}, children: [] };
  const stack = [root];
  const input = String(html == null ? '' : html);
  let i = 0;

  const top = () => stack[stack.length - 1];
  const addText = (raw) => {
    if (!raw) return;
    top().children.push({ type: 'text', text: decodeEntities(raw) });
  };

  while (i < input.length) {
    const lt = input.indexOf('<', i);
    if (lt === -1) { addText(input.slice(i)); break; }
    if (lt > i) addText(input.slice(i, lt));

    if (input.startsWith('<!--', lt)) {
      const end = input.indexOf('-->', lt + 4);
      i = end === -1 ? input.length : end + 3;
      continue;
    }
    if (input.startsWith('<![CDATA[', lt)) {
      const end = input.indexOf(']]>', lt + 9);
      addText(end === -1 ? input.slice(lt + 9) : input.slice(lt + 9, end));
      i = end === -1 ? input.length : end + 3;
      continue;
    }
    if (input.startsWith('<!', lt) || input.startsWith('<?', lt)) {
      const end = input.indexOf('>', lt);
      i = end === -1 ? input.length : end + 1;
      continue;
    }

    const gt = findTagEnd(input, lt);
    if (gt === -1) { addText(input.slice(lt)); break; }
    const inside = input.slice(lt + 1, gt).trim();
    i = gt + 1;
    if (!inside) continue;

    if (inside[0] === '/') {
      const tag = inside.slice(1).trim().split(/\s/)[0].toLowerCase();
      for (let s = stack.length - 1; s > 0; s--) {
        if (stack[s].tag === tag) { stack.length = s; break; }
      }
      continue;
    }

    const selfClosing = inside.endsWith('/');
    const body = selfClosing ? inside.slice(0, -1).trim() : inside;
    const spaceAt = body.search(/\s/);
    const tag = (spaceAt === -1 ? body : body.slice(0, spaceAt)).toLowerCase();
    if (!/^[a-z][a-z0-9-]*$/.test(tag)) { addText(input.slice(lt, gt + 1)); continue; }
    const attrs = spaceAt === -1 ? {} : parseAttrs(body.slice(spaceAt + 1));

    // Close elements that HTML implicitly closes, e.g. <p>one<p>two, <li>a<li>b.
    while (stack.length > 1) {
      const closers = IMPLICIT_CLOSE[top().tag];
      if (closers && closers.has(tag)) stack.pop(); else break;
    }

    const node = { type: 'element', tag, attrs, children: [] };
    top().children.push(node);

    if (VOID.has(tag) || selfClosing) continue;

    if (RAW.has(tag)) {
      const closeRe = new RegExp('</' + tag + '\\s*>', 'i');
      const rest = input.slice(i);
      const m = closeRe.exec(rest);
      const rawText = m ? rest.slice(0, m.index) : rest;
      if (rawText) {
        node.children.push({
          type: 'text',
          text: tag === 'script' || tag === 'style' ? rawText : decodeEntities(rawText),
        });
      }
      i = m ? i + m.index + m[0].length : input.length;
      continue;
    }

    stack.push(node);
  }
  return root;
}

function findTagEnd(input, lt) {
  let quote = null;
  for (let i = lt + 1; i < input.length; i++) {
    const ch = input[i];
    if (quote) { if (ch === quote) quote = null; }
    else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '>') return i;
  }
  return -1;
}

function textContent(node) {
  if (!node) return '';
  if (node.type === 'text') return node.text;
  return node.children.map(textContent).join('');
}

function findAll(node, predicate, out = []) {
  if (!node || node.type !== 'element') return out;
  if (predicate(node)) out.push(node);
  for (const child of node.children) findAll(child, predicate, out);
  return out;
}

function findFirst(node, predicate) {
  if (!node || node.type !== 'element') return null;
  if (predicate(node)) return node;
  for (const child of node.children) {
    const hit = findFirst(child, predicate);
    if (hit) return hit;
  }
  return null;
}

function clone(node) {
  if (node.type === 'text') return { type: 'text', text: node.text };
  return {
    type: 'element', tag: node.tag,
    attrs: { ...node.attrs },
    children: node.children.map(clone),
  };
}

module.exports = { parseHtml, decodeEntities, textContent, findAll, findFirst, clone, VOID };
