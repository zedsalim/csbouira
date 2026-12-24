import { CONFIG } from '../config.js';
import {
  escapeHtml,
  formatFileSize,
  readFileAsBase64,
  stripEmptyMarker,
} from '../utils/helpers.js';
import { setScannerCallback } from './scanner.js';
import { openPdfViewer } from './pdfViewer.js';
import { triggerCelebration } from './celebration.js';

let selectedFiles = [];
let isUploading = false;

export function addScannedFile(file) {
  selectedFiles.push(file);
  renderFilesList();
  const filesInput = document.getElementById('files');
  if (filesInput) {
    const dt = new DataTransfer();
    selectedFiles.forEach((f) => dt.items.add(f));
    filesInput.files = dt.files;
    filesInput.removeAttribute('required');
  }
}

export function initUpload() {
  // Expose modal open/close globally (called from inline HTML onclick)
  window.openUploadModal = openUploadModal;
  window.closeUploadModal = closeUploadModal;

  const modal = document.getElementById('uploadModal');
  if (!modal) return;

  const form = document.getElementById('uploadForm');
  const filesInput = document.getElementById('files');
  if (!form || !filesInput) return;

  // Concours Doctorat (PhD) uses a University instead of a Semester.
  const PHD_GRADE = 'Concours Doctorat';
  const OTHER_UNIVERSITY = '__other__';
  const gradeSelect = document.getElementById('grade');
  const semesterSelect = document.getElementById('semester');
  const semesterFieldset = document.getElementById('semesterFieldset');
  const universitySelect = document.getElementById('university');
  const universityFieldset = document.getElementById('universityFieldset');
  const universityOtherInput = document.getElementById('universityOther');
  const moduleInput = document.getElementById('moduleName');
  let universitiesLoaded = false;

  function addOtherUniversityOption() {
    if (!universitySelect) return;
    if (
      [...universitySelect.options].some(
        (option) => option.value === OTHER_UNIVERSITY,
      )
    )
      return;
    const option = document.createElement('option');
    option.value = OTHER_UNIVERSITY;
    option.textContent = 'Other (not listed)';
    universitySelect.appendChild(option);
  }

  async function loadUniversities() {
    if (universitiesLoaded || !universitySelect) return;
    universitiesLoaded = true;
    try {
      const res = await fetch(
        `${CONFIG.api.base}?year=${encodeURIComponent(PHD_GRADE)}`,
      );
      const data = await res.json();
      const names = Object.keys(data.subfolders || {})
        .filter((name) => !name.startsWith('_'))
        .map((name) => stripEmptyMarker(name))
        .sort((a, b) => a.localeCompare(b));
      universitySelect.innerHTML =
        '<option value="">-- Select University --</option>';
      for (const name of names) {
        const option = document.createElement('option');
        option.value = name;
        option.textContent = name;
        universitySelect.appendChild(option);
      }
    } catch {
      universitiesLoaded = false; // allow a retry next time
    } finally {
      addOtherUniversityOption();
    }
  }

  function syncUploadMode() {
    const isPhd = gradeSelect?.value === PHD_GRADE;
    semesterFieldset?.classList.toggle('hidden', isPhd);
    universityFieldset?.classList.toggle('hidden', !isPhd);
    if (semesterSelect) semesterSelect.required = !isPhd;
    if (universitySelect) universitySelect.required = isPhd;

    const isOther = isPhd && universitySelect?.value === OTHER_UNIVERSITY;
    if (universityOtherInput) {
      universityOtherInput.classList.toggle('hidden', !isOther);
      universityOtherInput.required = isOther;
    }
    if (moduleInput) {
      moduleInput.placeholder = isPhd
        ? 'e.g., Sujet / spécialité'
        : 'e.g., Algorithmique et structure de données';
    }
    if (isPhd) loadUniversities();
  }

  gradeSelect?.addEventListener('change', syncUploadMode);
  universitySelect?.addEventListener('change', syncUploadMode);
  form.addEventListener('reset', () => setTimeout(syncUploadMode, 0));
  syncUploadMode();

  filesInput.addEventListener('change', (e) => {
    const newFiles = Array.from(e.target.files);
    for (const f of newFiles) {
      const exists = selectedFiles.some(
        (existing) =>
          existing.name === f.name &&
          existing.size === f.size &&
          existing.lastModified === f.lastModified,
      );
      if (!exists) selectedFiles.push(f);
    }
    const dt = new DataTransfer();
    selectedFiles.forEach((f) => dt.items.add(f));
    filesInput.files = dt.files;
    renderFilesList();
  });

  // Expose removeFile globally (called from rendered list)
  window.removeFile = (index) => {
    selectedFiles.splice(index, 1);
    renderFilesList();
    const dt = new DataTransfer();
    selectedFiles.forEach((f) => dt.items.add(f));
    filesInput.files = dt.files;
  };

  window.previewFile = (index) => {
    if (selectedFiles[index]) openPdfViewer(selectedFiles[index]);
  };

  // Clear button
  document.getElementById('uploadClearBtn')?.addEventListener('click', () => {
    form.reset();
    selectedFiles = [];
    renderFilesList();
    const prog = document.getElementById('uploadProgress');
    if (prog) {
      prog.innerHTML = '';
      prog.classList.add('hidden');
    }
  });

  form.addEventListener('submit', handleUploadSubmit);

  setScannerCallback(addScannedFile);
}

