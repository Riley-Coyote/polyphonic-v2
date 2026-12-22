// A small local server: no caching, and video that can be scrubbed.
import { createServer } from 'node:http';
import { createReadStream, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../public', import.meta.url)), port = +(process.argv[2] || 4910);
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.md': 'text/markdown; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif', '.mp4': 'video/mp4', '.webm': 'video/webm', '.woff2': 'font/woff2', '.vtt': 'text/vtt', '.bin': 'application/octet-stream' };
createServer((req, res) => {
  let path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
  let file = join(root, path), s;
  try { s = statSync(file); if (s.isDirectory()) { file = join(file, 'index.html'); s = statSync(file); } }
  catch { try { file = join(root, path + '.html'); s = statSync(file); } catch { res.writeHead(404); return res.end('not here'); } }
  const head = { 'Content-Type': types[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-store', 'Accept-Ranges': 'bytes' };
  const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range ?? '');
  if (m) {
    const from = m[1] ? +m[1] : s.size - +m[2], to = m[1] && m[2] ? +m[2] : s.size - 1;
    res.writeHead(206, { ...head, 'Content-Range': `bytes ${from}-${to}/${s.size}`, 'Content-Length': to - from + 1 });
    return createReadStream(file, { start: from, end: to }).pipe(res);
  }
  res.writeHead(200, { ...head, 'Content-Length': s.size });
  createReadStream(file).pipe(res);
}).listen(port, '127.0.0.1', () => console.log(`http://127.0.0.1:${port}/`));
