(() => {
  'use strict';

  // =========================================================================
  // 1. STATE & CONFIGURATION
  // =========================================================================
  const state = {
    isFirebaseReady: false,
    auth: null,
    db: null,
    user: null, // { uid, name, email }
    incomes: [],
    expenses: [],
    debts: [],
    debtPayments: [],
    unsubscribes: [],
    activeView: 'dashboard',
    dashAllTime: false,
  };

  const LOCAL_USERS_KEY = 'niagix_dk_local_users_v1';
  const LOCAL_SESSION_KEY = 'niagix_dk_local_session_v1';
  const LOCAL_DATA_PREFIX = 'niagix_dk_data_v1_';
  const VIEW_MODE_KEY = 'niagix_dk_view_mode_v1';

  // =========================================================================
  // 2. HELPERS
  // =========================================================================
  const $ = (id) => document.getElementById(id);

  function todayISO() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function currentMonthISO() {
    return todayISO().slice(0, 7);
  }

  function formatRM(val) {
    const num = Number(val) || 0;
    return 'RM ' + num.toLocaleString('en-MY', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }

  function formatDateMY(iso) {
    if (!iso) return '-';
    const parts = iso.split('-');
    if (parts.length !== 3) return iso;
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }

  function escapeHTML(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function uid() {
    return 'ngx_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
  }

  function showToast(message, type = 'info') {
    const container = $('toastContainer');
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = message;
    container.appendChild(el);
    setTimeout(() => {
      el.remove();
    }, 3400);
  }

  function setAuthMessage(msg, type = 'error') {
    const el = $('authMessage');
    if (!msg) {
      el.className = 'auth-message hidden';
      el.textContent = '';
      return;
    }
    el.className = `auth-message ${type}`;
    el.textContent = msg;
  }

  function isFirebaseConfigured() {
    const cfg = window.NIAGIX_FIREBASE_CONFIG;
    return (
      cfg &&
      cfg.apiKey &&
      !cfg.apiKey.includes('YOUR_FIREBASE') &&
      cfg.projectId &&
      !cfg.projectId.includes('YOUR_PROJECT')
    );
  }

  // =========================================================================
  // 3. INITIALIZATION (FIREBASE OR LOCAL DEMO)
  // =========================================================================
  function initApp() {
    setDefaultDates();
    bindViewModeEvents();
    bindAuthEvents();
    bindNavEvents();
    bindIncomeEvents();
    bindExpenseEvents();
    bindDebtEvents();
    bindReportEvents();

    if (isFirebaseConfigured() && typeof firebase !== 'undefined') {
      try {
        if (!firebase.apps.length) {
          firebase.initializeApp(window.NIAGIX_FIREBASE_CONFIG);
        }
        state.auth = firebase.auth();
        state.db = firebase.firestore();
        state.isFirebaseReady = true;

        updateCloudStatusUI(true);

        state.auth.onAuthStateChanged(async (fbUser) => {
          if (fbUser) {
            await handleSignedInUser({
              uid: fbUser.uid,
              name: fbUser.displayName || fbUser.email.split('@')[0],
              email: fbUser.email,
            });
          } else {
            handleSignedOut();
          }
        });
      } catch (err) {
        console.error('Firebase init error:', err);
        activateLocalMode('Ralat Firebase — mod tempatan aktif');
      }
    } else {
      activateLocalMode('Mod Demo Tempatan (Isi firebase-config.js untuk Cloud Sync)');
    }
  }

  function updateCloudStatusUI(isCloud, customText) {
    const pill = $('cloudStatusPill');
    const txt = $('cloudStatusText');
    const headerSub = $('headerSyncStatus');
    if (isCloud) {
      pill.classList.remove('local');
      txt.textContent = customText || '☁️ Cloud Sync Aktif (Firebase)';
      headerSub.textContent = '☁️ Cloud Sync Aktif';
    } else {
      pill.classList.add('local');
      txt.textContent = customText || '💾 Mod Demo Tempatan';
      headerSub.textContent = '💾 Simpanan Tempatan (Demo)';
    }
  }

  function activateLocalMode(label) {
    state.isFirebaseReady = false;
    updateCloudStatusUI(false, label);
    const savedSession = localStorage.getItem(LOCAL_SESSION_KEY);
    if (savedSession) {
      try {
        const user = JSON.parse(savedSession);
        if (user && user.uid) {
          handleSignedInUser(user);
          return;
        }
      } catch (_) {
        localStorage.removeItem(LOCAL_SESSION_KEY);
      }
    }
    handleSignedOut();
  }

  function setDefaultDates() {
    const today = todayISO();
    const month = currentMonthISO();
    $('dashMonthFilter').value = month;
    $('incomeDate').value = today;
    $('incomeFilterMonth').value = '';
    $('expenseDate').value = today;
    $('expenseFilterMonth').value = month;
    $('debtStartDate').value = today;
    $('payDate').value = today;
    $('reportMonth').value = month;
    $('reportYear').value = new Date().getFullYear();
    $('reportFromDate').value = month + '-01';
    $('reportToDate').value = today;
  }

  // =========================================================================
  // 4. AUTHENTICATION HANDLERS
  // =========================================================================
  function bindAuthEvents() {
    $('tabLoginBtn').addEventListener('click', () => switchAuthTab('login'));
    $('tabRegisterBtn').addEventListener('click', () => switchAuthTab('register'));

    const wirePwdToggle = (btnId, inputId) => {
      const btn = $(btnId);
      const input = $(inputId);
      btn.addEventListener('click', () => {
        const isPwd = input.type === 'password';
        input.type = isPwd ? 'text' : 'password';
        btn.textContent = isPwd ? '🙈' : '👁️';
      });
    };
    wirePwdToggle('toggleLoginPwd', 'loginPassword');
    wirePwdToggle('toggleRegPwd', 'regPassword');

    $('loginForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      setAuthMessage('');
      const email = $('loginEmail').value.trim().toLowerCase();
      const password = $('loginPassword').value;
      const remember = $('rememberMe').checked;
      const btn = $('loginSubmitBtn');
      btn.disabled = true;
      btn.innerHTML = '<span>Sedang log masuk...</span>';

      try {
        if (state.isFirebaseReady) {
          const persistence = remember
            ? firebase.auth.Auth.Persistence.LOCAL
            : firebase.auth.Auth.Persistence.SESSION;
          await state.auth.setPersistence(persistence);
          await state.auth.signInWithEmailAndPassword(email, password);
        } else {
          localLogin(email, password);
        }
      } catch (err) {
        setAuthMessage(translateAuthError(err), 'error');
      } finally {
        btn.disabled = false;
        btn.innerHTML = '<span aria-hidden="true">↪</span><span>Log Masuk</span>';
      }
    });

    $('registerForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      setAuthMessage('');
      const name = $('regName').value.trim();
      const email = $('regEmail').value.trim().toLowerCase();
      const password = $('regPassword').value;
      const btn = $('registerSubmitBtn');
      btn.disabled = true;
      btn.textContent = 'Mendaftar akaun...';

      try {
        if (state.isFirebaseReady) {
          const cred = await state.auth.createUserWithEmailAndPassword(email, password);
          await cred.user.updateProfile({ displayName: name });
          await state.db.collection('users').doc(cred.user.uid).set({
            name,
            email,
            createdAt: firebase.firestore.FieldValue.serverTimestamp(),
          }, { merge: true });
          await handleSignedInUser({ uid: cred.user.uid, name, email });
        } else {
          localRegister(name, email, password);
        }
      } catch (err) {
        setAuthMessage(translateAuthError(err), 'error');
      } finally {
        btn.disabled = false;
        btn.textContent = 'Daftar & Masuk';
      }
    });

    $('forgotPasswordBtn').addEventListener('click', async () => {
      const email = $('loginEmail').value.trim().toLowerCase();
      if (!email) {
        setAuthMessage('Sila masukkan emel anda terlebih dahulu untuk set semula kata laluan.', 'error');
        return;
      }
      if (!state.isFirebaseReady) {
        setAuthMessage('Set semula kata laluan memerlukan sambungan Firebase Cloud.', 'error');
        return;
      }
      try {
        await state.auth.sendPasswordResetEmail(email);
        setAuthMessage('Pautan set semula kata laluan telah dihantar ke emel anda.', 'success');
      } catch (err) {
        setAuthMessage(translateAuthError(err), 'error');
      }
    });

    $('logoutBtn').addEventListener('click', async () => {
      if (state.isFirebaseReady) {
        await state.auth.signOut();
      } else {
        localStorage.removeItem(LOCAL_SESSION_KEY);
        handleSignedOut();
      }
      showToast('Anda telah log keluar.');
    });
  }

  function switchAuthTab(tab) {
    setAuthMessage('');
    const isLogin = tab === 'login';
    $('tabLoginBtn').classList.toggle('active', isLogin);
    $('tabRegisterBtn').classList.toggle('active', !isLogin);
    $('loginForm').classList.toggle('hidden', !isLogin);
    $('registerForm').classList.toggle('hidden', isLogin);
    $('authCardHeading').textContent = isLogin ? 'Login to Your Account' : 'Create Your Account';
  }

  function translateAuthError(err) {
    const code = err?.code || '';
    if (code === 'auth/email-already-in-use') return 'Emel ini sudah didaftarkan. Sila log masuk.';
    if (code === 'auth/invalid-email') return 'Format emel tidak sah.';
    if (code === 'auth/weak-password') return 'Kata laluan terlalu lemah (minimum 6 aksara).';
    if (code === 'auth/user-not-found' || code === 'auth/wrong-password' || code === 'auth/invalid-credential') {
      return 'Emel atau kata laluan tidak tepat.';
    }
    return err?.message || 'Ralat pengesahan berlaku.';
  }

  function localLogin(email, password) {
    const users = JSON.parse(localStorage.getItem(LOCAL_USERS_KEY) || '{}');
    const found = users[email];
    if (!found || found.password !== btoa(password)) {
      throw new Error('Emel atau kata laluan tidak tepat.');
    }
    const user = { uid: found.uid, name: found.name, email };
    localStorage.setItem(LOCAL_SESSION_KEY, JSON.stringify(user));
    handleSignedInUser(user);
  }

  function localRegister(name, email, password) {
    const users = JSON.parse(localStorage.getItem(LOCAL_USERS_KEY) || '{}');
    if (users[email]) {
      throw new Error('Emel ini sudah didaftarkan. Sila log masuk.');
    }
    const newUser = {
      uid: 'local_' + btoa(email).replace(/[^a-zA-Z0-9]/g, '').slice(0, 16),
      name,
      email,
      password: btoa(password),
    };
    users[email] = newUser;
    localStorage.setItem(LOCAL_USERS_KEY, JSON.stringify(users));
    const sessionUser = { uid: newUser.uid, name, email };
    localStorage.setItem(LOCAL_SESSION_KEY, JSON.stringify(sessionUser));
    handleSignedInUser(sessionUser);
  }

  // =========================================================================
  // 5. DATA SYNC (FIRESTORE / LOCALSTORAGE)
  // =========================================================================
  async function handleSignedInUser(user) {
    clearListeners();
    state.user = user;
    $('userDisplayName').textContent = user.name || 'Pengguna';
    $('userDisplayEmail').textContent = user.email || '';
    $('authScreen').classList.add('hidden');
    $('appShell').classList.remove('hidden');

    if (state.isFirebaseReady) {
      subscribeFirestoreCollections(user.uid);
    } else {
      loadLocalUserData(user.uid);
      renderAll();
    }
  }

  function handleSignedOut() {
    clearListeners();
    state.user = null;
    state.incomes = [];
    state.expenses = [];
    state.debts = [];
    state.debtPayments = [];
    $('appShell').classList.add('hidden');
    $('authScreen').classList.remove('hidden');
  }

  function clearListeners() {
    state.unsubscribes.forEach((unsub) => {
      if (typeof unsub === 'function') unsub();
    });
    state.unsubscribes = [];
  }

  function subscribeFirestoreCollections(userId) {
    const userRef = state.db.collection('users').doc(userId);
    const collections = [
      { name: 'incomes', key: 'incomes' },
      { name: 'expenses', key: 'expenses' },
      { name: 'debts', key: 'debts' },
      { name: 'debtPayments', key: 'debtPayments' },
    ];

    collections.forEach(({ name, key }) => {
      const unsub = userRef.collection(name).onSnapshot(
        (snapshot) => {
          state[key] = snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
          renderAll();
        },
        (err) => {
          console.error(`Firestore sync error (${name}):`, err);
          showToast(`Ralat menyegerak ${name}. Semak peraturan Firestore.`, 'error');
        }
      );
      state.unsubscribes.push(unsub);
    });
  }

  function loadLocalUserData(userId) {
    const raw = localStorage.getItem(LOCAL_DATA_PREFIX + userId);
    if (!raw) {
      state.incomes = [];
      state.expenses = [];
      state.debts = [];
      state.debtPayments = [];
      return;
    }
    try {
      const parsed = JSON.parse(raw);
      state.incomes = Array.isArray(parsed.incomes) ? parsed.incomes : [];
      state.expenses = Array.isArray(parsed.expenses) ? parsed.expenses : [];
      state.debts = Array.isArray(parsed.debts) ? parsed.debts : [];
      state.debtPayments = Array.isArray(parsed.debtPayments) ? parsed.debtPayments : [];
    } catch (_) {
      state.incomes = [];
      state.expenses = [];
      state.debts = [];
      state.debtPayments = [];
    }
  }

  function persistLocalUserData() {
    if (!state.user || state.isFirebaseReady) return;
    localStorage.setItem(
      LOCAL_DATA_PREFIX + state.user.uid,
      JSON.stringify({
        incomes: state.incomes,
        expenses: state.expenses,
        debts: state.debts,
        debtPayments: state.debtPayments,
      })
    );
  }

  async function saveRecord(collectionName, id, data) {
    if (!state.user) return;
    const recordId = id || uid();
    const payload = { ...data, updatedAt: new Date().toISOString() };
    if (!id) payload.createdAt = payload.updatedAt;

    if (state.isFirebaseReady) {
      await state.db
        .collection('users')
        .doc(state.user.uid)
        .collection(collectionName)
        .doc(recordId)
        .set(payload, { merge: true });
    } else {
      const list = state[collectionName];
      const idx = list.findIndex((item) => item.id === recordId);
      if (idx >= 0) {
        list[idx] = { id: recordId, ...list[idx], ...payload };
      } else {
        list.push({ id: recordId, ...payload });
      }
      persistLocalUserData();
      renderAll();
    }
  }

  async function deleteRecord(collectionName, id) {
    if (!state.user || !id) return;
    if (state.isFirebaseReady) {
      await state.db
        .collection('users')
        .doc(state.user.uid)
        .collection(collectionName)
        .doc(id)
        .delete();
    } else {
      state[collectionName] = state[collectionName].filter((item) => item.id !== id);
      persistLocalUserData();
      renderAll();
    }
  }

  // =========================================================================
  // 6. VIEW MODE (AUTO / DESKTOP / MOBILE) & NAVIGATION
  // =========================================================================
  function bindViewModeEvents() {
    const savedMode = localStorage.getItem(VIEW_MODE_KEY) || 'auto';
    applyViewMode(savedMode);

    $('modeAutoBtn').addEventListener('click', () => applyViewMode('auto'));
    $('modeDesktopBtn').addEventListener('click', () => applyViewMode('desktop'));
    $('modeMobileBtn').addEventListener('click', () => applyViewMode('mobile'));
  }

  function applyViewMode(mode) {
    const validMode = ['auto', 'desktop', 'mobile'].includes(mode) ? mode : 'auto';
    document.body.classList.remove('force-desktop', 'force-mobile');
    if (validMode === 'desktop') document.body.classList.add('force-desktop');
    if (validMode === 'mobile') document.body.classList.add('force-mobile');

    $('modeAutoBtn').classList.toggle('active', validMode === 'auto');
    $('modeDesktopBtn').classList.toggle('active', validMode === 'desktop');
    $('modeMobileBtn').classList.toggle('active', validMode === 'mobile');
    localStorage.setItem(VIEW_MODE_KEY, validMode);
  }

  function openSidebar() {
    $('sideTabBar').classList.add('open');
    $('sidebarBackdrop').classList.remove('hidden');
    $('sidebarToggleBtn').setAttribute('aria-expanded', 'true');
  }

  function closeSidebar() {
    $('sideTabBar').classList.remove('open');
    $('sidebarBackdrop').classList.add('hidden');
    $('sidebarToggleBtn').setAttribute('aria-expanded', 'false');
  }

  function bindNavEvents() {
    $('sidebarToggleBtn').addEventListener('click', openSidebar);
    $('sidebarCloseBtn').addEventListener('click', closeSidebar);
    $('sidebarBackdrop').addEventListener('click', closeSidebar);

    document.querySelectorAll('.nav-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        switchView(btn.dataset.view);
        closeSidebar();
      });
    });

    document.querySelectorAll('[data-jump]').forEach((btn) => {
      btn.addEventListener('click', () => switchView(btn.dataset.jump));
    });

    $('dashMonthFilter').addEventListener('change', () => {
      state.dashAllTime = false;
      $('dashAllTimeBtn').classList.remove('btn-primary');
      $('dashAllTimeBtn').classList.add('btn-outline');
      renderDashboard();
    });

    $('dashAllTimeBtn').addEventListener('click', () => {
      state.dashAllTime = !state.dashAllTime;
      $('dashAllTimeBtn').classList.toggle('btn-primary', state.dashAllTime);
      $('dashAllTimeBtn').classList.toggle('btn-outline', !state.dashAllTime);
      renderDashboard();
    });
  }

  function switchView(viewName) {
    state.activeView = viewName;
    document.querySelectorAll('.nav-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.view === viewName);
    });
    document.querySelectorAll('.view-section').forEach((sec) => {
      sec.classList.toggle('hidden', sec.id !== `view-${viewName}`);
    });
    if (viewName === 'reports') {
      renderReport();
    }
  }

  // =========================================================================
  // 7. INCOME MODULE (TETAP & PART TIME)
  // =========================================================================
  function bindIncomeEvents() {
    $('incomeForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const editId = $('incomeEditId').value;
      const data = {
        date: $('incomeDate').value,
        type: $('incomeType').value,
        source: $('incomeSource').value.trim(),
        category: $('incomeCategory').value,
        amount: parseFloat($('incomeAmount').value) || 0,
        method: $('incomeMethod').value,
        notes: $('incomeNotes').value.trim(),
      };
      if (data.amount <= 0) {
        showToast('Sila masukkan amaun yang sah.', 'error');
        return;
      }
      await saveRecord('incomes', editId || null, data);
      resetIncomeForm();
      showToast(editId ? 'Rekod pendapatan dikemaskini.' : 'Pendapatan berjaya disimpan.', 'success');
    });

    $('incomeCancelEditBtn').addEventListener('click', resetIncomeForm);
    $('incomeFilterType').addEventListener('change', renderIncomes);
    $('incomeFilterMonth').addEventListener('change', renderIncomes);
    $('incomeSearch').addEventListener('input', renderIncomes);
  }

  function resetIncomeForm() {
    $('incomeForm').reset();
    $('incomeEditId').value = '';
    $('incomeDate').value = todayISO();
    $('incomeFormTitle').textContent = 'Tambah Pendapatan';
    $('incomeSubmitBtn').textContent = 'Simpan Pendapatan';
    $('incomeCancelEditBtn').classList.add('hidden');
  }

  function editIncome(id) {
    const item = state.incomes.find((x) => x.id === id);
    if (!item) return;
    $('incomeEditId').value = item.id;
    $('incomeDate').value = item.date;
    $('incomeType').value = item.type;
    $('incomeSource').value = item.source;
    $('incomeCategory').value = item.category;
    $('incomeAmount').value = item.amount;
    $('incomeMethod').value = item.method || 'Akaun Bank';
    $('incomeNotes').value = item.notes || '';
    $('incomeFormTitle').textContent = 'Edit Pendapatan';
    $('incomeSubmitBtn').textContent = 'Kemaskini Pendapatan';
    $('incomeCancelEditBtn').classList.remove('hidden');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function renderIncomes() {
    const typeFilter = $('incomeFilterType').value;
    const monthFilter = $('incomeFilterMonth').value;
    const query = $('incomeSearch').value.trim().toLowerCase();

    const filtered = state.incomes
      .filter((item) => {
        if (typeFilter !== 'ALL' && item.type !== typeFilter) return false;
        if (monthFilter && !(item.date || '').startsWith(monthFilter)) return false;
        if (query && !(item.source + ' ' + item.category + ' ' + (item.notes || '')).toLowerCase().includes(query)) {
          return false;
        }
        return true;
      })
      .sort((a, b) => (b.date || '').localeCompare(a.date || ''));

    const fixedList = filtered.filter((x) => x.type === 'Tetap');
    const ptList = filtered.filter((x) => x.type === 'Part Time');

    $('incTotalFixed').textContent = formatRM(sumAmount(fixedList));
    $('incCountFixed').textContent = `${fixedList.length} rekod`;
    $('incTotalPartTime').textContent = formatRM(sumAmount(ptList));
    $('incCountPartTime').textContent = `${ptList.length} rekod`;

    const tbody = $('incomeTableBody');
    if (!filtered.length) {
      tbody.innerHTML = '<tr><td colspan="5" class="empty-state">Tiada rekod pendapatan ditemui.</td></tr>';
      return;
    }

    tbody.innerHTML = filtered
      .map((item) => {
        const badgeCls = item.type === 'Tetap' ? 'badge-fixed' : 'badge-parttime';
        return `
          <tr>
            <td>${formatDateMY(item.date)}</td>
            <td><span class="badge ${badgeCls}">${escapeHTML(item.type)}</span></td>
            <td>
              <strong>${escapeHTML(item.source)}</strong>
              <span class="sub-text">${escapeHTML(item.category)} • ${escapeHTML(item.method || '')}</span>
            </td>
            <td class="text-right"><strong>${formatRM(item.amount)}</strong></td>
            <td class="text-center">
              <button type="button" class="btn-edit-ghost" data-edit-income="${item.id}" title="Edit">✏️</button>
              <button type="button" class="btn-danger-ghost" data-del-income="${item.id}" title="Padam">🗑️</button>
            </td>
          </tr>
        `;
      })
      .join('');

    tbody.querySelectorAll('[data-edit-income]').forEach((btn) => {
      btn.addEventListener('click', () => editIncome(btn.dataset.editIncome));
    });
    tbody.querySelectorAll('[data-del-income]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (confirm('Padam rekod pendapatan ini?')) {
          await deleteRecord('incomes', btn.dataset.delIncome);
          showToast('Rekod pendapatan dipadam.');
        }
      });
    });
  }

  // =========================================================================
  // 8. DAILY EXPENSES MODULE (BELANJA HARIAN)
  // =========================================================================
  function bindExpenseEvents() {
    $('expenseForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const editId = $('expenseEditId').value;
      const data = {
        date: $('expenseDate').value,
        item: $('expenseItem').value.trim(),
        category: $('expenseCategory').value,
        amount: parseFloat($('expenseAmount').value) || 0,
        method: $('expenseMethod').value,
        notes: $('expenseNotes').value.trim(),
      };
      if (data.amount <= 0) {
        showToast('Sila masukkan amaun yang sah.', 'error');
        return;
      }
      await saveRecord('expenses', editId || null, data);
      resetExpenseForm();
      showToast(editId ? 'Rekod belanja dikemaskini.' : 'Belanja harian berjaya disimpan.', 'success');
    });

    $('expenseCancelEditBtn').addEventListener('click', resetExpenseForm);
    $('expenseFilterCategory').addEventListener('change', renderExpenses);
    $('expenseFilterMonth').addEventListener('change', renderExpenses);
    $('expenseSearch').addEventListener('input', renderExpenses);
  }

  function resetExpenseForm() {
    $('expenseForm').reset();
    $('expenseEditId').value = '';
    $('expenseDate').value = todayISO();
    $('expenseFormTitle').textContent = 'Tambah Belanja Harian';
    $('expenseSubmitBtn').textContent = 'Simpan Belanja';
    $('expenseCancelEditBtn').classList.add('hidden');
  }

  function editExpense(id) {
    const item = state.expenses.find((x) => x.id === id);
    if (!item) return;
    $('expenseEditId').value = item.id;
    $('expenseDate').value = item.date;
    $('expenseItem').value = item.item;
    $('expenseCategory').value = item.category;
    $('expenseAmount').value = item.amount;
    $('expenseMethod').value = item.method || 'Tunai';
    $('expenseNotes').value = item.notes || '';
    $('expenseFormTitle').textContent = 'Edit Belanja Harian';
    $('expenseSubmitBtn').textContent = 'Kemaskini Belanja';
    $('expenseCancelEditBtn').classList.remove('hidden');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function renderExpenses() {
    const catFilter = $('expenseFilterCategory').value;
    const monthFilter = $('expenseFilterMonth').value;
    const query = $('expenseSearch').value.trim().toLowerCase();

    const filtered = state.expenses
      .filter((item) => {
        if (catFilter !== 'ALL' && item.category !== catFilter) return false;
        if (monthFilter && !(item.date || '').startsWith(monthFilter)) return false;
        if (query && !(item.item + ' ' + item.category + ' ' + (item.notes || '')).toLowerCase().includes(query)) {
          return false;
        }
        return true;
      })
      .sort((a, b) => (b.date || '').localeCompare(a.date || ''));

    const total = sumAmount(filtered);
    $('expTotalFiltered').textContent = formatRM(total);
    $('expCountFiltered').textContent = `${filtered.length} transaksi`;

    const uniqueDays = new Set(filtered.map((x) => x.date).filter(Boolean));
    const avgPerDay = uniqueDays.size ? total / uniqueDays.size : 0;
    $('expDailyAvg').textContent = formatRM(avgPerDay);

    const catMap = {};
    filtered.forEach((x) => {
      catMap[x.category] = (catMap[x.category] || 0) + (Number(x.amount) || 0);
    });
    const topCat = Object.entries(catMap).sort((a, b) => b[1] - a[1])[0];
    $('expTopCategory').textContent = topCat
      ? `Kategori tertinggi: ${topCat[0]} (${formatRM(topCat[1])})`
      : 'Kategori tertinggi: -';

    const tbody = $('expenseTableBody');
    if (!filtered.length) {
      tbody.innerHTML = '<tr><td colspan="5" class="empty-state">Tiada rekod belanja harian ditemui.</td></tr>';
      return;
    }

    tbody.innerHTML = filtered
      .map((item) => `
        <tr>
          <td>${formatDateMY(item.date)}</td>
          <td>
            <strong>${escapeHTML(item.item)}</strong>
            <span class="sub-text">${escapeHTML(item.method || '')}${item.notes ? ' • ' + escapeHTML(item.notes) : ''}</span>
          </td>
          <td><span class="badge badge-expense">${escapeHTML(item.category)}</span></td>
          <td class="text-right"><strong>${formatRM(item.amount)}</strong></td>
          <td class="text-center">
            <button type="button" class="btn-edit-ghost" data-edit-exp="${item.id}" title="Edit">✏️</button>
            <button type="button" class="btn-danger-ghost" data-del-exp="${item.id}" title="Padam">🗑️</button>
          </td>
        </tr>
      `)
      .join('');

    tbody.querySelectorAll('[data-edit-exp]').forEach((btn) => {
      btn.addEventListener('click', () => editExpense(btn.dataset.editExp));
    });
    tbody.querySelectorAll('[data-del-exp]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (confirm('Padam rekod belanja ini?')) {
          await deleteRecord('expenses', btn.dataset.delExp);
          showToast('Rekod belanja dipadam.');
        }
      });
    });
  }

  // =========================================================================
  // 9. DEBTS & PAYMENTS MODULE (HUTANG, BAKI & BAYARAN)
  // =========================================================================
  function getDebtSummary(debt) {
    const payments = state.debtPayments
      .filter((p) => p.debtId === debt.id)
      .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    const original = Number(debt.originalAmount) || 0;
    const paid = sumAmount(payments);
    const remaining = Math.max(0, original - paid);
    const pct = original > 0 ? Math.min(100, (paid / original) * 100) : 0;
    return {
      original,
      paid,
      remaining,
      pct,
      isSettled: remaining <= 0.005,
      payments,
    };
  }

  function bindDebtEvents() {
    $('debtForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const editId = $('debtEditId').value;
      const data = {
        name: $('debtName').value.trim(),
        category: $('debtCategory').value,
        originalAmount: parseFloat($('debtOriginalAmount').value) || 0,
        startDate: $('debtStartDate').value,
        dueDate: $('debtDueDate').value,
        notes: $('debtNotes').value.trim(),
      };
      if (data.originalAmount <= 0) {
        showToast('Jumlah asal hutang mestilah lebih daripada 0.', 'error');
        return;
      }
      await saveRecord('debts', editId || null, data);
      resetDebtForm();
      showToast(editId ? 'Rekod hutang dikemaskini.' : 'Rekod hutang berjaya didaftarkan.', 'success');
    });

    $('debtCancelEditBtn').addEventListener('click', resetDebtForm);
    $('debtFilterStatus').addEventListener('change', renderDebts);

    $('closeDebtModalBtn').addEventListener('click', closeDebtPaymentModal);
    $('debtPaymentModal').addEventListener('click', (e) => {
      if (e.target === $('debtPaymentModal')) closeDebtPaymentModal();
    });

    $('debtPaymentForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const debtId = $('payDebtId').value;
      const amount = parseFloat($('payAmount').value) || 0;
      if (!debtId || amount <= 0) {
        showToast('Masukkan amaun bayaran yang sah.', 'error');
        return;
      }
      await saveRecord('debtPayments', null, {
        debtId,
        date: $('payDate').value,
        amount,
        method: $('payMethod').value,
        notes: $('payNotes').value.trim(),
      });
      $('payAmount').value = '';
      $('payNotes').value = '';
      showToast('Bayaran hutang berjaya direkodkan.', 'success');
      if (!state.isFirebaseReady) {
        renderDebtPaymentModal(debtId);
      } else {
        setTimeout(() => renderDebtPaymentModal(debtId), 200);
      }
    });
  }

  function resetDebtForm() {
    $('debtForm').reset();
    $('debtEditId').value = '';
    $('debtStartDate').value = todayISO();
    $('debtFormTitle').textContent = 'Daftar Hutang Baharu';
    $('debtSubmitBtn').textContent = 'Simpan Rekod Hutang';
    $('debtCancelEditBtn').classList.add('hidden');
  }

  function editDebt(id) {
    const item = state.debts.find((x) => x.id === id);
    if (!item) return;
    $('debtEditId').value = item.id;
    $('debtName').value = item.name;
    $('debtCategory').value = item.category;
    $('debtOriginalAmount').value = item.originalAmount;
    $('debtStartDate').value = item.startDate || '';
    $('debtDueDate').value = item.dueDate || '';
    $('debtNotes').value = item.notes || '';
    $('debtFormTitle').textContent = 'Edit Rekod Hutang';
    $('debtSubmitBtn').textContent = 'Kemaskini Hutang';
    $('debtCancelEditBtn').classList.remove('hidden');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function openDebtPaymentModal(debtId) {
    $('payDebtId').value = debtId;
    $('payDate').value = todayISO();
    renderDebtPaymentModal(debtId);
    $('debtPaymentModal').classList.remove('hidden');
  }

  function closeDebtPaymentModal() {
    $('debtPaymentModal').classList.add('hidden');
  }

  function renderDebtPaymentModal(debtId) {
    const debt = state.debts.find((d) => d.id === debtId);
    if (!debt) {
      closeDebtPaymentModal();
      return;
    }
    const summary = getDebtSummary(debt);
    $('modalDebtTitle').textContent = `Bayaran: ${debt.name}`;
    $('modalDebtSubtitle').textContent = `Baki Semasa: ${formatRM(summary.remaining)} daripada ${formatRM(summary.original)}`;

    const tbody = $('debtPaymentHistoryBody');
    if (!summary.payments.length) {
      tbody.innerHTML = '<tr><td colspan="4" class="empty-state">Belum ada bayaran direkodkan.</td></tr>';
      return;
    }
    tbody.innerHTML = summary.payments
      .map((p) => `
        <tr>
          <td>${formatDateMY(p.date)}</td>
          <td>
            <strong>${escapeHTML(p.method || 'Bayaran')}</strong>
            ${p.notes ? `<span class="sub-text">${escapeHTML(p.notes)}</span>` : ''}
          </td>
          <td class="text-right"><strong>${formatRM(p.amount)}</strong></td>
          <td class="text-center">
            <button type="button" class="btn-danger-ghost" data-del-pay="${p.id}">🗑️</button>
          </td>
        </tr>
      `)
      .join('');

    tbody.querySelectorAll('[data-del-pay]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (confirm('Padam rekod bayaran ini? Baki hutang akan dikira semula.')) {
          await deleteRecord('debtPayments', btn.dataset.delPay);
          showToast('Bayaran dipadam.');
          renderDebtPaymentModal(debtId);
        }
      });
    });
  }

  function renderDebts() {
    const statusFilter = $('debtFilterStatus').value;
    let totalOrig = 0;
    let totalPaid = 0;
    let totalRem = 0;
    let activeCount = 0;

    const enriched = state.debts.map((d) => {
      const s = getDebtSummary(d);
      totalOrig += s.original;
      totalPaid += s.paid;
      totalRem += s.remaining;
      if (!s.isSettled) activeCount += 1;
      return { debt: d, summary: s };
    });

    const overallPct = totalOrig > 0 ? Math.min(100, (totalPaid / totalOrig) * 100) : 0;
    $('debtTotalOriginal').textContent = formatRM(totalOrig);
    $('debtCountTotal').textContent = `${state.debts.length} rekod hutang`;
    $('debtTotalPaid').textContent = formatRM(totalPaid);
    $('debtPaidPercent').textContent = `${overallPct.toFixed(1)}% selesai`;
    $('debtTotalRemaining').textContent = formatRM(totalRem);
    $('debtActiveCount').textContent = `${activeCount} hutang aktif`;

    const filtered = enriched.filter(({ summary }) => {
      if (statusFilter === 'AKTIF') return !summary.isSettled;
      if (statusFilter === 'SELESAI') return summary.isSettled;
      return true;
    });

    const container = $('debtCardsList');
    if (!filtered.length) {
      container.innerHTML = '<p class="empty-state">Tiada rekod hutang ditemui.</p>';
      return;
    }

    container.innerHTML = filtered
      .map(({ debt, summary }) => {
        const badge = summary.isSettled
          ? '<span class="badge badge-paid">Selesai</span>'
          : '<span class="badge badge-debt">Aktif</span>';
        return `
          <div class="debt-item-card">
            <div class="debt-item-head">
              <div>
                <h4 class="debt-item-title">${escapeHTML(debt.name)}</h4>
                <span class="debt-item-cat">${escapeHTML(debt.category)} • Mula ${formatDateMY(debt.startDate)}${debt.dueDate ? ' • Sasaran ' + formatDateMY(debt.dueDate) : ''}</span>
              </div>
              ${badge}
            </div>
            <div class="debt-numbers-grid">
              <div>
                <span class="debt-num-label">Jumlah Asal</span>
                <span class="debt-num-val">${formatRM(summary.original)}</span>
              </div>
              <div>
                <span class="debt-num-label">Telah Dibayar</span>
                <span class="debt-num-val" style="color: var(--success)">${formatRM(summary.paid)}</span>
              </div>
              <div>
                <span class="debt-num-label">Baki Semasa</span>
                <span class="debt-num-val" style="color: var(--danger)">${formatRM(summary.remaining)}</span>
              </div>
            </div>
            <div class="progress-track">
              <div class="progress-fill ${summary.isSettled ? 'success' : ''}" style="width: ${summary.pct.toFixed(1)}%"></div>
            </div>
            <div class="debt-item-actions">
              <span class="sub-text">${summary.pct.toFixed(1)}% dibayar (${summary.payments.length} kali bayaran)</span>
              <div style="display:flex; gap:0.4rem;">
                <button type="button" class="btn btn-sm btn-primary" data-pay-debt="${debt.id}">+ Bayar / Sejarah</button>
                <button type="button" class="btn btn-sm btn-outline" data-edit-debt="${debt.id}">Edit</button>
                <button type="button" class="btn btn-sm btn-danger-ghost" data-del-debt="${debt.id}">Padam</button>
              </div>
            </div>
          </div>
        `;
      })
      .join('');

    container.querySelectorAll('[data-pay-debt]').forEach((btn) => {
      btn.addEventListener('click', () => openDebtPaymentModal(btn.dataset.payDebt));
    });
    container.querySelectorAll('[data-edit-debt]').forEach((btn) => {
      btn.addEventListener('click', () => editDebt(btn.dataset.editDebt));
    });
    container.querySelectorAll('[data-del-debt]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (confirm('Padam hutang ini berserta semua sejarah bayarannya?')) {
          const id = btn.dataset.delDebt;
          const relatedPayments = state.debtPayments.filter((p) => p.debtId === id);
          for (const p of relatedPayments) {
            await deleteRecord('debtPayments', p.id);
          }
          await deleteRecord('debts', id);
          showToast('Rekod hutang dipadam.');
        }
      });
    });
  }

  // =========================================================================
  // 10. DASHBOARD
  // =========================================================================
  function renderDashboard() {
    const monthFilter = state.dashAllTime ? '' : $('dashMonthFilter').value;

    const incomes = state.incomes.filter((x) => !monthFilter || (x.date || '').startsWith(monthFilter));
    const expenses = state.expenses.filter((x) => !monthFilter || (x.date || '').startsWith(monthFilter));
    const debtPays = state.debtPayments.filter((x) => !monthFilter || (x.date || '').startsWith(monthFilter));

    const fixedSum = sumAmount(incomes.filter((x) => x.type === 'Tetap'));
    const partTimeSum = sumAmount(incomes.filter((x) => x.type === 'Part Time'));
    const totalIncome = fixedSum + partTimeSum;
    const totalExpense = sumAmount(expenses);
    const totalDebtPaidPeriod = sumAmount(debtPays);
    const netCashflow = totalIncome - totalExpense - totalDebtPaidPeriod;

    $('kpiTotalIncome').textContent = formatRM(totalIncome);
    $('kpiIncomeSplit').textContent = `Tetap: ${formatRM(fixedSum)} • Part Time: ${formatRM(partTimeSum)}`;
    $('kpiTotalExpense').textContent = formatRM(totalExpense);
    $('kpiExpenseMeta').textContent = `${expenses.length} transaksi direkodkan`;
    $('kpiNetCashflow').textContent = formatRM(netCashflow);
    $('kpiCashflowMeta').textContent = `Bayaran hutang tempoh ini: ${formatRM(totalDebtPaidPeriod)}`;

    let totalDebtOrig = 0;
    let totalDebtPaidAll = 0;
    let totalDebtRemAll = 0;
    state.debts.forEach((d) => {
      const s = getDebtSummary(d);
      totalDebtOrig += s.original;
      totalDebtPaidAll += s.paid;
      totalDebtRemAll += s.remaining;
    });
    const paidPct = totalDebtOrig > 0 ? (totalDebtPaidAll / totalDebtOrig) * 100 : 0;
    $('kpiRemainingDebt').textContent = formatRM(totalDebtRemAll);
    $('kpiDebtPaidMeta').textContent = `Telah dibayar: ${formatRM(totalDebtPaidAll)} (${paidPct.toFixed(1)}%)`;

    // Breakdown panel
    const breakdownEl = $('dashBreakdownContainer');
    const expCats = {};
    expenses.forEach((x) => {
      expCats[x.category] = (expCats[x.category] || 0) + (Number(x.amount) || 0);
    });
    const sortedCats = Object.entries(expCats).sort((a, b) => b[1] - a[1]);

    if (!totalIncome && !sortedCats.length) {
      breakdownEl.innerHTML = '<p class="empty-state">Tiada data untuk tempoh dipilih.</p>';
    } else {
      const rows = [];
      if (totalIncome > 0) {
        const fixedPct = (fixedSum / totalIncome) * 100;
        const ptPct = (partTimeSum / totalIncome) * 100;
        rows.push(renderProgressRow('Pendapatan Tetap', fixedSum, fixedPct, 'success'));
        rows.push(renderProgressRow('Pendapatan Part Time', partTimeSum, ptPct, ''));
      }
      sortedCats.slice(0, 5).forEach(([cat, val]) => {
        const pct = totalExpense > 0 ? (val / totalExpense) * 100 : 0;
        rows.push(renderProgressRow(`Belanja: ${cat}`, val, pct, 'warning'));
      });
      breakdownEl.innerHTML = rows.join('');
    }

    // Mini debts panel
    const miniDebtsEl = $('dashDebtsContainer');
    const activeDebts = state.debts
      .map((d) => ({ debt: d, summary: getDebtSummary(d) }))
      .filter((x) => !x.summary.isSettled)
      .slice(0, 4);

    if (!activeDebts.length) {
      miniDebtsEl.innerHTML = '<p class="empty-state">Tiada hutang aktif buat masa ini.</p>';
    } else {
      miniDebtsEl.innerHTML = activeDebts
        .map(({ debt, summary }) => renderProgressRow(
          `${debt.name} (Baki ${formatRM(summary.remaining)})`,
          summary.paid,
          summary.pct,
          'danger'
        ))
        .join('');
    }

    // Recent transactions
    const combined = [
      ...incomes.map((x) => ({
        date: x.date,
        type: `Pendapatan (${x.type})`,
        badge: x.type === 'Tetap' ? 'badge-fixed' : 'badge-parttime',
        title: x.source,
        cat: x.category,
        amount: Number(x.amount) || 0,
      })),
      ...expenses.map((x) => ({
        date: x.date,
        type: 'Belanja Harian',
        badge: 'badge-expense',
        title: x.item,
        cat: x.category,
        amount: -(Number(x.amount) || 0),
      })),
      ...debtPays.map((p) => {
        const d = state.debts.find((item) => item.id === p.debtId);
        return {
          date: p.date,
          type: 'Bayaran Hutang',
          badge: 'badge-debt',
          title: d ? d.name : 'Bayaran Hutang',
          cat: p.method || 'Bayaran',
          amount: -(Number(p.amount) || 0),
        };
      }),
    ]
      .sort((a, b) => (b.date || '').localeCompare(a.date || ''))
      .slice(0, 8);

    const recentBody = $('dashRecentTableBody');
    if (!combined.length) {
      recentBody.innerHTML = '<tr><td colspan="5" class="empty-state">Tiada transaksi untuk tempoh dipilih.</td></tr>';
    } else {
      recentBody.innerHTML = combined
        .map((row) => `
          <tr>
            <td>${formatDateMY(row.date)}</td>
            <td><span class="badge ${row.badge}">${escapeHTML(row.type)}</span></td>
            <td><strong>${escapeHTML(row.title)}</strong></td>
            <td>${escapeHTML(row.cat)}</td>
            <td class="text-right" style="color:${row.amount >= 0 ? 'var(--success)' : 'var(--text-main)'}">
              <strong>${row.amount >= 0 ? '+' : '-'}${formatRM(Math.abs(row.amount)).replace('RM ', 'RM ')}</strong>
            </td>
          </tr>
        `)
        .join('');
    }
  }

  function renderProgressRow(label, amount, pct, colorClass) {
    return `
      <div>
        <div class="breakdown-item-top">
          <span>${escapeHTML(label)}</span>
          <span>${formatRM(amount)} (${pct.toFixed(1)}%)</span>
        </div>
        <div class="progress-track">
          <div class="progress-fill ${colorClass}" style="width: ${Math.min(100, pct).toFixed(1)}%"></div>
        </div>
      </div>
    `;
  }

  // =========================================================================
  // 11. PROFESSIONAL A4 REPORTS & CSV EXPORT
  // =========================================================================
  function bindReportEvents() {
    $('reportType').addEventListener('change', renderReport);
    $('reportPeriodMode').addEventListener('change', () => {
      updateReportPeriodInputs();
      renderReport();
    });
    $('reportMonth').addEventListener('change', renderReport);
    $('reportYear').addEventListener('input', renderReport);
    $('reportFromDate').addEventListener('change', renderReport);
    $('reportToDate').addEventListener('change', renderReport);
    $('printReportBtn').addEventListener('click', () => window.print());
    $('exportCsvBtn').addEventListener('click', exportReportCsv);
  }

  function updateReportPeriodInputs() {
    const mode = $('reportPeriodMode').value;
    $('reportMonthGroup').classList.toggle('hidden', mode !== 'MONTH');
    $('reportYearGroup').classList.toggle('hidden', mode !== 'YEAR');
    $('reportCustomFromGroup').classList.toggle('hidden', mode !== 'CUSTOM');
    $('reportCustomToGroup').classList.toggle('hidden', mode !== 'CUSTOM');
  }

  function getReportFilterContext() {
    const mode = $('reportPeriodMode').value;
    const monthVal = $('reportMonth').value;
    const yearVal = $('reportYear').value;
    const fromVal = $('reportFromDate').value;
    const toVal = $('reportToDate').value;

    let label = 'Semua Rekod';
    const matchDate = (iso) => {
      if (!iso) return false;
      if (mode === 'MONTH') return monthVal ? iso.startsWith(monthVal) : true;
      if (mode === 'YEAR') return yearVal ? iso.startsWith(String(yearVal)) : true;
      if (mode === 'CUSTOM') {
        if (fromVal && iso < fromVal) return false;
        if (toVal && iso > toVal) return false;
        return true;
      }
      return true;
    };

    if (mode === 'MONTH' && monthVal) {
      const [y, m] = monthVal.split('-');
      const months = ['Januari', 'Februari', 'Mac', 'April', 'Mei', 'Jun', 'Julai', 'Ogos', 'September', 'Oktober', 'November', 'Disember'];
      label = `Bulan ${months[parseInt(m, 10) - 1] || m} ${y}`;
    } else if (mode === 'YEAR' && yearVal) {
      label = `Tahun ${yearVal}`;
    } else if (mode === 'CUSTOM') {
      label = `${formatDateMY(fromVal)} hingga ${formatDateMY(toVal)}`;
    }

    return { label, matchDate };
  }

  function renderReport() {
    const type = $('reportType').value;
    const { label, matchDate } = getReportFilterContext();

    const incomes = state.incomes
      .filter((x) => matchDate(x.date))
      .sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    const expenses = state.expenses
      .filter((x) => matchDate(x.date))
      .sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    const paymentsInPeriod = state.debtPayments
      .filter((x) => matchDate(x.date))
      .sort((a, b) => (a.date || '').localeCompare(b.date || ''));

    const fixedIncomes = incomes.filter((x) => x.type === 'Tetap');
    const ptIncomes = incomes.filter((x) => x.type === 'Part Time');
    const totalFixed = sumAmount(fixedIncomes);
    const totalPT = sumAmount(ptIncomes);
    const totalInc = totalFixed + totalPT;
    const totalExp = sumAmount(expenses);
    const totalDebtPayPeriod = sumAmount(paymentsInPeriod);
    const netFlow = totalInc - totalExp - totalDebtPayPeriod;

    let totalDebtOrig = 0;
    let totalDebtPaidAll = 0;
    let totalDebtRemAll = 0;
    const debtRows = state.debts.map((d) => {
      const s = getDebtSummary(d);
      totalDebtOrig += s.original;
      totalDebtPaidAll += s.paid;
      totalDebtRemAll += s.remaining;
      return { debt: d, summary: s };
    });

    const reportTitles = {
      COMPREHENSIVE: 'PENYATA KEWANGAN KOMPREHENSIF (SEMUA ATTRIBUT)',
      INCOME: 'LAPORAN TERPERINCI PENDAPATAN (TETAP & PART TIME)',
      EXPENSES: 'LAPORAN PERBELANJAAN HARIAN',
      DEBTS: 'PENYATA HUTANG, BAYARAN & BAKI SEMASA',
    };

    const docRef = 'NGX-' + todayISO().replace(/-/g, '') + '-' + (state.user?.uid || 'USER').slice(0, 5).toUpperCase();

    let bodyHTML = `
      <div class="doc-header">
        <div class="doc-brand">
          <h1>NIAGIX : DOKUMEN KEWANGAN</h1>
          <p>Sistem Rekod &amp; Pelaporan Kewangan Peribadi</p>
        </div>
        <div class="doc-meta">
          <div><strong>No. Rujukan:</strong> ${escapeHTML(docRef)}</div>
          <div><strong>Tarikh Dijana:</strong> ${formatDateMY(todayISO())}</div>
          <div><strong>Pemilik Akaun:</strong> ${escapeHTML(state.user?.name || '-')}</div>
          <div><strong>Emel:</strong> ${escapeHTML(state.user?.email || '-')}</div>
        </div>
      </div>

      <div class="doc-title-banner">
        <h2>${reportTitles[type]}</h2>
        <p>Tempoh Pelaporan: <strong>${escapeHTML(label)}</strong></p>
      </div>

      <div class="doc-summary-grid">
        <div class="doc-kpi-box">
          <span>Jumlah Pendapatan</span>
          <strong>${formatRM(totalInc)}</strong>
        </div>
        <div class="doc-kpi-box">
          <span>Belanja Harian</span>
          <strong>${formatRM(totalExp)}</strong>
        </div>
        <div class="doc-kpi-box">
          <span>Aliran Tunai Bersih</span>
          <strong>${formatRM(netFlow)}</strong>
        </div>
        <div class="doc-kpi-box">
          <span>Baki Hutang Semasa</span>
          <strong>${formatRM(totalDebtRemAll)}</strong>
        </div>
      </div>
    `;

    // Section: Pendapatan
    if (type === 'COMPREHENSIVE' || type === 'INCOME') {
      bodyHTML += `
        <div class="doc-section">
          <h3 class="doc-section-title">1. Penyata Pendapatan (Tetap &amp; Part Time)</h3>
          <table class="doc-table">
            <thead>
              <tr>
                <th style="width:13%">Tarikh</th>
                <th style="width:14%">Jenis</th>
                <th style="width:28%">Sumber / Tajuk</th>
                <th style="width:20%">Kategori</th>
                <th style="width:10%">Kaedah</th>
                <th class="text-right" style="width:15%">Amaun (RM)</th>
              </tr>
            </thead>
            <tbody>
              ${incomes.length ? incomes.map((x) => `
                <tr>
                  <td>${formatDateMY(x.date)}</td>
                  <td>${escapeHTML(x.type)}</td>
                  <td>${escapeHTML(x.source)}${x.notes ? `<br><small style="color:#64748b">${escapeHTML(x.notes)}</small>` : ''}</td>
                  <td>${escapeHTML(x.category)}</td>
                  <td>${escapeHTML(x.method || '-')}</td>
                  <td class="text-right">${formatRM(x.amount)}</td>
                </tr>
              `).join('') : '<tr><td colspan="6" class="text-center">Tiada rekod pendapatan dalam tempoh ini.</td></tr>'}
            </tbody>
            <tfoot>
              <tr>
                <td colspan="5">Subtotal Pendapatan Tetap (${fixedIncomes.length} rekod)</td>
                <td class="text-right">${formatRM(totalFixed)}</td>
              </tr>
              <tr>
                <td colspan="5">Subtotal Pendapatan Part Time (${ptIncomes.length} rekod)</td>
                <td class="text-right">${formatRM(totalPT)}</td>
              </tr>
              <tr>
                <td colspan="5">JUMLAH KESELURUHAN PENDAPATAN</td>
                <td class="text-right">${formatRM(totalInc)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      `;
    }

    // Section: Belanja Harian
    if (type === 'COMPREHENSIVE' || type === 'EXPENSES') {
      const catSummary = {};
      expenses.forEach((x) => {
        catSummary[x.category] = (catSummary[x.category] || 0) + (Number(x.amount) || 0);
      });
      const catEntries = Object.entries(catSummary).sort((a, b) => b[1] - a[1]);

      bodyHTML += `
        <div class="doc-section">
          <h3 class="doc-section-title">${type === 'EXPENSES' ? '1.' : '2.'} Penyata Perbelanjaan Harian</h3>
          ${catEntries.length ? `
            <table class="doc-table" style="margin-bottom:10px;">
              <thead>
                <tr>
                  <th>Ringkasan Kategori Belanja</th>
                  <th class="text-right">Peratus (%)</th>
                  <th class="text-right">Jumlah (RM)</th>
                </tr>
              </thead>
              <tbody>
                ${catEntries.map(([cat, val]) => `
                  <tr>
                    <td>${escapeHTML(cat)}</td>
                    <td class="text-right">${totalExp > 0 ? ((val / totalExp) * 100).toFixed(1) : '0.0'}%</td>
                    <td class="text-right">${formatRM(val)}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          ` : ''}
          <table class="doc-table">
            <thead>
              <tr>
                <th style="width:13%">Tarikh</th>
                <th style="width:32%">Perkara / Deskripsi</th>
                <th style="width:22%">Kategori</th>
                <th style="width:18%">Kaedah Bayar</th>
                <th class="text-right" style="width:15%">Amaun (RM)</th>
              </tr>
            </thead>
            <tbody>
              ${expenses.length ? expenses.map((x) => `
                <tr>
                  <td>${formatDateMY(x.date)}</td>
                  <td>${escapeHTML(x.item)}${x.notes ? `<br><small style="color:#64748b">${escapeHTML(x.notes)}</small>` : ''}</td>
                  <td>${escapeHTML(x.category)}</td>
                  <td>${escapeHTML(x.method || '-')}</td>
                  <td class="text-right">${formatRM(x.amount)}</td>
                </tr>
              `).join('') : '<tr><td colspan="5" class="text-center">Tiada rekod belanja harian dalam tempoh ini.</td></tr>'}
            </tbody>
            <tfoot>
              <tr>
                <td colspan="4">JUMLAH KESELURUHAN BELANJA HARIAN (${expenses.length} transaksi)</td>
                <td class="text-right">${formatRM(totalExp)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      `;
    }

    // Section: Hutang & Bayaran
    if (type === 'COMPREHENSIVE' || type === 'DEBTS') {
      const secNum = type === 'DEBTS' ? '1.' : '3.';
      bodyHTML += `
        <div class="doc-section">
          <h3 class="doc-section-title">${secNum} Penyata Kedudukan Hutang &amp; Baki Semasa</h3>
          <table class="doc-table">
            <thead>
              <tr>
                <th>Nama Hutang / Pemberi Pinjam</th>
                <th>Jenis</th>
                <th class="text-right">Jumlah Asal</th>
                <th class="text-right">Telah Dibayar</th>
                <th class="text-right">Baki Semasa</th>
                <th class="text-center">Status</th>
              </tr>
            </thead>
            <tbody>
              ${debtRows.length ? debtRows.map(({ debt, summary }) => `
                <tr>
                  <td>${escapeHTML(debt.name)}<br><small style="color:#64748b">Mula: ${formatDateMY(debt.startDate)}</small></td>
                  <td>${escapeHTML(debt.category)}</td>
                  <td class="text-right">${formatRM(summary.original)}</td>
                  <td class="text-right">${formatRM(summary.paid)}</td>
                  <td class="text-right"><strong>${formatRM(summary.remaining)}</strong></td>
                  <td class="text-center">${summary.isSettled ? 'SELESAI' : 'AKTIF'}</td>
                </tr>
              `).join('') : '<tr><td colspan="6" class="text-center">Tiada rekod hutang didaftarkan.</td></tr>'}
            </tbody>
            <tfoot>
              <tr>
                <td colspan="2">JUMLAH KESELURUHAN HUTANG</td>
                <td class="text-right">${formatRM(totalDebtOrig)}</td>
                <td class="text-right">${formatRM(totalDebtPaidAll)}</td>
                <td class="text-right">${formatRM(totalDebtRemAll)}</td>
                <td class="text-center">${totalDebtOrig > 0 ? ((totalDebtPaidAll / totalDebtOrig) * 100).toFixed(1) + '%' : '0%'}</td>
              </tr>
            </tfoot>
          </table>

          <h4 style="font-size:0.82rem; margin:12px 0 6px; color:#334155;">Rekod Bayaran Hutang dalam Tempoh (${escapeHTML(label)})</h4>
          <table class="doc-table">
            <thead>
              <tr>
                <th>Tarikh</th>
                <th>Nama Hutang</th>
                <th>Kaedah &amp; Catatan</th>
                <th class="text-right">Amaun Bayaran (RM)</th>
              </tr>
            </thead>
            <tbody>
              ${paymentsInPeriod.length ? paymentsInPeriod.map((p) => {
                const d = state.debts.find((item) => item.id === p.debtId);
                return `
                  <tr>
                    <td>${formatDateMY(p.date)}</td>
                    <td>${escapeHTML(d ? d.name : 'Hutang')}</td>
                    <td>${escapeHTML(p.method || '-')}${p.notes ? ' — ' + escapeHTML(p.notes) : ''}</td>
                    <td class="text-right">${formatRM(p.amount)}</td>
                  </tr>
                `;
              }).join('') : '<tr><td colspan="4" class="text-center">Tiada bayaran hutang direkodkan dalam tempoh ini.</td></tr>'}
            </tbody>
            <tfoot>
              <tr>
                <td colspan="3">JUMLAH BAYARAN HUTANG TEMPOH INI</td>
                <td class="text-right">${formatRM(totalDebtPayPeriod)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      `;
    }

    bodyHTML += `
      <div class="doc-footer">
        <span>Dijana oleh Sistem NIAGIX: Dokumen Kewangan</span>
        <span>Dokumen ini adalah sulit &amp; khas untuk pemilik akaun berdaftar sahaja.</span>
      </div>
    `;

    $('a4ReportSheet').innerHTML = bodyHTML;
  }

  function exportReportCsv() {
    const { label, matchDate } = getReportFilterContext();
    const lines = [['Kategori Rekod', 'Tarikh', 'Jenis / Subkategori', 'Perkara / Sumber', 'Kaedah', 'Amaun (RM)', 'Catatan']];

    state.incomes.filter((x) => matchDate(x.date)).forEach((x) => {
      lines.push([`Pendapatan (${x.type})`, x.date, x.category, x.source, x.method || '', Number(x.amount).toFixed(2), x.notes || '']);
    });
    state.expenses.filter((x) => matchDate(x.date)).forEach((x) => {
      lines.push(['Belanja Harian', x.date, x.category, x.item, x.method || '', (-Math.abs(Number(x.amount))).toFixed(2), x.notes || '']);
    });
    state.debtPayments.filter((p) => matchDate(p.date)).forEach((p) => {
      const d = state.debts.find((item) => item.id === p.debtId);
      lines.push(['Bayaran Hutang', p.date, d ? d.category : '', d ? d.name : 'Hutang', p.method || '', (-Math.abs(Number(p.amount))).toFixed(2), p.notes || '']);
    });

    const csvContent = '\uFEFF' + lines.map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `NIAGIX-Dokumen-Kewangan-${label.replace(/\s+/g, '_')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Fail CSV berjaya dimuat turun.', 'success');
  }

  // =========================================================================
  // 12. RENDER ALL & UTILITIES
  // =========================================================================
  function sumAmount(list) {
    return list.reduce((acc, item) => acc + (Number(item.amount) || 0), 0);
  }

  function renderAll() {
    renderDashboard();
    renderIncomes();
    renderExpenses();
    renderDebts();
    if (state.activeView === 'reports') {
      renderReport();
    }
  }

  document.addEventListener('DOMContentLoaded', initApp);
})();
