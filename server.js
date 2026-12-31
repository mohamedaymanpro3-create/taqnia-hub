import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.join(__dirname, 'dist');
const DOWNLOADS_DIR = path.join(__dirname, 'downloads');
const APPS_JSON_PATH = path.join(__dirname, 'src', 'data', 'apps.json');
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

// Known upstream assets (also dynamically extended by GitHub Releases auto-sync)
const STATIC_UPSTREAM_ASSETS = {
  'Mohamed-Ayman-Reels-Studio-Setup-4.0.0.exe':
    'https://github.com/mohamedaymanpro3-create/mohamed-ayman-reels-studio/releases/download/v4.0.0/Mohamed-Ayman-Reels-Studio-Setup-4.0.0.exe',
  'Mohamed-Ayman-Reels-Studio-Portable-4.0.0.exe':
    'https://github.com/mohamedaymanpro3-create/mohamed-ayman-reels-studio/releases/download/v4.0.0/Mohamed-Ayman-Reels-Studio-Portable-4.0.0.exe',
  'mohamed-ayman-reels-studio.apk':
    'https://github.com/mohamedaymanpro3-create/mohamed-ayman-reels-studio/releases/download/v4.0.0/mohamed-ayman-reels-studio.apk',
  'reels-studio-standalone.html':
    'https://github.com/mohamedaymanpro3-create/mohamed-ayman-reels-studio/releases/download/v4.0.0/reels-studio-standalone.html',
  'Qirtas-PDF-Setup-2.6.6.exe':
    'https://github.com/mohamedaymanpro3-create/qirtas-pdf/releases/download/v2.6.6-windows/Qirtas-PDF-Setup-2.6.6.exe',
  'Qirtas-PDF-Portable-2.6.6.exe':
    'https://github.com/mohamedaymanpro3-create/qirtas-pdf/releases/download/v2.6.6-windows/Qirtas-PDF-Portable-2.6.6.exe',
  'qirtas-pdf-v2.6.4.apk':
    'https://qirtas-pdf-470999056270.europe-west3.run.app/downloads/qirtas-pdf-v2.6.4.apk',
};

const dynamicAssetMap = new Map(Object.entries(STATIC_UPSTREAM_ASSETS));
let cachedApps = null;
let cacheExpiresAt = 0;
const CACHE_TTL_MS = 3 * 60 * 1000;

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  const units = ['B', 'KB', 'MB', 'GB'];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / Math.pow(1024, idx)).toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

function classifyAsset(name) {
  const lower = name.toLowerCase();
  if (lower.endsWith('.apk')) {
    return { kind: 'apk', shortLabel: 'للهاتف (APK)', label: `تحميل للهاتف — أندرويد (${name})` };
  }
  if (lower.endsWith('.html')) {
    return { kind: 'webapp', shortLabel: 'نسخة الويب', label: `تشغيل نسخة الويب المباشرة (${name})` };
  }
  if (lower.includes('portable')) {
    return { kind: 'desktop', shortLabel: 'للكمبيوتر (محمول)', label: `تحميل للكمبيوتر — نسخة محمولة (${name})` };
  }
  if (lower.endsWith('.exe') || lower.endsWith('.msi') || lower.endsWith('.zip')) {
    return { kind: 'desktop', shortLabel: 'للكمبيوتر (تثبيت)', label: `تحميل للكمبيوتر — نسخة التثبيت (${name})` };
  }
  return { kind: 'tool', shortLabel: 'تحميل مباشر', label: `تحميل مباشر (${name})` };
}

async function syncAppWithGitHub(app) {
  if (!app.githubRepo) return app;
  try {
    const res = await fetch(`https://api.github.com/repos/${app.githubRepo}/releases?per_page=5`, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'Taqnia-Hub-AutoSync',
      },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return app;
    const releases = await res.json();
    if (!Array.isArray(releases) || releases.length === 0) return app;

    const latest = releases[0];
    const syncedChangelog = releases
      .map((r) => (r.name || r.tag_name || '').trim())
      .filter(Boolean);

    const existingDownloads = Array.isArray(app.downloads) ? [...app.downloads] : [];
    const latestAssets = Array.isArray(latest.assets) ? latest.assets : [];

    for (const asset of latestAssets) {
      if (!asset?.name || !asset?.browser_download_url) continue;
      dynamicAssetMap.set(asset.name, asset.browser_download_url);

      const meta = classifyAsset(asset.name);
      const sha = typeof asset.digest === 'string' ? asset.digest.replace(/^sha256:/, '') : '';
      const entry = {
        kind: meta.kind,
        shortLabel: meta.shortLabel,
        label: meta.label,
        fileName: asset.name,
        fileSize: formatBytes(asset.size),
        url: meta.kind === 'webapp' && asset.name.endsWith('.html')
          ? `/downloads/${encodeURIComponent(asset.name)}?inline=1`
          : `/downloads/${encodeURIComponent(asset.name)}`,
        ...(sha ? { sha256: sha } : {}),
      };

      const matchIdx = existingDownloads.findIndex(
        (d) => d.fileName === asset.name || (d.kind === meta.kind && d.shortLabel === meta.shortLabel)
      );
      if (matchIdx >= 0) {
        existingDownloads[matchIdx] = { ...existingDownloads[matchIdx], ...entry };
      } else {
        existingDownloads.unshift(entry);
      }
    }

    const cleanTag = String(latest.tag_name || '').replace(/-windows$/i, '');
    const latestDate = String(latest.published_at || '').slice(0, 10);

    return {
      ...app,
      version: app.preferStaticVersion ? app.version : (cleanTag || app.version),
      updatedAt: latestDate && latestDate > (app.updatedAt || '') ? latestDate : app.updatedAt,
      downloads: existingDownloads,
      changelog: syncedChangelog.length ? syncedChangelog : app.changelog,
      autoSynced: true,
    };
  } catch {
    return app;
  }
}

async function getLiveApps(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && cachedApps && now < cacheExpiresAt) {
    return cachedApps;
  }

  const baseRaw = fs.readFileSync(APPS_JSON_PATH, 'utf8');
  const baseApps = JSON.parse(baseRaw);
  const synced = await Promise.all(baseApps.map(syncAppWithGitHub));

  cachedApps = synced;
  cacheExpiresAt = now + CACHE_TTL_MS;
  return synced;
}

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

  if (!dynamicAssetMap.has(fileName)) {
    await getLiveApps(true);
  }

  const upstreamUrl = dynamicAssetMap.get(fileName);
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
      'Cache-Control': 'public, max-age=86400',
    };
    if (!inlineMode) {
      headers['Content-Disposition'] = `attachment; filename="${fileName}"`;
    }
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

const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url || '/', `http://localhost:${PORT}`);
  const urlPath = urlObj.pathname;

  if (urlPath === '/api/apps') {
    try {
      const force = urlObj.searchParams.get('refresh') === '1';
      const apps = await getLiveApps(force);
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-cache',
      });
      res.end(JSON.stringify({ apps, syncedAt: new Date().toISOString() }));
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'Sync failed' }));
    }
    return;
  }

  if (urlPath.startsWith('/downloads/')) {
    await handleDownloadRequest(req, res, urlPath);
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
