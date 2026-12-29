import './styles/main.css';
import baseApps from './data/apps.json';
import {
  loadGitHubSettings,
  saveGitHubSettings,
  clearGitHubSettings,
  loadLocalApps,
  saveLocalApps,
  computeFileSha256,
  uploadAssetToGitHubRelease,
  commitAppsJsonToGitHub,
} from './js/githubPublisher.js';

const CATEGORY_LABELS = {
  apk: 'تطبيق أندرويد',
  desktop: 'برنامج سطح المكتب',
  webapp: 'تطبيق ويب مباشر',
  tool: 'أداة مطورين',
};

// State
let state = {
  apps: mergeApps(baseApps, loadLocalApps()),
  category: 'all',
  query: '',
  sort: 'updated',
  pendingSha256: '',
};

// DOM Elements
const appsGrid = document.getElementById('apps-grid');
const emptyState = document.getElementById('empty-state');
const updatesTimeline = document.getElementById('updates-timeline');
const metricAppsCount = document.getElementById('metric-apps-count');

const searchForm = document.getElementById('search-form');
const searchInput = document.getElementById('search-input');
const sortSelect = document.getElementById('sort-select');
const categoryTabs = document.querySelectorAll('.tab-btn');
const resetFiltersBtn = document.getElementById('reset-filters-btn');

const detailsDialog = document.getElementById('app-details-dialog');
const detailsTitle = document.getElementById('details-title');
const detailsCategoryBadge = document.getElementById('details-category-badge');
const detailsBody = document.getElementById('details-body');
const closeDetailsBtn = document.getElementById('close-details-btn');

const studioDialog = document.getElementById('studio-dialog');
const openStudioBtn = document.getElementById('open-studio-btn');
const heroPublishBtn = document.getElementById('hero-publish-btn');
const closeStudioBtn = document.getElementById('close-studio-btn');
const studioTabs = document.querySelectorAll('.studio-tab');
const panelPublish = document.getElementById('studio-panel-publish');
const panelSettings = document.getElementById('studio-panel-settings');

const publishForm = document.getElementById('publish-form');
const publishFeedback = document.getElementById('publish-feedback');
const exportJsonBtn = document.getElementById('export-json-btn');
const fileInput = document.getElementById('app-file-input');
const uploadReleaseBtn = document.getElementById('upload-release-btn');
const uploadStatus = document.getElementById('upload-status');

const settingsForm = document.getElementById('github-settings-form');
const ghRepoInput = document.getElementById('gh-repo');
const ghTokenInput = document.getElementById('gh-token');
const settingsFeedback = document.getElementById('settings-feedback');
const clearSettingsBtn = document.getElementById('clear-settings-btn');
const toastRegion = document.getElementById('toast-region');

