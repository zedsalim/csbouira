import './style.css';
import { initSearch, openSearchModal } from './modules/search.js';
import { initUpload } from './modules/upload.js';
import { initScanner } from './modules/scanner.js';
import { initPdfViewer } from './modules/pdfViewer.js';
import { clearViewer, showFile } from './modules/fileViewer.js';
import {
  initFavorites,
  toggleFavorite,
  isFavorite,
} from './modules/favorites.js';
import { initLoader } from './modules/loader.js';
import { initContact } from './modules/contact.js';
import { initDhikr } from './modules/dhikr.js';
import { initTheme } from './modules/theme.js';
import { initMoadaly } from './modules/moadaly.js';
import { CONFIG } from './config.js';
import {
  escapeHtml,
  getFileIconClass,
  isFolderEmpty,
  lockBodyScroll,
  stripEmptyMarker,
  trackEvent,
  unlockBodyScroll,
} from './utils/helpers.js';

// ── State ──────────────────────────────────────────────────────────────────
let currentPath = [];
let currentYear = '';
let currentFiles = [];
let currentFileIndex = -1;
let onlineResources = {};
const yearList = [
  ...CONFIG.years.licence,
  ...CONFIG.years.master1,
  ...CONFIG.years.master2,
  ...CONFIG.years.doctorat,
];

// ── Body scroll lock ───────────────────────────────────────────────────────
// Shared with the rest of the app via helpers (also locks touch scrolling).
const lockBody = lockBodyScroll;
const unlockBody = unlockBodyScroll;

// ── Year cards ─────────────────────────────────────────────────────────────
function renderYearCards(years, containerId, icon) {
  const container = document.getElementById(containerId);
  if (!container) return;
  const tpl = document.getElementById('tpl-year-card');
  if (!tpl) return;
  container.innerHTML = '';
  for (const year of years) {
    const clone = tpl.content.cloneNode(true);
    const badgeId = `badge-${year.replace(/\s+/g, '-').toLowerCase()}`;
    clone.querySelector('[data-field="icon"]').className =
      icon + ' text-white text-xl';
    clone.querySelector('[data-field="title"]').textContent = year;
    const badge = clone.querySelector('[data-field="badge"]');
    badge.id = badgeId;
    badge.innerHTML =
      '<span class="loading loading-spinner loading-xs"></span>';
    clone
      .querySelector('[data-field="card"]')
      .addEventListener('click', () => openYear(year));
    container.appendChild(clone);
  }
}

function showBadge(year, count) {
  const badge = document.getElementById(
    `badge-${year.replace(/\s+/g, '-').toLowerCase()}`,
  );
  if (!badge) return;
  badge.innerHTML =
    count === null || count === undefined
      ? '<i class="fa-solid fa-file"></i> –'
      : `<i class="fa-solid fa-file"></i> ${count}`;
}

async function loadAllFileCounts() {
  try {
    const response = await fetch(`${CONFIG.api.base}?path=_fileCounts`);
    const data = await response.json();
    if (!data || typeof data !== 'object') {
      yearList.forEach((y) => showBadge(y, null));
      return;
    }
    yearList.forEach((y) =>
      showBadge(y, data[y] !== undefined ? data[y] : null),
    );
  } catch {
    yearList.forEach((y) => showBadge(y, null));
  }
}

async function loadOnlineResources() {
  try {
    const response = await fetch(`${CONFIG.api.base}?path=_onlineResources`);
    onlineResources = await response.json();
  } catch {
    onlineResources = {};
  }
}

async function loadYears() {
  renderYearCards(CONFIG.years.licence, 'licence-cards', 'fas fa-book-open');
  renderYearCards(
    CONFIG.years.master1,
    'master1-cards',
    'fas fa-graduation-cap',
  );
  renderYearCards(
    CONFIG.years.master2,
    'master2-cards',
    'fas fa-user-graduate',
  );
  renderYearCards(
    CONFIG.years.doctorat,
    'doctorat-cards',
    'fas fa-user-doctor',
  );
  // Independent requests — fetch them in parallel.
  await Promise.all([loadAllFileCounts(), loadOnlineResources()]);
}

