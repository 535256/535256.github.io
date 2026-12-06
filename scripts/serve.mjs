#!/usr/bin/env node
/**
 * 本地预览：优先跑 dist/（和线上完全一致的产物），没有构建过就直接跑源码目录。
 * 用法: node scripts/serve.mjs [端口]
 */
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const port = Number(process.argv[2] || 5173);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.map': 'application/json; charset=utf-8',
};

async function pickBase() {
  for (const dir of ['dist', '.']) {
    try {
      await stat(path.join(ROOT, dir, 'index.html'));
      return path.join(ROOT, dir);
    } catch {
      /* 继续尝试下一个 */
    }
  }
  throw new Error('既没有 dist/index.html 也没有 index.html');
}

const base = await pickBase();

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  let rel = decodeURIComponent(url.pathname);
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.join(base, path.normalize(rel).replace(/^(\.\.[/\\])+/, ''));
  try {
    const info = await stat(file);
    if (!info.isFile()) throw new Error('not a file');
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-store',
    });
    createReadStream(file).pipe(res);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('404 NOT FOUND');
  }
});

server.listen(port, '127.0.0.1', () => {
  console.log(`▶ 本地预览: http://127.0.0.1:${port}/   (目录: ${path.relative(ROOT, base) || '.'})`);
  console.log('  按 Ctrl+C 停止');
});
