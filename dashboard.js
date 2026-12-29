/**
 * js/dashboard.js
 * Dashboard (Saved Tests Library, Active Session Resume, Past Attempts)
 * + Full Test Creator / Editor with:
 *   - JEE Main & NEET Mode Presets & Parameter Configuration
 *   - Manual Question Builder with Live KaTeX Preview & Base64 Image Upload
 *   - Bulk JSON / CSV Import (Paste or File Upload) & Export Test JSON
 */
(function (global) {
  'use strict';

  const NTACBT = (global.NTACBT = global.NTACBT || {});
  const {
    EXAM_PRESETS,
    uid,
    escapeHtml,
    formatMathText,
    renderMath,
    formatHMS,
    formatReadableDuration,
    formatDateTime,
    deepClone,
    showToast,
    openModal,
    closeModal,
    confirmDialog,
    openLightbox,
    downloadFile,
    parseCSV,
    normalizeQuestion,
    getTestSubjects,
    slugify,
    storage,
    scoring
  } = NTACBT;

  let activeDashTab = 'tests'; // 'tests' | 'history'
  let searchQuery = '';
  let modeFilter = 'ALL';

  // Editor working state
  let editingTest = null;
  let editingQuestionId = null;
  let qDraft = null;

  function createEmptyQuestion(test) {
    const subjects = getTestSubjects(test);
    return {
      id: uid('q'),
      subject: subjects[0] || 'Physics',
      section: 'A',
      type: 'MCQ',
      text: '',
      options: ['', '', '', ''],
      correctAnswer: 'A',
      tolerance: 0,
      image: '',
      explanation: ''
    };
  }

  function createEmptyTest(mode = 'JEE Main') {
    const preset = EXAM_PRESETS[mode] || EXAM_PRESETS['JEE Main'];
    return {
      id: uid('test'),
      title: mode === 'NEET' ? 'New NEET Mock Test' : 'New JEE Main Mock Test',
      mode: preset.mode,
      subjects: [...preset.subjects],
      durationMinutes: preset.defaultDuration,
      marking: {
        correct: preset.defaultCorrect,
        incorrect: preset.defaultIncorrect,
        unattempted: preset.defaultUnattempted
      },
      numericalNegative: preset.defaultNumericalNegative,
      enableSectionLogic: preset.supportsSections,
      sectionBLimit: preset.defaultSectionBLimit,
      questions: []
    };
  }

  // =========================================================================
  // DASHBOARD VIEW
  // =========================================================================
  function renderDashboard() {
    const root = document.getElementById('view-dashboard');
    if (!root) return;

    const tests = storage.getTests();
    const results = storage.getResults();
    const prefs = storage.getPrefs();
    const currentUser = NTACBT.auth.getCurrentUser();
    const displayName = currentUser ? currentUser.fullName : prefs.candidateName;
    const usernameLabel = currentUser
      ? currentUser.isGuest
        ? 'Guest'
        : `@${currentUser.username}`
      : '';
    const activeSession = storage.getActiveSession();
    const activeTest = activeSession ? storage.getTestById(activeSession.testId) : null;

    const totalQuestions = tests.reduce((acc, t) => acc + (t.questions?.length || 0), 0);
    const avgScorePct =
      results.length > 0
        ? (results.reduce((acc, r) => acc + (r.summary?.scorePercent || 0), 0) / results.length).toFixed(1)
        : '—';

    const filteredTests = tests.filter((t) => {
      if (modeFilter !== 'ALL' && t.mode !== modeFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const hay = `${t.title} ${t.mode} ${(t.subjects || []).join(' ')}`.toLowerCase();
        return hay.includes(q);
      }
      return true;
    });

    const initials = (displayName || 'C')
      .split(/\s+/)
      .map((s) => s[0])
      .join('')
      .slice(0, 2)
      .toUpperCase();

    root.innerHTML = `
      <header class="dash-header">
        <div class="dash-header-inner">
          <div class="brand-group">
            <div class="brand-emblem">NTA</div>
            <div>
              <h1 class="brand-title">NTA CBT Exam Simulator</h1>
              <p class="brand-subtitle">JEE Main &amp; NEET Computer-Based Test &bull; Private Workspace for ${escapeHtml(displayName)}</p>
            </div>
          </div>
          <div class="dash-header-actions">
            <button type="button" class="candidate-chip" id="btn-edit-profile" title="Profile, password & backup settings">
              <span class="candidate-avatar-sm">${escapeHtml(initials)}</span>
              <span>${escapeHtml(displayName)} <span style="opacity:0.8; font-size:11.5px;">(${escapeHtml(usernameLabel)})</span></span>
            </button>
            <button type="button" class="btn btn-secondary btn-sm" id="btn-import-test-json">Import Test JSON</button>
            <button type="button" class="btn btn-warning btn-sm" id="btn-new-test">+ Create New Test</button>
            <button type="button" class="btn btn-logout btn-sm" id="btn-logout" title="Sign out">Logout</button>
          </div>
        </div>
      </header>

      <main class="dash-container">
        ${
          activeSession && activeTest
            ? `
          <div class="resume-banner">
            <div class="resume-info">
              <h3>In-Progress Test Saved: ${escapeHtml(activeTest.title)}</h3>
              <p>
                Mode: <strong>${escapeHtml(activeTest.mode)}</strong> &bull;
                Time Remaining: <strong>${formatHMS(activeSession.remainingSeconds)}</strong> &bull;
                Last Saved: ${escapeHtml(formatDateTime(activeSession.lastSavedAt || Date.now()))}
              </p>
            </div>
            <div class="resume-actions">
              <button type="button" class="btn btn-success" id="btn-resume-active">Resume Test</button>
              <button type="button" class="btn btn-outline-danger" id="btn-discard-active">Discard</button>
            </div>
          </div>
        `
            : ''
        }

        <section class="stats-strip">
          <div class="stat-card">
            <div class="stat-label">Saved Tests</div>
            <div class="stat-value">${tests.length}</div>
            <div class="stat-sub">Stored locally in browser</div>
          </div>
          <div class="stat-card">
            <div class="stat-label">Total Questions</div>
            <div class="stat-value">${totalQuestions}</div>
            <div class="stat-sub">MCQ &amp; Numerical combined</div>
          </div>
          <div class="stat-card">
            <div class="stat-label">Attempts Completed</div>
            <div class="stat-value">${results.length}</div>
            <div class="stat-sub">Detailed reports saved</div>
          </div>
          <div class="stat-card">
            <div class="stat-label">Average Score</div>
            <div class="stat-value">${avgScorePct === '—' ? '—' : `${avgScorePct}%`}</div>
            <div class="stat-sub">Across all completed tests</div>
          </div>
        </section>

        <div class="section-bar">
          <div class="tab-strip">
            <button type="button" class="tab-btn ${activeDashTab === 'tests' ? 'active' : ''}" data-dash-tab="tests">
              Saved Tests (${tests.length})
            </button>
            <button type="button" class="tab-btn ${activeDashTab === 'history' ? 'active' : ''}" data-dash-tab="history">
              Past Attempts (${results.length})
            </button>
          </div>

          ${
            activeDashTab === 'tests'
              ? `
            <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
              <select class="form-control" id="dash-mode-filter" style="width:auto; padding:6px 10px; font-size:13px;">
                <option value="ALL" ${modeFilter === 'ALL' ? 'selected' : ''}>All Modes</option>
                <option value="JEE Main" ${modeFilter === 'JEE Main' ? 'selected' : ''}>JEE Main</option>
                <option value="NEET" ${modeFilter === 'NEET' ? 'selected' : ''}>NEET</option>
              </select>
              <input type="search" class="filter-input" id="dash-search-input" placeholder="Search tests..." value="${escapeHtml(searchQuery)}" />
              <button type="button" class="btn btn-ghost btn-sm" id="btn-restore-demos" title="Restore sample JEE/NEET demo tests">Restore Demos</button>
            </div>
          `
              : results.length > 0
                ? `<button type="button" class="btn btn-outline-danger btn-sm" id="btn-clear-history">Clear History</button>`
                : ''
          }
        </div>

        ${
          activeDashTab === 'tests'
            ? renderTestsGrid(filteredTests, tests.length)
            : renderHistoryPanel(results)
        }
      </main>
      <input type="file" id="hidden-test-json-file" accept=".json,application/json" class="hidden" />
    `;

    bindDashboardEvents(root);
  }

  function renderTestsGrid(filteredTests, totalCount) {
    if (totalCount === 0) {
      return `
        <div class="empty-state">
          <h3>No tests in your library yet</h3>
          <p>Create a custom JEE Main or NEET mock test, import a JSON/CSV question bank, or restore the built-in demos.</p>
          <div style="display:flex; gap:10px; justify-content:center; flex-wrap:wrap;">
            <button type="button" class="btn btn-primary" id="btn-empty-create">+ Create New Test</button>
            <button type="button" class="btn btn-secondary" id="btn-empty-demos">Load Demo Tests</button>
          </div>
        </div>
      `;
    }

    if (filteredTests.length === 0) {
      return `
        <div class="empty-state">
          <h3>No matching tests found</h3>
          <p>Try adjusting your search query or mode filter.</p>
        </div>
      `;
    }

    const cards = filteredTests
      .map((t) => {
        const qCount = t.questions?.length || 0;
        const maxMarks = scoring.computeTestMaxMarks(t);
        const subjects = getTestSubjects(t);
        const isNeet = t.mode === 'NEET';
        const negText = t.numericalNegative ? `-${Math.abs(t.marking?.incorrect ?? 1)}` : '0';

        const subjectChips = subjects
          .map((s) => {
            const cnt = (t.questions || []).filter((q) => q.subject === s).length;
            return `<span class="subject-pill">${escapeHtml(s)} (${cnt})</span>`;
          })
          .join('');

        return `
          <article class="test-card" data-test-id="${escapeHtml(t.id)}">
            <div class="test-card-top">
              <div>
                <span class="mode-badge ${isNeet ? 'mode-neet' : 'mode-jee'}">${escapeHtml(t.mode)}</span>
                ${t.enableSectionLogic ? `<span class="chip chip-purple" style="margin-left:5px;">Sec B Cap: ${t.sectionBLimit || 10}</span>` : ''}
                <h3 class="test-card-title">${escapeHtml(t.title)}</h3>
              </div>
            </div>

            <div class="test-meta-grid">
              <div class="meta-item">Questions<strong>${qCount}</strong></div>
              <div class="meta-item">Duration<strong>${t.durationMinutes} min</strong></div>
              <div class="meta-item">Max Marks<strong>${maxMarks}</strong></div>
            </div>

            <div class="subject-pills">${subjectChips}</div>

            <div style="font-size:12px; color:var(--text-muted);">
              Marking: <strong style="color:var(--nta-green);">+${t.marking?.correct ?? 4}</strong> /
              <strong style="color:var(--nta-red);">-${Math.abs(t.marking?.incorrect ?? 1)}</strong> /
              <span>${t.marking?.unattempted ?? 0}</span>
              ${!isNeet ? `&bull; Numerical Neg: <strong>${t.numericalNegative ? `On (${negText})` : 'Off (0)'}</strong>` : ''}
            </div>

            <div class="test-card-footer">
              <button type="button" class="btn btn-success btn-sm" data-action="start" data-id="${escapeHtml(t.id)}" ${qCount === 0 ? 'disabled title="Add at least 1 question first"' : ''}>
                &#9654; Start Test
              </button>
              <div class="test-card-secondary-actions">
                <button type="button" class="btn btn-secondary btn-sm" data-action="edit" data-id="${escapeHtml(t.id)}">Edit</button>
                <button type="button" class="btn btn-secondary btn-sm" data-action="duplicate" data-id="${escapeHtml(t.id)}">Duplicate</button>
                <button type="button" class="btn btn-outline-primary btn-sm" data-action="export" data-id="${escapeHtml(t.id)}" title="Export Test JSON">Export</button>
                <button type="button" class="btn btn-outline-danger btn-sm" data-action="delete" data-id="${escapeHtml(t.id)}">Delete</button>
              </div>
            </div>
          </article>
        `;
      })
      .join('');

    return `<section class="tests-grid">${cards}</section>`;
  }

  function renderHistoryPanel(results) {
    if (results.length === 0) {
      return `
        <div class="empty-state">
          <h3>No completed attempts yet</h3>
          <p>Start any test from the Saved Tests tab to generate your detailed NTA scorecard and question-by-question review.</p>
        </div>
      `;
    }

    const rows = results
      .map((r) => {
        const s = r.summary || {};
        return `
          <tr>
            <td>
              <strong>${escapeHtml(r.testTitle)}</strong><br/>
              <span class="chip ${r.mode === 'NEET' ? 'chip-green' : 'chip-blue'}">${escapeHtml(r.mode)}</span>
              ${r.autoSubmitted ? '<span class="chip chip-amber">Auto-submitted</span>' : ''}
            </td>
            <td>${escapeHtml(formatDateTime(r.submittedAt))}</td>
            <td><strong>${s.totalScore} / ${s.maxMarks}</strong> <span style="color:var(--text-muted);">(${s.scorePercent}%)</span></td>
            <td>${s.accuracy}%</td>
            <td>
              <span style="color:var(--nta-green); font-weight:600;">${s.correct}C</span> /
              <span style="color:var(--nta-red); font-weight:600;">${s.incorrect}I</span> /
              <span style="color:var(--text-muted);">${s.unattempted}U</span>
            </td>
            <td>${escapeHtml(formatReadableDuration(s.totalTimeTaken))}</td>
            <td style="white-space:nowrap;">
              <button type="button" class="btn btn-outline-primary btn-sm" data-hist-view="${escapeHtml(r.id)}">View Report</button>
              <button type="button" class="btn btn-outline-danger btn-sm" data-hist-del="${escapeHtml(r.id)}">Delete</button>
            </td>
          </tr>
        `;
      })
      .join('');

    return `
      <div class="card-panel">
        <div class="table-scroll">
          <table class="data-table">
            <thead>
              <tr>
                <th>Test</th>
                <th>Submitted</th>
                <th>Score</th>
                <th>Accuracy</th>
                <th>C / I / U</th>
                <th>Time Taken</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
      </div>
    `;
  }

  function bindDashboardEvents(root) {
    const newBtn = root.querySelector('#btn-new-test');
    if (newBtn) newBtn.addEventListener('click', () => openTestEditor(null));

    const emptyCreate = root.querySelector('#btn-empty-create');
    if (emptyCreate) emptyCreate.addEventListener('click', () => openTestEditor(null));

    const emptyDemos = root.querySelector('#btn-empty-demos');
    if (emptyDemos) {
      emptyDemos.addEventListener('click', () => {
        storage.resetDemoTests();
        showToast('Demo tests restored!', 'success');
        renderDashboard();
      });
    }

    const restoreBtn = root.querySelector('#btn-restore-demos');
    if (restoreBtn) {
      restoreBtn.addEventListener('click', () => {
        storage.resetDemoTests();
        showToast('Sample JEE Main & NEET demo tests restored.', 'success');
        renderDashboard();
      });
    }

    const profileBtn = root.querySelector('#btn-edit-profile');
    if (profileBtn) {
      profileBtn.addEventListener('click', () => NTACBT.auth.openProfileModal(renderDashboard));
    }

    const logoutBtn = root.querySelector('#btn-logout');
    if (logoutBtn) {
      logoutBtn.addEventListener('click', () => NTACBT.auth.logout());
    }

    // Import full Test JSON
    const importBtn = root.querySelector('#btn-import-test-json');
    const fileInput = root.querySelector('#hidden-test-json-file');
    if (importBtn && fileInput) {
      importBtn.addEventListener('click', () => fileInput.click());
      fileInput.addEventListener('change', (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
          try {
            const parsed = JSON.parse(String(reader.result));
            handleImportedTestPayload(parsed);
          } catch (err) {
            showToast(`Invalid JSON file: ${err.message}`, 'error', 4000);
          }
          fileInput.value = '';
        };
        reader.readAsText(file);
      });
    }

    // Resume / discard active session
    const resumeBtn = root.querySelector('#btn-resume-active');
    if (resumeBtn) {
      resumeBtn.addEventListener('click', () => NTACBT.app.resumeActiveExam());
    }
    const discardBtn = root.querySelector('#btn-discard-active');
    if (discardBtn) {
      discardBtn.addEventListener('click', async () => {
        const ok = await confirmDialog({
          title: 'Discard Active Test?',
          message: 'All saved progress and timer state for the ongoing test will be cleared permanently.',
          confirmLabel: 'Discard Session',
          danger: true
        });
        if (ok) {
          storage.clearActiveSession();
          showToast('Active session cleared.', 'info');
          renderDashboard();
        }
      });
    }

    // Tabs
    root.querySelectorAll('[data-dash-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeDashTab = btn.dataset.dashTab;
        renderDashboard();
      });
    });

    // Search & filter
    const modeSel = root.querySelector('#dash-mode-filter');
    if (modeSel) {
      modeSel.addEventListener('change', () => {
        modeFilter = modeSel.value;
        renderDashboard();
      });
    }

    const searchInput = root.querySelector('#dash-search-input');
    if (searchInput) {
      searchInput.addEventListener('input', () => {
        searchQuery = searchInput.value;
        const pos = searchInput.selectionStart;
        renderDashboard();
        const fresh = root.querySelector('#dash-search-input');
        if (fresh) {
          fresh.focus();
          fresh.setSelectionRange(pos, pos);
        }
      });
    }

    // Card actions
    root.querySelectorAll('[data-action]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const action = btn.dataset.action;
        const id = btn.dataset.id;
        const test = storage.getTestById(id);
        if (!test) return;

        if (action === 'start') {
          const active = storage.getActiveSession();
          if (active && active.testId === id) {
            NTACBT.app.resumeActiveExam();
            return;
          }
          if (active) {
            const ok = await confirmDialog({
              title: 'Replace Active Session?',
              message: 'Another test is currently in progress. Starting this test will discard the saved progress of the previous test.',
              confirmLabel: 'Start New Test',
              danger: true
            });
            if (!ok) return;
          }
          NTACBT.app.startExam(id);
        } else if (action === 'edit') {
          openTestEditor(test);
        } else if (action === 'duplicate') {
          const copy = storage.duplicateTest(id);
          if (copy) {
            showToast(`Duplicated "${test.title}".`, 'success');
            renderDashboard();
          }
        } else if (action === 'export') {
          downloadFile(`${slugify(test.title)}.json`, JSON.stringify(test, null, 2));
          showToast('Test JSON exported!', 'success');
        } else if (action === 'delete') {
          const ok = await confirmDialog({
            title: 'Delete Test?',
            message: `Are you sure you want to delete "${test.title}"? This cannot be undone.`,
            confirmLabel: 'Delete',
            danger: true
          });
          if (ok) {
            const active = storage.getActiveSession();
            if (active && active.testId === id) storage.clearActiveSession();
            storage.deleteTest(id);
            showToast('Test deleted.', 'info');
            renderDashboard();
          }
        }
      });
    });

    // History actions
    root.querySelectorAll('[data-hist-view]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const res = storage.getResults().find((r) => r.id === btn.dataset.histView);
        if (res) NTACBT.app.showResults(res);
      });
    });

    root.querySelectorAll('[data-hist-del]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const ok = await confirmDialog({
          title: 'Delete Attempt Report?',
          message: 'Remove this saved result from your history?',
          confirmLabel: 'Delete',
          danger: true
        });
        if (ok) {
          storage.deleteResult(btn.dataset.histDel);
          renderDashboard();
        }
      });
    });

    const clearHist = root.querySelector('#btn-clear-history');
    if (clearHist) {
      clearHist.addEventListener('click', async () => {
        const ok = await confirmDialog({
          title: 'Clear All Attempt History?',
          message: 'All saved result reports will be deleted.',
          confirmLabel: 'Clear All',
          danger: true
        });
        if (ok) {
          storage.clearResults();
          renderDashboard();
        }
      });
    }
  }

  function handleImportedTestPayload(parsed) {
    if (Array.isArray(parsed)) {
      // Array of questions -> create a new test wrapping them
      const t = createEmptyTest('JEE Main');
      t.title = 'Imported Question Bank Test';
      t.questions = parsed.map((q) => normalizeQuestion(q, 'Physics')).filter(Boolean);
      const uniqueSubjs = [...new Set(t.questions.map((q) => q.subject))];
      if (uniqueSubjs.includes('Botany') || uniqueSubjs.includes('Zoology')) {
        t.mode = 'NEET';
        t.subjects = ['Physics', 'Chemistry', 'Botany', 'Zoology'];
      }
      if (t.questions.length === 0) {
        showToast('No valid questions found in JSON array.', 'error');
        return;
      }
      storage.saveTest(t);
      showToast(`Imported ${t.questions.length} questions into a new test!`, 'success');
      openTestEditor(t);
    } else if (parsed && typeof parsed === 'object' && Array.isArray(parsed.questions)) {
      const mode = parsed.mode === 'NEET' ? 'NEET' : 'JEE Main';
      const base = createEmptyTest(mode);
      const t = Object.assign(base, parsed, {
        id: uid('test'),
        questions: parsed.questions.map((q) => normalizeQuestion(q, base.subjects[0])).filter(Boolean)
      });
      storage.saveTest(t);
      showToast(`Imported test "${t.title}" (${t.questions.length} questions).`, 'success');
      renderDashboard();
    } else {
      showToast('Expected a Test JSON object or a JSON array of questions.', 'error', 4000);
    }
  }

  // Profile modal is now provided by NTACBT.auth.openProfileModal()

  // =========================================================================
  // TEST CREATOR / EDITOR VIEW
  // =========================================================================
  function openTestEditor(existingTest) {
    const defaultMode = NTACBT.auth.getCurrentUser()?.targetExam === 'NEET' ? 'NEET' : 'JEE Main';
    editingTest = existingTest ? deepClone(existingTest) : createEmptyTest(defaultMode);
    if (!Array.isArray(editingTest.questions)) editingTest.questions = [];
    if (!editingTest.marking) editingTest.marking = { correct: 4, incorrect: 1, unattempted: 0 };
    editingQuestionId = null;
    qDraft = createEmptyQuestion(editingTest);
    NTACBT.app.showView('editor');
    renderEditor();
  }

  function renderEditor() {
    const root = document.getElementById('view-editor');
    if (!root || !editingTest) return;

    const subjects = getTestSubjects(editingTest);
    const maxMarks = scoring.computeTestMaxMarks(editingTest);
    const isNeet = editingTest.mode === 'NEET';

    root.innerHTML = `
      <div class="editor-topbar">
        <div class="editor-topbar-inner">
          <div class="editor-title-group">
            <button type="button" class="btn btn-secondary btn-sm" id="ed-back-btn">&larr; Dashboard</button>
            <div>
              <h2>${escapeHtml(editingTest.title || 'Untitled Test')}</h2>
              <span class="form-hint">${escapeHtml(editingTest.mode)} &bull; ${editingTest.questions.length} Questions &bull; Max Marks: ${maxMarks}</span>
            </div>
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <button type="button" class="btn btn-outline-primary btn-sm" id="ed-export-btn">Export Test JSON</button>
            <button type="button" class="btn btn-primary btn-sm" id="ed-save-btn">Save Test</button>
            <button type="button" class="btn btn-success btn-sm" id="ed-save-start-btn" ${editingTest.questions.length === 0 ? 'disabled' : ''}>Save &amp; Start</button>
          </div>
        </div>
      </div>

      <main class="editor-container">
        <!-- 1. Test Parameters Card -->
        <section class="editor-card">
          <div class="editor-card-header">
            <h3>1. Exam Mode &amp; Test Parameters</h3>
          </div>
          <div class="editor-card-body">
            <div class="form-grid">
              <div class="form-group col-12">
                <label class="form-label">Exam Mode</label>
                <div class="mode-selector">
                  <div class="mode-option ${!isNeet ? 'selected' : ''}" data-mode-pick="JEE Main">
                    <strong>JEE Main Mode</strong>
                    <span>Physics, Chemistry, Mathematics &bull; MCQs + Numerical Value questions</span>
                  </div>
                  <div class="mode-option ${isNeet ? 'selected' : ''}" data-mode-pick="NEET">
                    <strong>NEET Mode</strong>
                    <span>Physics, Chemistry, Botany, Zoology &bull; MCQs with optional Section A/B logic</span>
                  </div>
                </div>
              </div>

              <div class="form-group col-6">
                <label class="form-label" for="ed-title">Test Title</label>
                <input type="text" class="form-control" id="ed-title" value="${escapeHtml(editingTest.title)}" placeholder="e.g. JEE Main Full Mock #1" />
              </div>

              <div class="form-group col-2">
                <label class="form-label" for="ed-duration">Duration (min)</label>
                <input type="number" class="form-control" id="ed-duration" min="1" max="600" value="${Number(editingTest.durationMinutes || 60)}" />
              </div>

              <div class="form-group col-2">
                <label class="form-label" for="ed-mark-correct">Correct (+)</label>
                <input type="number" class="form-control" id="ed-mark-correct" step="0.5" min="0" value="${Number(editingTest.marking.correct ?? 4)}" />
              </div>

              <div class="form-group col-2">
                <label class="form-label" for="ed-mark-incorrect">Incorrect (&minus;)</label>
                <input type="number" class="form-control" id="ed-mark-incorrect" step="0.5" min="0" value="${Math.abs(Number(editingTest.marking.incorrect ?? 1))}" />
              </div>

              <div class="form-group col-2">
                <label class="form-label" for="ed-mark-unattempted">Unattempted</label>
                <input type="number" class="form-control" id="ed-mark-unattempted" step="0.5" value="${Number(editingTest.marking.unattempted ?? 0)}" />
              </div>

              <div class="form-group col-5" style="justify-content:center;">
                <label class="checkbox-row">
                  <input type="checkbox" id="ed-num-neg" ${editingTest.numericalNegative ? 'checked' : ''} />
                  <span>Negative marking for Numerical questions</span>
                </label>
              </div>

              <div class="form-group col-5" style="justify-content:center;">
                <div style="display:flex; gap:14px; align-items:center; flex-wrap:wrap;">
                  <label class="checkbox-row" style="white-space:nowrap;">
                    <input type="checkbox" id="ed-sec-logic" ${editingTest.enableSectionLogic ? 'checked' : ''} />
                    <span>Optional Section B cap</span>
                  </label>
                  ${
                    editingTest.enableSectionLogic
                      ? `<label style="font-size:12.5px; display:inline-flex; align-items:center; gap:6px; white-space:nowrap;">
                           Max/subject:
                           <input type="number" class="form-control" id="ed-sec-limit" min="1" max="100" value="${Number(editingTest.sectionBLimit || 10)}" style="width:68px; padding:4px 8px;" />
                         </label>`
                      : ''
                  }
                </div>
              </div>
            </div>
          </div>
        </section>

        <!-- 2. Manual Question Builder with Live KaTeX Preview -->
        <section class="editor-card" id="question-builder-section">
          <div class="editor-card-header">
            <h3>${editingQuestionId ? '2. Edit Question' : '2. Manual Question Builder'}</h3>
            <div style="display:flex; gap:8px;">
              ${editingQuestionId ? `<button type="button" class="btn btn-secondary btn-sm" id="q-cancel-edit">Cancel Edit</button>` : ''}
              <button type="button" class="btn btn-ghost btn-sm" id="q-clear-form">Reset Form</button>
            </div>
          </div>
          <div class="editor-card-body">
            <div class="builder-split">
              <!-- Left: Input Controls -->
              <div class="form-grid">
                <div class="form-group col-4">
                  <label class="form-label" for="qb-subject">Subject</label>
                  <select class="form-control" id="qb-subject">
                    ${subjects.map((s) => `<option value="${escapeHtml(s)}" ${qDraft.subject === s ? 'selected' : ''}>${escapeHtml(s)}</option>`).join('')}
                  </select>
                </div>

                <div class="form-group col-4">
                  <label class="form-label" for="qb-type">Question Type</label>
                  <select class="form-control" id="qb-type">
                    <option value="MCQ" ${qDraft.type === 'MCQ' ? 'selected' : ''}>MCQ (Single Correct)</option>
                    <option value="Numerical" ${qDraft.type === 'Numerical' ? 'selected' : ''}>Numerical Value</option>
                  </select>
                </div>

                <div class="form-group col-4">
                  <label class="form-label" for="qb-section">Section</label>
                  <select class="form-control" id="qb-section">
                    <option value="A" ${qDraft.section !== 'B' ? 'selected' : ''}>Section A</option>
                    <option value="B" ${qDraft.section === 'B' ? 'selected' : ''}>Section B</option>
                  </select>
                </div>

                <div class="form-group col-12">
                  <label class="form-label" for="qb-text">Question Text (Supports LaTeX: <code>$...$</code> inline &amp; <code>$$...$$</code> block)</label>
                  <textarea class="form-control" id="qb-text" rows="4" placeholder="Example: Find the value of $\\int_0^1 x^2\\,dx$...">${escapeHtml(qDraft.text)}</textarea>
                </div>

                <div class="form-group col-12">
                  <label class="form-label">Question Diagram / Image (Optional — Base64 upload or Image URL)</label>
                  <div class="img-upload-box">
                    <div class="img-upload-row">
                      <input type="file" id="qb-img-file" accept="image/*" style="font-size:12.5px;" />
                      ${qDraft.image ? `<button type="button" class="btn btn-outline-danger btn-sm" id="qb-img-remove">Remove Image</button>` : ''}
                    </div>
                    <input type="text" class="form-control" id="qb-img-url" placeholder="...or paste an image URL or data:image/... URI" value="${escapeHtml(qDraft.image.startsWith('data:') ? '' : qDraft.image)}" />
                    ${qDraft.image.startsWith('data:') ? `<span class="form-hint" style="color:var(--nta-green);">Embedded Base64 image attached (${Math.round(qDraft.image.length / 1024)} KB).</span>` : ''}
                  </div>
                </div>

                ${
                  qDraft.type === 'MCQ'
                    ? `
                  <div class="form-group col-12">
                    <label class="form-label">Options (Select the correct answer radio button)</label>
                    <div class="options-editor-list">
                      ${['A', 'B', 'C', 'D']
                        .map(
                          (letter, idx) => `
                        <div class="option-editor-row">
                          <span class="option-letter-badge">${letter}</span>
                          <input type="text" class="form-control qb-opt-input" data-opt-idx="${idx}" value="${escapeHtml(qDraft.options[idx] || '')}" placeholder="Option ${letter} (supports LaTeX $...$)" />
                          <label class="correct-pick-label">
                            <input type="radio" name="qb-correct-mcq" value="${letter}" ${qDraft.correctAnswer === letter ? 'checked' : ''} />
                            Correct
                          </label>
                        </div>
                      `
                        )
                        .join('')}
                    </div>
                  </div>
                `
                    : `
                  <div class="form-group col-6">
                    <label class="form-label" for="qb-num-ans">Correct Numerical Answer</label>
                    <input type="text" class="form-control" id="qb-num-ans" value="${escapeHtml(qDraft.correctAnswer)}" placeholder="e.g. 15 or 7.25 or -3" />
                  </div>
                  <div class="form-group col-6">
                    <label class="form-label" for="qb-num-tol">Accepted Tolerance (&plusmn;)</label>
                    <input type="number" class="form-control" id="qb-num-tol" step="0.01" min="0" value="${Number(qDraft.tolerance || 0)}" placeholder="0 for exact match" />
                  </div>
                `
                }

                <div class="form-group col-12">
                  <label class="form-label" for="qb-explanation">Solution / Explanation (Optional — shown in Review Mode)</label>
                  <textarea class="form-control" id="qb-explanation" rows="3" placeholder="Step-by-step explanation with LaTeX...">${escapeHtml(qDraft.explanation)}</textarea>
                </div>

                <div class="col-12" style="display:flex; gap:10px; padding-top:4px;">
                  <button type="button" class="btn btn-success" id="qb-submit-btn">
                    ${editingQuestionId ? 'Update Question' : '+ Add Question to Test'}
                  </button>
                </div>
              </div>

              <!-- Right: Live KaTeX Preview -->
              <div class="preview-box" id="qb-live-preview">
                ${renderQuestionPreviewHtml(qDraft)}
              </div>
            </div>
          </div>
        </section>

        <!-- 3. Bulk JSON / CSV Import & Export -->
        <section class="editor-card">
          <div class="editor-card-header">
            <h3>3. Bulk JSON / CSV Import &amp; Templates</h3>
            <div style="display:flex; gap:6px; flex-wrap:wrap;">
              <button type="button" class="btn btn-secondary btn-sm" id="bulk-dl-json">Sample JSON Template</button>
              <button type="button" class="btn btn-secondary btn-sm" id="bulk-dl-csv">Sample CSV Template</button>
              <button type="button" class="btn btn-outline-primary btn-sm" id="bulk-export-qs">Export Questions JSON</button>
            </div>
          </div>
          <div class="editor-card-body">
            <div class="form-grid">
              <div class="form-group col-12">
                <div style="display:flex; gap:10px; align-items:center; flex-wrap:wrap; margin-bottom:6px;">
                  <input type="file" id="bulk-file-input" accept=".json,.csv,application/json,text/csv" style="font-size:12.5px;" />
                  <label class="checkbox-row" style="padding-top:0;">
                    <input type="checkbox" id="bulk-replace-mode" />
                    <span>Replace existing questions instead of appending</span>
                  </label>
                </div>
                <textarea class="form-control bulk-textarea" id="bulk-paste-area" placeholder='Paste a JSON array of questions or CSV rows here...
Example JSON:
[
  {
    "subject": "Physics",
    "section": "A",
    "type": "MCQ",
    "text": "What is the value of $g$ near Earth surface?",
    "options": ["$9.8\\\\,m/s^2$", "$4.9\\\\,m/s^2$", "$1.6\\\\,m/s^2$", "$19.6\\\\,m/s^2$"],
    "correctAnswer": "A",
    "explanation": "Standard acceleration due to gravity is $9.8\\\\,m/s^2$."
  }
]'></textarea>
                <div style="display:flex; gap:8px; margin-top:8px; flex-wrap:wrap;">
                  <button type="button" class="btn btn-primary btn-sm" id="bulk-import-json-btn">Import Pasted JSON</button>
                  <button type="button" class="btn btn-secondary btn-sm" id="bulk-import-csv-btn">Import Pasted CSV</button>
                </div>
              </div>
            </div>
          </div>
        </section>

        <!-- 4. Questions List -->
        <section class="editor-card">
          <div class="editor-card-header">
            <h3>4. Questions in this Test (${editingTest.questions.length})</h3>
            ${editingTest.questions.length > 0 ? `<button type="button" class="btn btn-outline-danger btn-sm" id="ed-clear-qs">Remove All</button>` : ''}
          </div>
          <div class="editor-card-body" id="editor-questions-list">
            ${renderEditorQuestionsList()}
          </div>
        </section>
      </main>
    `;

    renderMath(root.querySelector('#qb-live-preview'));
    renderMath(root.querySelector('#editor-questions-list'));
    bindEditorEvents(root);
  }

  function renderQuestionPreviewHtml(q) {
    const optsHtml =
      q.type === 'MCQ'
        ? ['A', 'B', 'C', 'D']
            .map(
              (letter, idx) => `
            <div class="preview-opt ${q.correctAnswer === letter ? 'is-correct' : ''}">
              <strong>${letter}.</strong>
              <div>${q.options[idx] ? formatMathText(q.options[idx]) : '<em style="color:var(--text-light);">Option ' + letter + '</em>'}</div>
            </div>
          `
            )
            .join('')
        : `<div class="preview-opt is-correct"><strong>Expected Numerical Answer:</strong>&nbsp;${escapeHtml(q.correctAnswer || '—')} ${q.tolerance > 0 ? `(&plusmn;${q.tolerance})` : ''}</div>`;

    return `
      <div class="preview-label">
        <span>Live KaTeX Preview</span>
        <span>${escapeHtml(q.subject)} &bull; Sec ${escapeHtml(q.section)} &bull; ${escapeHtml(q.type)}</span>
      </div>
      <div class="preview-q-text">
        ${q.text ? formatMathText(q.text) : '<em style="color:var(--text-light);">Start typing your question text to see live LaTeX rendering...</em>'}
      </div>
      ${q.image ? `<img src="${escapeHtml(q.image)}" class="preview-img" alt="Question preview" />` : ''}
      <div>${optsHtml}</div>
      ${
        q.explanation
          ? `<div class="preview-exp"><strong>Solution:</strong><br/>${formatMathText(q.explanation)}</div>`
          : ''
      }
    `;
  }

  function refreshLivePreview() {
    const box = document.getElementById('qb-live-preview');
    if (!box) return;
    box.innerHTML = renderQuestionPreviewHtml(qDraft);
    renderMath(box);
  }

  function renderEditorQuestionsList() {
    const qs = editingTest.questions || [];
    if (qs.length === 0) {
      return `<p style="color:var(--text-muted); text-align:center; padding:18px 0;">No questions added yet. Use the Manual Question Builder or Bulk JSON/CSV Import above.</p>`;
    }

    return qs
      .map(
        (q, i) => `
      <div class="q-list-item">
        <div class="q-list-num">Q${i + 1}</div>
        <div style="min-width:0;">
          <div class="q-list-badges">
            <span class="chip chip-blue">${escapeHtml(q.subject)}</span>
            <span class="chip">${escapeHtml(q.type)}</span>
            <span class="chip chip-purple">Sec ${escapeHtml(q.section || 'A')}</span>
            <span class="chip chip-green">Ans: ${escapeHtml(q.correctAnswer)}</span>
            ${q.image ? `<span class="chip chip-amber">Image</span>` : ''}
          </div>
          <div class="q-list-text">${formatMathText(q.text)}</div>
        </div>
        <div class="q-list-actions">
          <button type="button" class="btn btn-secondary btn-sm" data-q-move="up" data-idx="${i}" ${i === 0 ? 'disabled' : ''} title="Move Up">&uarr;</button>
          <button type="button" class="btn btn-secondary btn-sm" data-q-move="down" data-idx="${i}" ${i === qs.length - 1 ? 'disabled' : ''} title="Move Down">&darr;</button>
          <button type="button" class="btn btn-outline-primary btn-sm" data-q-edit="${escapeHtml(q.id)}">Edit</button>
          <button type="button" class="btn btn-outline-danger btn-sm" data-q-del="${escapeHtml(q.id)}">Delete</button>
        </div>
      </div>
    `
      )
      .join('');
  }

  function bindEditorEvents(root) {
    // Back / Save / Export
    root.querySelector('#ed-back-btn').addEventListener('click', () => {
      NTACBT.app.showDashboard();
    });

    root.querySelector('#ed-export-btn').addEventListener('click', () => {
      downloadFile(`${slugify(editingTest.title)}.json`, JSON.stringify(editingTest, null, 2));
      showToast('Test JSON exported!', 'success');
    });

    root.querySelector('#ed-save-btn').addEventListener('click', () => {
      if (!editingTest.title.trim()) {
        showToast('Please enter a test title.', 'warning');
        return;
      }
      storage.saveTest(editingTest);
      showToast('Test saved to local storage!', 'success');
      renderEditor();
    });

    root.querySelector('#ed-save-start-btn').addEventListener('click', () => {
      if (editingTest.questions.length === 0) {
        showToast('Add at least one question to start.', 'warning');
        return;
      }
      storage.saveTest(editingTest);
      NTACBT.app.startExam(editingTest.id);
    });

    // Mode selector
    root.querySelectorAll('[data-mode-pick]').forEach((card) => {
      card.addEventListener('click', () => {
        const picked = card.dataset.modePick;
        const preset = EXAM_PRESETS[picked];
        editingTest.mode = preset.mode;
        editingTest.subjects = [...preset.subjects];
        editingTest.enableSectionLogic = preset.supportsSections;
        editingTest.sectionBLimit = preset.defaultSectionBLimit;
        editingTest.numericalNegative = preset.defaultNumericalNegative;
        if (!editingTest.subjects.includes(qDraft.subject)) {
          qDraft.subject = editingTest.subjects[0];
        }
        renderEditor();
      });
    });

    // Test parameters
    const titleEl = root.querySelector('#ed-title');
    titleEl.addEventListener('input', () => {
      editingTest.title = titleEl.value;
    });
    root.querySelector('#ed-duration').addEventListener('input', (e) => {
      editingTest.durationMinutes = Math.max(1, Number(e.target.value) || 1);
    });
    root.querySelector('#ed-mark-correct').addEventListener('input', (e) => {
      editingTest.marking.correct = Number(e.target.value) || 0;
    });
    root.querySelector('#ed-mark-incorrect').addEventListener('input', (e) => {
      editingTest.marking.incorrect = Math.abs(Number(e.target.value) || 0);
    });
    root.querySelector('#ed-mark-unattempted').addEventListener('input', (e) => {
      editingTest.marking.unattempted = Number(e.target.value) || 0;
    });
    root.querySelector('#ed-num-neg').addEventListener('change', (e) => {
      editingTest.numericalNegative = e.target.checked;
    });
    root.querySelector('#ed-sec-logic').addEventListener('change', (e) => {
      editingTest.enableSectionLogic = e.target.checked;
      if (editingTest.enableSectionLogic && !editingTest.sectionBLimit) {
        editingTest.sectionBLimit = 10;
      }
      renderEditor();
    });
    const secLim = root.querySelector('#ed-sec-limit');
    if (secLim) {
      secLim.addEventListener('input', (e) => {
        editingTest.sectionBLimit = Math.max(1, Number(e.target.value) || 1);
      });
    }

    // Question Builder Controls
    root.querySelector('#qb-subject').addEventListener('change', (e) => {
      qDraft.subject = e.target.value;
      refreshLivePreview();
    });
    root.querySelector('#qb-type').addEventListener('change', (e) => {
      qDraft.type = e.target.value;
      qDraft.correctAnswer = qDraft.type === 'MCQ' ? 'A' : '';
      renderEditor();
    });
    root.querySelector('#qb-section').addEventListener('change', (e) => {
      qDraft.section = e.target.value;
      refreshLivePreview();
    });
    root.querySelector('#qb-text').addEventListener('input', (e) => {
      qDraft.text = e.target.value;
      refreshLivePreview();
    });
    root.querySelector('#qb-explanation').addEventListener('input', (e) => {
      qDraft.explanation = e.target.value;
      refreshLivePreview();
    });

    // Image upload -> Base64
    const imgFile = root.querySelector('#qb-img-file');
    imgFile.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      if (file.size > 1.8 * 1024 * 1024) {
        showToast('Warning: Large image may hit localStorage quota (~5MB). Consider compressing it.', 'warning', 4500);
      }
      const reader = new FileReader();
      reader.onload = () => {
        qDraft.image = String(reader.result);
        renderEditor();
      };
      reader.readAsDataURL(file);
    });

    const imgUrl = root.querySelector('#qb-img-url');
    imgUrl.addEventListener('input', (e) => {
      const val = e.target.value.trim();
      if (val) {
        qDraft.image = val;
        refreshLivePreview();
      } else if (!qDraft.image.startsWith('data:')) {
        qDraft.image = '';
        refreshLivePreview();
      }
    });

    const imgRemove = root.querySelector('#qb-img-remove');
    if (imgRemove) {
      imgRemove.addEventListener('click', () => {
        qDraft.image = '';
        renderEditor();
      });
    }

    // MCQ options & correct radio
    root.querySelectorAll('.qb-opt-input').forEach((inp) => {
      inp.addEventListener('input', () => {
        const idx = Number(inp.dataset.optIdx);
        qDraft.options[idx] = inp.value;
        refreshLivePreview();
      });
    });
    root.querySelectorAll('input[name="qb-correct-mcq"]').forEach((rad) => {
      rad.addEventListener('change', () => {
        if (rad.checked) {
          qDraft.correctAnswer = rad.value;
          refreshLivePreview();
        }
      });
    });

    // Numerical answer & tolerance
    const numAns = root.querySelector('#qb-num-ans');
    if (numAns) {
      numAns.addEventListener('input', () => {
        qDraft.correctAnswer = numAns.value;
        refreshLivePreview();
      });
    }
    const numTol = root.querySelector('#qb-num-tol');
    if (numTol) {
      numTol.addEventListener('input', () => {
        qDraft.tolerance = Math.max(0, Number(numTol.value) || 0);
        refreshLivePreview();
      });
    }

    // Preview image click to zoom
    root.querySelector('#qb-live-preview').addEventListener('click', (e) => {
      if (e.target.classList.contains('preview-img')) {
        openLightbox(e.target.src);
      }
    });

    // Add / Update Question
    root.querySelector('#qb-submit-btn').addEventListener('click', () => {
      if (!qDraft.text.trim()) {
        showToast('Please enter the question text.', 'warning');
        return;
      }
      if (qDraft.type === 'Numerical' && String(qDraft.correctAnswer).trim() === '') {
        showToast('Please provide the correct numerical answer.', 'warning');
        return;
      }
      const record = deepClone(qDraft);
      if (editingQuestionId) {
        const idx = editingTest.questions.findIndex((q) => q.id === editingQuestionId);
        if (idx >= 0) editingTest.questions[idx] = record;
        showToast('Question updated.', 'success');
      } else {
        record.id = uid('q');
        editingTest.questions.push(record);
        showToast('Question added!', 'success');
      }
      const keepSubject = qDraft.subject;
      const keepSection = qDraft.section;
      editingQuestionId = null;
      qDraft = createEmptyQuestion(editingTest);
      qDraft.subject = keepSubject;
      qDraft.section = keepSection;
      storage.saveTest(editingTest);
      renderEditor();
    });

    const cancelEdit = root.querySelector('#q-cancel-edit');
    if (cancelEdit) {
      cancelEdit.addEventListener('click', () => {
        editingQuestionId = null;
        qDraft = createEmptyQuestion(editingTest);
        renderEditor();
      });
    }

    root.querySelector('#q-clear-form').addEventListener('click', () => {
      editingQuestionId = null;
      qDraft = createEmptyQuestion(editingTest);
      renderEditor();
    });

    // Bulk JSON / CSV Import & Templates
    root.querySelector('#bulk-dl-json').addEventListener('click', () => {
      const sample = [
        {
          subject: editingTest.subjects[0] || 'Physics',
          section: 'A',
          type: 'MCQ',
          text: 'The SI unit of electric flux is:',
          options: ['$\\text{N}\\cdot\\text{m}^2/\\text{C}$', '$\\text{N}/\\text{C}$', '$\\text{V}/\\text{m}$', '$\\text{J}/\\text{C}$'],
          correctAnswer: 'A',
          explanation: 'Electric flux $\\Phi_E = \\vec{E}\\cdot\\vec{A}$ has units $(\\text{N/C})\\cdot\\text{m}^2$.'
        },
        {
          subject: editingTest.subjects[0] || 'Physics',
          section: 'B',
          type: 'Numerical',
          text: 'If $v = 3t^2\\,\\text{m/s}$, calculate acceleration at $t = 2\\,\\text{s}$ (in $\\text{m/s}^2$).',
          correctAnswer: '12',
          tolerance: 0,
          explanation: '$a = \\frac{dv}{dt} = 6t = 6(2) = 12\\,\\text{m/s}^2$.'
        }
      ];
      downloadFile('nta-questions-template.json', JSON.stringify(sample, null, 2));
    });

    root.querySelector('#bulk-dl-csv').addEventListener('click', () => {
      const csv = [
        'subject,section,type,text,optionA,optionB,optionC,optionD,correctAnswer,tolerance,image,explanation',
        '"Physics","A","MCQ","What is the unit of capacitance?","Farad","Henry","Tesla","Weber","A","0","","SI unit of capacitance is Farad (F)."',
        '"Chemistry","A","MCQ","What is the pH of pure water at 25 C?","5","6","7","8","C","0","","Pure water is neutral with pH = 7 at 25 C."',
        '"Mathematics","B","Numerical","Evaluate $2^5 - 2$.","","","","","30","0","","$32 - 2 = 30$."'
      ].join('\n');
      downloadFile('nta-questions-template.csv', csv, 'text/csv');
    });

    root.querySelector('#bulk-export-qs').addEventListener('click', () => {
      downloadFile(`${slugify(editingTest.title)}-questions.json`, JSON.stringify(editingTest.questions, null, 2));
      showToast('Questions JSON exported!', 'success');
    });

    const bulkFile = root.querySelector('#bulk-file-input');
    bulkFile.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const text = String(reader.result);
        const replace = root.querySelector('#bulk-replace-mode').checked;
        if (file.name.toLowerCase().endsWith('.csv')) {
          importQuestionsFromCSV(text, replace);
        } else {
          importQuestionsFromJSON(text, replace);
        }
        bulkFile.value = '';
      };
      reader.readAsText(file);
    });

    root.querySelector('#bulk-import-json-btn').addEventListener('click', () => {
      const text = root.querySelector('#bulk-paste-area').value.trim();
      const replace = root.querySelector('#bulk-replace-mode').checked;
      if (!text) {
        showToast('Paste a JSON array into the textarea first.', 'warning');
        return;
      }
      importQuestionsFromJSON(text, replace);
    });

    root.querySelector('#bulk-import-csv-btn').addEventListener('click', () => {
      const text = root.querySelector('#bulk-paste-area').value.trim();
      const replace = root.querySelector('#bulk-replace-mode').checked;
      if (!text) {
        showToast('Paste CSV content into the textarea first.', 'warning');
        return;
      }
      importQuestionsFromCSV(text, replace);
    });

    // Questions list actions
    const listWrap = root.querySelector('#editor-questions-list');
    listWrap.querySelectorAll('[data-q-edit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const q = editingTest.questions.find((item) => item.id === btn.dataset.qEdit);
        if (!q) return;
        editingQuestionId = q.id;
        qDraft = deepClone(q);
        renderEditor();
        document.getElementById('question-builder-section')?.scrollIntoView({ behavior: 'smooth' });
      });
    });

    listWrap.querySelectorAll('[data-q-del]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const ok = await confirmDialog({
          title: 'Delete Question?',
          message: 'Remove this question from the test?',
          confirmLabel: 'Delete',
          danger: true
        });
        if (!ok) return;
        editingTest.questions = editingTest.questions.filter((item) => item.id !== btn.dataset.qDel);
        if (editingQuestionId === btn.dataset.qDel) {
          editingQuestionId = null;
          qDraft = createEmptyQuestion(editingTest);
        }
        storage.saveTest(editingTest);
        renderEditor();
      });
    });

    listWrap.querySelectorAll('[data-q-move]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.idx);
        const dir = btn.dataset.qMove === 'up' ? -1 : 1;
        const target = idx + dir;
        if (target < 0 || target >= editingTest.questions.length) return;
        const arr = editingTest.questions;
        [arr[idx], arr[target]] = [arr[target], arr[idx]];
        storage.saveTest(editingTest);
        renderEditor();
      });
    });

    const clearQsBtn = root.querySelector('#ed-clear-qs');
    if (clearQsBtn) {
      clearQsBtn.addEventListener('click', async () => {
        const ok = await confirmDialog({
          title: 'Remove All Questions?',
          message: 'This will remove every question from this test.',
          confirmLabel: 'Remove All',
          danger: true
        });
        if (ok) {
          editingTest.questions = [];
          editingQuestionId = null;
          qDraft = createEmptyQuestion(editingTest);
          storage.saveTest(editingTest);
          renderEditor();
        }
      });
    }
  }

  function importQuestionsFromJSON(rawText, replace) {
    try {
      const parsed = JSON.parse(rawText);
      const arr = Array.isArray(parsed) ? parsed : Array.isArray(parsed.questions) ? parsed.questions : null;
      if (!arr) throw new Error('JSON must be an array of questions or a Test object with a "questions" array.');

      const defSubj = editingTest.subjects[0] || 'Physics';
      const normalized = arr.map((q) => normalizeQuestion(q, defSubj)).filter(Boolean);
      if (normalized.length === 0) {
        showToast('No valid questions found in JSON.', 'warning');
        return;
      }

      if (replace) editingTest.questions = normalized;
      else editingTest.questions.push(...normalized);

      storage.saveTest(editingTest);
      showToast(`Imported ${normalized.length} question(s) successfully!`, 'success');
      renderEditor();
    } catch (err) {
      showToast(`JSON Import Error: ${err.message}`, 'error', 4500);
    }
  }

  function importQuestionsFromCSV(rawText, replace) {
    const rows = parseCSV(rawText);
    if (rows.length < 2) {
      showToast('CSV must contain a header row and at least one question row.', 'warning');
      return;
    }

    const headers = rows[0].map((h) => h.trim().toLowerCase());
    const defSubj = editingTest.subjects[0] || 'Physics';
    const imported = [];

    for (let i = 1; i < rows.length; i++) {
      const row = rows[i];
      const obj = {};
      headers.forEach((key, colIdx) => {
        obj[key] = row[colIdx] !== undefined ? row[colIdx] : '';
      });
      const norm = normalizeQuestion(
        {
          subject: obj.subject,
          section: obj.section,
          type: obj.type || obj.questiontype,
          text: obj.text || obj.question,
          optionA: obj.optiona || obj.option_a || obj.a,
          optionB: obj.optionb || obj.option_b || obj.b,
          optionC: obj.optionc || obj.option_c || obj.c,
          optionD: obj.optiond || obj.option_d || obj.d,
          correctAnswer: obj.correctanswer || obj.answer || obj.correct,
          tolerance: obj.tolerance,
          image: obj.image,
          explanation: obj.explanation || obj.solution
        },
        defSubj
      );
      if (norm) imported.push(norm);
    }

    if (imported.length === 0) {
      showToast('No valid questions parsed from CSV.', 'warning');
      return;
    }

    if (replace) editingTest.questions = imported;
    else editingTest.questions.push(...imported);

    storage.saveTest(editingTest);
    showToast(`Imported ${imported.length} question(s) from CSV!`, 'success');
    renderEditor();
  }

  NTACBT.dashboard = {
    renderDashboard,
    openTestEditor
  };
})(window);