// ── Year modal ─────────────────────────────────────────────────────────────
function openYear(year) {
  trackEvent('year_click', { year_name: year });
  currentYear = year;
  currentPath = [year];
  setYearModalTitle(year);
  document.getElementById('yearModal')?.showModal();
  lockBody();
  loadContent(year);
}

function setYearModalTitle(year, driveLink = '') {
  const titleEl = document.getElementById('yearModalTitle');
  if (!titleEl) return;
  titleEl.innerHTML = '';
  const span = document.createElement('span');
  span.className = 'truncate';
  span.textContent = year;
  titleEl.appendChild(span);

  if (driveLink) {
    const a = document.createElement('a');
    a.href = driveLink;
    a.target = '_blank';
    a.id = 'driveLink';
    a.title = 'Open in Google Drive';
    a.className = 'drive-pill hidden sm:inline-flex';
    a.innerHTML =
      '<i class="fa-brands fa-google-drive text-base sm:text-lg"></i><span>Open in Drive</span>';
    titleEl.appendChild(a);
  }
}

async function loadContent(year, path = '') {
  const content = document.getElementById('yearContent');
  if (!content) return;
  content.innerHTML = `
    <div class="empty-state">
      <span class="loading loading-spinner loading-lg text-primary"></span>
      <p class="empty-title">Loading...</p>
    </div>`;

  try {
    let url = `${CONFIG.api.base}?year=${encodeURIComponent(year)}`;
    if (path)
      url = `${CONFIG.api.base}?path=${path.split('>subfolders>').map(encodeURIComponent).join('>subfolders>')}`;
    const response = await fetch(url);
    const data = await response.json();

    // Update drive link in title
    const existingDrive = document.getElementById('driveLink');
    if (data.link) {
      if (existingDrive) {
        existingDrive.href = data.link;
        existingDrive.classList.remove('hidden');
      } else {
        setYearModalTitle(currentYear, data.link);
      }
    } else {
      if (existingDrive) existingDrive.classList.add('hidden');
    }

    updateBreadcrumb();
    renderContent(data);

    if (currentPath.length === 1) insertOnlineResources(year);
  } catch (error) {
    content.innerHTML = `
      <div class="error-state">
        <i class="fas fa-exclamation-circle empty-icon"></i>
        <p class="empty-title">Error loading content</p>
        <p class="mt-2 text-sm">${error.message}</p>
      </div>`;
  }
}

function updateBreadcrumb() {
  const breadcrumb = document.getElementById('breadcrumb');
  if (!breadcrumb) return;
  breadcrumb.innerHTML = '';
  currentPath.forEach((item, index) => {
    const span = document.createElement('span');
    span.className = `breadcrumb-item cursor-pointer ${index === currentPath.length - 1 ? 'is-current' : ''}`;
    span.textContent = stripEmptyMarker(item);
    span.addEventListener('click', () => navigateToBreadcrumb(index));
    breadcrumb.appendChild(span);
    if (index < currentPath.length - 1) {
      const sep = document.createElement('i');
      sep.className =
        'fas fa-chevron-right mx-1.5 text-xs text-base-content/40';
      breadcrumb.appendChild(sep);
    }
  });
}

function navigateToBreadcrumb(index) {
  currentPath = currentPath.slice(0, index + 1);
  loadContent(currentYear, currentPath.join('>subfolders>'));
}

