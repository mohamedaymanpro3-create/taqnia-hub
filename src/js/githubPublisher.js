const SETTINGS_KEY = 'taqnia_github_settings_v1';
const LOCAL_APPS_KEY = 'taqnia_local_apps_v1';

export function loadGitHubSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    return raw ? JSON.parse(raw) : { repo: 'mohamedaymanpro3-create/taqnia-hub', token: '' };
  } catch {
    return { repo: 'mohamedaymanpro3-create/taqnia-hub', token: '' };
  }
}

export function saveGitHubSettings(settings) {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

export function clearGitHubSettings() {
  localStorage.removeItem(SETTINGS_KEY);
}

export function loadLocalApps() {
  try {
    const raw = localStorage.getItem(LOCAL_APPS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function saveLocalApps(apps) {
  localStorage.setItem(LOCAL_APPS_KEY, JSON.stringify(apps));
}

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const val = bytes / Math.pow(1024, idx);
  return `${val.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

export async function computeFileSha256(file) {
  if (!window.crypto?.subtle) return '';
  const buffer = await file.arrayBuffer();
  const hashBuffer = await window.crypto.subtle.digest('SHA-256', buffer);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Creates or fetches a GitHub Release by tag and uploads the selected binary asset.
 */
export async function uploadAssetToGitHubRelease({ repo, token, tag, appName, file, onProgress }) {
  if (!repo || !repo.includes('/')) {
    throw new Error('يرجى إدخال اسم المستودع بصيغة owner/repo في تبويب الربط السحابي.');
  }
  if (!token) {
    throw new Error('يرجى إدخال رمز الوصول (GitHub Token) في تبويب الربط السحابي أولاً.');
  }

  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };

  const cleanTag = tag.startsWith('v') ? tag : `v${tag}`;
  onProgress?.('جاري التحقق من الإصدار على GitHub...');

  let release;
  const checkRes = await fetch(`https://api.github.com/repos/${repo}/releases/tags/${encodeURIComponent(cleanTag)}`, {
    headers,
  });

  if (checkRes.ok) {
    release = await checkRes.json();
  } else {
    onProgress?.('جاري إنشاء إصدار سحابي جديد...');
    const createRes = await fetch(`https://api.github.com/repos/${repo}/releases`, {
      method: 'POST',
      headers: {
        ...headers,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        tag_name: cleanTag,
        name: `${appName || 'إصدار'} ${cleanTag}`,
        body: `تم النشر عبر استوديو منصة تقنية (${cleanTag})`,
        draft: false,
        prerelease: false,
      }),
    });

    if (!createRes.ok) {
      const errData = await createRes.json().catch(() => ({}));
      throw new Error(errData.message || `تعذر إنشاء الإصدار (${createRes.status})`);
    }
    release = await createRes.json();
  }

  onProgress?.(`جاري رفع الملف (${formatBytes(file.size)}) إلى GitHub Releases...`);
  const uploadUrlBase = release.upload_url.split('{')[0];
  const uploadUrl = `${uploadUrlBase}?name=${encodeURIComponent(file.name)}`;

  const uploadRes = await fetch(uploadUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': file.type || 'application/octet-stream',
    },
    body: file,
  });

  if (!uploadRes.ok) {
    const errData = await uploadRes.json().catch(() => ({}));
    throw new Error(errData.message || `فشل رفع الملف (${uploadRes.status})`);
  }

  const asset = await uploadRes.json();
  return {
    downloadUrl: asset.browser_download_url,
    fileSize: formatBytes(asset.size || file.size),
  };
}

/**
 * Commits the updated apps.json directly to the GitHub repository,
 * triggering automatic redeployment on Vercel / Cloudflare Pages.
 */
export async function commitAppsJsonToGitHub({ repo, token, appsList, commitMessage }) {
  if (!repo || !token) {
    return { committed: false };
  }

  const path = 'src/data/apps.json';
  const apiUrl = `https://api.github.com/repos/${repo}/contents/${path}`;
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };

  let sha;
  const getRes = await fetch(apiUrl, { headers });
  if (getRes.ok) {
    const existing = await getRes.json();
    sha = existing.sha;
  }

  const jsonText = JSON.stringify(appsList, null, 2) + '\n';
  const bytes = new TextEncoder().encode(jsonText);
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  const contentBase64 = btoa(binary);

  const putRes = await fetch(apiUrl, {
    method: 'PUT',
    headers: {
      ...headers,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      message: commitMessage || 'chore: update apps registry via Taqnia Studio',
      content: contentBase64,
      ...(sha ? { sha } : {}),
    }),
  });

  if (!putRes.ok) {
    const errData = await putRes.json().catch(() => ({}));
    throw new Error(errData.message || `تعذر تحديث المستودع (${putRes.status})`);
  }

  return { committed: true };
}
