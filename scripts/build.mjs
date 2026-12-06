#!/usr/bin/env node
/**
 * 构建脚本：把「游戏源码」整理成「可公开访问的站点产物」。
 *
 * 设计原则
 *  - 源码目录保持原样，玩家永远看到 dist/ 里的副本，不会把开发文件（截图、验证脚本、文档）曝光出去。
 *  - 凡是 index.html 里用相对路径引用的 .js / .css，自动追加 ?v=<内容哈希>，
 *    这样每次改动后浏览器/CDN 一定拿到新文件，不会出现「更新了但玩家还是旧版」。
 *  - 以后新增的美术资源（assets/、audio/、img/ 等目录）会自动一起被复制，无需改脚本。
 *  - 以后新增的联机后端（functions/ 目录，Cloudflare Pages Functions）不会被打进静态产物，
 *    而是由平台单独识别并和静态站点一起部署到同一个域名。
 *
 * 用法: node scripts/build.mjs
 */
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const OUT = path.join(ROOT, 'dist');

/** 不进入线上产物的顶层条目 */
const EXCLUDE_TOP = new Set([
  'dist',
  'node_modules',
  '.git',
  '.github',
  '.gitignore',
  'shots',
  'scripts',
  'functions',
  'package.json',
  'package-lock.json',
  'netlify.toml',
  'vercel.json',
  'README.md',
  '部署说明.md',
]);

/** 不进入线上产物的文件名/后缀（开发工具、文档、编辑器文件） */
const EXCLUDE_FILE = /(\.md|\.ps1|\.cjs|\.mjs|\.log|\.docx|\.pdf)$/i;

const MIME_IGNORE = new Set(['Thumbs.db', '.DS_Store']);

function hashOf(buf) {
  return createHash('sha256').update(buf).digest('hex').slice(0, 10);
}

async function exists(p) {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}

/** 递归收集要发布的文件（相对路径） */
async function collect(dir, relBase = '') {
  const out = [];
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (MIME_IGNORE.has(entry.name)) continue;
    const rel = relBase ? path.posix.join(relBase, entry.name) : entry.name;
    if (!relBase && EXCLUDE_TOP.has(entry.name)) continue;
    if (EXCLUDE_FILE.test(entry.name)) continue;
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...(await collect(abs, rel)));
    } else if (entry.isFile()) {
      out.push(rel);
    }
  }
  return out;
}

async function main() {
  const started = Date.now();
  const indexPath = path.join(ROOT, 'index.html');
  if (!(await exists(indexPath))) {
    throw new Error('找不到 index.html，请在游戏根目录下运行');
  }

  await rm(OUT, { recursive: true, force: true });
  await mkdir(OUT, { recursive: true });

  const files = await collect(ROOT);
  const hashes = new Map();

  for (const rel of files) {
    const src = path.join(ROOT, rel);
    const buf = await readFile(src);
    if (/\.(js|css)$/i.test(rel)) hashes.set(rel, hashOf(buf));
    const dest = path.join(OUT, rel);
    await mkdir(path.dirname(dest), { recursive: true });
    await writeFile(dest, buf);
  }

  // 给 index.html 里的本地 js/css 引用加内容哈希
  let html = await readFile(indexPath, 'utf8');
  let rewritten = 0;
  html = html.replace(/(\b(?:src|href)=")([^"':?#]+?\.(?:js|css))(")/gi, (m, pre, ref, post) => {
    const key = ref.replace(/^\.\//, '');
    if (!hashes.has(key)) return m;
    rewritten += 1;
    return `${pre}${ref}?v=${hashes.get(key)}${post}`;
  });

  // 构建时间戳，方便确认线上是不是最新版本（页面源码里可直接搜到）
  const buildId = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '');
  if (!html.includes('name="build-id"')) {
    html = html.replace(/<\/head>/i, `  <meta name="build-id" content="${buildId}" />\n</head>`);
  }

  await writeFile(path.join(OUT, 'index.html'), html, 'utf8');

  // Cloudflare Pages / Netlify 通用缓存策略：入口页不缓存，静态资源靠 ?v= 内容哈希失效
  const headers = [
    '/index.html',
    '  Cache-Control: no-cache, must-revalidate',
    '',
    '/*',
    '  Cache-Control: public, max-age=0, must-revalidate',
    '  X-Content-Type-Options: nosniff',
    '',
  ].join('\n');
  await writeFile(path.join(OUT, '_headers'), headers, 'utf8');

  const kb = (await Promise.all(files.map(async (f) => (await stat(path.join(OUT, f))).size))).reduce(
    (a, b) => a + b,
    0,
  );

  console.log(`✔ 构建完成  build-id=${buildId}`);
  console.log(`  产物目录: dist/  (${files.length} 个文件, ${(kb / 1024).toFixed(1)} KB, ${Date.now() - started}ms)`);
  console.log(`  资源版本: ${[...hashes].map(([f, h]) => `${f}@${h}`).join('  ') || '(无 js/css)'}`);
  console.log(`  改写引用: ${rewritten} 处`);
}

main().catch((err) => {
  console.error('✖ 构建失败:', err.message);
  process.exitCode = 1;
});