function openUploadModal() {
  document.getElementById('uploadModal')?.showModal();
}

function closeUploadModal() {
  const modal = document.getElementById('uploadModal');
  modal?.close();
  document.getElementById('uploadForm')?.reset();
  selectedFiles = [];
  renderFilesList();
  const prog = document.getElementById('uploadProgress');
  if (prog) {
    prog.innerHTML = '';
    prog.classList.add('hidden');
  }
}

function renderFilesList() {
  const container = document.getElementById('filesList');
  if (!container) return;

  if (selectedFiles.length === 0) {
    container.classList.add('hidden');
    container.innerHTML = '';
    return;
  }

  container.classList.remove('hidden');
  container.innerHTML = '';

  const wrapper = document.createElement('div');
  wrapper.className = 'surface-inset p-4 space-y-2';

  const title = document.createElement('div');
  title.className = 'font-semibold text-sm mb-2';
  title.textContent = `Selected Files (${selectedFiles.length}):`;
  wrapper.appendChild(title);

  selectedFiles.forEach((file, index) => {
    const row = document.createElement('div');
    row.className = 'file-chip';
    row.innerHTML = `
      <span class="flex-1 truncate" title="${escapeHtml(file.name)}">${escapeHtml(file.name)}</span>
      <span class="text-xs text-base-content/55 mx-1 tabular-nums">${formatFileSize(file.size)}</span>
    `;
    const previewBtn = document.createElement('button');
    previewBtn.type = 'button';
    previewBtn.className = 'btn btn-xs btn-ghost text-info';
    previewBtn.innerHTML = '<i class="fas fa-eye"></i>';
    previewBtn.title = 'Preview';
    previewBtn.addEventListener('click', () => window.previewFile(index));
    row.appendChild(previewBtn);

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'btn btn-xs btn-ghost text-error';
    removeBtn.textContent = '✕';
    removeBtn.addEventListener('click', () => window.removeFile(index));
    row.appendChild(removeBtn);
    wrapper.appendChild(row);
  });

  container.appendChild(wrapper);
}