function renderContent(data) {
  const content = document.getElementById('yearContent');
  if (!content) return;

  const hasFolders = data.subfolders && Object.keys(data.subfolders).length > 0;
  const hasFiles = data.files && data.files.length > 0;

  if (!hasFolders && !hasFiles) {
    content.innerHTML = `
      <div class="empty-state">
        <i class="fas fa-folder-open empty-icon"></i>
        <p class="empty-title">No content available</p>
      </div>`;
    if (data.link) {
      const wrap = document.createElement('div');
      wrap.className = 'flex justify-center mt-5';
      const a = document.createElement('a');
      a.href = data.link;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.className = 'btn btn-sm btn-gradient gap-2';
      a.innerHTML =
        '<i class="fa-brands fa-google-drive"></i><span>Open in Drive</span>';
      wrap.appendChild(a);
      content.appendChild(wrap);
    }
    return;
  }

  content.innerHTML = '';
  let foldersSection = null;
  let filesSection = null;

  if (hasFolders) {
    const section = document.createElement('div');
    section.className = 'mb-6';
    section.innerHTML =
      '<h3 class="subhead subhead-row"><i class="fas fa-folder text-yellow-500"></i>Folders</h3>';
    const list = document.createElement('div');
    list.className = 'space-y-2';

    for (const [name, folderData] of Object.entries(data.subfolders)) {
      const isEmpty = isFolderEmpty(name, folderData);
      const label = stripEmptyMarker(name);
      const folderFavData = {
        type: 'folder',
        name: label,
        year: currentYear,
        folderPath: [...currentPath, name],
        link: folderData.link || '',
      };
      const key = `${currentYear}>${name}`;
      const starred =
        isFavorite(key) || isFavorite(folderFavData.folderPath.join('>'));

      const item = document.createElement('div');
      item.className = `surface-row group cursor-pointer ${isEmpty ? 'is-empty' : ''}`;

      item.addEventListener('click', () => {
        currentPath = [...currentPath, name];
        const path = [currentYear, ...currentPath.slice(1)].join(
          '>subfolders>',
        );
        loadContent(currentYear, path);
      });

      item.innerHTML = `
        <div class="flex items-center gap-3 flex-1 min-w-0">
          <i class="row-icon fas fa-folder text-yellow-500"></i>
          <span class="truncate">${escapeHtml(label)}</span>
          ${isEmpty ? '<span class="pill pill-neutral">empty</span>' : ''}
        </div>
      `;

      const starBtn = document.createElement('button');
      starBtn.className = `btn btn-xs btn-ghost star-btn ${starred ? 'is-on' : ''}`;
      starBtn.title = starred ? 'Remove from favorites' : 'Add to favorites';
      starBtn.innerHTML = `<i class="${starred ? 'fas' : 'far'} fa-star"></i>`;
      starBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const isNow = toggleFavorite(folderFavData);
        starBtn.className = `btn btn-xs btn-ghost star-btn ${isNow ? 'is-on' : ''}`;
        starBtn.innerHTML = `<i class="${isNow ? 'fas' : 'far'} fa-star"></i>`;
      });
      item.appendChild(starBtn);

      list.appendChild(item);
    }

    section.appendChild(list);
    foldersSection = section;
  }

  if (hasFiles) {
    const section = document.createElement('div');
    section.className = 'mb-6';
    section.innerHTML =
      '<h3 class="subhead subhead-row"><i class="fas fa-file text-primary"></i>Files</h3>';
    const list = document.createElement('div');
    list.className = 'space-y-2';
    currentFiles = data.files;

    data.files.forEach((file, index) => {
      const icon = getFileIconClass(file.name);
      const fileFavData = {
        type: 'file',
        name: file.name,
        year: currentYear,
        folderPath: [...currentPath],
        link: file.link || '',
        previewLink: file.previewLink || '',
        downloadLink: file.downloadLink || '',
        path: `${currentPath.join('>')}>${file.name}`,
      };
      const favKey = fileFavData.path;
      const starred = isFavorite(favKey);

      const item = document.createElement('div');
      item.className = 'surface-row group cursor-pointer';

      const left = document.createElement('div');
      left.className = 'flex items-center gap-3 flex-1 min-w-0';
      left.innerHTML = `<i class="row-icon ${icon}"></i><span class="truncate">${escapeHtml(file.name)}</span>`;
      left.addEventListener('click', () => openFile(file, index));
      item.appendChild(left);

      const actions = document.createElement('div');
      actions.className = 'row-actions';

      const eyeBtn = document.createElement('button');
      eyeBtn.className = 'btn btn-xs btn-ghost';
      eyeBtn.innerHTML = '<i class="fas fa-eye"></i>';
      eyeBtn.title = 'View';
      eyeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        openFile(file, index);
      });
      actions.appendChild(eyeBtn);

      if (file.downloadLink) {
        const dlBtn = document.createElement('button');
        dlBtn.className = 'btn btn-xs btn-ghost';
        dlBtn.innerHTML = '<i class="fas fa-download"></i>';
        dlBtn.title = 'Download';
        dlBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          downloadFile(file.downloadLink, file.name);
        });
        actions.appendChild(dlBtn);
      }

      const starBtn = document.createElement('button');
      starBtn.className = `btn btn-xs btn-ghost ${starred ? 'text-yellow-400' : 'text-base-content/30'} hover:text-yellow-400`;
      starBtn.innerHTML = `<i class="${starred ? 'fas' : 'far'} fa-star"></i>`;
      starBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const isNow = toggleFavorite(fileFavData);
        starBtn.className = `btn btn-xs btn-ghost star-btn ${isNow ? 'is-on' : ''}`;
        starBtn.innerHTML = `<i class="${isNow ? 'fas' : 'far'} fa-star"></i>`;
      });
      actions.appendChild(starBtn);

      item.appendChild(actions);
      list.appendChild(item);
    });

    section.appendChild(list);
    filesSection = section;
  }

  // Concours Doctorat lists its files above the per-university folders.
  const ordered =
    currentYear === 'Concours Doctorat'
      ? [filesSection, foldersSection]
      : [foldersSection, filesSection];
  for (const section of ordered) if (section) content.appendChild(section);
}

