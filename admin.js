/**
 * js/admin.js
 * Developer / Admin Dashboard Module for the NTA CBT Exam Simulator.
 *
 * Security notes:
 * - Only accessible when authenticated as the reserved Admin account (`NTACBT.auth.isAdmin()`).
 * - Never displays plain-text user passwords — only truncated salted SHA-256 hash previews
 *   and reset status badges.
 * - All regular user data remains isolated under `nta_cbt_<username>_*`.
 */
(function (global) {
  'use strict';

  const NTACBT = (global.NTACBT = global.NTACBT || {});
  const {
    escapeHtml,
    formatDateTime,
    showToast,
    openModal,
    confirmDialog,
    downloadFile,
    storage
  } = NTACBT;

  let activeAdminTab = 'users'; // 'users' | 'resets' | 'settings'
  let userSearch = '';
  let userExamFilter = 'ALL';
  let resetFilter = 'Pending'; // 'Pending' | 'Approved' | 'Resolved' | 'ALL'

  function generateSixDigitCode() {
    if (global.crypto && typeof global.crypto.getRandomValues === 'function') {
      const buf = new Uint32Array(1);
      global.crypto.getRandomValues(buf);
      return String(100000 + (buf[0] % 900000));
    }
    return String(Math.floor(100000 + Math.random() * 900000));
  }

  function truncateHash(hash) {
    if (!hash || typeof hash !== 'string') return '—';
    if (hash.length <= 14) return `sha256:${hash}`;
    return `sha256:${hash.slice(0, 8)}…${hash.slice(-6)}`;
  }

  function csvCell(val) {
    const s = String(val ?? '');
    if (/[",\r\n]/.test(s)) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  }

  /**
   * Collects safe metadata for every registered user account (NO plain-text passwords).
   */
  function collectUserSummaries() {
    const auth = NTACBT.auth;
    const usersMap = auth.getUsers();
    const requests = auth.getResetRequests();

    return Object.values(usersMap)
      .map((u) => {
        const keys = storage.getUserKeys(u.username);
        const tests = storage.safeRead(keys.tests, []);
        const history = storage.safeRead(keys.history, []);
        const activeSession = storage.safeRead(keys.activeSession, null);

        const userResets = requests.filter((r) => r.username === u.username);
        const hasPendingReset = userResets.some((r) => r.status === 'Pending');
        const hasApprovedReset = userResets.some((r) => r.status === 'Approved');

        return {
          username: u.username,
          fullName: u.fullName || u.username,
          targetExam: u.targetExam || 'JEE Main',
          rollNo: u.rollNo || '',
          createdAt: u.createdAt || null,
          lastLoginAt: u.lastLoginAt || u.createdAt || null,
          testsCount: Array.isArray(tests) ? tests.length : 0,
          attemptsCount: Array.isArray(history) ? history.length : 0,
          hasActiveExam: Boolean(activeSession && activeSession.testId),
          passwordHashPreview: truncateHash(u.passwordHash),
          resetStatus: hasPendingReset ? 'Pending' : hasApprovedReset ? 'Approved' : 'None'
        };
      })
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  }

  function exportAllUsersJSON() {
    if (!NTACBT.auth.isAdmin()) return;
    const summaries = collectUserSummaries();
    const payload = {
      format: 'nta-cbt-admin-users-export',
      exportedAt: Date.now(),
      totalUsers: summaries.length,
      users: summaries.map((u) => ({
        fullName: u.fullName,
        username: u.username,
        targetExam: u.targetExam,
        rollNo: u.rollNo,
        signupDate: u.createdAt ? new Date(u.createdAt).toISOString() : null,
        lastLogin: u.lastLoginAt ? new Date(u.lastLoginAt).toISOString() : null,
        testsCount: u.testsCount,
        attemptsCount: u.attemptsCount,
        hasActiveExam: u.hasActiveExam,
        passwordHashPreview: u.passwordHashPreview,
        resetStatus: u.resetStatus
      }))
    };
    downloadFile('nta-cbt-users-export.json', JSON.stringify(payload, null, 2), 'application/json');
    showToast(`Exported ${summaries.length} user record(s) as JSON.`, 'success');
  }

  function exportAllUsersCSV() {
    if (!NTACBT.auth.isAdmin()) return;
    const summaries = collectUserSummaries();
    const header = [
      'Full Name',
      'Username',
      'Target Exam',
      'Roll No',
      'Signup Date',
      'Last Login',
      'Created Tests',
      'Completed Attempts',
      'Active Exam',
      'Password Hash (Preview)',
      'Reset Status'
    ];
    const rows = summaries.map((u) => [
      u.fullName,
      u.username,
      u.targetExam,
      u.rollNo,
      u.createdAt ? formatDateTime(u.createdAt) : '',
      u.lastLoginAt ? formatDateTime(u.lastLoginAt) : '',
      u.testsCount,
      u.attemptsCount,
      u.hasActiveExam ? 'Yes' : 'No',
      u.passwordHashPreview,
      u.resetStatus
    ]);
    const csv = [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n');
    downloadFile('nta-cbt-users-export.csv', csv, 'text/csv;charset=utf-8');
    showToast(`Exported ${summaries.length} user record(s) as CSV.`, 'success');
  }

  async function deleteUserAccount(username) {
    if (!NTACBT.auth.isAdmin()) return;
    const ok = await confirmDialog({
      title: `Delete User "@${username}"?`,
      message: `This will permanently delete "@${username}", all of their custom tests, attempt history, active exam sessions, and reset requests from this browser.`,
      confirmLabel: 'Delete User',
      danger: true
    });
    if (!ok) return;

    storage.clearUserNamespace(username);
    const users = NTACBT.auth.getUsers();
    delete users[username];
    NTACBT.auth.saveUsers(users);

    const remainingRequests = NTACBT.auth.getResetRequests().filter((r) => r.username !== username);
    NTACBT.auth.saveResetRequests(remainingRequests);

    showToast(`Deleted user "@${username}" and all isolated data.`, 'info');
    renderAdminDashboard();
  }

  async function approveResetRequestWithCode(requestId) {
    if (!NTACBT.auth.isAdmin()) return;
    const requests = NTACBT.auth.getResetRequests();
    const req = requests.find((r) => r.id === requestId);
    if (!req) return;

    const users = NTACBT.auth.getUsers();
    if (!users[req.username]) {
      showToast(`Account "@${req.username}" does not exist in this browser.`, 'warning', 4000);
      return;
    }

    const code = generateSixDigitCode();
    const salt = NTACBT.auth.generateSalt();
    const hash = await NTACBT.auth.hashPassword(code, salt);

    req.status = 'Approved';
    req.approvedAt = Date.now();
    req.resetCodeSalt = salt;
    req.resetCodeHash = hash;
    req.displayCode = code; // Kept so admin can copy/share until redeemed or revoked
    req.tempPasswordApplied = false;

    NTACBT.auth.saveResetRequests(requests);
    renderAdminDashboard();

    openModal({
      title: 'One-Time Reset Code Generated',
      size: 'sm',
      bodyHtml: `
        <p style="margin-top:0;">
          Share this one-time 6-digit reset code with <strong>@${escapeHtml(req.username)}</strong>.
          They can enter it under <strong>"Have a reset code?"</strong> on the Login screen to set a new password.
        </p>
        <div class="admin-code-box">
          <span class="admin-code-digits" id="modal-reset-code-val">${escapeHtml(code)}</span>
          <button type="button" class="btn btn-primary btn-sm" id="modal-copy-code-btn">Copy Code</button>
        </div>
        <p class="form-hint" style="margin:10px 0 0; text-align:center;">
          This code is stored hashed (SHA-256) and is automatically invalidated once used.
        </p>
      `,
      footerHtml: `<button type="button" class="btn btn-secondary" id="modal-code-done">Done</button>`,
      onMount: ({ close }) => {
        document.getElementById('modal-code-done').addEventListener('click', close);
        document.getElementById('modal-copy-code-btn').addEventListener('click', async () => {
          try {
            await navigator.clipboard.writeText(code);
            showToast('Reset code copied to clipboard!', 'success');
          } catch {
            showToast(`Reset code: ${code}`, 'info', 4000);
          }
        });
      }
    });
  }

  function openManualTempPasswordModal(requestId) {
    if (!NTACBT.auth.isAdmin()) return;
    const requests = NTACBT.auth.getResetRequests();
    const req = requests.find((r) => r.id === requestId);
    if (!req) return;

    const users = NTACBT.auth.getUsers();
    if (!users[req.username]) {
      showToast(`Account "@${req.username}" does not exist in this browser.`, 'warning', 4000);
      return;
    }

    openModal({
      title: `Set Temporary Password for @${req.username}`,
      size: 'sm',
      bodyHtml: `
        <div id="tmp-pwd-err" class="auth-error hidden" style="margin-bottom:10px;"></div>
        <p style="margin-top:0; font-size:13.5px;">
          Directly set a new temporary password for <strong>@${escapeHtml(req.username)}</strong>.
          It will be salted and hashed with SHA-256 immediately (never stored in plain text).
        </p>
        <div class="form-group">
          <label class="form-label" for="tmp-pwd-input">Temporary Password (min. 4 chars)</label>
          <input type="text" class="form-control" id="tmp-pwd-input" placeholder="e.g. Temp@2026" autocomplete="off" />
        </div>
      `,
      footerHtml: `
        <button type="button" class="btn btn-secondary" id="tmp-pwd-cancel">Cancel</button>
        <button type="button" class="btn btn-primary" id="tmp-pwd-save">Apply Temporary Password</button>
      `,
      onMount: ({ bodyEl, close }) => {
        document.getElementById('tmp-pwd-cancel').addEventListener('click', close);
        document.getElementById('tmp-pwd-save').addEventListener('click', async () => {
          const val = String(bodyEl.querySelector('#tmp-pwd-input').value || '');
          const errEl = bodyEl.querySelector('#tmp-pwd-err');
          if (val.length < 4) {
            errEl.textContent = 'Temporary password must be at least 4 characters.';
            errEl.classList.remove('hidden');
            return;
          }
          const res = await NTACBT.auth.resetUserPasswordDirect(req.username, val);
          if (!res.ok) {
            errEl.textContent = res.error;
            errEl.classList.remove('hidden');
            return;
          }
          const updated = NTACBT.auth.getResetRequests();
          const target = updated.find((r) => r.id === requestId);
          if (target) {
            target.status = 'Used';
            target.approvedAt = Date.now();
            target.resolvedAt = Date.now();
            target.usedAt = Date.now();
            target.tempPasswordApplied = true;
            target.displayCode = null;
            target.resetCodeHash = null;
            target.resetCodeSalt = null;
            NTACBT.auth.saveResetRequests(updated);
          }
          close();
          showToast(`Temporary password applied for @${req.username}. Share it privately with the user.`, 'success', 4500);
          renderAdminDashboard();
        });
      }
    });
  }

  function updateRequestStatus(requestId, newStatus) {
    if (!NTACBT.auth.isAdmin()) return;
    const requests = NTACBT.auth.getResetRequests();
    const req = requests.find((r) => r.id === requestId);
    if (!req) return;
    req.status = newStatus;
    req.resolvedAt = Date.now();
    req.displayCode = null;
    req.resetCodeHash = null;
    req.resetCodeSalt = null;
    NTACBT.auth.saveResetRequests(requests);
    showToast(`Reset request for @${req.username} marked as ${newStatus}.`, 'info');
    renderAdminDashboard();
  }

  // =========================================================================
  // MAIN ADMIN DASHBOARD RENDER
  // =========================================================================
  function renderAdminDashboard() {
    const root = document.getElementById('view-admin');
    if (!root) return;

    // Hard authorization guard: regular users can never render Admin Dashboard
    if (!NTACBT.auth.isAdmin()) {
      root.innerHTML = '';
      NTACBT.app.showAuth();
      return;
    }

    const users = collectUserSummaries();
    const requests = NTACBT.auth.getResetRequests();
    const pendingCount = requests.filter((r) => r.status === 'Pending').length;
    const approvedCount = requests.filter((r) => r.status === 'Approved').length;
    const totalTestsAll = users.reduce((sum, u) => sum + u.testsCount, 0);
    const totalAttemptsAll = users.reduce((sum, u) => sum + u.attemptsCount, 0);

    const adminRec = NTACBT.auth.getAdminRecord();

    root.innerHTML = `
      <header class="dash-header admin-header">
        <div class="dash-header-inner">
          <div class="brand-group">
            <div class="brand-emblem admin-emblem">ADM</div>
            <div>
              <h1 class="brand-title">Developer / Admin Console</h1>
              <p class="brand-subtitle">NTA CBT Simulator &bull; Registered Users &amp; Password Reset Management</p>
            </div>
          </div>
          <div class="dash-header-actions">
            <span class="candidate-chip" style="cursor:default;">
              <span class="candidate-avatar-sm" style="color:#0f294a;">AD</span>
              <span>Administrator <span style="opacity:0.8; font-size:11.5px;">(@${escapeHtml(adminRec?.username || 'admin')})</span></span>
            </span>
            <button type="button" class="btn btn-logout btn-sm" id="admin-logout-btn">Logout</button>
          </div>
        </div>
      </header>

      <main class="dash-container">
        <section class="stats-strip">
          <div class="stat-card">
            <div class="stat-label">Registered Users</div>
            <div class="stat-value">${users.length}</div>
            <div class="stat-sub">Isolated client-side accounts</div>
          </div>
          <div class="stat-card ${pendingCount > 0 ? 'stat-card-alert' : ''}">
            <div class="stat-label">Pending Reset Requests</div>
            <div class="stat-value" style="${pendingCount > 0 ? 'color:var(--nta-red);' : ''}">${pendingCount}</div>
            <div class="stat-sub">${approvedCount} approved code(s) active</div>
          </div>
          <div class="stat-card">
            <div class="stat-label">Total Stored Tests</div>
            <div class="stat-value">${totalTestsAll}</div>
            <div class="stat-sub">Across all registered users</div>
          </div>
          <div class="stat-card">
            <div class="stat-label">Completed Attempts</div>
            <div class="stat-value">${totalAttemptsAll}</div>
            <div class="stat-sub">Evaluated scorecards saved</div>
          </div>
        </section>

        <div class="section-bar">
          <div class="tab-strip">
            <button type="button" class="tab-btn ${activeAdminTab === 'users' ? 'active' : ''}" data-admin-tab="users">
              Registered Users (${users.length})
            </button>
            <button type="button" class="tab-btn ${activeAdminTab === 'resets' ? 'active' : ''}" data-admin-tab="resets">
              Password Reset Queue ${pendingCount > 0 ? `<span class="admin-badge-count">${pendingCount}</span>` : `(${requests.length})`}
            </button>
            <button type="button" class="tab-btn ${activeAdminTab === 'settings' ? 'active' : ''}" data-admin-tab="settings">
              Admin Settings
            </button>
          </div>

          ${
            activeAdminTab === 'users'
              ? `
            <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
              <select class="form-control" id="admin-exam-filter" style="width:auto; padding:6px 10px; font-size:13px;">
                <option value="ALL" ${userExamFilter === 'ALL' ? 'selected' : ''}>All Exams</option>
                <option value="JEE Main" ${userExamFilter === 'JEE Main' ? 'selected' : ''}>JEE Main</option>
                <option value="NEET" ${userExamFilter === 'NEET' ? 'selected' : ''}>NEET</option>
              </select>
              <input type="search" class="filter-input" id="admin-user-search" placeholder="Search name or username..." value="${escapeHtml(userSearch)}" />
              <button type="button" class="btn btn-outline-primary btn-sm" id="admin-export-csv">Export CSV</button>
              <button type="button" class="btn btn-primary btn-sm" id="admin-export-json">Export JSON</button>
            </div>
          `
              : ''
          }
        </div>

        ${
          activeAdminTab === 'users'
            ? renderUsersTable(users)
            : activeAdminTab === 'resets'
              ? renderResetQueue(requests, users)
              : renderAdminSettings(adminRec)
        }
      </main>
    `;

    bindAdminEvents(root);
  }

  function renderUsersTable(users) {
    const filtered = users.filter((u) => {
      if (userExamFilter !== 'ALL' && u.targetExam !== userExamFilter) return false;
      if (userSearch.trim()) {
        const q = userSearch.trim().toLowerCase();
        return `${u.fullName} ${u.username} ${u.targetExam}`.toLowerCase().includes(q);
      }
      return true;
    });

    if (users.length === 0) {
      return `
        <div class="empty-state">
          <h3>No registered users yet</h3>
          <p>When students sign up on the Login / Sign Up screen, their basic profile data and usage stats will appear here.</p>
        </div>
      `;
    }

    if (filtered.length === 0) {
      return `
        <div class="empty-state">
          <h3>No matching users found</h3>
          <p>Try adjusting your search query or target exam filter.</p>
        </div>
      `;
    }

    const rows = filtered
      .map((u) => {
        const initials = (u.fullName || 'U')
          .split(/\s+/)
          .map((s) => s[0])
          .join('')
          .slice(0, 2)
          .toUpperCase();

        const resetBadge =
          u.resetStatus === 'Pending'
            ? `<span class="chip chip-red">Reset Pending</span>`
            : u.resetStatus === 'Approved'
              ? `<span class="chip chip-amber">Code Active</span>`
              : '';

        return `
          <tr>
            <td>
              <div style="display:flex; align-items:center; gap:9px;">
                <span class="admin-user-avatar">${escapeHtml(initials)}</span>
                <div>
                  <strong>${escapeHtml(u.fullName)}</strong>
                  ${u.hasActiveExam ? `<br/><span class="chip chip-green">Exam In Progress</span>` : ''}
                </div>
              </div>
            </td>
            <td><code>@${escapeHtml(u.username)}</code></td>
            <td><span class="chip ${u.targetExam === 'NEET' ? 'chip-green' : 'chip-blue'}">${escapeHtml(u.targetExam)}</span></td>
            <td style="white-space:nowrap; font-size:12.5px;">${escapeHtml(u.createdAt ? formatDateTime(u.createdAt) : '—')}</td>
            <td style="white-space:nowrap; font-size:12.5px;">${escapeHtml(u.lastLoginAt ? formatDateTime(u.lastLoginAt) : '—')}</td>
            <td style="text-align:center;"><strong>${u.testsCount}</strong></td>
            <td style="text-align:center;"><strong>${u.attemptsCount}</strong></td>
            <td>
              <span class="hash-chip" title="Salted SHA-256 hash stored locally (plain-text password is never saved)">${escapeHtml(u.passwordHashPreview)}</span>
              ${resetBadge ? `<div style="margin-top:4px;">${resetBadge}</div>` : ''}
            </td>
            <td style="white-space:nowrap;">
              <button type="button" class="btn btn-outline-danger btn-sm" data-admin-del-user="${escapeHtml(u.username)}">Delete</button>
            </td>
          </tr>
        `;
      })
      .join('');

    return `
      <div class="card-panel">
        <div class="table-scroll">
          <table class="data-table admin-users-table">
            <thead>
              <tr>
                <th>Full Name</th>
                <th>Username</th>
                <th>Exam</th>
                <th>Signup</th>
                <th>Last Login</th>
                <th style="text-align:center;">Tests</th>
                <th style="text-align:center;">Attempts</th>
                <th>Hash / Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
      </div>
      <p class="form-hint" style="margin-top:10px;">
        Security note: Plain-text passwords are never stored or displayed. Only truncated salted SHA-256 hashes are shown for verification.
      </p>
    `;
  }

  function renderResetQueue(requests, users) {
    const userMap = new Map(users.map((u) => [u.username, u]));
    const filtered = requests
      .filter((r) => {
        if (resetFilter === 'ALL') return true;
        if (resetFilter === 'Resolved') return r.status === 'Used' || r.status === 'Rejected';
        return r.status === resetFilter;
      })
      .sort((a, b) => (b.requestedAt || 0) - (a.requestedAt || 0));

    const counts = {
      Pending: requests.filter((r) => r.status === 'Pending').length,
      Approved: requests.filter((r) => r.status === 'Approved').length,
      Resolved: requests.filter((r) => r.status === 'Used' || r.status === 'Rejected').length,
      ALL: requests.length
    };

    const itemsHtml =
      filtered.length === 0
        ? `
          <div class="empty-state">
            <h3>No ${resetFilter === 'ALL' ? '' : escapeHtml(resetFilter.toLowerCase()) + ' '}password reset requests</h3>
            <p>When a user clicks "Forgot Password?" on the Login screen, their request will show up here for approval.</p>
          </div>
        `
        : filtered
            .map((r) => {
              const user = userMap.get(r.username);
              const badgeCls =
                r.status === 'Pending'
                  ? 'chip-amber'
                  : r.status === 'Approved'
                    ? 'chip-blue'
                    : r.status === 'Used'
                      ? 'chip-green'
                      : 'chip-red';

              return `
                <article class="reset-req-card status-${escapeHtml(r.status.toLowerCase())}">
                  <div class="reset-req-head">
                    <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                      <strong style="font-size:15px;">@${escapeHtml(r.username)}</strong>
                      ${
                        user
                          ? `<span style="color:var(--text-muted); font-size:13px;">(${escapeHtml(user.fullName)} &bull; ${escapeHtml(user.targetExam)})</span>`
                          : `<span class="chip chip-red">User Not Found</span>`
                      }
                      <span class="chip ${badgeCls}">${escapeHtml(r.status)}${r.tempPasswordApplied ? ' (Temp Password)' : ''}</span>
                    </div>
                    <span class="form-hint">Requested: ${escapeHtml(formatDateTime(r.requestedAt))}</span>
                  </div>

                  <div class="reset-req-body">
                    <div style="font-size:13px; color:var(--text-main);">
                      <strong>Contact / Note:</strong>
                      ${r.note ? escapeHtml(r.note) : '<em style="color:var(--text-light);">No contact note provided</em>'}
                    </div>

                    ${
                      r.status === 'Approved' && r.displayCode
                        ? `
                      <div class="admin-inline-code">
                        <span>One-Time Reset Code:</span>
                        <code>${escapeHtml(r.displayCode)}</code>
                        <button type="button" class="btn btn-secondary btn-sm" data-copy-code="${escapeHtml(r.displayCode)}">Copy</button>
                      </div>
                    `
                        : ''
                    }

                    ${
                      r.resolvedAt
                        ? `<div class="form-hint" style="margin-top:4px;">Resolved: ${escapeHtml(formatDateTime(r.resolvedAt))}</div>`
                        : ''
                    }
                  </div>

                  <div class="reset-req-actions">
                    ${
                      r.status === 'Pending'
                        ? `
                      <button type="button" class="btn btn-success btn-sm" data-rr-approve="${escapeHtml(r.id)}" ${!user ? 'disabled title="Account does not exist"' : ''}>
                        Approve &amp; Generate Reset Code
                      </button>
                      <button type="button" class="btn btn-outline-primary btn-sm" data-rr-temppwd="${escapeHtml(r.id)}" ${!user ? 'disabled' : ''}>
                        Set Temp Password
                      </button>
                      <button type="button" class="btn btn-outline-danger btn-sm" data-rr-reject="${escapeHtml(r.id)}">
                        Reject / Dismiss
                      </button>
                    `
                        : r.status === 'Approved'
                          ? `
                      <button type="button" class="btn btn-outline-danger btn-sm" data-rr-reject="${escapeHtml(r.id)}">
                        Revoke Code
                      </button>
                    `
                          : ''
                    }
                  </div>
                </article>
              `;
            })
            .join('');

    return `
      <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap; margin-bottom:14px;">
        <div class="filter-pills">
          <button type="button" class="filter-pill ${resetFilter === 'Pending' ? 'active' : ''}" data-rf-tab="Pending">Pending (${counts.Pending})</button>
          <button type="button" class="filter-pill ${resetFilter === 'Approved' ? 'active' : ''}" data-rf-tab="Approved">Approved (${counts.Approved})</button>
          <button type="button" class="filter-pill ${resetFilter === 'Resolved' ? 'active' : ''}" data-rf-tab="Resolved">Resolved (${counts.Resolved})</button>
          <button type="button" class="filter-pill ${resetFilter === 'ALL' ? 'active' : ''}" data-rf-tab="ALL">All (${counts.ALL})</button>
        </div>
        ${counts.Resolved > 0 ? `<button type="button" class="btn btn-outline-danger btn-sm" id="admin-clear-resolved">Clear Resolved</button>` : ''}
      </div>
      <div style="display:flex; flex-direction:column; gap:12px;">${itemsHtml}</div>
    `;
  }

  function renderAdminSettings(adminRec) {
    return `
      <div class="form-grid">
        <section class="editor-card col-6">
          <div class="editor-card-header">
            <h3>Change Admin Password</h3>
          </div>
          <div class="editor-card-body">
            <div id="adm-pwd-err" class="auth-error hidden" style="margin-bottom:12px;"></div>
            <form id="admin-change-pwd-form" class="auth-form" novalidate>
              <div class="form-group">
                <label class="form-label" for="adm-cur-pwd">Current Admin Password</label>
                <input type="password" class="form-control" id="adm-cur-pwd" autocomplete="current-password" required />
              </div>
              <div class="form-group">
                <label class="form-label" for="adm-new-pwd">New Admin Password (min. 4 characters)</label>
                <input type="password" class="form-control" id="adm-new-pwd" autocomplete="new-password" required />
              </div>
              <div class="form-group">
                <label class="form-label" for="adm-conf-pwd">Confirm New Admin Password</label>
                <input type="password" class="form-control" id="adm-conf-pwd" autocomplete="new-password" required />
              </div>
              <button type="submit" class="btn btn-primary">Update Admin Password</button>
            </form>
          </div>
        </section>

        <section class="editor-card col-6">
          <div class="editor-card-header">
            <h3>Admin Security Information</h3>
          </div>
          <div class="editor-card-body" style="font-size:13.5px; line-height:1.6;">
            <p style="margin-top:0;">
              <strong>Reserved Username:</strong> <code>@${escapeHtml(adminRec?.username || 'admin')}</code><br/>
              <strong>Credential Hash:</strong> <span class="hash-chip">${escapeHtml(truncateHash(adminRec?.passwordHash))}</span><br/>
              <strong>Last Updated:</strong> ${escapeHtml(adminRec?.updatedAt ? formatDateTime(adminRec.updatedAt) : 'Default initialization')}
            </p>
            <p class="form-hint" style="margin-bottom:12px;">
              Default credentials are defined at the top of <code>js/auth.js</code> (constants <code>DEFAULT_ADMIN_USERNAME</code> and <code>DEFAULT_ADMIN_PASSWORD</code>) and hashed immediately on first initialization using salted SHA-256.
            </p>
            <p class="form-hint" style="margin:0;">
              Because this simulator runs 100% client-side with <code>localStorage</code>, user records and reset requests are scoped to this browser profile.
            </p>
          </div>
        </section>
      </div>
    `;
  }

  function bindAdminEvents(root) {
    root.querySelector('#admin-logout-btn')?.addEventListener('click', () => NTACBT.auth.logout());

    root.querySelectorAll('[data-admin-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeAdminTab = btn.dataset.adminTab;
        renderAdminDashboard();
      });
    });

    // Users table filters & exports
    root.querySelector('#admin-exam-filter')?.addEventListener('change', (e) => {
      userExamFilter = e.target.value;
      renderAdminDashboard();
    });

    const searchInp = root.querySelector('#admin-user-search');
    if (searchInp) {
      searchInp.addEventListener('input', () => {
        userSearch = searchInp.value;
        const pos = searchInp.selectionStart;
        renderAdminDashboard();
        const fresh = root.querySelector('#admin-user-search');
        if (fresh) {
          fresh.focus();
          fresh.setSelectionRange(pos, pos);
        }
      });
    }

    root.querySelector('#admin-export-csv')?.addEventListener('click', exportAllUsersCSV);
    root.querySelector('#admin-export-json')?.addEventListener('click', exportAllUsersJSON);

    root.querySelectorAll('[data-admin-del-user]').forEach((btn) => {
      btn.addEventListener('click', () => deleteUserAccount(btn.dataset.adminDelUser));
    });

    // Reset queue filters & actions
    root.querySelectorAll('[data-rf-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        resetFilter = btn.dataset.rfTab;
        renderAdminDashboard();
      });
    });

    root.querySelectorAll('[data-rr-approve]').forEach((btn) => {
      btn.addEventListener('click', () => approveResetRequestWithCode(btn.dataset.rrApprove));
    });

    root.querySelectorAll('[data-rr-temppwd]').forEach((btn) => {
      btn.addEventListener('click', () => openManualTempPasswordModal(btn.dataset.rrTemppwd));
    });

    root.querySelectorAll('[data-rr-reject]').forEach((btn) => {
      btn.addEventListener('click', () => updateRequestStatus(btn.dataset.rrReject, 'Rejected'));
    });

    root.querySelectorAll('[data-copy-code]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const code = btn.dataset.copyCode;
        try {
          await navigator.clipboard.writeText(code);
          showToast('Reset code copied to clipboard!', 'success');
        } catch {
          showToast(`Reset code: ${code}`, 'info', 4000);
        }
      });
    });

    root.querySelector('#admin-clear-resolved')?.addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: 'Clear Resolved Requests?',
        message: 'Remove all Used and Rejected reset requests from the history queue?',
        confirmLabel: 'Clear Resolved',
        danger: true
      });
      if (!ok) return;
      const kept = NTACBT.auth.getResetRequests().filter((r) => r.status === 'Pending' || r.status === 'Approved');
      NTACBT.auth.saveResetRequests(kept);
      showToast('Resolved reset requests cleared.', 'info');
      renderAdminDashboard();
    });

    // Change Admin Password
    const pwdForm = root.querySelector('#admin-change-pwd-form');
    if (pwdForm) {
      pwdForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const errEl = root.querySelector('#adm-pwd-err');
        errEl.classList.add('hidden');
        const res = await NTACBT.auth.updateAdminPassword({
          currentPassword: root.querySelector('#adm-cur-pwd').value,
          newPassword: root.querySelector('#adm-new-pwd').value,
          confirmNewPassword: root.querySelector('#adm-conf-pwd').value
        });
        if (!res.ok) {
          errEl.textContent = res.error;
          errEl.classList.remove('hidden');
          return;
        }
        showToast('Admin password updated securely (salted SHA-256).', 'success');
        renderAdminDashboard();
      });
    }
  }

  NTACBT.admin = {
    renderAdminDashboard
  };
})(window);
