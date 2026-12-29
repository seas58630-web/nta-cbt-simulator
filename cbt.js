/**
 * js/cbt.js
 * Exact NTA (National Testing Agency) CBT Exam Interface Engine
 * Features:
 * - Official layout: Top Header, Subject Tabs, Main Question Panel, Right Palette
 * - Live HH:MM:SS countdown timer (turns red in last 5 mins, auto-submits at 00:00:00)
 * - Continuous localStorage persistence (zero data loss on refresh)
 * - Per-question time tracking
 * - MCQs + authentic NTA On-Screen Numeric Keypad (with physical keyboard support)
 * - Exact NTA action buttons & palette status shapes:
 *   Not Visited | Not Answered | Answered | Marked for Review | Answered & Marked for Review
 * - NEET optional Section B cap indicator
 * - View Instructions, Question Paper overview, Submit Confirmation summary modal
 * - Fullscreen toggle & responsive collapsible palette / mobile drawer
 */
(function (global) {
  'use strict';

  const NTACBT = (global.NTACBT = global.NTACBT || {});
  const {
    escapeHtml,
    formatMathText,
    renderMath,
    formatHMS,
    formatMS,
    showToast,
    openModal,
    closeModal,
    openLightbox,
    getTestSubjects,
    storage,
    scoring
  } = NTACBT;

  let activeTest = null;
  let session = null;
  let timerInterval = null;
  let isPaletteCollapsed = false;
  let isMobilePaletteOpen = false;
  let activeSectionFilter = 'ALL'; // 'ALL' | 'A' | 'B'
  let pendingAnswer = ''; // current unsaved UI selection for active question

  function getOrderedQuestions() {
    if (!activeTest) return [];
    const subjects = getTestSubjects(activeTest);
    const ordered = [];
    subjects.forEach((subj) => {
      const qs = (activeTest.questions || []).filter((q) => q.subject === subj);
      qs.forEach((q) => ordered.push(q));
    });
    return ordered;
  }

  function getSubjectQuestions(subj) {
    const all = getOrderedQuestions();
    return all.filter((q) => q.subject === subj);
  }

  function getCurrentQuestion() {
    const qs = getOrderedQuestions();
    return qs[session.currentGlobalIndex] || qs[0] || null;
  }

  function getResponse(qId) {
    if (!session.responses[qId]) {
      session.responses[qId] = {
        status: 'not_visited',
        savedAnswer: null
      };
    }
    return session.responses[qId];
  }

  function markVisited(q) {
    if (!q) return;
    const r = getResponse(q.id);
    if (r.status === 'not_visited') {
      r.status = 'not_answered';
    }
  }

  function startNewExam(test) {
    if (!test || !test.questions || test.questions.length === 0) {
      showToast('This test has no questions to start.', 'warning');
      return;
    }
    stopTimer();
    activeTest = test;
    const prefs = storage.getPrefs();
    const responses = {};
    const timeSpent = {};
    const ordered = getOrderedQuestions();

    ordered.forEach((q) => {
      responses[q.id] = { status: 'not_visited', savedAnswer: null };
      timeSpent[q.id] = 0;
    });

    session = {
      testId: test.id,
      candidateName: prefs.candidateName || 'Candidate',
      username: prefs.username || 'guest',
      rollNo: prefs.rollNo || '260310482910',
      startedAt: Date.now(),
      lastSavedAt: Date.now(),
      remainingSeconds: Math.max(60, Number(test.durationMinutes || 60) * 60),
      currentGlobalIndex: 0,
      responses,
      timeSpent
    };

    const first = ordered[0];
    if (first) {
      markVisited(first);
      pendingAnswer = '';
    }
    activeSectionFilter = 'ALL';
    isPaletteCollapsed = false;
    isMobilePaletteOpen = false;

    persistSession();
    renderCBT();
    startTimer();
  }

  function resumeExam(test, savedSession) {
    if (!test || !savedSession) return;
    stopTimer();
    activeTest = test;
    session = savedSession;

    // Deduct wall-clock elapsed seconds since last save so refreshes don't pause/reset timer
    if (session.lastSavedAt) {
      const elapsed = Math.floor((Date.now() - session.lastSavedAt) / 1000);
      if (elapsed > 1 && elapsed < 24 * 3600) {
        session.remainingSeconds = Math.max(0, session.remainingSeconds - elapsed);
      }
    }

    const ordered = getOrderedQuestions();
    if (session.currentGlobalIndex >= ordered.length || session.currentGlobalIndex < 0) {
      session.currentGlobalIndex = 0;
    }
    const q = ordered[session.currentGlobalIndex];
    if (q) {
      markVisited(q);
      pendingAnswer = getResponse(q.id).savedAnswer ?? '';
    }

    activeSectionFilter = 'ALL';
    isMobilePaletteOpen = false;

    if (session.remainingSeconds <= 0) {
      finalizeSubmission(true);
      return;
    }

    persistSession();
    renderCBT();
    startTimer();
    showToast('Resumed your active exam session.', 'info');
  }

  function persistSession() {
    if (session) storage.saveActiveSession(session);
  }

  function startTimer() {
    stopTimer();
    timerInterval = setInterval(() => {
      if (!session || !activeTest) {
        stopTimer();
        return;
      }
      session.remainingSeconds = Math.max(0, session.remainingSeconds - 1);

      const q = getCurrentQuestion();
      if (q) {
        session.timeSpent[q.id] = (session.timeSpent[q.id] || 0) + 1;
      }

      updateTimerDOM();
      persistSession();

      if (session.remainingSeconds === 300) {
        showToast('5 minutes remaining! The timer has turned red.', 'warning', 4500);
      }
      if (session.remainingSeconds <= 0) {
        stopTimer();
        showToast('Time is up! Submitting your exam automatically...', 'error', 4000);
        finalizeSubmission(true);
      }
    }, 1000);
  }

  function stopTimer() {
    if (timerInterval) {
      clearInterval(timerInterval);
      timerInterval = null;
    }
  }

  function updateTimerDOM() {
    const valEl = document.getElementById('cbt-timer-val');
    const boxEl = document.getElementById('cbt-timer-box');
    if (valEl) valEl.textContent = formatHMS(session.remainingSeconds);
    if (boxEl) boxEl.classList.toggle('timer-warning', session.remainingSeconds <= 300);

    const q = getCurrentQuestion();
    const qTimerEl = document.getElementById('cbt-q-timer');
    if (q && qTimerEl) {
      qTimerEl.textContent = formatMS(session.timeSpent[q.id] || 0);
    }
  }

  // ---- Navigation & Answer Actions ----
  function navigateToGlobalIndex(targetIdx) {
    const ordered = getOrderedQuestions();
    if (targetIdx < 0 || targetIdx >= ordered.length) return;
    session.currentGlobalIndex = targetIdx;
    const q = ordered[targetIdx];
    markVisited(q);
    pendingAnswer = getResponse(q.id).savedAnswer ?? '';
    activeSectionFilter = 'ALL';
    isMobilePaletteOpen = false;
    persistSession();
    renderCBT();
  }

  function jumpToSubject(subjectName) {
    const ordered = getOrderedQuestions();
    const idx = ordered.findIndex((q) => q.subject === subjectName);
    if (idx >= 0) navigateToGlobalIndex(idx);
  }

  function handleSaveAndNext() {
    const q = getCurrentQuestion();
    if (!q) return;
    const r = getResponse(q.id);
    const val = String(pendingAnswer ?? '').trim();

    if (val !== '') {
      r.savedAnswer = val;
      r.status = 'answered';
    } else {
      r.savedAnswer = null;
      r.status = 'not_answered';
    }

    const ordered = getOrderedQuestions();
    if (session.currentGlobalIndex < ordered.length - 1) {
      navigateToGlobalIndex(session.currentGlobalIndex + 1);
    } else {
      persistSession();
      renderCBT();
      showToast('Response saved. You are on the last question.', 'info');
    }
  }

  function handleSaveAndMarkForReview() {
    const q = getCurrentQuestion();
    if (!q) return;
    const r = getResponse(q.id);
    const val = String(pendingAnswer ?? '').trim();

    if (val !== '') {
      r.savedAnswer = val;
      r.status = 'answered_marked';
    } else {
      r.savedAnswer = null;
      r.status = 'marked';
      showToast('No answer entered — marked for review (purple).', 'info', 2600);
    }

    const ordered = getOrderedQuestions();
    if (session.currentGlobalIndex < ordered.length - 1) {
      navigateToGlobalIndex(session.currentGlobalIndex + 1);
    } else {
      persistSession();
      renderCBT();
    }
  }

  function handleMarkForReviewAndNext() {
    const q = getCurrentQuestion();
    if (!q) return;
    const r = getResponse(q.id);
    // Authentic NTA rule: "Mark for Review & Next" marks the question purple
    // without committing an un-saved answer (use "Save & Mark for Review" to evaluate it).
    r.savedAnswer = null;
    r.status = 'marked';
    pendingAnswer = '';

    const ordered = getOrderedQuestions();
    if (session.currentGlobalIndex < ordered.length - 1) {
      navigateToGlobalIndex(session.currentGlobalIndex + 1);
    } else {
      persistSession();
      renderCBT();
    }
  }

  function handleClearResponse() {
    const q = getCurrentQuestion();
    if (!q) return;
    const r = getResponse(q.id);
    r.savedAnswer = null;
    r.status = 'not_answered';
    pendingAnswer = '';
    persistSession();
    renderCBT();
  }

  function countSectionBAttempted(subject) {
    if (!activeTest.enableSectionLogic) return 0;
    const qs = getSubjectQuestions(subject).filter((q) => q.section === 'B');
    return qs.filter((q) => {
      const r = session.responses[q.id];
      return r && (r.status === 'answered' || r.status === 'answered_marked') && String(r.savedAnswer ?? '').trim() !== '';
    }).length;
  }

  function toggleFullscreen() {
    try {
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen?.();
      } else {
        document.exitFullscreen?.();
      }
    } catch {
      showToast('Fullscreen mode is blocked by your browser.', 'warning');
    }
  }

  // ---- Main Render ----
  function renderCBT() {
    const root = document.getElementById('view-cbt');
    if (!root || !activeTest || !session) return;

    const ordered = getOrderedQuestions();
    const subjects = getTestSubjects(activeTest);
    const q = getCurrentQuestion();
    if (!q) return;

    const activeSubject = q.subject;
    const subjectQs = getSubjectQuestions(activeSubject);
    const localNum = subjectQs.findIndex((item) => item.id === q.id) + 1;
    const globalNum = session.currentGlobalIndex + 1;
    const marking = scoring.getQuestionMarking(activeTest, q);
    const overallCounts = scoring.getStatusCounts(ordered, session.responses, null);
    const isWarning = session.remainingSeconds <= 300;
    const hasSectionB = subjectQs.some((item) => item.section === 'B');
    const secBAttempted = activeTest.enableSectionLogic ? countSectionBAttempted(activeSubject) : 0;
    const secBLimit = Number(activeTest.sectionBLimit || 10);

    // Keep CBT header synced with the logged-in user's live profile
    const activeUser = NTACBT.auth?.getCurrentUser?.();
    const displayCandidate = activeUser ? activeUser.fullName : session.candidateName || 'Candidate';
    const displayUsername = activeUser ? activeUser.username : session.username || 'guest';
    session.candidateName = displayCandidate;
    session.username = displayUsername;

    const initials = (displayCandidate || 'C')
      .split(/\s+/)
      .map((s) => s[0])
      .join('')
      .slice(0, 2)
      .toUpperCase();

    const filteredSubjectQs = subjectQs.filter((item) => {
      if (activeSectionFilter === 'ALL') return true;
      return (item.section || 'A') === activeSectionFilter;
    });

    root.innerHTML = `
      <!-- 1. Top Header Bar -->
      <header class="cbt-topbar">
        <div class="cbt-top-left">
          <div class="cbt-nta-mark">NTA</div>
          <div class="cbt-exam-meta">
            <div class="cbt-exam-title" title="${escapeHtml(activeTest.title)}">${escapeHtml(activeTest.title)}</div>
            <div class="cbt-exam-sub">${escapeHtml(activeTest.mode)} &bull; Computer Based Test</div>
          </div>
        </div>

        <div class="cbt-top-right">
          <div class="cbt-timer-box ${isWarning ? 'timer-warning' : ''}" id="cbt-timer-box">
            <span class="cbt-timer-label">Time Left</span>
            <span class="cbt-timer-value" id="cbt-timer-val">${formatHMS(session.remainingSeconds)}</span>
          </div>

          <button type="button" class="cbt-icon-btn" id="cbt-fs-btn" title="Toggle Fullscreen">
            ${document.fullscreenElement ? '&#10064; Exit' : '&#9974; Fullscreen'}
          </button>

          <button type="button" class="cbt-icon-btn cbt-mobile-palette-btn" id="cbt-mobile-pal-btn">
            Palette (${overallCounts.answered + overallCounts.answered_marked}/${overallCounts.total})
          </button>

          <div class="cbt-profile-pill">
            <div class="cbt-avatar">${escapeHtml(initials)}</div>
            <div class="cbt-profile-text">
              <strong>${escapeHtml(displayCandidate)}</strong>
              <span>@${escapeHtml(displayUsername)} &bull; ${escapeHtml(session.rollNo)}</span>
            </div>
          </div>
        </div>
      </header>

      <!-- 2. Main Split Workspace -->
      <div class="cbt-body ${isPaletteCollapsed ? 'palette-collapsed' : ''} ${isMobilePaletteOpen ? 'mobile-palette-open' : ''}" id="cbt-body-shell">
        <div class="cbt-drawer-backdrop" id="cbt-drawer-backdrop"></div>

        <!-- Left / Main Question Panel -->
        <section class="cbt-main">
          <!-- Subject Tabs -->
          <div class="cbt-subject-bar">
            <div class="cbt-subject-tabs">
              ${subjects
                .map((subj) => {
                  const sc = scoring.getStatusCounts(ordered, session.responses, subj);
                  const answeredCount = sc.answered + sc.answered_marked;
                  return `
                    <button type="button" class="cbt-subject-tab ${subj === activeSubject ? 'active' : ''}" data-subj-tab="${escapeHtml(subj)}">
                      ${escapeHtml(subj)}
                      <span class="cbt-tab-count">${answeredCount}/${sc.total}</span>
                    </button>
                  `;
                })
                .join('')}
            </div>

            <div class="cbt-util-links">
              <button type="button" class="cbt-link-btn" id="cbt-btn-paper">Question Paper</button>
              <button type="button" class="cbt-link-btn" id="cbt-btn-instructions">Instructions</button>
              <button type="button" class="cbt-link-btn" id="cbt-btn-pause" title="Save progress &amp; return to dashboard">Dashboard</button>
            </div>
          </div>

          ${
            hasSectionB
              ? `
            <div class="cbt-section-strip">
              <div class="cbt-section-pills">
                <button type="button" class="cbt-section-pill ${activeSectionFilter === 'ALL' ? 'active' : ''}" data-sec-filter="ALL">All Sections</button>
                <button type="button" class="cbt-section-pill ${activeSectionFilter === 'A' ? 'active' : ''}" data-sec-filter="A">Section A</button>
                <button type="button" class="cbt-section-pill ${activeSectionFilter === 'B' ? 'active' : ''}" data-sec-filter="B">Section B</button>
              </div>
              ${
                activeTest.enableSectionLogic
                  ? `<span class="${secBAttempted > secBLimit ? 'cbt-secb-over' : secBAttempted === secBLimit ? 'cbt-secb-warn' : ''}">
                       Section B Attempted: ${secBAttempted} / ${secBLimit} allowed
                       ${secBAttempted > secBLimit ? ' (Only first ' + secBLimit + ' evaluated!)' : ''}
                     </span>`
                  : `<span>Section ${escapeHtml(q.section || 'A')} &bull; ${escapeHtml(activeSubject)}</span>`
              }
            </div>
          `
              : ''
          }

          <!-- Question Number Header -->
          <div class="cbt-q-header">
            <div class="cbt-q-number">
              <span>Question No. ${globalNum}</span>
              <span style="font-weight:500; font-size:12.5px; color:#526071;">(${escapeHtml(activeSubject)} &bull; Q${localNum})</span>
              <span class="cbt-q-type-tag">${q.type === 'Numerical' ? 'Numerical Value' : 'Single Choice MCQ'}</span>
              ${hasSectionB ? `<span class="chip chip-purple">Section ${escapeHtml(q.section || 'A')}</span>` : ''}
            </div>

            <div class="cbt-q-badges">
              <span class="cbt-marks-badge">
                <span class="mark-pos">+${marking.correct}</span>
                <span class="mark-sep">|</span>
                <span class="mark-neg">${marking.incorrect === 0 ? '0' : marking.incorrect}</span>
              </span>
              <span class="cbt-q-timer" id="cbt-q-timer" title="Time spent on this question">${formatMS(session.timeSpent[q.id] || 0)}</span>
            </div>
          </div>

          <!-- Scrollable Question Body -->
          <div class="cbt-q-scroll" id="cbt-q-scroll">
            <button type="button" class="cbt-scroll-jump" id="cbt-scroll-down" title="Scroll to bottom">&darr;</button>

            <div class="cbt-q-text" id="cbt-q-text">${formatMathText(q.text)}</div>

            ${
              q.image
                ? `
              <div class="cbt-q-image-wrap">
                <img src="${escapeHtml(q.image)}" class="cbt-q-image" id="cbt-q-img" alt="Diagram for Question ${globalNum}" />
                <div class="cbt-q-image-hint">Click image to enlarge</div>
              </div>
            `
                : ''
            }

            ${q.type === 'MCQ' ? renderMcqOptions(q) : renderNumericalKeypad()}

            <div style="clear:both; margin-top:20px; text-align:right;">
              <button type="button" class="cbt-scroll-jump" id="cbt-scroll-up" title="Scroll to top" style="float:none;">&uarr;</button>
            </div>
          </div>

          <!-- Bottom Action Bar -->
          <footer class="cbt-footer">
            <div class="cbt-footer-group">
              <button type="button" class="nta-btn nta-btn-save" id="cbt-save-next">Save &amp; Next</button>
              <button type="button" class="nta-btn nta-btn-save-mark" id="cbt-save-mark">Save &amp; Mark for Review</button>
              <button type="button" class="nta-btn nta-btn-clear" id="cbt-clear-resp">Clear Response</button>
              <button type="button" class="nta-btn nta-btn-mark" id="cbt-mark-next">Mark for Review &amp; Next</button>
            </div>

            <div class="cbt-footer-group">
              <button type="button" class="nta-btn nta-btn-nav" id="cbt-prev-btn" ${session.currentGlobalIndex === 0 ? 'disabled' : ''}>&laquo; Back</button>
              <button type="button" class="nta-btn nta-btn-nav" id="cbt-next-btn" ${session.currentGlobalIndex >= ordered.length - 1 ? 'disabled' : ''}>Next &raquo;</button>
            </div>
          </footer>
        </section>

        <!-- Collapse / Expand Toggle Handle (Desktop) -->
        <button type="button" class="cbt-palette-toggle" id="cbt-palette-toggle" title="Toggle Question Palette">
          ${isPaletteCollapsed ? '&lsaquo;' : '&rsaquo;'}
        </button>

        <!-- Right Sidebar: Official NTA Question Palette -->
        <aside class="cbt-palette" aria-label="Question Palette">
          <div class="cbt-legend-box">
            <div class="cbt-legend-grid">
              <div class="cbt-legend-item">
                <span class="nta-shape nta-shape-sm st-not_visited">${overallCounts.not_visited}</span>
                <span>Not Visited</span>
              </div>
              <div class="cbt-legend-item">
                <span class="nta-shape nta-shape-sm st-not_answered">${overallCounts.not_answered}</span>
                <span>Not Answered</span>
              </div>
              <div class="cbt-legend-item">
                <span class="nta-shape nta-shape-sm st-answered">${overallCounts.answered}</span>
                <span>Answered</span>
              </div>
              <div class="cbt-legend-item">
                <span class="nta-shape nta-shape-sm st-marked">${overallCounts.marked}</span>
                <span>Marked for Review</span>
              </div>
              <div class="cbt-legend-item cbt-legend-item-full">
                <span class="nta-shape nta-shape-sm st-answered_marked">${overallCounts.answered_marked}</span>
                <span>Answered &amp; Marked for Review <em>(will be considered for evaluation)</em></span>
              </div>
            </div>
            <div class="cbt-legend-note">Live counters across all subjects (${overallCounts.total} total questions)</div>
          </div>

          <div class="cbt-palette-header">
            <span>${escapeHtml(activeSubject)}</span>
            <button type="button" class="cbt-icon-btn cbt-mobile-palette-btn" id="cbt-close-drawer" style="padding:2px 7px;">&times;</button>
          </div>
          <div class="cbt-palette-sub">Choose a Question</div>

          <div class="cbt-palette-grid-wrap">
            ${renderPaletteGrid(ordered, filteredSubjectQs, q.id)}
          </div>

          <div class="cbt-palette-footer">
            <button type="button" class="cbt-submit-btn" id="cbt-submit-btn">Submit</button>
          </div>
        </aside>
      </div>
    `;

    // Render KaTeX equations inside the question area
    renderMath(root.querySelector('#cbt-q-scroll'));
    bindCBTEvents(root, ordered);
  }

  function renderMcqOptions(q) {
    const letters = ['A', 'B', 'C', 'D'];
    return `
      <div class="cbt-options-list" role="radiogroup" aria-label="Answer Options">
        ${letters
          .map((letter, idx) => {
            const isSelected = String(pendingAnswer).toUpperCase() === letter;
            const optText = q.options?.[idx] ?? '';
            return `
              <label class="cbt-option-card ${isSelected ? 'selected' : ''}" data-opt-card="${letter}">
                <input
                  type="radio"
                  class="cbt-option-radio"
                  name="cbt-mcq-choice"
                  value="${letter}"
                  ${isSelected ? 'checked' : ''}
                />
                <span class="cbt-option-key">(${letter})</span>
                <span class="cbt-option-content">${formatMathText(optText)}</span>
              </label>
            `;
          })
          .join('')}
      </div>
    `;
  }

  function renderNumericalKeypad() {
    const keys = ['7', '8', '9', '4', '5', '6', '1', '2', '3', '-', '0', '.'];
    return `
      <div class="cbt-numeric-panel">
        <label class="cbt-numeric-label" for="cbt-numeric-input">Enter Your Numerical Value:</label>
        <input
          type="text"
          id="cbt-numeric-input"
          class="cbt-numeric-input"
          value="${escapeHtml(pendingAnswer)}"
          placeholder="0"
          inputmode="decimal"
          autocomplete="off"
        />
        <div class="cbt-keypad" aria-label="On-screen numeric keypad">
          ${keys.map((k) => `<button type="button" class="cbt-key-btn" data-key="${k}">${k}</button>`).join('')}
          <button type="button" class="cbt-key-btn cbt-key-action" data-key="BACKSPACE" style="grid-column: span 2;">&#9003; Backspace</button>
          <button type="button" class="cbt-key-btn cbt-key-action" data-key="TOGGLE_SIGN">&plusmn;</button>
          <button type="button" class="cbt-key-btn cbt-key-clear" data-key="CLEAR">Clear All</button>
        </div>
        <div class="cbt-numeric-note">Use the on-screen keypad or type directly with your keyboard.</div>
      </div>
    `;
  }

  function renderPaletteGrid(ordered, subjectQs, activeQId) {
    const hasB = subjectQs.some((item) => item.section === 'B');
    const renderBtn = (item) => {
      const globalIdx = ordered.findIndex((o) => o.id === item.id);
      const r = getResponse(item.id);
      const isAct = item.id === activeQId;
      return `
        <button
          type="button"
          class="cbt-palette-btn ${isAct ? 'active' : ''}"
          data-pal-idx="${globalIdx}"
          title="Question ${globalIdx + 1} (${r.status.replace(/_/g, ' ')})"
        >
          <span class="nta-shape nta-shape-lg st-${escapeHtml(r.status)}">${globalIdx + 1}</span>
        </button>
      `;
    };

    if (hasB && activeSectionFilter === 'ALL') {
      const secA = subjectQs.filter((q) => (q.section || 'A') !== 'B');
      const secB = subjectQs.filter((q) => q.section === 'B');
      return `
        ${secA.length > 0 ? `<div class="cbt-palette-sec-title">Section A (${secA.length})</div><div class="cbt-palette-grid">${secA.map(renderBtn).join('')}</div>` : ''}
        ${secB.length > 0 ? `<div class="cbt-palette-sec-title">Section B (${secB.length})</div><div class="cbt-palette-grid">${secB.map(renderBtn).join('')}</div>` : ''}
      `;
    }

    return `<div class="cbt-palette-grid">${subjectQs.map(renderBtn).join('')}</div>`;
  }

  function bindCBTEvents(root, ordered) {
    // Fullscreen toggle
    root.querySelector('#cbt-fs-btn').addEventListener('click', toggleFullscreen);

    // Subject tabs
    root.querySelectorAll('[data-subj-tab]').forEach((btn) => {
      btn.addEventListener('click', () => jumpToSubject(btn.dataset.subjTab));
    });

    // Section filter pills
    root.querySelectorAll('[data-sec-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeSectionFilter = btn.dataset.secFilter;
        renderCBT();
      });
    });

    // Utility modals
    root.querySelector('#cbt-btn-instructions').addEventListener('click', showInstructionsModal);
    root.querySelector('#cbt-btn-paper').addEventListener('click', showQuestionPaperModal);
    root.querySelector('#cbt-btn-pause').addEventListener('click', () => {
      stopTimer();
      persistSession();
      NTACBT.app.showDashboard();
    });

    // Image lightbox
    const qImg = root.querySelector('#cbt-q-img');
    if (qImg) qImg.addEventListener('click', () => openLightbox(qImg.src));

    // Scroll jump buttons
    const qScroll = root.querySelector('#cbt-q-scroll');
    root.querySelector('#cbt-scroll-down')?.addEventListener('click', () => {
      qScroll.scrollTo({ top: qScroll.scrollHeight, behavior: 'smooth' });
    });
    root.querySelector('#cbt-scroll-up')?.addEventListener('click', () => {
      qScroll.scrollTo({ top: 0, behavior: 'smooth' });
    });

    // MCQ selection
    root.querySelectorAll('input[name="cbt-mcq-choice"]').forEach((rad) => {
      rad.addEventListener('change', () => {
        if (!rad.checked) return;
        pendingAnswer = rad.value;
        root.querySelectorAll('.cbt-option-card').forEach((card) => {
          card.classList.toggle('selected', card.dataset.optCard === pendingAnswer);
        });
      });
    });

    // Numerical input & keypad
    const numInput = root.querySelector('#cbt-numeric-input');
    if (numInput) {
      numInput.addEventListener('input', () => {
        // Keep valid numeric characters only
        let clean = numInput.value.replace(/[^0-9.\-]/g, '');
        // Allow leading minus only
        clean = clean.replace(/(?!^)-/g, '');
        // Allow single decimal point only
        const parts = clean.split('.');
        if (parts.length > 2) clean = `${parts[0]}.${parts.slice(1).join('')}`;
        numInput.value = clean;
        pendingAnswer = clean;
      });

      root.querySelectorAll('.cbt-key-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const key = btn.dataset.key;
          if (key === 'CLEAR') {
            pendingAnswer = '';
          } else if (key === 'BACKSPACE') {
            pendingAnswer = String(pendingAnswer).slice(0, -1);
          } else if (key === 'TOGGLE_SIGN') {
            if (String(pendingAnswer).startsWith('-')) {
              pendingAnswer = String(pendingAnswer).slice(1);
            } else {
              pendingAnswer = '-' + String(pendingAnswer);
            }
          } else if (key === '.') {
            if (!String(pendingAnswer).includes('.')) {
              pendingAnswer = (pendingAnswer || '0') + '.';
            }
          } else if (key === '-') {
            if (!pendingAnswer) pendingAnswer = '-';
            else if (pendingAnswer.startsWith('-')) pendingAnswer = pendingAnswer.slice(1);
            else pendingAnswer = '-' + pendingAnswer;
          } else {
            if (String(pendingAnswer).length < 14) {
              pendingAnswer = String(pendingAnswer) + key;
            }
          }
          numInput.value = pendingAnswer;
          numInput.focus();
        });
      });
    }

    // Bottom action bar
    root.querySelector('#cbt-save-next').addEventListener('click', handleSaveAndNext);
    root.querySelector('#cbt-save-mark').addEventListener('click', handleSaveAndMarkForReview);
    root.querySelector('#cbt-clear-resp').addEventListener('click', handleClearResponse);
    root.querySelector('#cbt-mark-next').addEventListener('click', handleMarkForReviewAndNext);
    root.querySelector('#cbt-prev-btn').addEventListener('click', () => {
      navigateToGlobalIndex(session.currentGlobalIndex - 1);
    });
    root.querySelector('#cbt-next-btn').addEventListener('click', () => {
      navigateToGlobalIndex(session.currentGlobalIndex + 1);
    });

    // Palette collapse / mobile drawer
    root.querySelector('#cbt-palette-toggle').addEventListener('click', () => {
      isPaletteCollapsed = !isPaletteCollapsed;
      renderCBT();
    });
    root.querySelector('#cbt-mobile-pal-btn')?.addEventListener('click', () => {
      isMobilePaletteOpen = !isMobilePaletteOpen;
      renderCBT();
    });
    root.querySelector('#cbt-close-drawer')?.addEventListener('click', () => {
      isMobilePaletteOpen = false;
      renderCBT();
    });
    root.querySelector('#cbt-drawer-backdrop')?.addEventListener('click', () => {
      isMobilePaletteOpen = false;
      renderCBT();
    });

    // Palette buttons
    root.querySelectorAll('[data-pal-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        navigateToGlobalIndex(Number(btn.dataset.palIdx));
      });
    });

    // Submit button
    root.querySelector('#cbt-submit-btn').addEventListener('click', openSubmitConfirmation);
  }

  function showInstructionsModal() {
    openModal({
      title: 'Exam Instructions & Legend',
      size: 'md',
      bodyHtml: `
        <p style="margin-top:0;"><strong>Test:</strong> ${escapeHtml(activeTest.title)} (${escapeHtml(activeTest.mode)})</p>
        <p><strong>Duration:</strong> ${activeTest.durationMinutes} minutes &bull; <strong>Marking Scheme:</strong> +${activeTest.marking?.correct ?? 4} for correct, -${Math.abs(activeTest.marking?.incorrect ?? 1)} for incorrect, ${activeTest.marking?.unattempted ?? 0} for unattempted.
          ${activeTest.mode !== 'NEET' ? `Numerical negative marking: <strong>${activeTest.numericalNegative ? 'Enabled' : 'Disabled'}</strong>.` : ''}
        </p>
        <h4 style="margin:14px 0 8px;">Question Palette Symbols:</h4>
        <div style="display:flex; flex-direction:column; gap:9px;">
          <div style="display:flex; align-items:center; gap:10px;"><span class="nta-shape nta-shape-sm st-not_visited">1</span> You have not visited the question yet.</div>
          <div style="display:flex; align-items:center; gap:10px;"><span class="nta-shape nta-shape-sm st-not_answered">2</span> You have not answered the question.</div>
          <div style="display:flex; align-items:center; gap:10px;"><span class="nta-shape nta-shape-sm st-answered">3</span> You have answered the question (will be evaluated).</div>
          <div style="display:flex; align-items:center; gap:10px;"><span class="nta-shape nta-shape-sm st-marked">4</span> You have marked the question for review <strong>without saving</strong> (NOT evaluated).</div>
          <div style="display:flex; align-items:center; gap:10px;"><span class="nta-shape nta-shape-sm st-answered_marked">5</span> You have answered and marked for review (<strong>WILL be evaluated</strong>).</div>
        </div>
        ${
          activeTest.enableSectionLogic
            ? `<p style="margin-top:14px; padding:10px; background:#fef3dc; border-radius:4px; font-size:13px;"><strong>Section B Rule:</strong> Only the first <strong>${activeTest.sectionBLimit}</strong> attempted questions per subject in Section B will be evaluated.</p>`
            : ''
        }
      `,
      footerHtml: `<button type="button" class="btn btn-primary" id="inst-close">Close</button>`,
      onMount: ({ close }) => {
        document.getElementById('inst-close').addEventListener('click', close);
      }
    });
  }

  function showQuestionPaperModal() {
    const ordered = getOrderedQuestions();
    const html = ordered
      .map((item, idx) => {
        const r = getResponse(item.id);
        return `
          <div class="qp-item">
            <div class="qp-item-head">
              <span>Q${idx + 1} &bull; ${escapeHtml(item.subject)} (Sec ${escapeHtml(item.section || 'A')}) &bull; ${escapeHtml(item.type)}</span>
              <span>${escapeHtml(r.status.replace(/_/g, ' ').toUpperCase())}</span>
            </div>
            <div>${formatMathText(item.text)}</div>
          </div>
        `;
      })
      .join('');

    openModal({
      title: 'Question Paper Overview',
      size: 'lg',
      bodyHtml: html,
      footerHtml: `<button type="button" class="btn btn-primary" id="qp-close">Back to Test</button>`,
      onMount: ({ close }) => {
        document.getElementById('qp-close').addEventListener('click', close);
      }
    });
  }

  function openSubmitConfirmation() {
    const ordered = getOrderedQuestions();
    const subjects = getTestSubjects(activeTest);

    const rows = subjects
      .map((subj) => {
        const c = scoring.getStatusCounts(ordered, session.responses, subj);
        return `
          <tr>
            <td><strong>${escapeHtml(subj)}</strong></td>
            <td>${c.total}</td>
            <td style="color:var(--nta-green); font-weight:700;">${c.answered}</td>
            <td style="color:var(--nta-red); font-weight:700;">${c.not_answered}</td>
            <td style="color:var(--nta-purple); font-weight:700;">${c.marked}</td>
            <td style="color:var(--nta-purple-dark); font-weight:700;">${c.answered_marked}</td>
            <td>${c.not_visited}</td>
          </tr>
        `;
      })
      .join('');

    const tot = scoring.getStatusCounts(ordered, session.responses, null);

    openModal({
      title: 'Exam Summary — Confirm Submission',
      size: 'lg',
      bodyHtml: `
        <p style="margin-top:0;">Are you sure you want to submit your test? Once submitted, you will not be able to modify your responses.</p>
        <div class="table-scroll">
          <table class="data-table modal-summary-table">
            <thead>
              <tr>
                <th>Subject</th>
                <th>Total Qs</th>
                <th>Answered</th>
                <th>Not Answered</th>
                <th>Marked for Review</th>
                <th>Answered &amp; Marked*</th>
                <th>Not Visited</th>
              </tr>
            </thead>
            <tbody>
              ${rows}
              <tr style="background:#f1f5f9; font-weight:700;">
                <td>TOTAL</td>
                <td>${tot.total}</td>
                <td style="color:var(--nta-green);">${tot.answered}</td>
                <td style="color:var(--nta-red);">${tot.not_answered}</td>
                <td style="color:var(--nta-purple);">${tot.marked}</td>
                <td style="color:var(--nta-purple-dark);">${tot.answered_marked}</td>
                <td>${tot.not_visited}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="form-hint" style="margin-top:10px;">
          * Questions marked as <strong>Answered &amp; Marked for Review</strong> (${tot.answered_marked}) <strong>WILL</strong> be considered for evaluation.
          Total evaluatable attempts: <strong>${tot.answered + tot.answered_marked} / ${tot.total}</strong>.
        </p>
      `,
      footerHtml: `
        <button type="button" class="btn btn-secondary" id="sub-cancel">No, Return to Test</button>
        <button type="button" class="btn btn-success" id="sub-confirm">Yes, Submit Test</button>
      `,
      onMount: ({ close }) => {
        document.getElementById('sub-cancel').addEventListener('click', close);
        document.getElementById('sub-confirm').addEventListener('click', () => {
          close();
          finalizeSubmission(false);
        });
      }
    });
  }

  function finalizeSubmission(autoSubmitted = false) {
    stopTimer();
    if (!activeTest || !session) return;

    const result = scoring.evaluateSession(activeTest, session, { autoSubmitted });
    storage.saveResult(result);
    storage.clearActiveSession();

    if (document.fullscreenElement) {
      document.exitFullscreen?.().catch(() => {});
    }

    activeTest = null;
    session = null;
    NTACBT.app.showResults(result);
  }

  function isExamActive() {
    return Boolean(activeTest && session && timerInterval);
  }

  function detachTimerForNavigation() {
    stopTimer();
    persistSession();
  }

  // Keep fullscreen button label synced when user exits fullscreen via Esc
  document.addEventListener('fullscreenchange', () => {
    const fsBtn = document.getElementById('cbt-fs-btn');
    if (fsBtn) {
      fsBtn.innerHTML = document.fullscreenElement ? '&#10064; Exit' : '&#9974; Fullscreen';
    }
  });

  NTACBT.cbt = {
    startNewExam,
    resumeExam,
    renderCBT,
    isExamActive,
    detachTimerForNavigation
  };
})(window);
