#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const { extract, extractUrl } = require('../src/extract');

const HELP = `XT-6 — extract the readable article from any web page

Usage:
  xt6 <url>                  Fetch a page and print Markdown
  xt6 <file.html>            Extract from a local HTML file
  cat page.html | xt6 -      Extract from stdin
  xt6 studio [--port 4173]   Start the local web studio

Options:
  --format <md|text|json>    Output format (default: md)
  --base <url>               Base URL for resolving relative links
  --out <file>               Write output to a file instead of stdout
  --meta                     Print metadata as JSON (with md/text output)
  --help                     Show this help
  --version                  Show version
`;

function parseArgs(argv) {
  const args = { format: 'md', base: '', out: '', meta: false, input: '' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') args.help = true;
    else if (a === '--version' || a === '-v') args.version = true;
    else if (a === '--meta') args.meta = true;
    else if (a === '--format') args.format = argv[++i] || '';
    else if (a === '--base') args.base = argv[++i] || '';
    else if (a === '--out') args.out = argv[++i] || '';
    else if (a === '--port') args.port = Number(argv[++i]);
    else if (!args.input) args.input = a;
    else throw new Error(`Unexpected argument: ${a}`);
  }
  return args;
}

function readStdin() {
  return new Promise((resolve, reject) => {
    let data = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk) => { data += chunk; });
    process.stdin.on('end', () => resolve(data));
    process.stdin.on('error', reject);
  });
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) { process.stdout.write(HELP); return; }
  if (args.version) { process.stdout.write('xt6 1.0.0\n'); return; }

  if (args.input === 'studio') {
    const { startStudio } = require('../src/studio');
    const port = args.port || 4173;
    startStudio(port);
    process.stdout.write(`XT-6 studio: http://127.0.0.1:${port}\n`);
    return;
  }

  if (!args.input) {
    process.stderr.write(HELP);
    process.exitCode = 2;
    return;
  }
  if (!['md', 'text', 'json'].includes(args.format)) {
    throw new Error(`Unknown format "${args.format}" (use md, text or json)`);
  }

  let result;
  if (/^https?:\/\//i.test(args.input)) {
    result = await extractUrl(args.input);
  } else if (args.input === '-') {
    result = extract(await readStdin(), { baseUrl: args.base });
  } else {
    result = extract(fs.readFileSync(args.input, 'utf8'), { baseUrl: args.base });
  }

  let output;
  if (args.format === 'json') {
    output = JSON.stringify(result, null, 2) + '\n';
  } else {
    const body = args.format === 'text' ? result.text : result.markdown;
    const heading = result.title && args.format === 'md' && !body.startsWith('# ')
      ? `# ${result.title}\n\n` : '';
    output = heading + body + '\n';
    if (args.meta) {
      const { markdown, text, ...meta } = result;
      process.stderr.write(JSON.stringify(meta, null, 2) + '\n');
    }
  }

  if (args.out) fs.writeFileSync(args.out, output);
  else process.stdout.write(output);
}

main().catch((err) => {
  process.stderr.write(`xt6: ${err.message}\n`);
  process.exitCode = 1;
});
