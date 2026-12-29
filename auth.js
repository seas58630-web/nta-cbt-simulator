/**
 * js/auth.js
 * Client-Side User Authentication, SHA-256 Password Hashing & Profile Management
 *
 * - Users registry stored in `nta_cbt_users_v1` (NO plain-text passwords — only salted SHA-256 hashes)
 * - Active login session persisted in `nta_cbt_auth_session_v1` across page refreshes
 * - Uses Web Crypto API (`crypto.subtle.digest('SHA-256', ...)`) with a pure-JS
 *   SHA-256 fallback so hashing still works cleanly on file:// origins
 * - Supports Sign Up, Login, Guest Mode, Profile Edit, Password Change,
 *   Personal Backup Export/Import (JSON), Legacy Data Migration, and Account Deletion
 */
(function (global) {
  'use strict';

  const NTACBT = (global.NTACBT = global.NTACBT || {});
  const {
    escapeHtml,
    formatDateTime,
    showToast,
    openModal,
    closeModal,
    confirmDialog,
    downloadFile,
    slugify,
    storage
  } = NTACBT;

  const USERS_KEY = 'nta_cbt_users_v1';
  const SESSION_KEY = 'nta_cbt_auth_session_v1';
  const ADMIN_AUTH_KEY = 'nta_cbt_admin_auth_v1';
  const RESET_REQUESTS_KEY = 'nta_cbt_reset_requests';
  const USERNAME_RE = /^[a-zA-Z0-9._-]{3,24}$/;

  // =========================================================================
  // DEFAULT DEVELOPER / ADMIN CREDENTIALS
  // Change DEFAULT_ADMIN_PASSWORD below (or update it inside the Admin Panel
  // under "Admin Settings"). It is salted & SHA-256 hashed on first init and
  // NEVER stored in plain text in localStorage.
  // =========================================================================
  const DEFAULT_ADMIN_USERNAME = 'admin';
  const DEFAULT_ADMIN_PASSWORD = 'admin123'; // <-- Change default admin password here

  let authScreenTab = 'login'; // 'login' | 'signup' | 'admin'
  let authErrorMsg = '';
  let currentUserCache = null;
  let adminInitPromise = null;

  // =========================================================================
  // SHA-256 PASSWORD HASHING (Web Crypto primary + pure-JS fallback)
  // =========================================================================
  function generateSalt() {
    if (global.crypto && typeof global.crypto.getRandomValues === 'function') {
      const bytes = new Uint8Array(16);
      global.crypto.getRandomValues(bytes);
      return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    }
    return `${Date.now().toString(16)}${Math.random().toString(16).slice(2, 18)}`;
  }

  function pureJsSha256(str) {
    // Minimal standard FIPS 180-4 SHA-256 fallback for insecure file:// contexts
    const utf8 = unescape(encodeURIComponent(str));
    const K = [
      0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
      0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
      0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
      0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
      0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
      0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
      0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
      0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
    ];
    let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
    let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;

    const bytes = [];
    for (let i = 0; i < utf8.length; i++) bytes.push(utf8.charCodeAt(i));
    const bitLen = bytes.length * 8;
    bytes.push(0x80);
    while ((bytes.length % 64) !== 56) bytes.push(0);
    const hi = Math.floor(bitLen / 0x100000000);
    const lo = bitLen >>> 0;
    for (let i = 3; i >= 0; i--) bytes.push((hi >>> (i * 8)) & 0xff);
    for (let i = 3; i >= 0; i--) bytes.push((lo >>> (i * 8)) & 0xff);

    const rotr = (n, x) => (x >>> n) | (x << (32 - n));
    const w = new Array(64);
    for (let i = 0; i < bytes.length; i += 64) {
      for (let t = 0; t < 16; t++) {
        w[t] = (bytes[i + t * 4] << 24) | (bytes[i + t * 4 + 1] << 16) | (bytes[i + t * 4 + 2] << 8) | bytes[i + t * 4 + 3];
      }
      for (let t = 16; t < 64; t++) {
        const s0 = rotr(7, w[t - 15]) ^ rotr(18, w[t - 15]) ^ (w[t - 15] >>> 3);
        const s1 = rotr(17, w[t - 2]) ^ rotr(19, w[t - 2]) ^ (w[t - 2] >>> 10);
        w[t] = (w[t - 16] + s0 + w[t - 7] + s1) | 0;
      }
      let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
      for (let t = 0; t < 64; t++) {
        const S1 = rotr(6, e) ^ rotr(11, e) ^ rotr(25, e);
        const ch = (e & f) ^ ((~e) & g);
        const temp1 = (h + S1 + ch + K[t] + w[t]) | 0;
        const S0 = rotr(2, a) ^ rotr(13, a) ^ rotr(22, a);
        const maj = (a & b) ^ (a & c) ^ (b & c);
        const temp2 = (S0 + maj) | 0;
        h = g; g = f; f = e; e = (d + temp1) | 0;
        d = c; c = b; b = a; a = (temp1 + temp2) | 0;
      }
      h0 = (h0 + a) | 0; h1 = (h1 + b) | 0; h2 = (h2 + c) | 0; h3 = (h3 + d) | 0;
      h4 = (h4 + e) | 0; h5 = (h5 + f) | 0; h6 = (h6 + g) | 0; h7 = (h7 + h) | 0;
    }
    return [h0, h1, h2, h3, h4, h5, h6, h7]
      .map((x) => (x >>> 0).toString(16).padStart(8, '0'))
      .join('');
  }

  async function hashPassword(password, salt) {
    const payload = `${salt}:${password}`;
    if (global.crypto && global.crypto.subtle && typeof global.crypto.subtle.digest === 'function') {
      try {
        const encoder = new TextEncoder();
        const data = encoder.encode(payload);
        const digest = await global.crypto.subtle.digest('SHA-256', data);
        return Array.from(new Uint8Array(digest))
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('');
      } catch (err) {
        console.warn('Web Crypto fallback triggered:', err);
      }
    }
    return pureJsSha256(payload);
  }

  // =========================================================================
  // USER REGISTRY & SESSION MANAGEMENT
  // =========================================================================
  function getUsers() {
    const map = storage.safeRead(USERS_KEY, {});
    return map && typeof map === 'object' && !Array.isArray(map) ? map : {};
  }

  function saveUsers(map) {
    return storage.safeWrite(USERS_KEY, map);
  }

  function generateRollNo(username) {
    let hash = 0;
    const s = String(username || 'user');
    for (let i = 0; i < s.length; i++) {
      hash = (hash * 31 + s.charCodeAt(i)) % 90000000;
    }
    return `2603${String(10000000 + Math.abs(hash)).slice(-8)}`;
  }

  // =========================================================================
  // ADMIN CREDENTIALS & PASSWORD RESET REQUESTS
  // =========================================================================
  function getAdminRecord() {
    const rec = storage.safeRead(ADMIN_AUTH_KEY, null);
    return rec && typeof rec === 'object' ? rec : null;
  }

  function saveAdminRecord(rec) {
    return storage.safeWrite(ADMIN_AUTH_KEY, rec);
  }

  async function ensureAdminInitialized() {
    const existing = getAdminRecord();
    if (existing && existing.passwordHash && existing.salt) return existing;
    if (adminInitPromise) return adminInitPromise;
    adminInitPromise = (async () => {
      const salt = generateSalt();
      const passwordHash = await hashPassword(DEFAULT_ADMIN_PASSWORD, salt);
      const rec = {
        username: DEFAULT_ADMIN_USERNAME,
        salt,
        passwordHash,
        createdAt: Date.now(),
        updatedAt: null
      };
      saveAdminRecord(rec);
      adminInitPromise = null;
      return rec;
    })();
    return adminInitPromise;
  }

  function isAdmin() {
    return Boolean(currentUserCache && currentUserCache.isAdmin === true);
  }

  async function verifyAdminPassword(password) {
    const rec = await ensureAdminInitialized();
    const computed = await hashPassword(String(password || ''), rec.salt);
    return computed === rec.passwordHash;
  }

  async function updateAdminPassword({ currentPassword, newPassword, confirmNewPassword }) {
    if (!isAdmin()) return { ok: false, error: 'Admin authorization required.' };
    const valid = await verifyAdminPassword(currentPassword);
    if (!valid) return { ok: false, error: 'Current admin password is incorrect.' };
    if (String(newPassword || '').length < 4) {
      return { ok: false, error: 'New admin password must be at least 4 characters long.' };
    }
    if (newPassword !== confirmNewPassword) {
      return { ok: false, error: 'New passwords do not match.' };
    }
    const rec = getAdminRecord();
    const newSalt = generateSalt();
    rec.salt = newSalt;
    rec.passwordHash = await hashPassword(newPassword, newSalt);
    rec.updatedAt = Date.now();
    saveAdminRecord(rec);
    return { ok: true };
  }

  async function resetUserPasswordDirect(username, newPassword) {
    if (!isAdmin()) return { ok: false, error: 'Admin authorization required.' };
    const userKey = String(username || '').trim().toLowerCase();
    const users = getUsers();
    const rec = users[userKey];
    if (!rec) return { ok: false, error: `User "@${userKey}" not found.` };
    if (String(newPassword || '').length < 4) {
      return { ok: false, error: 'Password must be at least 4 characters long.' };
    }
    const newSalt = generateSalt();
    rec.salt = newSalt;
    rec.passwordHash = await hashPassword(newPassword, newSalt);
    saveUsers(users);
    return { ok: true };
  }

  function getResetRequests() {
    const list = storage.safeRead(RESET_REQUESTS_KEY, []);
    return Array.isArray(list) ? list : [];
  }

  function saveResetRequests(list) {
    return storage.safeWrite(RESET_REQUESTS_KEY, Array.isArray(list) ? list : []);
  }

  function createResetRequest({ username, note }) {
    const userKey = String(username || '').trim().toLowerCase();
    if (!userKey) return { ok: false, error: 'Please enter your username.' };
    if (userKey === DEFAULT_ADMIN_USERNAME) {
      return { ok: false, error: 'Admin passwords cannot be reset through the student queue. Update DEFAULT_ADMIN_PASSWORD in js/auth.js if locked out.' };
    }
    const requests = getResetRequests();
    const req = {
      id: NTACBT.uid('rst'),
      username: userKey,
      note: String(note || '').trim().slice(0, 160),
      requestedAt: Date.now(),
      status: 'Pending',
      resetCodeSalt: null,
      resetCodeHash: null,
      displayCode: null,
      approvedAt: null,
      resolvedAt: null,
      usedAt: null,
      tempPasswordApplied: false
    };
    requests.unshift(req);
    saveResetRequests(requests);
    return { ok: true, request: req };
  }

  async function redeemResetCode({ username, code, newPassword, confirmPassword }) {
    const userKey = String(username || '').trim().toLowerCase();
    const cleanCode = String(code || '').trim();
    const pwd = String(newPassword || '');
    const cpwd = String(confirmPassword ?? pwd);

    if (!userKey || !cleanCode) {
      return { ok: false, error: 'Please enter both your username and 6-digit reset code.' };
    }
    if (pwd.length < 4) {
      return { ok: false, error: 'New password must be at least 4 characters long.' };
    }
    if (pwd !== cpwd) {
      return { ok: false, error: 'New passwords do not match.' };
    }

    const requests = getResetRequests();
    const approvedMatches = requests.filter(
      (r) => r.username === userKey && r.status === 'Approved' && r.resetCodeHash && r.resetCodeSalt
    );

    let matchedReq = null;
    for (const r of approvedMatches) {
      const candidateHash = await hashPassword(cleanCode, r.resetCodeSalt);
      if (candidateHash === r.resetCodeHash) {
        matchedReq = r;
        break;
      }
    }

    if (!matchedReq) {
      return { ok: false, error: 'Invalid, expired, or already used reset code for this username.' };
    }

    const users = getUsers();
    const userRec = users[userKey];
    if (!userRec) {
      return { ok: false, error: 'Account record no longer exists.' };
    }

    const newSalt = generateSalt();
    userRec.salt = newSalt;
    userRec.passwordHash = await hashPassword(pwd, newSalt);
    saveUsers(users);

    // Invalidate the one-time reset code immediately
    matchedReq.status = 'Used';
    matchedReq.usedAt = Date.now();
    matchedReq.resolvedAt = Date.now();
    matchedReq.displayCode = null;
    matchedReq.resetCodeHash = null;
    matchedReq.resetCodeSalt = null;
    saveResetRequests(requests);

    return { ok: true, username: userKey };
  }

  function restoreSession() {
    ensureAdminInitialized();
    const sess = storage.safeRead(SESSION_KEY, null);
    if (!sess || !sess.username) {
      currentUserCache = null;
      storage.setActiveUser(null);
      return null;
    }

    if (sess.isAdmin && sess.username === DEFAULT_ADMIN_USERNAME) {
      currentUserCache = {
        username: DEFAULT_ADMIN_USERNAME,
        fullName: 'Administrator',
        targetExam: 'Admin',
        rollNo: 'ADMIN',
        isAdmin: true,
        isGuest: false,
        createdAt: sess.loggedInAt || Date.now()
      };
      storage.setActiveUser(null);
      return currentUserCache;
    }

    if (sess.isGuest) {
      const savedPrefs = storage.safeRead(storage.getUserKeys('guest').prefs, {});
      currentUserCache = {
        username: 'guest',
        fullName: savedPrefs.candidateName || 'Guest Candidate',
        targetExam: savedPrefs.targetExam || 'JEE Main',
        rollNo: savedPrefs.rollNo || 'GUEST-DEMO',
        isAdmin: false,
        isGuest: true,
        createdAt: sess.loggedInAt || Date.now()
      };
      storage.setActiveUser('guest');
      storage.seedUserDefaults('guest');
      return currentUserCache;
    }

    const users = getUsers();
    const record = users[sess.username];
    if (!record) {
      storage.safeRemove(SESSION_KEY);
      currentUserCache = null;
      storage.setActiveUser(null);
      return null;
    }

    currentUserCache = {
      username: record.username,
      fullName: record.fullName,
      targetExam: record.targetExam || 'JEE Main',
      rollNo: record.rollNo || generateRollNo(record.username),
      isAdmin: false,
      isGuest: false,
      createdAt: record.createdAt || Date.now()
    };
    storage.setActiveUser(record.username);
    storage.seedUserDefaults(record.username);
    return currentUserCache;
  }

  function getCurrentUser() {
    return currentUserCache;
  }

  async function register({ fullName, username, password, confirmPassword, targetExam }) {
    const name = String(fullName || '').trim();
    const userKey = String(username || '').trim().toLowerCase();
    const pwd = String(password || '');
    const cpwd = String(confirmPassword ?? pwd);
    const exam = targetExam === 'NEET' ? 'NEET' : 'JEE Main';

    if (name.length < 2) return { ok: false, error: 'Please enter your full name (at least 2 characters).' };
    if (!USERNAME_RE.test(userKey)) {
      return {
        ok: false,
        error: 'Username must be 3–24 characters and use only letters, numbers, dots, underscores, or hyphens.'
      };
    }
    if (userKey === 'guest' || userKey === DEFAULT_ADMIN_USERNAME) {
      return { ok: false, error: `The username "${userKey}" is reserved. Please choose another username.` };
    }
    if (pwd.length < 4) return { ok: false, error: 'Password must be at least 4 characters long.' };
    if (pwd !== cpwd) return { ok: false, error: 'Passwords do not match.' };

    const users = getUsers();
    if (users[userKey]) {
      return { ok: false, error: `Username "@${userKey}" is already taken. Please pick another one.` };
    }

    const salt = generateSalt();
    const passwordHash = await hashPassword(pwd, salt);
    const now = Date.now();
    const rollNo = generateRollNo(userKey);

    users[userKey] = {
      username: userKey,
      fullName: name,
      targetExam: exam,
      rollNo,
      salt,
      passwordHash,
      createdAt: now,
      lastLoginAt: now
    };
    saveUsers(users);

    storage.safeWrite(SESSION_KEY, { username: userKey, isAdmin: false, isGuest: false, loggedInAt: now });
    storage.setActiveUser(userKey);
    storage.seedUserDefaults(userKey);
    storage.savePrefs({ candidateName: name, rollNo, targetExam: exam, username: userKey });

    currentUserCache = {
      username: userKey,
      fullName: name,
      targetExam: exam,
      rollNo,
      isAdmin: false,
      isGuest: false,
      createdAt: now
    };

    return { ok: true, user: currentUserCache };
  }

  async function login({ username, password }) {
    const userKey = String(username || '').trim().toLowerCase();
    const pwd = String(password || '');

    if (!userKey || !pwd) {
      return { ok: false, error: 'Please enter both username and password.' };
    }

    // Reserved Admin Login path
    if (userKey === DEFAULT_ADMIN_USERNAME) {
      const ok = await verifyAdminPassword(pwd);
      if (!ok) return { ok: false, error: 'Invalid admin credentials.' };
      const now = Date.now();
      storage.safeWrite(SESSION_KEY, { username: DEFAULT_ADMIN_USERNAME, isAdmin: true, isGuest: false, loggedInAt: now });
      storage.setActiveUser(null);
      currentUserCache = {
        username: DEFAULT_ADMIN_USERNAME,
        fullName: 'Administrator',
        targetExam: 'Admin',
        rollNo: 'ADMIN',
        isAdmin: true,
        isGuest: false,
        createdAt: now
      };
      return { ok: true, isAdmin: true, user: currentUserCache };
    }

    const users = getUsers();
    const record = users[userKey];
    if (!record) {
      return { ok: false, error: 'Invalid username or password.' };
    }

    const computedHash = await hashPassword(pwd, record.salt);
    if (computedHash !== record.passwordHash) {
      return { ok: false, error: 'Invalid username or password.' };
    }

    const now = Date.now();
    record.lastLoginAt = now;
    saveUsers(users);

    storage.safeWrite(SESSION_KEY, { username: userKey, isAdmin: false, isGuest: false, loggedInAt: now });
    storage.setActiveUser(userKey);
    storage.seedUserDefaults(userKey);

    currentUserCache = {
      username: record.username,
      fullName: record.fullName,
      targetExam: record.targetExam || 'JEE Main',
      rollNo: record.rollNo || generateRollNo(record.username),
      isAdmin: false,
      isGuest: false,
      createdAt: record.createdAt || now
    };

    return { ok: true, isAdmin: false, user: currentUserCache };
  }

  function loginAsGuest() {
    const now = Date.now();
    storage.safeWrite(SESSION_KEY, { username: 'guest', isGuest: true, loggedInAt: now });
    storage.setActiveUser('guest');
    storage.seedUserDefaults('guest');
    const savedPrefs = storage.safeRead(storage.getUserKeys('guest').prefs, {});
    currentUserCache = {
      username: 'guest',
      fullName: savedPrefs.candidateName || 'Guest Candidate',
      targetExam: savedPrefs.targetExam || 'JEE Main',
      rollNo: savedPrefs.rollNo || 'GUEST-DEMO',
      isGuest: true,
      createdAt: now
    };
    return currentUserCache;
  }

  function logout() {
    if (NTACBT.cbt?.isExamActive?.()) {
      NTACBT.cbt.detachTimerForNavigation();
    }
    storage.safeRemove(SESSION_KEY);
    currentUserCache = null;
    storage.setActiveUser(null);
    authScreenTab = 'login';
    authErrorMsg = '';
    NTACBT.app.showAuth();
    showToast('Signed out securely. Your tests and progress are saved.', 'info');
  }

  function updateProfile({ fullName, targetExam, rollNo }) {
    if (!currentUserCache) return { ok: false, error: 'Not logged in.' };
    const name = String(fullName || '').trim();
    if (name.length < 2) return { ok: false, error: 'Display name must be at least 2 characters.' };
    const exam = targetExam === 'NEET' ? 'NEET' : 'JEE Main';
    const roll = String(rollNo || '').trim() || currentUserCache.rollNo;

    if (!currentUserCache.isGuest) {
      const users = getUsers();
      const rec = users[currentUserCache.username];
      if (rec) {
        rec.fullName = name;
        rec.targetExam = exam;
        rec.rollNo = roll;
        saveUsers(users);
      }
    }

    currentUserCache.fullName = name;
    currentUserCache.targetExam = exam;
    currentUserCache.rollNo = roll;
    storage.savePrefs({ candidateName: name, targetExam: exam, rollNo: roll });
    return { ok: true, user: currentUserCache };
  }

  async function changePassword({ currentPassword, newPassword, confirmNewPassword }) {
    if (!currentUserCache || currentUserCache.isGuest) {
      return { ok: false, error: 'Password changes are not available in Guest mode.' };
    }
    const users = getUsers();
    const rec = users[currentUserCache.username];
    if (!rec) return { ok: false, error: 'Account record not found.' };

    const curHash = await hashPassword(String(currentPassword || ''), rec.salt);
    if (curHash !== rec.passwordHash) {
      return { ok: false, error: 'Current password is incorrect.' };
    }
    if (String(newPassword || '').length < 4) {
      return { ok: false, error: 'New password must be at least 4 characters long.' };
    }
    if (newPassword !== confirmNewPassword) {
      return { ok: false, error: 'New passwords do not match.' };
    }

    const newSalt = generateSalt();
    rec.salt = newSalt;
    rec.passwordHash = await hashPassword(newPassword, newSalt);
    saveUsers(users);
    return { ok: true };
  }

  function deleteCurrentAccount() {
    if (!currentUserCache) return;
    const username = currentUserCache.username;
    const isGuest = currentUserCache.isGuest;

    if (NTACBT.cbt?.isExamActive?.()) {
      NTACBT.cbt.detachTimerForNavigation();
    }

    storage.clearUserNamespace(username);
    if (!isGuest) {
      const users = getUsers();
      delete users[username];
      saveUsers(users);
    }

    storage.safeRemove(SESSION_KEY);
    currentUserCache = null;
    storage.setActiveUser(null);
    authScreenTab = 'login';
    authErrorMsg = '';
    NTACBT.app.showAuth();
    showToast(isGuest ? 'Guest data cleared.' : `Account "@${username}" deleted.`, 'info');
  }

  function exportAccountData() {
    if (!currentUserCache) return;
    const payload = {
      format: 'nta-cbt-user-backup',
      version: 1,
      exportedAt: Date.now(),
      profile: {
        username: currentUserCache.username,
        fullName: currentUserCache.fullName,
        targetExam: currentUserCache.targetExam,
        rollNo: currentUserCache.rollNo
      },
      tests: storage.getTests(),
      history: storage.getResults()
    };
    const fname = `nta-cbt-backup-${slugify(currentUserCache.username)}.json`;
    downloadFile(fname, JSON.stringify(payload, null, 2));
    showToast('Personal backup JSON exported!', 'success');
  }

  function importAccountData(parsed) {
    if (!parsed || typeof parsed !== 'object') {
      return { ok: false, error: 'Invalid backup JSON file.' };
    }

    // Accept full account backup, a single test object, or an array of questions
    if (parsed.format === 'nta-cbt-user-backup' || Array.isArray(parsed.tests) || Array.isArray(parsed.history)) {
      const { addedTests, addedHistory } = storage.mergeTestsAndHistory(parsed.tests || [], parsed.history || []);
      return { ok: true, addedTests, addedHistory };
    }

    if (Array.isArray(parsed.questions)) {
      const { addedTests } = storage.mergeTestsAndHistory([parsed], []);
      return { ok: true, addedTests, addedHistory: 0 };
    }

    return { ok: false, error: 'Unrecognized backup format. Export a backup from Profile -> Backup & Data first.' };
  }

  // =========================================================================
  // AUTHENTICATION SCREEN UI (Login / Sign Up Gate)
  // =========================================================================
  function renderAuthView() {
    const root = document.getElementById('view-auth');
    if (!root) return;

    const existingCount = Object.keys(getUsers()).length;
    const isSignup = authScreenTab === 'signup';
    const isAdminTab = authScreenTab === 'admin';

    root.innerHTML = `
      <div class="auth-page">
        <div class="auth-shell">
          <!-- Brand Info Panel -->
          <div class="auth-brand-panel">
            <div class="auth-brand-badge">NTA CBT</div>
            <h1 class="auth-brand-title">JEE Main &amp; NEET Exam Simulator</h1>
            <p class="auth-brand-desc">
              Practice in an exact replica of the official NTA Computer-Based Test interface — completely offline &amp; private on your device.
            </p>
            <ul class="auth-feature-list">
              <li><strong>Isolated User Workspaces:</strong> Each student gets a private test library, active timer, and scorecard history.</li>
              <li><strong>SHA-256 Password Hashing:</strong> Passwords are salted and hashed with Web Crypto before saving to local storage.</li>
              <li><strong>KaTeX &amp; Bulk Import:</strong> Sharp LaTeX math, diagrams, numerical keypad, and JSON/CSV bank support.</li>
              <li><strong>Backup &amp; Restore:</strong> Export your personal account data anytime to move across browsers.</li>
            </ul>
            ${
              existingCount > 0
                ? `<div class="auth-device-note">${existingCount} local account${existingCount === 1 ? '' : 's'} registered on this device.</div>`
                : `<div class="auth-device-note">Create a free local account to keep your mock tests and analytics organized.</div>`
            }
          </div>

          <!-- Login / Sign Up / Admin Card -->
          <div class="auth-card">
            ${
              isAdminTab
                ? `
              <div class="admin-login-banner">
                <strong>Developer / Admin Access</strong>
                <span>Sign in with the reserved administrator account to manage users &amp; reset requests.</span>
              </div>
            `
                : `
              <div class="auth-tabs" role="tablist">
                <button type="button" class="auth-tab ${!isSignup ? 'active' : ''}" data-auth-tab="login" role="tab">Login</button>
                <button type="button" class="auth-tab ${isSignup ? 'active' : ''}" data-auth-tab="signup" role="tab">Sign Up</button>
              </div>
            `
            }

            <div id="auth-error-box" class="auth-error ${authErrorMsg ? '' : 'hidden'}" role="alert">${escapeHtml(authErrorMsg)}</div>

            ${
              isAdminTab
                ? `
              <form id="auth-admin-form" class="auth-form" novalidate>
                <div class="form-group">
                  <label class="form-label" for="adm-login-user">Admin Username</label>
                  <input type="text" class="form-control" id="adm-login-user" value="${escapeHtml(DEFAULT_ADMIN_USERNAME)}" autocomplete="username" required />
                </div>

                <div class="form-group">
                  <label class="form-label" for="adm-login-pass">Admin Password</label>
                  <div class="password-wrap">
                    <input type="password" class="form-control" id="adm-login-pass" placeholder="Enter admin password" autocomplete="current-password" required />
                    <button type="button" class="pwd-toggle" data-toggle-pwd="adm-login-pass" title="Show/Hide password">Show</button>
                  </div>
                </div>

                <button type="submit" class="btn btn-primary btn-lg auth-submit-btn">Sign In as Admin</button>
              </form>

              <div class="auth-aux-links" style="justify-content:center; margin-top:16px;">
                <button type="button" class="auth-text-link" data-auth-tab="login">&larr; Back to Student Login</button>
              </div>
            `
                : isSignup
                  ? `
              <form id="auth-signup-form" class="auth-form" novalidate>
                <div class="form-group">
                  <label class="form-label" for="su-name">Full Name</label>
                  <input type="text" class="form-control" id="su-name" placeholder="e.g. Aarav Sharma" autocomplete="name" required />
                </div>

                <div class="form-group">
                  <label class="form-label" for="su-username">Username <span class="form-hint">(unique, case-insensitive)</span></label>
                  <input type="text" class="form-control" id="su-username" placeholder="e.g. aarav_jee" autocomplete="username" required />
                </div>

                <div class="auth-row-2">
                  <div class="form-group">
                    <label class="form-label" for="su-password">Password</label>
                    <div class="password-wrap">
                      <input type="password" class="form-control" id="su-password" placeholder="Min. 4 characters" autocomplete="new-password" required />
                      <button type="button" class="pwd-toggle" data-toggle-pwd="su-password" title="Show/Hide password">Show</button>
                    </div>
                  </div>

                  <div class="form-group">
                    <label class="form-label" for="su-confirm">Confirm Password</label>
                    <input type="password" class="form-control" id="su-confirm" placeholder="Repeat password" autocomplete="new-password" required />
                  </div>
                </div>

                <div class="form-group">
                  <label class="form-label" for="su-exam">Target Exam <span class="form-hint">(optional)</span></label>
                  <select class="form-control" id="su-exam">
                    <option value="JEE Main">JEE Main (Physics, Chemistry, Mathematics)</option>
                    <option value="NEET">NEET (Physics, Chemistry, Botany, Zoology)</option>
                  </select>
                </div>

                <button type="submit" class="btn btn-primary btn-lg auth-submit-btn">Create Account</button>
              </form>
            `
                  : `
              <form id="auth-login-form" class="auth-form" novalidate>
                <div class="form-group">
                  <label class="form-label" for="li-username">Username</label>
                  <input type="text" class="form-control" id="li-username" placeholder="Enter your username" autocomplete="username" required />
                </div>

                <div class="form-group">
                  <label class="form-label" for="li-password">Password</label>
                  <div class="password-wrap">
                    <input type="password" class="form-control" id="li-password" placeholder="Enter your password" autocomplete="current-password" required />
                    <button type="button" class="pwd-toggle" data-toggle-pwd="li-password" title="Show/Hide password">Show</button>
                  </div>
                </div>

                <button type="submit" class="btn btn-primary btn-lg auth-submit-btn">Sign In</button>
              </form>

              <div class="auth-aux-links">
                <button type="button" class="auth-text-link" id="btn-forgot-pwd">Forgot Password?</button>
                <button type="button" class="auth-text-link" id="btn-have-reset-code">Have a reset code?</button>
              </div>
            `
            }

            ${
              !isAdminTab
                ? `
              <div class="auth-divider"><span>or</span></div>

              <button type="button" class="btn btn-secondary auth-guest-btn" id="btn-auth-guest">
                Continue as Guest
              </button>
              <p class="auth-guest-hint">
                Guest mode uses a temporary local workspace with demo tests pre-loaded.
              </p>

              <div class="auth-admin-footer">
                <button type="button" class="auth-admin-link" data-auth-tab="admin">Admin Login</button>
              </div>
            `
                : ''
            }
          </div>
        </div>
      </div>
    `;

    bindAuthEvents(root);
  }

  function setAuthError(msg) {
    authErrorMsg = msg || '';
    const box = document.getElementById('auth-error-box');
    if (!box) return;
    box.textContent = authErrorMsg;
    box.classList.toggle('hidden', !authErrorMsg);
  }

  function bindAuthEvents(root) {
    root.querySelectorAll('[data-auth-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        authScreenTab = btn.dataset.authTab;
        authErrorMsg = '';
        renderAuthView();
      });
    });

    root.querySelectorAll('[data-toggle-pwd]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const inp = document.getElementById(btn.dataset.togglePwd);
        if (!inp) return;
        const showing = inp.type === 'text';
        inp.type = showing ? 'password' : 'text';
        btn.textContent = showing ? 'Show' : 'Hide';
      });
    });

    const loginForm = root.querySelector('#auth-login-form');
    if (loginForm) {
      loginForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        setAuthError('');
        const res = await login({
          username: root.querySelector('#li-username').value,
          password: root.querySelector('#li-password').value
        });
        if (!res.ok) {
          setAuthError(res.error);
          return;
        }
        showToast(`Welcome back, ${res.user.fullName}!`, 'success');
        NTACBT.app.onUserAuthenticated();
      });
    }

    const signupForm = root.querySelector('#auth-signup-form');
    if (signupForm) {
      signupForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        setAuthError('');
        const res = await register({
          fullName: root.querySelector('#su-name').value,
          username: root.querySelector('#su-username').value,
          password: root.querySelector('#su-password').value,
          confirmPassword: root.querySelector('#su-confirm').value,
          targetExam: root.querySelector('#su-exam').value
        });
        if (!res.ok) {
          setAuthError(res.error);
          return;
        }
        showToast(`Account created! Welcome, ${res.user.fullName}.`, 'success');
        NTACBT.app.onUserAuthenticated();
      });
    }

    const adminForm = root.querySelector('#auth-admin-form');
    if (adminForm) {
      adminForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        setAuthError('');
        const u = root.querySelector('#adm-login-user').value.trim().toLowerCase();
        if (u !== DEFAULT_ADMIN_USERNAME) {
          setAuthError('Invalid admin credentials.');
          return;
        }
        const res = await login({
          username: u,
          password: root.querySelector('#adm-login-pass').value
        });
        if (!res.ok) {
          setAuthError(res.error);
          return;
        }
        showToast('Signed in to Developer / Admin Console.', 'success');
        NTACBT.app.onUserAuthenticated();
      });
    }

    root.querySelector('#btn-forgot-pwd')?.addEventListener('click', openForgotPasswordModal);
    root.querySelector('#btn-have-reset-code')?.addEventListener('click', () => openResetCodeModal(''));

    root.querySelector('#btn-auth-guest')?.addEventListener('click', () => {
      loginAsGuest();
      showToast('Continuing in Guest Mode.', 'info');
      NTACBT.app.onUserAuthenticated();
    });
  }

  function openForgotPasswordModal() {
    openModal({
      title: 'Forgot Password — Request Reset',
      size: 'sm',
      bodyHtml: `
        <div id="fp-err" class="auth-error hidden" style="margin-bottom:10px;"></div>
        <div id="fp-form-wrap">
          <p style="margin-top:0; font-size:13.5px; color:var(--text-muted);">
            Submit a reset request to the administrator. Once approved, you will receive a one-time 6-digit reset code.
          </p>
          <form id="fp-request-form" class="auth-form" novalidate>
            <div class="form-group">
              <label class="form-label" for="fp-username">Username</label>
              <input type="text" class="form-control" id="fp-username" placeholder="e.g. aarav_jee" autocomplete="username" required />
            </div>
            <div class="form-group">
              <label class="form-label" for="fp-note">Contact Note <span class="form-hint">(optional — email/phone)</span></label>
              <input type="text" class="form-control" id="fp-note" placeholder="e.g. name@example.com or phone" maxlength="160" />
            </div>
            <button type="submit" class="btn btn-primary" style="width:100%;">Submit Reset Request</button>
          </form>
        </div>
        <div id="fp-success-wrap" class="hidden" style="text-align:center; padding:8px 0;">
          <div style="font-size:32px; color:var(--nta-green); margin-bottom:8px;">&#10003;</div>
          <p style="margin:0 0 12px; font-weight:600; font-size:14.5px; color:var(--text-main);">
            Reset request submitted. Please contact the administrator to receive your temporary reset code.
          </p>
          <button type="button" class="btn btn-outline-primary btn-sm" id="fp-open-code-btn">Have a reset code already?</button>
        </div>
      `,
      footerHtml: `<button type="button" class="btn btn-secondary" id="fp-close-btn">Close</button>`,
      onMount: ({ bodyEl, close }) => {
        document.getElementById('fp-close-btn').addEventListener('click', close);
        const form = bodyEl.querySelector('#fp-request-form');
        const errEl = bodyEl.querySelector('#fp-err');
        let lastUsername = '';

        form.addEventListener('submit', (e) => {
          e.preventDefault();
          errEl.classList.add('hidden');
          const res = createResetRequest({
            username: bodyEl.querySelector('#fp-username').value,
            note: bodyEl.querySelector('#fp-note').value
          });
          if (!res.ok) {
            errEl.textContent = res.error;
            errEl.classList.remove('hidden');
            return;
          }
          lastUsername = res.request.username;
          bodyEl.querySelector('#fp-form-wrap').classList.add('hidden');
          bodyEl.querySelector('#fp-success-wrap').classList.remove('hidden');
        });

        bodyEl.querySelector('#fp-open-code-btn').addEventListener('click', () => {
          close();
          openResetCodeModal(lastUsername);
        });
      }
    });
  }

  function openResetCodeModal(prefillUsername = '') {
    openModal({
      title: 'Reset Password with One-Time Code',
      size: 'sm',
      bodyHtml: `
        <div id="rc-err" class="auth-error hidden" style="margin-bottom:10px;"></div>
        <form id="rc-redeem-form" class="auth-form" novalidate>
          <div class="form-group">
            <label class="form-label" for="rc-username">Username</label>
            <input type="text" class="form-control" id="rc-username" value="${escapeHtml(prefillUsername)}" placeholder="Enter your username" autocomplete="username" required />
          </div>
          <div class="form-group">
            <label class="form-label" for="rc-code">6-Digit Reset Code</label>
            <input type="text" class="form-control" id="rc-code" placeholder="e.g. 482910" maxlength="6" inputmode="numeric" autocomplete="one-time-code" style="font-family:var(--font-mono); letter-spacing:3px; font-size:16px; font-weight:700;" required />
          </div>
          <div class="form-group">
            <label class="form-label" for="rc-new-pwd">New Password (min. 4 characters)</label>
            <input type="password" class="form-control" id="rc-new-pwd" placeholder="Enter new password" autocomplete="new-password" required />
          </div>
          <div class="form-group">
            <label class="form-label" for="rc-conf-pwd">Confirm New Password</label>
            <input type="password" class="form-control" id="rc-conf-pwd" placeholder="Repeat new password" autocomplete="new-password" required />
          </div>
          <button type="submit" class="btn btn-success" style="width:100%;">Set New Password</button>
        </form>
      `,
      footerHtml: `<button type="button" class="btn btn-secondary" id="rc-close-btn">Cancel</button>`,
      onMount: ({ bodyEl, close }) => {
        document.getElementById('rc-close-btn').addEventListener('click', close);
        const form = bodyEl.querySelector('#rc-redeem-form');
        const errEl = bodyEl.querySelector('#rc-err');

        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          errEl.classList.add('hidden');
          const res = await redeemResetCode({
            username: bodyEl.querySelector('#rc-username').value,
            code: bodyEl.querySelector('#rc-code').value,
            newPassword: bodyEl.querySelector('#rc-new-pwd').value,
            confirmPassword: bodyEl.querySelector('#rc-conf-pwd').value
          });
          if (!res.ok) {
            errEl.textContent = res.error;
            errEl.classList.remove('hidden');
            return;
          }
          close();
          showToast(`Password reset successful for @${res.username}! You can now sign in.`, 'success', 4500);
          authScreenTab = 'login';
          renderAuthView();
          const liUser = document.getElementById('li-username');
          if (liUser) liUser.value = res.username;
        });
      }
    });
  }

  // =========================================================================
  // PROFILE / SETTINGS MODAL (with Password, Backup Export/Import, Delete)
  // =========================================================================
  function openProfileModal(onUpdated) {
    const user = getCurrentUser();
    if (!user) return;
    let activeTab = 'profile'; // 'profile' | 'password' | 'data'
    const initials = (user.fullName || 'C')
      .split(/\s+/)
      .map((s) => s[0])
      .join('')
      .slice(0, 2)
      .toUpperCase();

    const renderBody = () => {
      const legacyExists = storage.hasLegacyData();
      const testsCount = storage.getTests().length;
      const historyCount = storage.getResults().length;

      return `
        <div class="profile-hero">
          <div class="profile-avatar-lg">${escapeHtml(initials)}</div>
          <div style="min-width:0; flex:1;">
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
              <strong style="font-size:17px;">${escapeHtml(user.fullName)}</strong>
              <span class="chip ${user.isGuest ? 'chip-amber' : 'chip-blue'}">${user.isGuest ? 'Guest Mode' : `@${escapeHtml(user.username)}`}</span>
              <span class="chip ${user.targetExam === 'NEET' ? 'chip-green' : 'chip-blue'}">${escapeHtml(user.targetExam)}</span>
            </div>
            <div class="form-hint" style="margin-top:3px;">
              ${user.isGuest ? 'Temporary local workspace' : `Member since ${escapeHtml(formatDateTime(user.createdAt))}`}
              &bull; ${testsCount} tests &bull; ${historyCount} attempts saved
            </div>
          </div>
        </div>

        <div class="tab-strip" style="margin:14px 0 16px; width:100%;">
          <button type="button" class="tab-btn ${activeTab === 'profile' ? 'active' : ''}" data-pm-tab="profile" style="flex:1;">Profile</button>
          ${!user.isGuest ? `<button type="button" class="tab-btn ${activeTab === 'password' ? 'active' : ''}" data-pm-tab="password" style="flex:1;">Password</button>` : ''}
          <button type="button" class="tab-btn ${activeTab === 'data' ? 'active' : ''}" data-pm-tab="data" style="flex:1;">Backup &amp; Data</button>
        </div>

        <div id="pm-err" class="auth-error hidden" style="margin-bottom:12px;"></div>

        ${
          activeTab === 'profile'
            ? `
          <div class="form-grid">
            <div class="form-group col-12">
              <label class="form-label" for="pm-fullname">Full Name (Displayed on CBT Header &amp; Reports)</label>
              <input type="text" class="form-control" id="pm-fullname" value="${escapeHtml(user.fullName)}" />
            </div>
            <div class="form-group col-6">
              <label class="form-label" for="pm-exam">Target Exam</label>
              <select class="form-control" id="pm-exam">
                <option value="JEE Main" ${user.targetExam === 'JEE Main' ? 'selected' : ''}>JEE Main</option>
                <option value="NEET" ${user.targetExam === 'NEET' ? 'selected' : ''}>NEET</option>
              </select>
            </div>
            <div class="form-group col-6">
              <label class="form-label" for="pm-roll">Roll / Application No.</label>
              <input type="text" class="form-control" id="pm-roll" value="${escapeHtml(user.rollNo)}" />
            </div>
            <div class="col-12" style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-top:6px; flex-wrap:wrap;">
              ${user.isGuest ? `<button type="button" class="btn btn-outline-primary btn-sm" id="pm-switch-signup">Create Full Account</button>` : '<span></span>'}
              <button type="button" class="btn btn-primary" id="pm-save-profile">Save Changes</button>
            </div>
          </div>
        `
            : activeTab === 'password'
              ? `
          <div class="form-grid">
            <div class="form-group col-12">
              <label class="form-label" for="pm-cur-pwd">Current Password</label>
              <input type="password" class="form-control" id="pm-cur-pwd" autocomplete="current-password" />
            </div>
            <div class="form-group col-6">
              <label class="form-label" for="pm-new-pwd">New Password (min. 4 chars)</label>
              <input type="password" class="form-control" id="pm-new-pwd" autocomplete="new-password" />
            </div>
            <div class="form-group col-6">
              <label class="form-label" for="pm-conf-pwd">Confirm New Password</label>
              <input type="password" class="form-control" id="pm-conf-pwd" autocomplete="new-password" />
            </div>
            <div class="col-12" style="display:flex; justify-content:flex-end; margin-top:6px;">
              <button type="button" class="btn btn-primary" id="pm-save-pwd">Update Password</button>
            </div>
          </div>
        `
              : `
          <div class="backup-section">
            <h4 style="margin:0 0 6px;">Personal Account Backup</h4>
            <p class="form-hint" style="margin:0 0 10px;">
              Download your tests library and attempt history as JSON (password hash is excluded), or import a backup file into <strong>@${escapeHtml(user.username)}</strong>.
            </p>
            <div style="display:flex; gap:8px; flex-wrap:wrap;">
              <button type="button" class="btn btn-outline-primary btn-sm" id="pm-export-data">Export My Data (JSON)</button>
              <button type="button" class="btn btn-secondary btn-sm" id="pm-import-data">Import My Data</button>
              <input type="file" id="pm-import-file" accept=".json,application/json" class="hidden" />
            </div>
          </div>

          ${
            legacyExists
              ? `
            <div class="backup-section" style="border-color:#f5cb78; background:#fffaf0;">
              <h4 style="margin:0 0 6px; color:#7c4a03;">Legacy Single-User Data Detected</h4>
              <p class="form-hint" style="margin:0 0 10px; color:#6b5328;">
                Earlier tests/history from before multi-user mode were found in this browser. Import them safely into <strong>@${escapeHtml(user.username)}</strong>?
              </p>
              <button type="button" class="btn btn-warning btn-sm" id="pm-import-legacy">Import Legacy Data</button>
            </div>
          `
              : ''
          }

          <div class="backup-section danger-zone">
            <h4 style="margin:0 0 6px; color:var(--nta-red);">${user.isGuest ? 'Clear Guest Workspace' : 'Delete Account'}</h4>
            <p class="form-hint" style="margin:0 0 10px;">
              ${
                user.isGuest
                  ? 'Removes all tests, history, and active exam data stored in Guest mode and returns to the login screen.'
                  : `Permanently deletes <strong>@${escapeHtml(user.username)}</strong> along with all saved tests, history, and active sessions in this browser.`
              }
            </p>
            <button type="button" class="btn btn-danger btn-sm" id="pm-delete-acct">
              ${user.isGuest ? 'Clear Guest Data & Exit' : 'Delete My Account'}
            </button>
          </div>
        `
        }
      `;
    };

    const mountHandlers = (bodyEl, close) => {
      const showErr = (msg) => {
        const el = bodyEl.querySelector('#pm-err');
        if (!el) return;
        el.textContent = msg || '';
        el.classList.toggle('hidden', !msg);
      };

      bodyEl.querySelectorAll('[data-pm-tab]').forEach((btn) => {
        btn.addEventListener('click', () => {
          activeTab = btn.dataset.pmTab;
          bodyEl.innerHTML = renderBody();
          mountHandlers(bodyEl, close);
        });
      });

      const saveProfBtn = bodyEl.querySelector('#pm-save-profile');
      if (saveProfBtn) {
        saveProfBtn.addEventListener('click', () => {
          const res = updateProfile({
            fullName: bodyEl.querySelector('#pm-fullname').value,
            targetExam: bodyEl.querySelector('#pm-exam').value,
            rollNo: bodyEl.querySelector('#pm-roll').value
          });
          if (!res.ok) {
            showErr(res.error);
            return;
          }
          showToast('Profile updated!', 'success');
          if (typeof onUpdated === 'function') onUpdated();
          close();
        });
      }

      const switchSignup = bodyEl.querySelector('#pm-switch-signup');
      if (switchSignup) {
        switchSignup.addEventListener('click', () => {
          close();
          logout();
          authScreenTab = 'signup';
          renderAuthView();
        });
      }

      const savePwdBtn = bodyEl.querySelector('#pm-save-pwd');
      if (savePwdBtn) {
        savePwdBtn.addEventListener('click', async () => {
          showErr('');
          const res = await changePassword({
            currentPassword: bodyEl.querySelector('#pm-cur-pwd').value,
            newPassword: bodyEl.querySelector('#pm-new-pwd').value,
            confirmNewPassword: bodyEl.querySelector('#pm-conf-pwd').value
          });
          if (!res.ok) {
            showErr(res.error);
            return;
          }
          showToast('Password updated securely (SHA-256).', 'success');
          close();
        });
      }

      const expBtn = bodyEl.querySelector('#pm-export-data');
      if (expBtn) expBtn.addEventListener('click', exportAccountData);

      const impBtn = bodyEl.querySelector('#pm-import-data');
      const impFile = bodyEl.querySelector('#pm-import-file');
      if (impBtn && impFile) {
        impBtn.addEventListener('click', () => impFile.click());
        impFile.addEventListener('change', (e) => {
          const file = e.target.files?.[0];
          if (!file) return;
          const reader = new FileReader();
          reader.onload = () => {
            try {
              const parsed = JSON.parse(String(reader.result));
              const res = importAccountData(parsed);
              if (!res.ok) {
                showErr(res.error);
              } else {
                showToast(`Imported ${res.addedTests} test(s) and ${res.addedHistory} attempt(s).`, 'success');
                if (typeof onUpdated === 'function') onUpdated();
                bodyEl.innerHTML = renderBody();
                mountHandlers(bodyEl, close);
              }
            } catch (err) {
              showErr(`Invalid JSON file: ${err.message}`);
            }
          };
          reader.readAsText(file);
          impFile.value = '';
        });
      }

      const legacyBtn = bodyEl.querySelector('#pm-import-legacy');
      if (legacyBtn) {
        legacyBtn.addEventListener('click', () => {
          const snap = storage.getLegacySnapshot();
          const { addedTests, addedHistory } = storage.mergeTestsAndHistory(snap.tests, snap.history);
          storage.clearLegacyData();
          showToast(`Migrated ${addedTests} test(s) and ${addedHistory} attempt(s) into @${user.username}.`, 'success');
          if (typeof onUpdated === 'function') onUpdated();
          bodyEl.innerHTML = renderBody();
          mountHandlers(bodyEl, close);
        });
      }

      const delBtn = bodyEl.querySelector('#pm-delete-acct');
      if (delBtn) {
        delBtn.addEventListener('click', async () => {
          const ok = await confirmDialog({
            title: user.isGuest ? 'Clear Guest Data?' : `Delete "@${user.username}"?`,
            message: user.isGuest
              ? 'All temporary tests and history in Guest mode will be erased.'
              : 'This will permanently delete your account, custom tests, active exam progress, and attempt history from this browser.',
            confirmLabel: user.isGuest ? 'Clear & Exit' : 'Delete Account',
            danger: true
          });
          if (ok) deleteCurrentAccount();
        });
      }
    };

    openModal({
      title: 'User Profile & Account Settings',
      size: 'md',
      bodyHtml: renderBody(),
      footerHtml: `<button type="button" class="btn btn-secondary" id="pm-close-btn">Close</button>`,
      onMount: ({ bodyEl, close }) => {
        document.getElementById('pm-close-btn').addEventListener('click', close);
        mountHandlers(bodyEl, close);
      }
    });
  }

  NTACBT.auth = {
    restoreSession,
    getCurrentUser,
    isAdmin,
    ensureAdminInitialized,
    getAdminRecord,
    updateAdminPassword,
    resetUserPasswordDirect,
    getUsers,
    saveUsers,
    getResetRequests,
    saveResetRequests,
    createResetRequest,
    redeemResetCode,
    hashPassword,
    generateSalt,
    register,
    login,
    loginAsGuest,
    logout,
    updateProfile,
    changePassword,
    deleteCurrentAccount,
    exportAccountData,
    importAccountData,
    renderAuthView,
    openProfileModal,
    openForgotPasswordModal,
    openResetCodeModal
  };
})(window);