function insertOnlineResources(year) {
  const resources = onlineResources[year];
  if (!resources || Object.keys(resources).length === 0) return;
  const content = document.getElementById('yearContent');
  if (!content) return;

  const section = document.createElement('div');
  section.className = 'mb-6 mt-6';
  section.innerHTML =
    '<h3 class="subhead subhead-row"><i class="fas fa-globe text-blue-500"></i> Online Resources</h3>';

  const accordion = document.createElement('div');
  accordion.className = 'space-y-2';

  // resources = { "Algorithm": [{name, url, type, language}, ...], "Probabilites": [...], ... }
  for (const [subject, items] of Object.entries(resources)) {
    const itemsArr = Array.isArray(items) ? items : [items];

    const item = document.createElement('div');
    item.className = 'collapse collapse-arrow collapse-panel';

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    item.appendChild(checkbox);

    const title = document.createElement('div');
    title.className = 'collapse-title font-semibold flex items-center gap-2';
    title.innerHTML = `
      <i class="fas fa-book-open text-primary flex-shrink-0"></i>
      <span class="flex-1">${escapeHtml(subject)}</span>
    `;
    item.appendChild(title);

    const body = document.createElement('div');
    body.className = 'collapse-content';

    const list = document.createElement('div');
    list.className = 'space-y-2 pt-1';

    for (const res of itemsArr) {
      const typeIconMap = {
        'Youtube Playlist': 'fa-brands fa-youtube text-red-500',
        'Youtube Video': 'fa-brands fa-youtube text-red-500',
        Website: 'fas fa-globe text-blue-500',
        PDF: 'fas fa-file-pdf text-red-400',
        GitHub: 'fa-brands fa-github text-base-content',
      };
      const langColorMap = {
        AR: 'badge-warning',
        FR: 'badge-info',
        ENG: 'badge-success',
      };
      const icon = typeIconMap[res.type] || 'fas fa-link text-primary';
      const langBadge = res.language
        ? `<span class="badge badge-sm ${langColorMap[res.language] || 'badge-ghost'}">${escapeHtml(res.language)}</span>`
        : '';
      const typeBadge = res.type
        ? `<span class="badge badge-sm badge-ghost">${escapeHtml(res.type)}</span>`
        : '';

      const row = document.createElement('a');
      row.href = res.url || '#';
      row.target = '_blank';
      row.rel = 'noopener noreferrer';
      row.className = 'surface-row group';
      row.innerHTML = `
        <i class="row-icon ${icon} text-lg"></i>
        <span class="flex-1 font-medium text-sm truncate">${escapeHtml(res.name)}</span>
        <div class="flex items-center gap-1 flex-shrink-0">${typeBadge}${langBadge}</div>
        <i class="fas fa-external-link-alt flex-shrink-0 text-xs opacity-50 group-hover:opacity-100"></i>
      `;
      list.appendChild(row);
    }

    body.appendChild(list);
    item.appendChild(body);
    accordion.appendChild(item);
  }

  section.appendChild(accordion);
  content.appendChild(section);
}

