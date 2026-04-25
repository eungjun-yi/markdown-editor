#!/usr/bin/env node
import { createServer } from 'http';
import { readFileSync, writeFileSync, existsSync } from 'fs';
import { resolve, extname, join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer } from 'ws';
import open from 'open';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = join(__dirname, '..', 'public');

const filePath = process.argv[2];
if (!filePath) {
  console.error('Usage: md <file>');
  process.exit(1);
}

const absPath = resolve(filePath);
if (!existsSync(absPath)) writeFileSync(absPath, '', 'utf8');

const MIME = {
  '.html': 'text/html',
  '.css': 'text/css',
  '.js': 'application/javascript',
};

const server = createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/content') {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(readFileSync(absPath, 'utf8'));
    return;
  }

  const urlPath = req.url === '/' ? '/index.html' : req.url;
  const fileFsPath = join(PUBLIC_DIR, urlPath);
  try {
    const data = readFileSync(fileFsPath);
    res.writeHead(200, { 'Content-Type': MIME[extname(fileFsPath)] || 'text/plain' });
    res.end(data);
  } catch {
    res.writeHead(404);
    res.end('Not found');
  }
});

const wss = new WebSocketServer({ server });
wss.on('connection', (ws) => {
  ws.on('message', (data) => {
    try {
      const { content } = JSON.parse(data.toString());
      writeFileSync(absPath, content, 'utf8');
    } catch {}
  });
});

server.listen(0, '127.0.0.1', async () => {
  const { port } = server.address();
  const url = `http://127.0.0.1:${port}`;
  console.log(`Editing: ${absPath}`);
  console.log(`Server:  ${url}`);
  await open(url);
});
