/**
 * js/app.js
 * Central view router and application bootstrapper.
 * Automatically restores an active exam session on page refresh so progress
 * and countdown timer are never lost.
 */
(function (global) {
  'use strict';

  const NTACBT = (global.NTACBT = global.NTACBT || {});
  const { storage, closeModal, closeLightbox } = NTACBT;

  const VIEWS = ['auth', 'admin', 'dashboard', 'editor', 'cbt', 'results'];

  function showView(viewName) {
    VIEWS.forEach((name) => {
      const el = document.getElementById(`view-${name}`);
      if (el) el.classList.toggle('hidden', name !== viewName);
    });
    global.scrollTo(0, 0);
  }

  function showAuth() {
    if (NTACBT.cbt?.isExamActive()) {
      NTACBT.cbt.detachTimerForNavigation();
    }
    closeModal();
    showView('auth');
    NTACBT.auth.renderAuthView();
  }

  function showAdmin() {
    if (!NTACBT.auth.isAdmin()) {
      showAuth();
      return;
    }
    if (NTACBT.cbt?.isExamActive()) {
      NTACBT.cbt.detachTimerForNavigation();
    }
    closeModal();
    showView('admin');
    NTACBT.admin.renderAdminDashboard();
  }

  function onUserAuthenticated() {
    if (NTACBT.auth.isAdmin()) {
      showAdmin();
      return;
    }
    const active = storage.getActiveSession();
    if (active && storage.getTestById(active.testId)) {
      resumeActiveExam();
    } else {
      if (active) storage.clearActiveSession();
      showDashboard();
    }
  }

  function showDashboard() {
    const user = NTACBT.auth.getCurrentUser();
    if (!user) {
      showAuth();
      return;
    }
    if (user.isAdmin) {
      showAdmin();
      return;
    }
    if (NTACBT.cbt?.isExamActive()) {
      NTACBT.cbt.detachTimerForNavigation();
    }
    showView('dashboard');
    NTACBT.dashboard.renderDashboard();
  }

  function startExam(testId) {
    const test = storage.getTestById(testId);
    if (!test) {
      NTACBT.showToast('Test not found.', 'error');
      return;
    }
    showView('cbt');
    NTACBT.cbt.startNewExam(test);
  }

  function resumeActiveExam() {
    const saved = storage.getActiveSession();
    if (!saved) {
      showDashboard();
      return;
    }
    const test = storage.getTestById(saved.testId);
    if (!test) {
      storage.clearActiveSession();
      showDashboard();
      return;
    }
    showView('cbt');
    NTACBT.cbt.resumeExam(test, saved);
  }

  function showResults(resultObj) {
    showView('results');
    NTACBT.results.showResult(resultObj);
  }

  function bindGlobalListeners() {
    const lbClose = document.getElementById('lightbox-close');
    const lbRoot = document.getElementById('lightbox-root');
    if (lbClose) lbClose.addEventListener('click', closeLightbox);
    if (lbRoot) {
      lbRoot.addEventListener('click', (e) => {
        if (e.target === lbRoot) closeLightbox();
      });
    }

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        const lb = document.getElementById('lightbox-root');
        if (lb && !lb.classList.contains('hidden')) {
          closeLightbox();
          return;
        }
        const modal = document.getElementById('modal-root');
        if (modal && !modal.classList.contains('hidden')) {
          closeModal();
        }
      }
    });

    global.addEventListener('beforeunload', () => {
      if (NTACBT.cbt?.isExamActive()) {
        NTACBT.cbt.detachTimerForNavigation();
      }
    });
  }

  function init() {
    bindGlobalListeners();
    const user = NTACBT.auth.restoreSession();
    if (!user) {
      showAuth();
      return;
    }
    onUserAuthenticated();
  }

  NTACBT.app = {
    showView,
    showAuth,
    showAdmin,
    onUserAuthenticated,
    showDashboard,
    startExam,
    resumeActiveExam,
    showResults
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(window);