async function handleUploadSubmit(e) {
  e.preventDefault();
  if (isUploading) return;

  const fullName = document.getElementById('fullName').value.trim();
  const email = document.getElementById('uploadEmail').value.trim();
  const fileType = document.getElementById('fileType').value;
  const moduleName = document.getElementById('moduleName').value.trim();
  const grade = document.getElementById('grade').value;
  const isPhd = grade === 'Concours Doctorat';
  const universityChoice = isPhd
    ? document.getElementById('university')?.value || ''
    : '';
  const university = isPhd
    ? universityChoice === '__other__'
      ? document.getElementById('universityOther')?.value.trim() || ''
      : universityChoice
    : '';
  // PhD files are grouped by university, sent in the semester slot so the
  // upload backend lays them out as Concours Doctorat/<University>/<Subject>.
  const semester = isPhd
    ? university
    : document.getElementById('semester').value;

  const responseMsg = document.getElementById('uploadResponseMessage');
  const submitBtn = document.getElementById('uploadSubmitBtn');

  if (
    !fullName ||
    !email ||
    !fileType ||
    !moduleName ||
    !grade ||
    !semester ||
    selectedFiles.length === 0
  ) {
    showUploadMessage(
      'Please fill in all fields and select at least one file',
      'error',
    );
    return;
  }

  const oversized = selectedFiles.filter((f) => f.size > 25 * 1024 * 1024);
  if (oversized.length > 0) {
    showUploadMessage(
      `Files exceed 25MB limit: ${oversized.map((f) => f.name).join(', ')}`,
      'error',
    );
    return;
  }

  isUploading = true;
  submitBtn.disabled = true;
  const origText = submitBtn.innerHTML;
  submitBtn.innerHTML =
    '<span class="loading loading-spinner loading-sm"></span> Uploading...';
  responseMsg?.classList.add('hidden');

  // Build progress tracker
  const progressContainer = document.getElementById('uploadProgress');
  progressContainer.innerHTML = '';
  progressContainer.classList.remove('hidden');

  const progressTitle = document.createElement('h4');
  progressTitle.className = 'font-semibold mb-3 text-sm';
  progressTitle.textContent = 'Upload Progress:';
  progressContainer.appendChild(progressTitle);

  selectedFiles.forEach((file, i) => {
    const item = document.createElement('div');
    item.id = `progress-${i}`;
    item.className = 'progress-row';
    item.innerHTML = `
      <div class="text-sm font-medium mb-2 truncate" title="${escapeHtml(file.name)}">${escapeHtml(file.name)}</div>
      <progress id="progress-bar-${i}" class="progress progress-primary w-full" value="0" max="100"></progress>
      <div class="text-xs mt-1 text-base-content/60" id="status-${i}">Waiting...</div>
    `;
    progressContainer.appendChild(item);
  });

  setTimeout(
    () =>
      progressContainer.scrollIntoView({ behavior: 'smooth', block: 'start' }),
    100,
  );

  let successCount = 0;
  let failCount = 0;
  const uploadedFiles = [];

  for (let i = 0; i < selectedFiles.length; i++) {
    const file = selectedFiles[i];
    updateProgress(i, 10, 'Reading file...');

    try {
      const base64Data = await readFileAsBase64(file);
      updateProgress(i, 30, 'Preparing upload...');

      const payload = {
        fullName,
        email,
        fileType,
        moduleName,
        grade,
        semester,
        university,
        fileName: file.name,
        fileData: base64Data,
        mimeType: file.type,
        sendEmail: false,
      };
      updateProgress(i, 50, 'Uploading to server...');

      const response = await fetch(CONFIG.api.upload, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      updateProgress(i, 80, 'Processing response...');

      const result = await response.json();

      if (result.status === 'success') {
        updateProgress(i, 100, '✓ Upload successful', true);
        successCount++;
        uploadedFiles.push({
          name: result.fileName || file.name,
          url: result.fileUrl || '',
        });
      } else {
        updateProgress(i, 100, '✗ ' + result.message, false);
        failCount++;
      }
    } catch {
      updateProgress(i, 100, '✗ Upload failed', false);
      failCount++;
    }

    if (i < selectedFiles.length - 1)
      await new Promise((r) => setTimeout(r, 500));
  }

  if (successCount > 0) {
    try {
      await fetch(CONFIG.api.upload, {
        method: 'POST',
        body: JSON.stringify({
          fullName,
          email,
          fileType,
          moduleName,
          grade,
          semester,
          university,
          fileName: `${uploadedFiles.length} file(s) uploaded`,
          fileData: 'summary-email-trigger',
          mimeType: 'text/plain',
          sendEmail: true,
          uploadedFiles,
        }),
      });
    } catch {
      /* silent */
    }
  }

  isUploading = false;
  submitBtn.disabled = false;
  submitBtn.innerHTML = origText;

  if (successCount === selectedFiles.length) {
    showUploadMessage(
      `✓ All ${successCount} file(s) uploaded successfully!`,
      'success',
    );
    document.getElementById('uploadForm').reset();
    selectedFiles = [];
    renderFilesList();
    setTimeout(() => progressContainer.classList.add('hidden'), 5000);
    setTimeout(showThankYouPopup, 300);
  } else if (successCount > 0) {
    showUploadMessage(
      `⚠ ${successCount} file(s) uploaded, ${failCount} failed`,
      'error',
    );
  } else {
    showUploadMessage('✗ All uploads failed. Please try again.', 'error');
  }
}

function updateProgress(index, value, status, isSuccess = null) {
  const bar = document.getElementById(`progress-bar-${index}`);
  const statusEl = document.getElementById(`status-${index}`);
  if (bar) bar.value = value;
  if (statusEl) {
    statusEl.textContent = status;
    if (isSuccess === true)
      statusEl.className = 'text-xs mt-1 text-success font-semibold';
    else if (isSuccess === false)
      statusEl.className = 'text-xs mt-1 text-error font-semibold';
    else statusEl.className = 'text-xs mt-1 text-base-content/60';
  }
}

function showUploadMessage(text, type) {
  const el = document.getElementById('uploadResponseMessage');
  if (!el) return;
  el.textContent = text;
  el.className = `alert mt-3 ${type === 'success' ? 'alert-success' : 'alert-error'}`;
  el.classList.remove('hidden');
  if (type === 'success') setTimeout(() => el.classList.add('hidden'), 5000);
}

function showThankYouPopup() {
  closeUploadModal();
  triggerCelebration().catch(() => {});
  const existing = document.getElementById('thankYouToast');
  if (existing) existing.remove();

  const toast = document.createElement('div');
  toast.id = 'thankYouToast';
  toast.className =
    'thanks-popup fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-[99999] flex flex-col items-center gap-4 rounded-2xl px-14 py-12 text-center w-[420px] max-w-[90vw]';
  toast.innerHTML = `
    <div class="thanks-heart">
      <i class="fas fa-heart text-4xl"></i>
    </div>
    <h3 class="text-3xl font-bold">Thank You!</h3>
    <p class="text-base-content/70 max-w-sm">Your files have been uploaded successfully. We appreciate your contribution!</p>
    <button class="btn btn-gradient rounded-full mt-3" onclick="this.closest('#thankYouToast').remove()">
      <i class="fas fa-check"></i> Got it
    </button>
  `;
  document.body.appendChild(toast);
  setTimeout(() => toast.remove(), 6000);
}
