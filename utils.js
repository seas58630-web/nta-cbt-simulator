/**
 * js/utils.js
 * Shared utility helpers: HTML escaping, KaTeX rendering, time formatting,
 * ID generation, CSV/JSON helpers, toasts, modals, and lightbox.
 */
(function (global) {
  'use strict';

  const NTACBT = (global.NTACBT = global.NTACBT || {});

  const EXAM_PRESETS = {
    'JEE Main': {
      mode: 'JEE Main',
      subjects: ['Physics', 'Chemistry', 'Mathematics'],
      defaultDuration: 180,
      defaultCorrect: 4,
      defaultIncorrect: 1,
      defaultUnattempted: 0,
      defaultNumericalNegative: true,
      supportsSections: false,
      defaultSectionBLimit: 0,
      allowedTypes: ['MCQ', 'Numerical']
    },
    NEET: {
      mode: 'NEET',
      subjects: ['Physics', 'Chemistry', 'Botany', 'Zoology'],
      defaultDuration: 200,
      defaultCorrect: 4,
      defaultIncorrect: 1,
      defaultUnattempted: 0,
      defaultNumericalNegative: false,
      supportsSections: true,
      defaultSectionBLimit: 10,
      allowedTypes: ['MCQ']
    }
  };

  function uid(prefix = 'id') {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  }

  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /**
   * Formats rich question/solution text safely:
   * escapes HTML first so math symbols like $x < y$ never break DOM,
   * then preserves newlines as <br>.
   */
  function formatMathText(str) {
    if (!str) return '';
    return escapeHtml(str).replace(/\r\n|\r|\n/g, '<br>');
  }

  /**
   * Renders LaTeX equations inside a DOM element using KaTeX auto-render.
   * Supports $$...$$, $...$, \[...\], and \(...\).
   * Retries briefly if CDN script is still loading (defer).
   */
  function renderMath(el, attempt = 0) {
    if (!el) return;
    if (typeof global.renderMathInElement === 'function') {
      try {
        global.renderMathInElement(el, {
          delimiters: [
            { left: '$$', right: '$$', display: true },
            { left: '$', right: '$', display: false },
            { left: '\\[', right: '\\]', display: true },
            { left: '\\(', right: '\\)', display: false }
          ],
          throwOnError: false,
          strict: 'ignore',
          ignoredTags: ['script', 'noscript', 'style', 'textarea', 'pre', 'code']
        });
      } catch (err) {
        console.warn('KaTeX render warning:', err);
      }
    } else if (attempt < 20) {
      setTimeout(() => renderMath(el, attempt + 1), 150);
    }
  }

  function formatHMS(totalSeconds) {
    const s = Math.max(0, Math.floor(Number(totalSeconds) || 0));
    const hrs = Math.floor(s / 3600);
    const mins = Math.floor((s % 3600) / 60);
    const secs = s % 60;
    return [hrs, mins, secs].map((v) => String(v).padStart(2, '0')).join(':');
  }

  function formatMS(totalSeconds) {
    const s = Math.max(0, Math.floor(Number(totalSeconds) || 0));
    const mins = Math.floor(s / 60);
    const secs = s % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }

  function formatReadableDuration(totalSeconds) {
    const s = Math.max(0, Math.floor(Number(totalSeconds) || 0));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    const parts = [];
    if (h > 0) parts.push(`${h}h`);
    if (m > 0 || h > 0) parts.push(`${m}m`);
    parts.push(`${sec}s`);
    return parts.join(' ');
  }

  function formatDateTime(ts) {
    try {
      return new Date(ts).toLocaleString(undefined, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch {
      return '';
    }
  }

  function deepClone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function showToast(message, type = 'info', duration = 3000) {
    const root = document.getElementById('toast-root');
    if (!root) return;
    const el = document.createElement('div');
    el.className = `toast toast-${type}`;
    el.textContent = message;
    root.appendChild(el);
    requestAnimationFrame(() => el.classList.add('show'));
    setTimeout(() => {
      el.classList.remove('show');
      setTimeout(() => el.remove(), 250);
    }, duration);
  }

  function openModal({ title, bodyHtml, footerHtml = '', size = 'md', onMount, onClose, closeOnBackdrop = true }) {
    const root = document.getElementById('modal-root');
    if (!root) return;

    root.innerHTML = `
      <div class="modal-card modal-${size}">
        <div class="modal-header">
          <h3 class="modal-title">${escapeHtml(title)}</h3>
          <button type="button" class="modal-close-btn" id="modal-close-x" aria-label="Close">&times;</button>
        </div>
        <div class="modal-body" id="modal-body-content">${bodyHtml}</div>
        ${footerHtml ? `<div class="modal-footer" id="modal-footer-content">${footerHtml}</div>` : ''}
      </div>
    `;
    root.classList.remove('hidden');

    const close = () => {
      root.classList.add('hidden');
      root.innerHTML = '';
      if (typeof onClose === 'function') onClose();
    };

    const closeBtn = document.getElementById('modal-close-x');
    if (closeBtn) closeBtn.addEventListener('click', close);

    root.onclick = (e) => {
      if (closeOnBackdrop && e.target === root) close();
    };

    const bodyEl = document.getElementById('modal-body-content');
    renderMath(bodyEl);
    if (typeof onMount === 'function') onMount({ root, bodyEl, close });
    return { close };
  }

  function closeModal() {
    const root = document.getElementById('modal-root');
    if (!root) return;
    root.classList.add('hidden');
    root.innerHTML = '';
  }

  function confirmDialog({ title = 'Confirm Action', message, confirmLabel = 'Confirm', cancelLabel = 'Cancel', danger = false }) {
    return new Promise((resolve) => {
      let settled = false;
      const done = (val) => {
        if (settled) return;
        settled = true;
        closeModal();
        resolve(val);
      };
      openModal({
        title,
        size: 'sm',
        bodyHtml: `<p class="modal-confirm-text">${escapeHtml(message)}</p>`,
        footerHtml: `
          <button type="button" class="btn btn-secondary" id="confirm-cancel-btn">${escapeHtml(cancelLabel)}</button>
          <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" id="confirm-ok-btn">${escapeHtml(confirmLabel)}</button>
        `,
        onMount: () => {
          document.getElementById('confirm-cancel-btn').addEventListener('click', () => done(false));
          document.getElementById('confirm-ok-btn').addEventListener('click', () => done(true));
        },
        onClose: () => {
          if (!settled) {
            settled = true;
            resolve(false);
          }
        }
      });
    });
  }

  function openLightbox(src) {
    if (!src) return;
    const root = document.getElementById('lightbox-root');
    const img = document.getElementById('lightbox-img');
    if (!root || !img) return;
    img.src = src;
    root.classList.remove('hidden');
  }

  function closeLightbox() {
    const root = document.getElementById('lightbox-root');
    const img = document.getElementById('lightbox-img');
    if (!root) return;
    root.classList.add('hidden');
    if (img) img.src = '';
  }

  function downloadFile(filename, content, mimeType = 'application/json') {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /**
   * Robust RFC-4180 CSV parser supporting quoted commas, escaped quotes (""),
   * and embedded newlines.
   */
  function parseCSV(text) {
    const rows = [];
    let row = [];
    let field = '';
    let inQuotes = false;

    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      const next = text[i + 1];

      if (inQuotes) {
        if (ch === '"' && next === '"') {
          field += '"';
          i++;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          field += ch;
        }
      } else {
        if (ch === '"') {
          inQuotes = true;
        } else if (ch === ',') {
          row.push(field);
          field = '';
        } else if (ch === '\r' && next === '\n') {
          row.push(field);
          rows.push(row);
          row = [];
          field = '';
          i++;
        } else if (ch === '\n' || ch === '\r') {
          row.push(field);
          rows.push(row);
          row = [];
          field = '';
        } else {
          field += ch;
        }
      }
    }

    if (field.length > 0 || row.length > 0) {
      row.push(field);
      rows.push(row);
    }

    // Remove trailing completely empty rows
    return rows.filter((r) => r.some((cell) => cell.trim() !== ''));
  }

  /**
   * Normalizes an imported question object (from JSON or CSV) into our internal schema.
   */
  function normalizeQuestion(raw, defaultSubject) {
    if (!raw || typeof raw !== 'object') return null;

    const rawType = String(raw.type || raw.questionType || 'MCQ').trim().toUpperCase();
    const type = rawType.startsWith('NUM') || rawType === 'NVQ' || rawType === 'INTEGER' ? 'Numerical' : 'MCQ';

    const subject = String(raw.subject || defaultSubject || 'Physics').trim();
    const sectionRaw = String(raw.section || 'A').trim().toUpperCase();
    const section = sectionRaw === 'B' || sectionRaw === 'SECTION B' ? 'B' : 'A';

    const text = String(raw.text || raw.question || raw.prompt || '').trim();
    if (!text) return null;

    let options = ['', '', '', ''];
    if (Array.isArray(raw.options)) {
      options = [
        String(raw.options[0] ?? ''),
        String(raw.options[1] ?? ''),
        String(raw.options[2] ?? ''),
        String(raw.options[3] ?? '')
      ];
    } else if (raw.options && typeof raw.options === 'object') {
      options = [
        String(raw.options.A ?? raw.options.a ?? ''),
        String(raw.options.B ?? raw.options.b ?? ''),
        String(raw.options.C ?? raw.options.c ?? ''),
        String(raw.options.D ?? raw.options.d ?? '')
      ];
    } else {
      options = [
        String(raw.optionA ?? raw.option_a ?? raw.a ?? raw.A ?? ''),
        String(raw.optionB ?? raw.option_b ?? raw.b ?? raw.B ?? ''),
        String(raw.optionC ?? raw.option_c ?? raw.c ?? raw.C ?? ''),
        String(raw.optionD ?? raw.option_d ?? raw.d ?? raw.D ?? '')
      ];
    }

    let correctAnswer = raw.correctAnswer ?? raw.answer ?? raw.correct ?? '';
    correctAnswer = String(correctAnswer).trim();
    if (type === 'MCQ') {
      const upper = correctAnswer.toUpperCase();
      if (['A', 'B', 'C', 'D'].includes(upper)) {
        correctAnswer = upper;
      } else if (['0', '1', '2', '3'].includes(upper)) {
        correctAnswer = ['A', 'B', 'C', 'D'][Number(upper)];
      } else if (['1', '2', '3', '4'].includes(upper)) {
        correctAnswer = ['A', 'B', 'C', 'D'][Number(upper) - 1];
      } else {
        correctAnswer = 'A';
      }
    }

    const tolerance =
      raw.tolerance !== undefined && raw.tolerance !== '' && !Number.isNaN(Number(raw.tolerance))
        ? Math.abs(Number(raw.tolerance))
        : 0;

    return {
      id: raw.id ? String(raw.id) : uid('q'),
      subject,
      section,
      type,
      text,
      options: type === 'MCQ' ? options : ['', '', '', ''],
      correctAnswer,
      tolerance,
      image: raw.image ? String(raw.image).trim() : '',
      explanation: String(raw.explanation || raw.solution || '').trim()
    };
  }

  /**
   * Computes subject list for a test, preserving preset order plus any custom subjects.
   */
  function getTestSubjects(test) {
    const preset = EXAM_PRESETS[test.mode] || EXAM_PRESETS['JEE Main'];
    const base = Array.isArray(test.subjects) && test.subjects.length > 0 ? test.subjects : preset.subjects;
    const fromQuestions = (test.questions || []).map((q) => q.subject).filter(Boolean);
    const merged = [...base];
    fromQuestions.forEach((s) => {
      if (!merged.includes(s)) merged.push(s);
    });
    return merged;
  }

  /**
   * Sanitizes a filename for downloading exported JSON.
   */
  function slugify(str) {
    return (
      String(str || 'nta-test')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 50) || 'nta-test'
    );
  }

  NTACBT.EXAM_PRESETS = EXAM_PRESETS;
  NTACBT.uid = uid;
  NTACBT.escapeHtml = escapeHtml;
  NTACBT.formatMathText = formatMathText;
  NTACBT.renderMath = renderMath;
  NTACBT.formatHMS = formatHMS;
  NTACBT.formatMS = formatMS;
  NTACBT.formatReadableDuration = formatReadableDuration;
  NTACBT.formatDateTime = formatDateTime;
  NTACBT.deepClone = deepClone;
  NTACBT.showToast = showToast;
  NTACBT.openModal = openModal;
  NTACBT.closeModal = closeModal;
  NTACBT.confirmDialog = confirmDialog;
  NTACBT.openLightbox = openLightbox;
  NTACBT.closeLightbox = closeLightbox;
  NTACBT.downloadFile = downloadFile;
  NTACBT.parseCSV = parseCSV;
  NTACBT.normalizeQuestion = normalizeQuestion;
  NTACBT.getTestSubjects = getTestSubjects;
  NTACBT.slugify = slugify;
})(window);
