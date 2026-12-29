import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.join(__dirname, 'dist');
const DOWNLOADS_DIR = path.join(__dirname, 'downloads');
const PORT = Number(process.env.PORT) || 8080;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.apk': 'application/vnd.android.package-archive',
  '.exe': 'application/vnd.microsoft.portable-executable',
};

// Large release binaries streamed directly through the site's /downloads/ endpoint
// so users get a 1-click direct download from the site without leaving or hitting external pages.
const UPSTREAM_ASSETS = {
  'Mohamed-Ayman-Reels-Studio-Setup-2.2.0.exe':
    'https://github.com/mohamedaymanpro3-create/mohamed-ayman-reels-studio/releases/download/v2.2.0/Mohamed-Ayman-Reels-Studio-Setup-2.2.0.exe',
  'Mohamed-Ayman-Reels-Studio-Portable-2.2.0.exe':
    'https://github.com/mohamedaymanpro3-create/mohamed-ayman-reels-studio/releases/download/v2.2.0/Mohamed-Ayman-Reels-Studio-Portable-2.2.0.exe',
  'Qirtas-PDF-Setup-2.6.3.exe':
    'https://github.com/mohamedaymanpro3-create/qirtas-pdf/releases/download/v2.6.3-windows/Qirtas-PDF-Setup-2.6.3.exe',
  'Qirtas-PDF-Portable-2.6.3.exe':
    'https://github.com/mohamedaymanpro3-create/qirtas-pdf/releases/download/v2.6.3-windows/Qirtas-PDF-Portable-2.6.3.exe',
};

async function handleDownloadRequest(req, res, urlPath) {
  const rawName = decodeURIComponent(urlPath.replace(/^\/downloads\//, ''));
  const fileName = path.basename(rawName);
  const inlineMode = (req.url || '').includes('inline=1');

  const localPath = path.join(DOWNLOADS_DIR, fileName);
  if (fs.existsSync(localPath) && fs.statSync(localPath).isFile()) {
    const stat = fs.statSync(localPath);
    const ext = path.extname(fileName).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const headers = {
      'Content-Type': contentType,
      'Content-Length': stat.size,
      'Cache-Control': 'public, max-age=86400',
    };
    if (!inlineMode) {
      headers['Content-Disposition'] = `attachment; filename="${fileName}"`;
    }
    res.writeHead(200, headers);
    fs.createReadStream(localPath).pipe(res);
    return;
  }

  const upstreamUrl = UPSTREAM_ASSETS[fileName];
  if (!upstreamUrl) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('File not found');
    return;
  }

  try {
    const upstreamRes = await fetch(upstreamUrl, { redirect: 'follow' });
    if (!upstreamRes.ok || !upstreamRes.body) {
      res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Upstream download unavailable');
      return;
    }

    const headers = {
      'Content-Type': upstreamRes.headers.get('content-type') || 'application/octet-stream',
      'Content-Disposition': `attachment; filename="${fileName}"`,
      'Cache-Control': 'public, max-age=86400',
    };
    const contentLength = upstreamRes.headers.get('content-length');
    if (contentLength) {
      headers['Content-Length'] = contentLength;
    }

    res.writeHead(200, headers);
    Readable.fromWeb(upstreamRes.body).pipe(res);
  } catch (err) {
    console.error('Download stream error:', err);
    if (!res.headersSent) {
      res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' });
    }
    res.end('Download failed');
  }
}

const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];

  if (urlPath.startsWith('/downloads/')) {
    handleDownloadRequest(req, res, urlPath);
    return;
  }

  const safePath = path.normalize(urlPath).replace(/^(\.\.[/\\])+/, '');
  let filePath = path.join(DIST_DIR, safePath === '/' ? 'index.html' : safePath);

  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(DIST_DIR, 'index.html');
  }

  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';

  res.writeHead(200, {
    'Content-Type': contentType,
    'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=31536000, immutable',
  });
  fs.createReadStream(filePath).pipe(res);
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Taqnia Hub listening on port ${PORT}`);
});