function mergeApps(builtIn, local) {
  const map = new Map();
  for (const app of builtIn) {
    map.set(app.id, app);
  }
  for (const app of local) {
    map.set(app.id, app);
  }
  return Array.from(map.values());
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function showToast(message) {
  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.textContent = message;
  toastRegion.appendChild(toast);
  setTimeout(() => {
    toast.remove();
  }, 3600);
}

function getFilteredApps() {
  const q = state.query.trim().toLowerCase();
  let list = state.apps.filter((app) => {
    const matchCat =
      state.category === 'all' ||
      app.category === state.category ||
      (Array.isArray(app.platforms) && app.platforms.includes(state.category));
    if (!matchCat) return false;
    if (!q) return true;
    const haystack = `${app.name} ${app.summary} ${app.description} ${app.platform} ${app.categoryLabel}`.toLowerCase();
    return haystack.includes(q);
  });

  if (state.sort === 'updated') {
    list.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  } else if (state.sort === 'featured') {
    list.sort((a, b) => Number(Boolean(b.featured)) - Number(Boolean(a.featured)));
  } else if (state.sort === 'name') {
    list.sort((a, b) => a.name.localeCompare(b.name, 'ar'));
  }

  return list;
}

function renderCatalog() {
  const list = getFilteredApps();
  metricAppsCount.textContent = String(state.apps.length);

  if (list.length === 0) {
    appsGrid.innerHTML = '';
    emptyState.hidden = false;
    return;
  }

  emptyState.hidden = true;
  appsGrid.innerHTML = list
    .map((app) => {
      const monogram = escapeHtml(app.monogram || app.name.charAt(0) || 'ت');
      const coverHtml = app.image
        ? `<div class="app-cover-wrap"><img src="${escapeHtml(app.image)}" alt="صورة ${escapeHtml(app.name)}" class="app-cover" loading="lazy" /></div>`
        : '';

      const downloads = Array.isArray(app.downloads) && app.downloads.length
        ? app.downloads
        : [
            {
              kind: app.category,
              shortLabel: app.category === 'webapp' ? 'نسخة الويب' : 'تحميل مباشر',
              fileName: '',
              url: app.downloadUrl,
            },
          ];

      const downloadButtonsHtml = downloads
        .map((dl, idx) => {
          const isWebInline = dl.openNewTab || (dl.kind === 'webapp' && String(dl.url).includes('inline=1'));
          const primaryClass = idx === 0 ? ' is-primary' : '';
          const downloadAttr = isWebInline ? 'target="_blank" rel="noopener noreferrer"' : `download="${escapeHtml(dl.fileName || '')}"`;
          return `
            <a href="${escapeHtml(dl.url)}" ${downloadAttr} class="card-dl-btn${primaryClass}">
              <span>${escapeHtml(dl.shortLabel || dl.label)}</span>
            </a>
          `;
        })
        .join('');

      const updates = Array.isArray(app.changelog) && app.changelog.length
        ? app.changelog.slice(0, 3)
        : [`${app.version} — إصدار جاهز للتحميل المباشر.`];

      const updatesHtml = `
        <div class="card-updates">
          <span class="card-updates-title">تحديثات التطبيق</span>
          <ul class="card-updates-list">
            ${updates.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}
          </ul>
        </div>
      `;

      return `
        <article class="app-card" data-app-id="${escapeHtml(app.id)}">
          <div>
            ${coverHtml}
            <div class="app-card-top">
              <div class="app-identity">
                <div class="app-monogram" aria-hidden="true">${monogram}</div>
                <div class="app-title-block">
                  <h3>${escapeHtml(app.name)}</h3>
                  <div class="app-meta-line">
                    <span class="version-tag">${escapeHtml(app.version)}</span>
                    <span>${escapeHtml(app.categoryLabel || CATEGORY_LABELS[app.category] || 'تطبيق')}</span>
                  </div>
                </div>
              </div>
              ${app.verified ? '<span class="badge badge-verified">مباشر</span>' : ''}
            </div>

            <p class="app-summary" style="margin-top: 0.9rem;">${escapeHtml(app.summary)}</p>
          </div>

          <div>
            <div class="card-downloads-grid">
              ${downloadButtonsHtml}
            </div>

            ${updatesHtml}

            <div class="app-card-actions" style="margin-top: 0.85rem;">
              <button type="button" class="btn btn-secondary btn-sm details-trigger" data-id="${escapeHtml(app.id)}" style="width:100%;">
                التفاصيل وبصمات الأمان (SHA-256)
              </button>
            </div>
          </div>
        </article>
      `;
    })
    .join('');
}

function renderUpdatesTimeline() {
  const sorted = [...state.apps]
    .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
    .slice(0, 5);

  updatesTimeline.innerHTML = sorted
    .map((app) => {
      const latestNote = app.changelog?.[0] || `${app.version} — تحديث دوري وتحسينات عامة.`;
      return `
        <li class="update-row">
          <time class="update-date" datetime="${escapeHtml(app.updatedAt)}">${escapeHtml(app.updatedAt)}</time>
          <div class="update-info">
            <strong>${escapeHtml(app.name)}</strong>
            <p>${escapeHtml(latestNote)}</p>
          </div>
          <span class="version-tag">${escapeHtml(app.version)}</span>
        </li>
      `;
    })
    .join('');
}

function openDetailsModal(appId) {
  const app = state.apps.find((a) => a.id === appId);
  if (!app) return;

  detailsCategoryBadge.textContent = app.categoryLabel || CATEGORY_LABELS[app.category] || 'تقنية';
  detailsTitle.textContent = app.name;

  const changelogItems = (app.changelog && app.changelog.length ? app.changelog : [`${app.version} — الإصدار الأولي.`])
    .map((entry) => `<li>${escapeHtml(entry)}</li>`)
    .join('');

  const primaryCtaText = app.category === 'webapp' ? 'تشغيل تطبيق الويب الآن' : `تحميل الإصدار (${escapeHtml(app.version)})`;

  const downloadsListHtml =
    Array.isArray(app.downloads) && app.downloads.length
      ? `
      <div class="downloads-section">
        <h2>الملفات الجاهزة للتحميل</h2>
        <div class="downloads-list">
          ${app.downloads
            .map(
              (dl) => `
            <div class="download-item">
              <div class="download-item-info">
                <strong>${escapeHtml(dl.label)}</strong>
                <span class="download-item-meta">${escapeHtml(dl.fileName)} • ${escapeHtml(dl.fileSize)}</span>
              </div>
              <div style="display:flex; gap:0.5rem; flex-wrap:wrap;">
                ${
                  dl.sha256
                    ? `<button type="button" class="btn btn-secondary btn-sm copy-sha-btn" data-sha="${escapeHtml(dl.sha256)}">SHA-256</button>`
                    : ''
                }
                <a href="${escapeHtml(dl.url)}" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-sm">تحميل</a>
              </div>
            </div>
          `
            )
            .join('')}
        </div>
      </div>
    `
      : '';

  detailsBody.innerHTML = `
    <p class="details-lead">${escapeHtml(app.description || app.summary)}</p>

    <div class="details-meta-grid">
      <div class="meta-box">
        <span class="meta-box-label">الإصدار الحالي</span>
        <span class="meta-box-value mono-text">${escapeHtml(app.version)}</span>
      </div>
      <div class="meta-box">
        <span class="meta-box-label">البيئة المدعومة</span>
        <span class="meta-box-value">${escapeHtml(app.platform || 'متعدد المنصات')}</span>
      </div>
      <div class="meta-box">
        <span class="meta-box-label">المصدر السحابي</span>
        <span class="meta-box-value">${escapeHtml(app.hostLabel || 'GitHub Releases')}</span>
      </div>
      <div class="meta-box">
        <span class="meta-box-label">الحجم / آخر تحديث</span>
        <span class="meta-box-value">${escapeHtml(app.fileSize || 'مباشر')} • ${escapeHtml(app.updatedAt)}</span>
      </div>
    </div>

    ${downloadsListHtml}

    ${
      app.sha256
        ? `
      <div class="meta-box" style="margin-top: 1rem;">
        <span class="meta-box-label">بصمة التحقق الأمني (SHA-256)</span>
        <div style="display:flex; align-items:center; justify-content:space-between; gap:0.75rem; flex-wrap:wrap;">
          <span class="meta-box-value mono-text">${escapeHtml(app.sha256)}</span>
          <button type="button" class="btn btn-secondary btn-sm copy-sha-btn" data-sha="${escapeHtml(app.sha256)}">
            نسخ البصمة
          </button>
        </div>
      </div>
    `
        : ''
    }

    <div class="changelog-box">
      <h2>سجل التحديثات (Changelog)</h2>
      <ul class="changelog-list">${changelogItems}</ul>
    </div>

    <div class="details-actions">
      <a
        href="${escapeHtml(app.downloadUrl)}"
        target="_blank"
        rel="noopener noreferrer"
        class="btn btn-primary"
      >
        ${primaryCtaText}
      </a>
      <button type="button" class="btn btn-secondary" id="details-done-btn">إغلاق</button>
    </div>
  `;

  detailsDialog.showModal();
}

// Safari / legacy fallback for <dialog closedby="any">
function setupDialogLightDismiss(dialog) {
  if ('closedBy' in HTMLDialogElement.prototype) return;
  let pressedOutside = false;
  const isOutside = (e) => {
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  dialog.addEventListener('pointerdown', (e) => {
    pressedOutside = isOutside(e);
  });
  dialog.addEventListener('pointerup', (e) => {
    if (pressedOutside && isOutside(e)) dialog.close();
  });
}

// Sync aria-invalid with :user-invalid (Modern Web Guidance)
function initFormAriaSync(form) {
  const syncField = (el) => {
    if (!el.matches?.('input, select, textarea')) return;
    const invalid = el.matches(':user-invalid');
    el.setAttribute('aria-invalid', invalid ? 'true' : 'false');
    const errorId = el.dataset.error;
    if (errorId) {
      const ids = (el.getAttribute('aria-describedby') || '')
        .split(/\s+/)
        .filter((id) => id && id !== errorId);
      if (invalid) ids.push(errorId);
      if (ids.length) el.setAttribute('aria-describedby', ids.join(' '));
      else el.removeAttribute('aria-describedby');
    }
  };

  form.querySelectorAll('input, select, textarea').forEach(syncField);
  form.addEventListener('blur', (e) => syncField(e.target), true);
  form.addEventListener('input', (e) => syncField(e.target));
  form.addEventListener('invalid', (e) => syncField(e.target), true);
}

function openStudio(tabName = 'publish') {
  const settings = loadGitHubSettings();
  ghRepoInput.value = settings.repo || '';
  ghTokenInput.value = settings.token || '';
  switchStudioTab(tabName);
  studioDialog.showModal();
}

function switchStudioTab(tabName) {
  studioTabs.forEach((btn) => {
    const active = btn.dataset.studioTab === tabName;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  panelPublish.hidden = tabName !== 'publish';
  panelSettings.hidden = tabName !== 'settings';
}

function buildAppFromForm() {
  const formData = new FormData(publishForm);
  const name = String(formData.get('name') || '').trim();
  const versionRaw = String(formData.get('version') || '').trim();
  const version = versionRaw.startsWith('v') ? versionRaw : `v${versionRaw}`;
  const category = String(formData.get('category') || 'webapp');
  const platform = String(formData.get('platform') || '').trim() || 'متعدد المنصات';
  const summary = String(formData.get('summary') || '').trim();
  const description = String(formData.get('description') || '').trim() || summary;
  const downloadUrl = String(formData.get('downloadUrl') || '').trim();
  const fileSize = String(formData.get('fileSize') || '').trim() || (category === 'webapp' ? 'تطبيق ويب' : 'رابط مباشر');
  const changelogNote = String(formData.get('changelog') || '').trim();

  const slug =
    name
      .toLowerCase()
      .replace(/[^\w\u0600-\u06FF]+/g, '-')
      .replace(/^-+|-+$/g, '') || `app-${Date.now()}`;

  const today = new Date().toISOString().slice(0, 10);

  return {
    id: `${slug}-${category}`,
    name,
    monogram: name.charAt(0) || 'ت',
    category,
    categoryLabel: CATEGORY_LABELS[category] || 'تقنية',
    version,
    platform,
    summary,
    description,
    downloadUrl,
    hostLabel: downloadUrl.includes('github.com') ? 'GitHub Releases' : 'استضافة سحابية',
    fileSize,
    sha256: state.pendingSha256 || '',
    updatedAt: today,
    featured: true,
    verified: true,
    changelog: [changelogNote ? `${version} — ${changelogNote}` : `${version} — إصدار جديد على منصة تقنية.`],
  };
}

// Event Listeners
searchForm.addEventListener('submit', (e) => e.preventDefault());

searchInput.addEventListener('input', (e) => {
  state.query = e.target.value;
  renderCatalog();
});

sortSelect.addEventListener('change', (e) => {
  state.sort = e.target.value;
  renderCatalog();
});

categoryTabs.forEach((btn) => {
  btn.addEventListener('click', () => {
    state.category = btn.dataset.category;
    categoryTabs.forEach((b) => {
      const isSelected = b === btn;
      b.classList.toggle('active', isSelected);
      b.setAttribute('aria-selected', String(isSelected));
    });
    renderCatalog();
  });
});

resetFiltersBtn.addEventListener('click', () => {
  state.category = 'all';
  state.query = '';
  searchInput.value = '';
  categoryTabs.forEach((b) => {
    const isAll = b.dataset.category === 'all';
    b.classList.toggle('active', isAll);
    b.setAttribute('aria-selected', String(isAll));
  });
  renderCatalog();
});

appsGrid.addEventListener('click', (e) => {
  const btn = e.target.closest('.details-trigger');
  if (btn) {
    openDetailsModal(btn.dataset.id);
  }
});

detailsBody.addEventListener('click', async (e) => {
  if (e.target.id === 'details-done-btn') {
    detailsDialog.close();
    return;
  }
  const copyBtn = e.target.closest('.copy-sha-btn');
  if (copyBtn) {
    await navigator.clipboard?.writeText(copyBtn.dataset.sha);
    showToast('تم نسخ بصمة SHA-256 بنجاح');
  }
});

closeDetailsBtn.addEventListener('click', () => detailsDialog.close());
openStudioBtn.addEventListener('click', () => openStudio('publish'));
heroPublishBtn.addEventListener('click', () => openStudio('publish'));
closeStudioBtn.addEventListener('click', () => studioDialog.close());

studioTabs.forEach((btn) => {
  btn.addEventListener('click', () => switchStudioTab(btn.dataset.studioTab));
});

uploadReleaseBtn.addEventListener('click', async () => {
  const file = fileInput.files?.[0];
  if (!file) {
    uploadStatus.textContent = 'يرجى اختيار ملف أولاً (APK / EXE / ZIP).';
    return;
  }

  const versionInput = document.getElementById('app-version');
  const nameInput = document.getElementById('app-name');
  const tag = versionInput.value.trim() || 'v1.0.0';

  const settings = loadGitHubSettings();
  uploadReleaseBtn.disabled = true;

  try {
    uploadStatus.textContent = 'جاري حساب البصمة الأمنية SHA-256 للملف...';
    state.pendingSha256 = await computeFileSha256(file);

    const result = await uploadAssetToGitHubRelease({
      repo: settings.repo,
      token: settings.token,
      tag,
      appName: nameInput.value.trim(),
      file,
      onProgress: (msg) => {
        uploadStatus.textContent = msg;
      },
    });

    document.getElementById('app-url').value = result.downloadUrl;
    document.getElementById('app-size').value = result.fileSize;
    uploadStatus.textContent = 'تم رفع الملف إلى GitHub Releases وتعبئة الرابط بنجاح.';
    showToast('تم رفع الملف إلى السحابة بنجاح');
  } catch (err) {
    uploadStatus.textContent = `تنبيه: ${err.message}`;
  } finally {
    uploadReleaseBtn.disabled = false;
  }
});

publishForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  publishFeedback.classList.remove('is-error');
  publishFeedback.textContent = '';

  if (!publishForm.checkValidity()) {
    const firstInvalid = publishForm.querySelector(':invalid');
    firstInvalid?.focus();
    publishFeedback.classList.add('is-error');
    publishFeedback.textContent = 'يرجى مراجعة الحقول المطلوبة قبل النشر.';
    return;
  }

  const newApp = buildAppFromForm();
  const localApps = loadLocalApps().filter((a) => a.id !== newApp.id);
  localApps.unshift(newApp);
  saveLocalApps(localApps);

  state.apps = mergeApps(baseApps, localApps);
  renderCatalog();
  renderUpdatesTimeline();

  const settings = loadGitHubSettings();
  if (settings.repo && settings.token) {
    try {
      publishFeedback.textContent = 'جاري مزامنة التحديث مع مستودع GitHub...';
      await commitAppsJsonToGitHub({
        repo: settings.repo,
        token: settings.token,
        appsList: state.apps,
        commitMessage: `feat(apps): publish ${newApp.name} ${newApp.version}`,
      });
      publishFeedback.textContent = 'تم نشر التطبيق وتحديث المستودع على GitHub بنجاح!';
      showToast('تم الحفظ والمزامنة مع GitHub');
    } catch (err) {
      publishFeedback.classList.add('is-error');
      publishFeedback.textContent = `تم الحفظ محلياً، لكن تعذر التحديث على GitHub: ${err.message}`;
    }
  } else {
    publishFeedback.textContent = 'تم نشر التطبيق في المعاينة المحلية! اربط GitHub لتحديث الموقع للجميع.';
    showToast('تم إضافة التطبيق للمعاينة المحلية');
  }

  state.pendingSha256 = '';
  publishForm.reset();
});

exportJsonBtn.addEventListener('click', async () => {
  if (!publishForm.checkValidity()) {
    publishForm.reportValidity();
    return;
  }
  const newApp = buildAppFromForm();
  const jsonSnippet = JSON.stringify(newApp, null, 2);
  await navigator.clipboard?.writeText(jsonSnippet);
  showToast('تم نسخ كود JSON للتطبيق إلى الحافظة');
});

settingsForm.addEventListener('submit', (e) => {
  e.preventDefault();
  saveGitHubSettings({
    repo: ghRepoInput.value.trim(),
    token: ghTokenInput.value.trim(),
  });
  settingsFeedback.textContent = 'تم حفظ إعدادات الربط السحابي في متصفحك بنجاح.';
  showToast('تم حفظ إعدادات GitHub');
});

clearSettingsBtn.addEventListener('click', () => {
  clearGitHubSettings();
  ghRepoInput.value = '';
  ghTokenInput.value = '';
  settingsFeedback.textContent = 'تم مسح الإعدادات المحلية.';
});

// Admin-only mode (?admin=1 or Ctrl+Shift+A)
function initAdminMode() {
  const params = new URLSearchParams(window.location.search);
  if (params.get('admin') === '1') {
    localStorage.setItem('taqnia_admin_mode', '1');
  } else if (params.get('admin') === '0') {
    localStorage.removeItem('taqnia_admin_mode');
  }

  const applyVisibility = () => {
    const isAdmin = localStorage.getItem('taqnia_admin_mode') === '1';
    if (openStudioBtn) openStudioBtn.hidden = !isAdmin;
    if (heroPublishBtn) heroPublishBtn.hidden = !isAdmin;
  };

  applyVisibility();

  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'a') {
      const next = localStorage.getItem('taqnia_admin_mode') === '1' ? '0' : '1';
      if (next === '1') localStorage.setItem('taqnia_admin_mode', '1');
      else localStorage.removeItem('taqnia_admin_mode');
      applyVisibility();
    }
  });
}

// Initialize
initAdminMode();
setupDialogLightDismiss(detailsDialog);
setupDialogLightDismiss(studioDialog);
initFormAriaSync(publishForm);
renderCatalog();
renderUpdatesTimeline();

async function loadLiveAppsFromServer() {
  try {
    const res = await fetch('/api/apps');
    if (!res.ok) return;
    const data = await res.json();
    if (Array.isArray(data.apps) && data.apps.length) {
      state.apps = mergeApps(data.apps, loadLocalApps());
      renderCatalog();
      renderUpdatesTimeline();
    }
  } catch {
    // Fallback gracefully to bundled apps.json when running static preview
  }
}

loadLiveAppsFromServer();