// ── File viewer ────────────────────────────────────────────────────────────
function openFile(file, index) {
  currentFileIndex = index;
  if (file.previewLink) {
    const titleEl = document.getElementById('modalTitle');
    titleEl.textContent = file.name;
    titleEl.title = file.name;
    showFile(file);
    document.getElementById('fileModal')?.showModal();
    lockBody();
    updateNavButtons();
  } else if (file.link) {
    window.open(file.link, '_blank');
  }
}

function updateNavButtons() {
  const prev = document.getElementById('prevFileBtn');
  const next = document.getElementById('nextFileBtn');
  if (prev) prev.classList.toggle('hidden', currentFileIndex <= 0);
  if (next)
    next.classList.toggle(
      'hidden',
      currentFileIndex >= currentFiles.length - 1,
    );
}

function showPrevFile() {
  if (currentFileIndex > 0) {
    currentFileIndex--;
    openFile(currentFiles[currentFileIndex], currentFileIndex);
  }
}

function showNextFile() {
  if (currentFileIndex < currentFiles.length - 1) {
    currentFileIndex++;
    openFile(currentFiles[currentFileIndex], currentFileIndex);
  }
}

function downloadFile(url, name) {
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.target = '_blank';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

function toggleFullScreen() {
  const dialog = document.getElementById('fileModal');
  dialog?.classList.toggle('fullscreen');
  const btn = document.getElementById('fullscreenBtn');
  if (btn)
    btn.innerHTML = dialog?.classList.contains('fullscreen')
      ? '<i class="fas fa-compress"></i>'
      : '<i class="fas fa-expand"></i>';
}

// ── Contributor tabs ────────────────────────────────────────────────────────
function switchContributorTab(tab) {
  document
    .querySelectorAll('.contributor-tab')
    .forEach((btn) => btn.classList.remove('tab-active'));
  document.getElementById(tab + 'Tab')?.classList.add('tab-active');
  document
    .querySelectorAll('.contributor-panel')
    .forEach((el) => el.classList.add('hidden'));
  document.getElementById(tab + 'Content')?.classList.remove('hidden');
}

// ── Navbar ──────────────────────────────────────────────────────────────────
function initNavbar() {
  // Desktop years dropdown
  const yearsDropdownBtn = document.getElementById('yearsDropdownBtn');
  const yearsDropdown = document.getElementById('yearsDropdown');
  yearsDropdownBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    yearsDropdown?.classList.toggle('hidden');
  });
  document.addEventListener('click', (e) => {
    if (
      !yearsDropdown?.contains(e.target) &&
      !yearsDropdownBtn?.contains(e.target)
    ) {
      yearsDropdown?.classList.add('hidden');
    }
  });

  // Mobile menu
  const mobileBtn = document.getElementById('mobileMenuBtn');
  const mobileMenu = document.getElementById('mobileMenu');
  mobileBtn?.addEventListener('click', () => {
    const isOpen = mobileMenu?.classList.contains('opacity-100');
    if (isOpen) {
      mobileMenu.classList.remove(
        'opacity-100',
        'scale-y-100',
        'translate-y-0',
      );
      mobileMenu.classList.add('opacity-0', 'scale-y-95', '-translate-y-2');
      setTimeout(() => mobileMenu.classList.add('hidden'), 180);
    } else {
      mobileMenu?.classList.remove('hidden');
      setTimeout(() => {
        mobileMenu?.classList.remove(
          'opacity-0',
          'scale-y-95',
          '-translate-y-2',
        );
        mobileMenu?.classList.add(
          'opacity-100',
          'scale-y-100',
          'translate-y-0',
        );
      }, 10);
    }
  });

  // Mobile years dropdown
  const mobileYearsBtn = document.getElementById('mobileYearsBtn');
  const mobileYearsDropdown = document.getElementById('mobileYearsDropdown');
  mobileYearsBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    mobileYearsDropdown?.classList.toggle('hidden');
  });
  document.addEventListener('click', (e) => {
    if (
      !mobileYearsDropdown?.contains(e.target) &&
      !mobileYearsBtn?.contains(e.target)
    ) {
      mobileYearsDropdown?.classList.add('hidden');
    }
  });
}

