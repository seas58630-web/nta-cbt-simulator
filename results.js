/**
 * js/results.js
 * Result & Detailed Analysis Screen:
 * - Scorecard Summary (Total Score, Max Marks, Accuracy %, Attempted/Unattempted,
 *   Correct/Incorrect, Total Time Taken, Avg Time per Attempt)
 * - Subject-wise Breakdown Table with visual stacked bars
 * - Question-by-Question Review Mode with status filters (All/Correct/Incorrect/Unattempted)
 *   and subject filter, KaTeX math solutions, per-question time spent, and Print Report.
 */
(function (global) {
  'use strict';

  const NTACBT = (global.NTACBT = global.NTACBT || {});
  const {
    escapeHtml,
    formatMathText,
    renderMath,
    formatMS,
    formatReadableDuration,
    formatDateTime,
    openLightbox,
    storage
  } = NTACBT;

  let currentResult = null;
  let statusFilter = 'all'; // 'all' | 'correct' | 'incorrect' | 'unattempted'
  let subjectFilter = 'ALL';

  function showResult(resultObj) {
    currentResult = resultObj;
    statusFilter = 'all';
    subjectFilter = 'ALL';
    renderResults();
  }

  function renderResults() {
    const root = document.getElementById('view-results');
    if (!root || !currentResult) return;

    const r = currentResult;
    const s = r.summary;
    const clampedPct = Math.max(0, Math.min(100, s.scorePercent));
    const ringColor = clampedPct >= 70 ? '#2e9a46' : clampedPct >= 40 ? '#f0a11b' : '#d93829';

    const subjects = r.subjectBreakdown.map((b) => b.subject);
    const filteredQs = (r.questions || []).filter((q) => {
      if (subjectFilter !== 'ALL' && q.subject !== subjectFilter) return false;
      if (statusFilter !== 'all' && q.outcome !== statusFilter) return false;
      return true;
    });

    root.innerHTML = `
      <header class="results-header">
        <div class="results-header-inner">
          <div>
            <span class="mode-badge" style="background:rgba(255,255,255,0.2); color:#fff;">${escapeHtml(r.mode)}</span>
            ${r.autoSubmitted ? '<span class="mode-badge" style="background:#f59e0b; color:#fff; margin-left:6px;">Auto-Submitted (Time Up)</span>' : ''}
            <h1>${escapeHtml(r.testTitle)}</h1>
            <p>
              Candidate: <strong>${escapeHtml(r.candidateName)}</strong>${r.username ? ` (@${escapeHtml(r.username)})` : ''} &bull;
              Roll: ${escapeHtml(r.rollNo)} &bull;
              Submitted: ${escapeHtml(formatDateTime(r.submittedAt))}
            </p>
          </div>
          <div class="no-print" style="display:flex; gap:8px; flex-wrap:wrap;">
            <button type="button" class="btn btn-secondary btn-sm" id="res-print-btn">Print / Save PDF</button>
            <button type="button" class="btn btn-warning btn-sm" id="res-retake-btn">&#8635; Retake Test</button>
            <button type="button" class="btn btn-primary btn-sm" id="res-dash-btn" style="border-color:rgba(255,255,255,0.4);">Dashboard</button>
          </div>
        </div>
      </header>

      <main class="results-container">
        <!-- 1. Scorecard Summary -->
        <section class="scorecard-hero">
          <div class="score-ring-wrap">
            <div class="score-ring" style="background: conic-gradient(${ringColor} ${clampedPct * 3.6}deg, #e5ebf3 0deg);">
              <div class="score-ring-inner">
                <div class="score-ring-big">${s.totalScore}</div>
                <div class="score-ring-sub">out of ${s.maxMarks}</div>
              </div>
            </div>
            <div style="margin-top:10px; font-weight:700; font-size:15px; color:var(--text-main);">
              ${s.scorePercent}% Score
            </div>
          </div>

          <div class="score-kpis">
            <div class="kpi-tile">
              <div class="kpi-label">Accuracy</div>
              <div class="kpi-val kpi-blue">${s.accuracy}%</div>
            </div>
            <div class="kpi-tile">
              <div class="kpi-label">Attempted / Total</div>
              <div class="kpi-val">${s.attempted} <span style="font-size:14px; font-weight:500; color:var(--text-muted);">/ ${s.totalQuestions}</span></div>
            </div>
            <div class="kpi-tile">
              <div class="kpi-label">Unattempted</div>
              <div class="kpi-val">${s.unattempted}</div>
            </div>
            <div class="kpi-tile">
              <div class="kpi-label">Correct Answers</div>
              <div class="kpi-val kpi-green">${s.correct}</div>
            </div>
            <div class="kpi-tile">
              <div class="kpi-label">Incorrect Answers</div>
              <div class="kpi-val kpi-red">${s.incorrect}</div>
            </div>
            <div class="kpi-tile">
              <div class="kpi-label">Time Taken</div>
              <div class="kpi-val" style="font-size:18px;">${escapeHtml(formatReadableDuration(s.totalTimeTaken))}</div>
              <div style="font-size:11.5px; color:var(--text-light);">Avg ${formatMS(s.avgTimePerAttempt)} / attempt</div>
            </div>
          </div>
        </section>

        <!-- 2. Subject-wise Breakdown -->
        <section class="card-panel">
          <div class="editor-card-header">
            <h3>Subject-wise Performance Breakdown</h3>
            ${r.enableSectionLogic ? `<span class="chip chip-purple">Section B Limit: ${r.sectionBLimit} per subject</span>` : ''}
          </div>
          <div class="table-scroll">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Subject</th>
                  <th>Score / Max</th>
                  <th>Attempted</th>
                  <th>Correct</th>
                  <th>Incorrect</th>
                  <th>Unattempted</th>
                  <th>Accuracy</th>
                  <th>Time Spent</th>
                  <th>Distribution</th>
                </tr>
              </thead>
              <tbody>
                ${r.subjectBreakdown
                  .map((b) => {
                    const tot = Math.max(1, b.total);
                    const cPct = (b.correct / tot) * 100;
                    const iPct = (b.incorrect / tot) * 100;
                    const uPct = (b.unattempted / tot) * 100;
                    return `
                      <tr>
                        <td>
                          <strong>${escapeHtml(b.subject)}</strong>
                          ${b.secBIgnored > 0 ? `<br/><span class="chip chip-amber">${b.secBIgnored} Sec B skipped (over cap)</span>` : ''}
                        </td>
                        <td><strong>${b.score}</strong> / ${b.maxMarks}</td>
                        <td>${b.attempted} / ${b.total}</td>
                        <td style="color:var(--nta-green); font-weight:700;">${b.correct}</td>
                        <td style="color:var(--nta-red); font-weight:700;">${b.incorrect}</td>
                        <td>${b.unattempted}</td>
                        <td>${b.accuracy}%</td>
                        <td>${escapeHtml(formatReadableDuration(b.timeSpent))}</td>
                        <td>
                          <div class="stacked-bar" title="${b.correct} Correct, ${b.incorrect} Incorrect, ${b.unattempted} Unattempted">
                            <div class="bar-correct" style="width:${cPct}%"></div>
                            <div class="bar-incorrect" style="width:${iPct}%"></div>
                            <div class="bar-unattempted" style="width:${uPct}%"></div>
                          </div>
                        </td>
                      </tr>
                    `;
                  })
                  .join('')}
              </tbody>
            </table>
          </div>
        </section>

        <!-- 3. Question-by-Question Review Mode -->
        <section>
          <div class="review-toolbar" style="margin-bottom:14px;">
            <h2 style="margin:0; font-size:18px;">Question-by-Question Review (${filteredQs.length})</h2>
            <div class="no-print" style="display:flex; gap:10px; align-items:center; flex-wrap:wrap;">
              <select class="form-control" id="res-subj-filter" style="width:auto; padding:6px 10px; font-size:13px;">
                <option value="ALL" ${subjectFilter === 'ALL' ? 'selected' : ''}>All Subjects</option>
                ${subjects.map((subj) => `<option value="${escapeHtml(subj)}" ${subjectFilter === subj ? 'selected' : ''}>${escapeHtml(subj)}</option>`).join('')}
              </select>
              <div class="filter-pills">
                <button type="button" class="filter-pill ${statusFilter === 'all' ? 'active' : ''}" data-rf="all">All (${s.totalQuestions})</button>
                <button type="button" class="filter-pill ${statusFilter === 'correct' ? 'active' : ''}" data-rf="correct">Correct (${s.correct})</button>
                <button type="button" class="filter-pill ${statusFilter === 'incorrect' ? 'active' : ''}" data-rf="incorrect">Incorrect (${s.incorrect})</button>
                <button type="button" class="filter-pill ${statusFilter === 'unattempted' ? 'active' : ''}" data-rf="unattempted">Unattempted (${s.unattempted})</button>
              </div>
            </div>
          </div>

          <div id="review-cards-list" style="display:flex; flex-direction:column; gap:14px;">
            ${
              filteredQs.length === 0
                ? `<div class="empty-state"><h3>No questions match the selected filter</h3><p>Switch filters above to review other questions.</p></div>`
                : filteredQs.map(renderReviewCard).join('')
            }
          </div>
        </section>
      </main>
    `;

    renderMath(root.querySelector('#review-cards-list'));
    bindResultEvents(root);
  }

  function renderReviewCard(q) {
    const statusLabel =
      q.outcome === 'correct' ? 'Correct' : q.outcome === 'incorrect' ? 'Incorrect' : 'Unattempted';
    const statusChipClass =
      q.outcome === 'correct' ? 'chip-green' : q.outcome === 'incorrect' ? 'chip-red' : '';
    const marksLabel = q.marksAwarded > 0 ? `+${q.marksAwarded}` : String(q.marksAwarded);

    const optionsHtml =
      q.type === 'MCQ'
        ? `
          <div class="review-opts">
            ${['A', 'B', 'C', 'D']
              .map((letter, idx) => {
                const isCorrect = String(q.correctAnswer).toUpperCase() === letter;
                const isUser = String(q.userAnswer).toUpperCase() === letter;
                const cls = isCorrect ? 'is-correct' : isUser && !isCorrect ? 'is-wrong-user' : '';
                const tag = isCorrect
                  ? '<span class="chip chip-green" style="margin-left:auto;">Correct</span>'
                  : isUser
                    ? '<span class="chip chip-red" style="margin-left:auto;">Your Answer</span>'
                    : '';
                return `
                  <div class="review-opt ${cls}">
                    <strong>(${letter})</strong>
                    <div style="flex:1;">${formatMathText(q.options?.[idx] || '')}</div>
                    ${tag}
                  </div>
                `;
              })
              .join('')}
          </div>
        `
        : `
          <div class="review-num-compare">
            <div>Your Answer: <strong style="color:${q.outcome === 'correct' ? 'var(--nta-green)' : q.userAnswer ? 'var(--nta-red)' : 'var(--text-muted)'};">${escapeHtml(q.userAnswer || 'Not Attempted')}</strong></div>
            <div>Correct Answer: <strong style="color:var(--nta-green);">${escapeHtml(q.correctAnswer)}</strong> ${q.tolerance > 0 ? `(&plusmn;${q.tolerance})` : ''}</div>
          </div>
        `;

    return `
      <article class="review-card outcome-${escapeHtml(q.outcome)}">
        <div class="review-card-head">
          <div style="display:flex; align-items:center; gap:7px; flex-wrap:wrap;">
            <strong style="font-size:15px;">Q${q.index}</strong>
            <span class="chip chip-blue">${escapeHtml(q.subject)}</span>
            <span class="chip">${escapeHtml(q.type)}</span>
            <span class="chip ${statusChipClass}">${statusLabel}</span>
            ${q.paletteStatus === 'answered_marked' ? '<span class="chip chip-purple">Answered &amp; Marked</span>' : ''}
            ${q.paletteStatus === 'marked' ? '<span class="chip chip-purple">Marked Only (Not Evaluated)</span>' : ''}
            ${q.ignoredBySectionCap ? '<span class="chip chip-amber">Exceeded Sec B Cap</span>' : ''}
          </div>
          <div style="display:flex; align-items:center; gap:10px; font-size:12.5px;">
            <span style="color:var(--text-muted); font-family:var(--font-mono);">Time: ${formatMS(q.timeSpent)}</span>
            <strong style="color:${q.marksAwarded > 0 ? 'var(--nta-green)' : q.marksAwarded < 0 ? 'var(--nta-red)' : 'var(--text-muted)'};">${marksLabel} Marks</strong>
          </div>
        </div>

        <div class="review-card-body">${formatMathText(q.text)}</div>

        ${
          q.image
            ? `<div style="margin-bottom:12px;"><img src="${escapeHtml(q.image)}" class="cbt-q-image review-q-img" alt="Diagram for Q${q.index}" /></div>`
            : ''
        }

        ${optionsHtml}

        ${
          q.explanation
            ? `<div class="review-solution"><strong>Solution / Explanation:</strong><br/>${formatMathText(q.explanation)}</div>`
            : ''
        }
      </article>
    `;
  }

  function bindResultEvents(root) {
    root.querySelector('#res-dash-btn').addEventListener('click', () => NTACBT.app.showDashboard());
    root.querySelector('#res-print-btn').addEventListener('click', () => global.print());
    root.querySelector('#res-retake-btn').addEventListener('click', () => {
      const test = storage.getTestById(currentResult.testId);
      if (!test) {
        NTACBT.showToast('The original test was deleted from your library.', 'warning');
        return;
      }
      NTACBT.app.startExam(test.id);
    });

    root.querySelector('#res-subj-filter').addEventListener('change', (e) => {
      subjectFilter = e.target.value;
      renderResults();
    });

    root.querySelectorAll('[data-rf]').forEach((btn) => {
      btn.addEventListener('click', () => {
        statusFilter = btn.dataset.rf;
        renderResults();
      });
    });

    root.querySelectorAll('.review-q-img').forEach((img) => {
      img.addEventListener('click', () => openLightbox(img.src));
    });
  }

  NTACBT.results = {
    showResult
  };
})(window);
