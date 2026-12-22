#!/usr/bin/env node
'use strict';

// Minimal MCP stdio server (newline-delimited JSON-RPC 2.0).
// Tools: extract_html (offline), extract_url (fetches the page).

const readline = require('node:readline');
const { extract, extractUrl } = require('./extract');

const TOOLS = [
  {
    name: 'extract_html',
    description: 'Extract the readable article (Markdown, metadata, links, outline) from an HTML string.',
    inputSchema: {
      type: 'object',
      properties: {
        html: { type: 'string', description: 'Raw HTML of the page' },
        baseUrl: { type: 'string', description: 'Base URL for resolving relative links' },
      },
      required: ['html'],
    },
  },
  {
    name: 'extract_url',
    description: 'Fetch a public http(s) page and extract its readable article as Markdown with metadata.',
    inputSchema: {
      type: 'object',
      properties: { url: { type: 'string', description: 'Page URL to fetch' } },
      required: ['url'],
    },
  },
];

async function callTool(name, args) {
  if (name === 'extract_html') {
    if (typeof args.html !== 'string') throw new Error('html (string) is required');
    return extract(args.html, { baseUrl: args.baseUrl || '' });
  }
  if (name === 'extract_url') {
    if (typeof args.url !== 'string') throw new Error('url (string) is required');
    return extractUrl(args.url);
  }
  throw new Error(`Unknown tool: ${name}`);
}

async function handle(message) {
  const { id, method, params } = message;
  if (id === undefined || id === null) return null; // notification
  try {
    let result;
    if (method === 'initialize') {
      result = {
        protocolVersion: '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'xt6', version: '1.0.0' },
      };
    } else if (method === 'tools/list') {
      result = { tools: TOOLS };
    } else if (method === 'tools/call') {
      const value = await callTool(params.name, params.arguments || {});
      result = { content: [{ type: 'text', text: JSON.stringify(value, null, 2) }] };
    } else if (method === 'ping') {
      result = {};
    } else {
      return { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } };
    }
    return { jsonrpc: '2.0', id, result };
  } catch (err) {
    return { jsonrpc: '2.0', id, error: { code: -32000, message: err.message } };
  }
}

if (require.main === module) {
  const rl = readline.createInterface({ input: process.stdin });
  rl.on('line', async (line) => {
    if (!line.trim()) return;
    let message;
    try { message = JSON.parse(line); } catch { return; }
    const response = await handle(message);
    if (response) process.stdout.write(JSON.stringify(response) + '\n');
  });
}

module.exports = { handle, TOOLS };