// ── Back to top ─────────────────────────────────────────────────────────────
function initBackToTop() {
  const btn = document.getElementById('backToTop');
  if (!btn) return;
  window.addEventListener('scroll', () => {
    btn.classList.toggle('opacity-0', window.scrollY <= 300);
    btn.classList.toggle('pointer-events-none', window.scrollY <= 300);
    btn.classList.toggle('opacity-100', window.scrollY > 300);
  });
  btn.addEventListener('click', () =>
    window.scrollTo({ top: 0, behavior: 'smooth' }),
  );
}

// ── Expose globals ──────────────────────────────────────────────────────────
window.openYear = openYear;
window.openSearchModal = openSearchModal;
window.closeYearModal = () => {
  document.getElementById('yearModal')?.close();
  unlockBody();
};
window.closeModal = () => {
  document.getElementById('fileModal')?.close();
  unlockBody();
};
window.toggleFullScreen = toggleFullScreen;
window.showPrevFile = showPrevFile;
window.showNextFile = showNextFile;
window.downloadFile = downloadFile;
window.openContributorsModal = () => {
  document.getElementById('contributorsModal')?.showModal();
  lockBody();
};
window.closeContributorsModal = () => {
  document.getElementById('contributorsModal')?.close();
  unlockBody();
};
window.switchContributorTab = switchContributorTab;

// Favorites bridge for search & favorites modules
window._openSearchFile = (fileData) => {
  if (fileData.previewLink) {
    const titleEl = document.getElementById('modalTitle');
    titleEl.textContent = fileData.name;
    titleEl.title = fileData.name;
    showFile(fileData);
    document.getElementById('fileModal')?.showModal();
    lockBody();
  } else if (fileData.link) {
    window.open(fileData.link, '_blank');
  }
};
window._openSearchFolder = async (folderData) => {
  currentYear = folderData.year;
  currentPath = [folderData.year, ...folderData.path];
  setYearModalTitle(folderData.year);
  document.getElementById('yearModal')?.showModal();
  lockBody();
  await loadContent(currentYear, folderData.apiPath);
};
window._openFavoriteFile = window._openSearchFile;
window._openFavoriteFolder = async (fav) => {
  if (!fav.year) return;
  currentYear = fav.year;
  currentPath = fav.folderPath ? [...fav.folderPath] : [fav.year];
  setYearModalTitle(fav.year);
  document.getElementById('yearModal')?.showModal();
  lockBody();
  await loadContent(currentYear, currentPath.join('>subfolders>'));
};
window._downloadFile = downloadFile;

