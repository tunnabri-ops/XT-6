'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { extract, extractUrl } = require('./extract');

const MAX_BODY = 2 * 1024 * 1024;

function sendJson(res, status, value) {
  const body = JSON.stringify(value);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) { reject(new Error('Request body too large (2 MB limit)')); req.destroy(); return; }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function createStudioServer() {
  const pagePath = path.join(__dirname, '..', 'studio', 'index.html');
  return http.createServer(async (req, res) => {
    try {
      if (req.method === 'GET' && (req.url === '/' || req.url === '/index.html')) {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        res.end(fs.readFileSync(pagePath, 'utf8'));
        return;
      }
      if (req.method === 'POST' && req.url === '/api/extract') {
        const payload = JSON.parse(await readBody(req) || '{}');
        if (payload.url) {
          sendJson(res, 200, await extractUrl(String(payload.url)));
        } else if (typeof payload.html === 'string') {
          sendJson(res, 200, extract(payload.html, { baseUrl: payload.baseUrl || '' }));
        } else {
          sendJson(res, 400, { error: 'Send { "url": "..." } or { "html": "..." }' });
        }
        return;
      }
      sendJson(res, 404, { error: 'Not found' });
    } catch (err) {
      sendJson(res, 400, { error: err.message });
    }
  });
}

function startStudio(port = 4173) {
  const server = createStudioServer();
  server.listen(port, '127.0.0.1');
  return server;
}

module.exports = { createStudioServer, startStudio };
