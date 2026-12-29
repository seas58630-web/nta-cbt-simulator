/**
 * js/storage.js
 * User-isolated localStorage persistence layer.
 * Every logged-in user (and Guest) gets a completely private namespace:
 *   - nta_cbt_<username>_tests
 *   - nta_cbt_<username>_history
 *   - nta_cbt_<username>_activeSession
 *   - nta_cbt_<username>_prefs
 *   - nta_cbt_<username>_seeded
 *
 * Also gracefully detects legacy single-user keys (nta_cbt_*_v1) so existing
 * data never crashes and can be imported on demand into a user's account.
 */
(function (global) {
  'use strict';

  const NTACBT = (global.NTACBT = global.NTACBT || {});

  const LEGACY_KEYS = {
    TESTS: 'nta_cbt_tests_v1',
    ACTIVE_SESSION: 'nta_cbt_active_session_v1',
    RESULTS: 'nta_cbt_results_v1',
    PREFS: 'nta_cbt_prefs_v1',
    SEEDED: 'nta_cbt_seeded_v1'
  };

  let activeUsername = null;

  function sanitizeUsernameKey(username) {
    const clean = String(username || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9._-]/g, '');
    return clean || 'guest';
  }

  function setActiveUser(username) {
    activeUsername = username ? sanitizeUsernameKey(username) : null;
  }

  function getActiveUser() {
    return activeUsername;
  }

  function nsKey(suffix, usernameOverride = null) {
    const u = sanitizeUsernameKey(usernameOverride || activeUsername || 'guest');
    return `nta_cbt_${u}_${suffix}`;
  }

  function getUserKeys(username) {
    return {
      tests: nsKey('tests', username),
      history: nsKey('history', username),
      activeSession: nsKey('activeSession', username),
      prefs: nsKey('prefs', username),
      seeded: nsKey('seeded', username)
    };
  }

  function safeRead(key, fallback) {
    try {
      const raw = global.localStorage.getItem(key);
      if (!raw) return fallback;
      return JSON.parse(raw);
    } catch (err) {
      console.warn('localStorage read error for', key, err);
      return fallback;
    }
  }

  function safeWrite(key, value) {
    try {
      global.localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (err) {
      console.error('localStorage write error for', key, err);
      NTACBT.showToast(
        'Storage limit reached! Try using smaller images or deleting old tests.',
        'error',
        4500
      );
      return false;
    }
  }

  function safeRemove(key) {
    try {
      global.localStorage.removeItem(key);
    } catch (err) {
      console.warn('localStorage remove error for', key, err);
    }
  }

  function seedUserDefaults(username = null) {
    const keys = getUserKeys(username || activeUsername || 'guest');
    const already = global.localStorage.getItem(keys.seeded);
    const existing = safeRead(keys.tests, null);
    if (!already && (!existing || existing.length === 0)) {
      const samples = typeof NTACBT.getSampleTests === 'function' ? NTACBT.getSampleTests() : [];
      safeWrite(keys.tests, samples);
      global.localStorage.setItem(keys.seeded, 'true');
    }
  }

  function clearUserNamespace(username) {
    const keys = getUserKeys(username);
    Object.values(keys).forEach(safeRemove);
  }

  // ---- Tests CRUD (scoped to active user) ----
  function getTests() {
    seedUserDefaults();
    const list = safeRead(nsKey('tests'), []);
    return Array.isArray(list) ? list : [];
  }

  function getTestById(id) {
    return getTests().find((t) => t.id === id) || null;
  }

  function saveTest(test) {
    const list = getTests();
    const now = Date.now();
    const idx = list.findIndex((t) => t.id === test.id);
    const record = Object.assign({}, test, {
      updatedAt: now,
      createdAt: idx >= 0 ? list[idx].createdAt || now : test.createdAt || now
    });
    if (idx >= 0) {
      list[idx] = record;
    } else {
      list.unshift(record);
    }
    const ok = safeWrite(nsKey('tests'), list);
    return ok ? record : null;
  }

  function deleteTest(id) {
    const list = getTests().filter((t) => t.id !== id);
    return safeWrite(nsKey('tests'), list);
  }

  function duplicateTest(id) {
    const orig = getTestById(id);
    if (!orig) return null;
    const copy = NTACBT.deepClone(orig);
    copy.id = NTACBT.uid('test');
    copy.title = `${orig.title} (Copy)`;
    copy.questions = (copy.questions || []).map((q) => Object.assign({}, q, { id: NTACBT.uid('q') }));
    copy.createdAt = Date.now();
    copy.updatedAt = Date.now();
    return saveTest(copy);
  }

  function resetDemoTests() {
    const samples = typeof NTACBT.getSampleTests === 'function' ? NTACBT.getSampleTests() : [];
    const current = getTests();
    const sampleIds = new Set(samples.map((s) => s.id));
    const merged = [...samples, ...current.filter((t) => !sampleIds.has(t.id))];
    safeWrite(nsKey('tests'), merged);
    global.localStorage.setItem(nsKey('seeded'), 'true');
    return merged;
  }

  // ---- Active Exam Session (scoped to active user) ----
  function getActiveSession() {
    return safeRead(nsKey('activeSession'), null);
  }

  function saveActiveSession(session) {
    if (!session) return false;
    session.lastSavedAt = Date.now();
    return safeWrite(nsKey('activeSession'), session);
  }

  function clearActiveSession() {
    safeRemove(nsKey('activeSession'));
  }

  // ---- Results History (scoped to active user) ----
  function getResults() {
    const list = safeRead(nsKey('history'), []);
    return Array.isArray(list) ? list : [];
  }

  function saveResult(result) {
    const list = getResults();
    list.unshift(result);
    const trimmed = list.slice(0, 40);
    return safeWrite(nsKey('history'), trimmed);
  }

  function deleteResult(id) {
    const list = getResults().filter((r) => r.id !== id);
    return safeWrite(nsKey('history'), list);
  }

  function clearResults() {
    return safeWrite(nsKey('history'), []);
  }

  // ---- Preferences (scoped to active user, overlaid with Auth profile) ----
  function getPrefs() {
    const authUser = NTACBT.auth?.getCurrentUser?.() || null;
    const saved = safeRead(nsKey('prefs'), {});
    const defaultName = authUser ? authUser.fullName : 'Candidate';
    const defaultRoll = authUser
      ? authUser.rollNo || (authUser.isGuest ? 'GUEST-DEMO' : '260310482910')
      : '260310482910';

    return Object.assign(
      {
        candidateName: defaultName,
        rollNo: defaultRoll,
        username: authUser ? authUser.username : 'guest',
        targetExam: authUser ? authUser.targetExam || 'JEE Main' : 'JEE Main'
      },
      saved,
      authUser
        ? {
            candidateName: authUser.fullName,
            username: authUser.username,
            targetExam: authUser.targetExam || saved.targetExam || 'JEE Main',
            rollNo: authUser.rollNo || saved.rollNo || defaultRoll
          }
        : {}
    );
  }

  function savePrefs(prefs) {
    const merged = Object.assign(getPrefs(), prefs);
    return safeWrite(nsKey('prefs'), merged);
  }

  // ---- Bulk Merge Helpers (for Account Backup Import & Legacy Migration) ----
  function mergeTestsAndHistory(testsToAdd = [], historyToAdd = []) {
    let addedTests = 0;
    let addedHistory = 0;

    if (Array.isArray(testsToAdd) && testsToAdd.length > 0) {
      const existing = getTests();
      const existingIds = new Set(existing.map((t) => t.id));
      const merged = [...existing];
      testsToAdd.forEach((t) => {
        if (!t || typeof t !== 'object' || !Array.isArray(t.questions)) return;
        const clone = NTACBT.deepClone(t);
        if (existingIds.has(clone.id)) {
          clone.id = NTACBT.uid('test');
          clone.title = `${clone.title || 'Imported Test'} (Imported)`;
        }
        existingIds.add(clone.id);
        merged.unshift(clone);
        addedTests++;
      });
      safeWrite(nsKey('tests'), merged);
    }

    if (Array.isArray(historyToAdd) && historyToAdd.length > 0) {
      const existingH = getResults();
      const existingHIds = new Set(existingH.map((r) => r.id));
      const mergedH = [...existingH];
      historyToAdd.forEach((r) => {
        if (!r || typeof r !== 'object' || !r.summary) return;
        const clone = NTACBT.deepClone(r);
        if (existingHIds.has(clone.id)) return;
        existingHIds.add(clone.id);
        mergedH.push(clone);
        addedHistory++;
      });
      mergedH.sort((a, b) => (b.submittedAt || 0) - (a.submittedAt || 0));
      safeWrite(nsKey('history'), mergedH.slice(0, 60));
    }

    return { addedTests, addedHistory };
  }

  function hasLegacyData() {
    const legacyTests = safeRead(LEGACY_KEYS.TESTS, null);
    const legacyResults = safeRead(LEGACY_KEYS.RESULTS, null);
    const hasTests = Array.isArray(legacyTests) && legacyTests.length > 0;
    const hasResults = Array.isArray(legacyResults) && legacyResults.length > 0;
    return hasTests || hasResults;
  }

  function getLegacySnapshot() {
    return {
      tests: safeRead(LEGACY_KEYS.TESTS, []) || [],
      history: safeRead(LEGACY_KEYS.RESULTS, []) || [],
      prefs: safeRead(LEGACY_KEYS.PREFS, {}) || {}
    };
  }

  function clearLegacyData() {
    Object.values(LEGACY_KEYS).forEach(safeRemove);
  }

  NTACBT.storage = {
    sanitizeUsernameKey,
    setActiveUser,
    getActiveUser,
    getUserKeys,
    seedUserDefaults,
    clearUserNamespace,
    getTests,
    getTestById,
    saveTest,
    deleteTest,
    duplicateTest,
    resetDemoTests,
    getActiveSession,
    saveActiveSession,
    clearActiveSession,
    getResults,
    saveResult,
    deleteResult,
    clearResults,
    getPrefs,
    savePrefs,
    mergeTestsAndHistory,
    hasLegacyData,
    getLegacySnapshot,
    clearLegacyData,
    safeRead,
    safeWrite,
    safeRemove
  };
})(window);