document.getElementById('fileModal')?.addEventListener('close', (e) => {
  // The event comes a little late: another file may already be open.
  if (!e.target.open) clearViewer();
});

// Close modals via native dialog backdrop click
document.addEventListener('click', (e) => {
  if (e.target === document.getElementById('yearModal'))
    window.closeYearModal();
  if (e.target === document.getElementById('fileModal')) window.closeModal();
  if (e.target === document.getElementById('uploadModal'))
    window.closeUploadModal?.();
  if (e.target === document.getElementById('searchModal'))
    window.closeSearchModal();
  if (e.target === document.getElementById('contributorsModal'))
    window.closeContributorsModal();
});

// ── One-time announcements ─────────────────────────────────────────────────
const DOCTORAT_ANNOUNCED_KEY = 'csbouira_doctorat_announced';

function wasAnnounced(key) {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return true; // storage blocked: skip rather than nag on every visit
  }
}

function markAnnounced(key) {
  try {
    localStorage.setItem(key, '1');
  } catch {
    /* ignore */
  }
}

// Reuses the announcement modal pattern for the new Concours Doctorat section.
// Shown once per browser; closing or exploring marks it seen.
function showDoctoratAnnouncementOnce() {
  const dialog = document.getElementById('doctoratAnnouncementModal');
  if (!dialog || wasAnnounced(DOCTORAT_ANNOUNCED_KEY)) return;
  dialog.addEventListener('close', () => {
    markAnnounced(DOCTORAT_ANNOUNCED_KEY);
  });
  // Only the buttons close it; block Esc.
  dialog.addEventListener('cancel', (e) => e.preventDefault());

  document
    .getElementById('doctoratAnnouncementClose')
    ?.addEventListener('click', () => dialog.close());
  document
    .getElementById('doctoratAnnouncementExplore')
    ?.addEventListener('click', () => {
      trackEvent('doctorat_announcement_explore', { source: 'announcement' });
      dialog.close();
      openYear('Concours Doctorat');
    });

  setTimeout(() => dialog.showModal(), 1500);
}

// ── Android app announcement (one time per browser) ───────────────────────
function showAppAnnouncementOnce() {
  const KEY = 'csbouira_android_app_announced';
  const dialog = document.getElementById('appAnnouncementModal');
  try {
    if (!dialog || localStorage.getItem(KEY)) return;
  } catch {
    return; // storage blocked: skip rather than nag on every visit
  }
  dialog.addEventListener('close', () => {
    try {
      localStorage.setItem(KEY, '1');
    } catch {
      /* ignore */
    }
  });
  document
    .getElementById('appAnnouncementDownload')
    ?.addEventListener('click', () =>
      trackEvent('android_app_download', { source: 'announcement' }),
    );

  // Only the close button closes it; block Esc, there is no backdrop form.
  const closeBtn = document.getElementById('appAnnouncementClose');
  dialog.addEventListener('cancel', (e) => e.preventDefault());
  closeBtn.addEventListener('click', () => dialog.close());

  setTimeout(() => dialog.showModal(), 1500);
}

document.addEventListener('DOMContentLoaded', () => {
  initLoader();
  initSearch();
  initUpload();
  initScanner();
  initPdfViewer();
  initFavorites();
  initContact();
  initDhikr();
  initTheme();
  initMoadaly();
  initNavbar();
  initBackToTop();
  loadYears();

  // Show one announcement per visit: the new Doctorat popup first, the Android
  // one on a later visit (both remember being seen in localStorage).
  if (wasAnnounced(DOCTORAT_ANNOUNCED_KEY)) {
    showAppAnnouncementOnce();
  } else {
    showDoctoratAnnouncementOnce();
  }

  // Footer year
  const yearEl = document.getElementById('currentYear');
  if (yearEl) yearEl.textContent = `© ${new Date().getFullYear()}`;
});
