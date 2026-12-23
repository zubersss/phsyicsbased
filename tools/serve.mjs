// Dependency-free static server: `npm start`, then open http://localhost:5173
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.webp': 'image/webp' };
export function serve(port = 5173, host = '127.0.0.1') {
  const s = http.createServer(async (req, res) => {
    try {
      let p = path.normalize(path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname)));
      if (p !== root && !p.startsWith(root + path.sep)) { res.writeHead(403).end(); return; }
      if ((await stat(p)).isDirectory()) p = path.join(p, 'index.html');
      res.writeHead(200, { 'content-type': types[path.extname(p)] || 'application/octet-stream', 'cache-control': 'no-store' });
      res.end(await readFile(p));
    } catch { res.writeHead(404).end('not found'); }
  });
  return new Promise(r => s.listen(port, host, () => r(s)));
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = +(process.env.PORT || 5173);
  await serve(port, process.env.HOST || '127.0.0.1');
  console.log(`Verdigris is running at http://localhost:${port}`);
}
