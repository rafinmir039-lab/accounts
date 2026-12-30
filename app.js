import { initializeApp } from "https://www.gstatic.com/firebasejs/11.0.0/firebase-app.js";
import {
  getAuth,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  sendPasswordResetEmail
} from "https://www.gstatic.com/firebasejs/11.0.0/firebase-auth.js";
import {
  getFirestore,
  collection,
  addDoc,
  updateDoc,
  deleteDoc,
  doc,
  query,
  where,
  orderBy,
  onSnapshot,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/11.0.0/firebase-firestore.js";

// Firebase project configuration
const firebaseConfig = {
  apiKey: "AIzaSyB3yACjhU5Fy3CkP_EpRn7L65onLEfY2PM",
  authDomain: "accounts-6cc17.firebaseapp.com",
  projectId: "accounts-6cc17",
  storageBucket: "accounts-6cc17.firebasestorage.app",
  messagingSenderId: "629377583364",
  appId: "1:629377583364:web:c8d8091a05f40d6b0b2851",
  measurementId: "G-72G6C6XX41"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

// Page metadata for topbar header
const VIEW_META = {
  dashboard: { title: "Dashboard", subtitle: "Financial overview & quick entry" },
  expense: { title: "Expense", subtitle: "Track spending, bills & categories" },
  ledger: { title: "Ledger", subtitle: "Complete chronological statement with running balance" },
  income: { title: "Income", subtitle: "Record earnings, revenue & receipts" },
  courier: { title: "Courier", subtitle: "Daily parcel quantity, sent amount & collection" },
  sale: { title: "Sale", subtitle: "Invoices, customer payments & dues" },
  report: { title: "Report", subtitle: "Profit & loss, category breakdown & export" },
  bank: { title: "Bank", subtitle: "Bank accounts, deposits, withdrawals & transfers" },
  "mobile-bank": { title: "Mobile Bank", subtitle: "bKash, Nagad, Rocket & MFS wallets" },
  asset: { title: "Asset", subtitle: "Branch-wise assets & combined valuation report" },
  cheque: { title: "Cheque List", subtitle: "Track party cheques, serials & deposit status" },
  loan: { title: "Loan & Investment", subtitle: "Loans, investments & monthly EMI schedule" },
  setting: { title: "Setting", subtitle: "Business profile, security & backups" }
};

// App state
const state = {
  user: null,
  activeView: "dashboard",
  activeLedgerTab: "supplier",
  unsubscribe: null,
  rawDocs: [],
  txs: [],
  sales: [],
  couriers: [],
  suppliers: [],
  supplierTxs: [],
  branches: [],
  assets: [],
  cheques: [],
  loans: [],
  accounts: [],
  settingDoc: null,
  settings: {
    businessName: "My Accounts",
    ownerName: "",
    phone: "",
    address: "",
    currency: "৳",
    compactSidebar: false
  }
};

// Core DOM elements
const authSection = document.getElementById("auth-section");
const appSection = document.getElementById("app-section");
const authForm = document.getElementById("auth-form");
const authError = document.getElementById("auth-error");
const emailInput = document.getElementById("email");
const passwordInput = document.getElementById("password");

const userEmailDisplay = document.getElementById("user-email");
const sidebarUserAvatar = document.getElementById("sidebar-user-avatar");
const sidebarBrandName = document.getElementById("sidebar-brand-name");
const pageTitleEl = document.getElementById("page-title");
const pageSubtitleEl = document.getElementById("page-subtitle");
const topbarBalanceEl = document.getElementById("topbar-balance");

const confirmDialog = document.getElementById("confirm-dialog");
const confirmTitleEl = document.getElementById("confirm-dialog-title");
const confirmMsgEl = document.getElementById("confirm-dialog-message");
const confirmOkEl = document.getElementById("confirm-dialog-ok");
const toastContainer = document.getElementById("toast-container");

// ---------- Utility Helpers ----------

function safeStorageGet(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeStorageSet(key, val) {
  try {
    localStorage.setItem(key, val);
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function todayISO() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function toTimestampMillis(createdAt) {
  if (!createdAt) return Date.now();
  if (typeof createdAt.toMillis === "function") return createdAt.toMillis();
  if (typeof createdAt.seconds === "number") return createdAt.seconds * 1000;
  const parsed = Date.parse(createdAt);
  return Number.isNaN(parsed) ? Date.now() : parsed;
}

function normalizeISO(data) {
  if (data.isoDate && /^\d{4}-\d{2}-\d{2}$/.test(data.isoDate)) {
    return data.isoDate;
  }
  if (data.date) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(data.date)) return data.date;
    const dmy = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(data.date).trim());
    if (dmy) {
      return `${dmy[3]}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}`;
    }
  }
  if (data.createdAt && typeof data.createdAt.toDate === "function") {
    const d = data.createdAt.toDate();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }
  return todayISO();
}

function formatDisplayDate(iso) {
  if (!iso) return "";
  const parts = iso.split("-");
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function addMonthsClamp(iso, monthsToAdd) {
  const parts = String(iso || todayISO()).split("-").map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return todayISO();
  const [y, m, d] = parts;
  const totalMonths = y * 12 + (m - 1) + monthsToAdd;
  const targetY = Math.floor(totalMonths / 12);
  const targetM = (totalMonths % 12) + 1;
  const maxDay = new Date(Date.UTC(targetY, targetM, 0)).getUTCDate();
  const clampedD = Math.min(d, maxDay);
  return `${targetY}-${String(targetM).padStart(2, "0")}-${String(clampedD).padStart(2, "0")}`;
}

function diffDaysISO(targetIso, fromIso) {
  const a = String(targetIso || "").split("-").map(Number);
  const b = String(fromIso || "").split("-").map(Number);
  if (a.length !== 3 || b.length !== 3) return 0;
  const utcA = Date.UTC(a[0], a[1] - 1, a[2]);
  const utcB = Date.UTC(b[0], b[1] - 1, b[2]);
  return Math.round((utcA - utcB) / 86400000);
}

function formatMonthYear(iso) {
  const parts = String(iso || "").split("-").map(Number);
  if (parts.length !== 3) return iso || "";
  const names = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${names[(parts[1] - 1) % 12] || ""} ${parts[0]}`;
}

function formatMoney(amount) {
  const num = Number(amount || 0);
  const sign = num < 0 ? "-" : "";
  const absFormatted = Math.abs(num).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
  return `${sign}${state.settings.currency || "৳"} ${absFormatted}`;
}

function showToast(message, variant = "info") {
  const el = document.createElement("div");
  el.className = `toast ${variant}`;
  el.textContent = message;
  toastContainer.appendChild(el);
  setTimeout(() => {
    el.remove();
  }, 3200);
}

function confirmAction({ title, message, okText = "Confirm", okVariant = "danger" }) {
  return new Promise((resolve) => {
    if (!confirmDialog || typeof confirmDialog.showModal !== "function") {
      resolve(window.confirm(message));
      return;
    }
    confirmTitleEl.textContent = title;
    confirmMsgEl.textContent = message;
    confirmOkEl.textContent = okText;
    confirmOkEl.className = `btn ${okVariant}`;

    const onClose = () => {
      confirmDialog.removeEventListener("close", onClose);
      resolve(confirmDialog.returnValue === "confirm");
    };
    confirmDialog.addEventListener("close", onClose, { once: true });
    confirmDialog.showModal();
  });
}

function setDefaultDates() {
  const today = todayISO();
  [
    "tx-date",
    "exp-date",
    "inc-date",
    "cour-date",
    "sale-date",
    "bank-tx-date",
    "mfs-tx-date",
    "sup-tx-date",
    "asset-date",
    "chq-date",
    "loan-start-date"
  ].forEach((id) => {
    const el = document.getElementById(id);
    if (el && !el.value) el.value = today;
  });
  const loanEmiEl = document.getElementById("loan-emi-date");
  if (loanEmiEl && !loanEmiEl.value) {
    loanEmiEl.value = addMonthsClamp(today, 1);
  }
}

function channelLabel(channel, accountName) {
  if (channel === "bank") return accountName ? `Bank (${accountName})` : "Bank";
  if (channel === "mobile_bank") return accountName ? `MFS (${accountName})` : "Mobile Bank";
  return "Cash";
}

function channelBadgeHtml(channel, accountName) {
  const cls = channel === "bank" ? "bank" : channel === "mobile_bank" ? "mobile_bank" : "cash";
  return `<span class="badge ${cls}">${escapeHtml(channelLabel(channel, accountName))}</span>`;
}

function formatModuleLabel(mod) {
  const map = {
    income: "Income",
    expense: "Expense",
    sale: "Sale",
    courier: "Courier",
    supplier: "Supplier Payment",
    cheque: "Cheque",
    loan: "Loan & EMI",
    bank: "Bank",
    mobile_bank: "Mobile Bank"
  };
  return map[mod] || "Entry";
}

function getAccountById(id) {
  return state.accounts.find((a) => a.id === id) || null;
}

function getAccountsByGroup(group) {
  return state.accounts.filter((a) => a.accountGroup === group);
}

function formatAccountOptionText(acc) {
  const suffix = acc.number ? ` (${acc.number})` : "";
  return `${acc.provider} - ${acc.title}${suffix}`;
}

function syncChannelAccountPicker(channelId, wrapId, selectId) {
  const channelEl = document.getElementById(channelId);
  const wrapEl = document.getElementById(wrapId);
  const selectEl = document.getElementById(selectId);
  if (!channelEl || !wrapEl || !selectEl) return;

  const channel = channelEl.value;
  if (channel === "bank" || channel === "mobile_bank") {
    const list = getAccountsByGroup(channel);
    wrapEl.classList.remove("hidden");
    if (list.length === 0) {
      selectEl.innerHTML = `<option value="">Default ${channel === "bank" ? "Bank" : "Mobile Bank"} (No account added)</option>`;
    } else {
      selectEl.innerHTML = list
        .map((acc) => `<option value="${escapeHtml(acc.id)}">${escapeHtml(formatAccountOptionText(acc))}</option>`)
        .join("");
    }
  } else {
    wrapEl.classList.add("hidden");
    selectEl.innerHTML = "";
  }
}

function getSelectedAccountMeta(channelId, selectId) {
  const channel = document.getElementById(channelId)?.value || "cash";
  if (channel === "cash") return { channel: "cash", accountId: "", accountName: "Cash" };
  const selectEl = document.getElementById(selectId);
  const accountId = selectEl?.value || "";
  const acc = accountId ? getAccountById(accountId) : null;
  const accountName = acc ? formatAccountOptionText(acc) : channel === "bank" ? "Bank" : "Mobile Bank";
  return { channel, accountId, accountName };
}

function refreshAllAccountPickers() {
  syncChannelAccountPicker("tx-channel", "tx-account-wrap", "tx-account");
  syncChannelAccountPicker("exp-channel", "exp-account-wrap", "exp-account");
  syncChannelAccountPicker("inc-channel", "inc-account-wrap", "inc-account");
  syncChannelAccountPicker("cour-channel", "cour-account-wrap", "cour-account");
  syncChannelAccountPicker("sale-channel", "sale-account-wrap", "sale-account");
  syncSupplierTxFormFields();

  // Refresh Supplier dropdowns while preserving current selection
  const supFormSel = document.getElementById("sup-tx-supplier");
  const supFilterSel = document.getElementById("sup-filter-supplier");
  const sortedSups = [...state.suppliers].sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));

  if (supFormSel) {
    const prev = supFormSel.value;
    supFormSel.innerHTML = sortedSups.length
      ? sortedSups
          .map((s) => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.name)}${s.phone ? ` (${escapeHtml(s.phone)})` : ""}</option>`)
          .join("")
      : `<option value="">Add a supplier first</option>`;
    if (prev && sortedSups.some((s) => s.id === prev)) supFormSel.value = prev;
  }

  if (supFilterSel) {
    const prevFilter = supFilterSel.value || "all";
    supFilterSel.innerHTML = [
      `<option value="all">All Suppliers</option>`,
      ...sortedSups.map(
        (s) => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.name)}${s.phone ? ` (${escapeHtml(s.phone)})` : ""}</option>`
      )
    ].join("");
    supFilterSel.value = prevFilter === "all" || sortedSups.some((s) => s.id === prevFilter) ? prevFilter : "all";
  }

  // Bank & MFS dedicated transaction selects
  const bankSel = document.getElementById("bank-tx-account");
  const bankFilterAccSel = document.getElementById("bank-filter-account");
  const banks = getAccountsByGroup("bank");
  if (bankSel) {
    const prevBank = bankSel.value;
    bankSel.innerHTML = banks.length
      ? banks.map((a) => `<option value="${escapeHtml(a.id)}">${escapeHtml(formatAccountOptionText(a))}</option>`).join("")
      : `<option value="">Add a bank account first</option>`;
    if (prevBank && banks.some((a) => a.id === prevBank)) bankSel.value = prevBank;
  }
  if (bankFilterAccSel) {
    const prevAccFilter = bankFilterAccSel.value || "all";
    bankFilterAccSel.innerHTML = [
      `<option value="all">All Banks</option>`,
      ...banks.map((a) => `<option value="${escapeHtml(a.id)}">${escapeHtml(formatAccountOptionText(a))}</option>`)
    ].join("");
    bankFilterAccSel.value = prevAccFilter === "all" || banks.some((a) => a.id === prevAccFilter) ? prevAccFilter : "all";
  }

  // Refresh Branch dropdowns in Bank view
  const branchTxSel = document.getElementById("bank-tx-branch");
  const branchFilterSel = document.getElementById("bank-filter-branch");
  const sortedBranches = [...state.branches].sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));
  if (branchTxSel) {
    const prevBr = branchTxSel.value;
    branchTxSel.innerHTML = [
      `<option value="">General / No Branch</option>`,
      ...sortedBranches.map((b) => `<option value="${escapeHtml(b.id)}">${escapeHtml(b.name)}</option>`)
    ].join("");
    if (prevBr && sortedBranches.some((b) => b.id === prevBr)) branchTxSel.value = prevBr;
  }
  if (branchFilterSel) {
    const prevBrFilter = branchFilterSel.value || "all";
    branchFilterSel.innerHTML = [
      `<option value="all">All Branches</option>`,
      `<option value="__none__">General / No Branch</option>`,
      ...sortedBranches.map((b) => `<option value="${escapeHtml(b.id)}">${escapeHtml(b.name)}</option>`)
    ].join("");
    branchFilterSel.value =
      prevBrFilter === "all" || prevBrFilter === "__none__" || sortedBranches.some((b) => b.id === prevBrFilter)
        ? prevBrFilter
        : "all";
  }

  // Refresh Branch & Category dropdowns in Asset view
  const assetBranchSel = document.getElementById("asset-branch");
  const assetFilterBrSel = document.getElementById("asset-filter-branch");
  const assetFilterCatSel = document.getElementById("asset-filter-category");
  if (assetBranchSel) {
    const prevAssetBr = assetBranchSel.value || "__general__";
    assetBranchSel.innerHTML = [
      `<option value="__general__">Head Office / General</option>`,
      ...sortedBranches.map((b) => `<option value="${escapeHtml(b.id)}">${escapeHtml(b.name)}</option>`)
    ].join("");
    assetBranchSel.value =
      prevAssetBr === "__general__" || sortedBranches.some((b) => b.id === prevAssetBr) ? prevAssetBr : "__general__";
  }
  if (assetFilterBrSel) {
    const prevAssetFilter = assetFilterBrSel.value || "all";
    assetFilterBrSel.innerHTML = [
      `<option value="all">All Branches (Combined)</option>`,
      `<option value="__general__">Head Office / General</option>`,
      ...sortedBranches.map((b) => `<option value="${escapeHtml(b.id)}">${escapeHtml(b.name)}</option>`)
    ].join("");
    assetFilterBrSel.value =
      prevAssetFilter === "all" || prevAssetFilter === "__general__" || sortedBranches.some((b) => b.id === prevAssetFilter)
        ? prevAssetFilter
        : "all";
  }
  if (assetFilterCatSel) {
    const prevCat = assetFilterCatSel.value || "all";
    const cats = [...new Set(state.assets.map((a) => (a.category || "Uncategorized").trim()))].sort((a, b) =>
      a.localeCompare(b)
    );
    assetFilterCatSel.innerHTML = [
      `<option value="all">All Categories</option>`,
      ...cats.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`)
    ].join("");
    assetFilterCatSel.value = prevCat === "all" || cats.includes(prevCat) ? prevCat : "all";
  }

  // Refresh Branch dropdowns in Expense & Quick Entry forms
  ["exp-branch", "tx-branch"].forEach((selId) => {
    const el = document.getElementById(selId);
    if (!el) return;
    const prevVal = el.value || "__general__";
    el.innerHTML = [
      `<option value="__general__">Head Office / General</option>`,
      ...sortedBranches.map((b) => `<option value="${escapeHtml(b.id)}">${escapeHtml(b.name)}</option>`)
    ].join("");
    el.value = prevVal === "__general__" || sortedBranches.some((b) => b.id === prevVal) ? prevVal : "__general__";
  });

  const mfsSel = document.getElementById("mfs-tx-account");
  const wallets = getAccountsByGroup("mobile_bank");
  if (mfsSel) {
    mfsSel.innerHTML = wallets.length
      ? wallets.map((a) => `<option value="${escapeHtml(a.id)}">${escapeHtml(formatAccountOptionText(a))}</option>`).join("")
      : `<option value="">Add a mobile wallet first</option>`;
  }

  // Cheque Bank Account optional sync dropdown
  const chqBankAccSel = document.getElementById("chq-bank-account");
  if (chqBankAccSel) {
    const prevChqBank = chqBankAccSel.value || "";
    chqBankAccSel.innerHTML = [
      `<option value="">Track Only (Manual)</option>`,
      ...banks.map((a) => `<option value="${escapeHtml(a.id)}">${escapeHtml(formatAccountOptionText(a))}</option>`)
    ].join("");
    chqBankAccSel.value = prevChqBank === "" || banks.some((a) => a.id === prevChqBank) ? prevChqBank : "";
  }

  // Loan & Investment sync account picker + loan filter dropdown
  syncChannelAccountPicker("loan-channel", "loan-account-wrap", "loan-account");
  const loanFilterSel = document.getElementById("loan-filter-loan");
  if (loanFilterSel) {
    const prevLoanFilter = loanFilterSel.value || "all";
    loanFilterSel.innerHTML = [
      `<option value="all">All Loans &amp; Investments</option>`,
      ...state.loans.map((l) => `<option value="${escapeHtml(l.id)}">${escapeHtml(l.party)} (${formatMoney(l.principal)})</option>`)
    ].join("");
    loanFilterSel.value = prevLoanFilter === "all" || state.loans.some((l) => l.id === prevLoanFilter) ? prevLoanFilter : "all";
  }
}

async function deleteFirestoreDoc(docId, label = "entry") {
  const isLinkedAssetExpense = state.txs.some(
    (t) => t.id === docId && t.type === "expense" && String(t.category || "").trim().toLowerCase() === "asset"
  );
  const message = isLinkedAssetExpense
    ? "This entry is linked between Expense and Branch Asset. Deleting it will remove both records. Continue?"
    : `Are you sure you want to delete this ${label}? This cannot be undone.`;

  const ok = await confirmAction({
    title: "Delete Record",
    message,
    okText: "Delete",
    okVariant: "danger"
  });
  if (!ok) return;

  try {
    await deleteDoc(doc(db, "transactions", docId));
    showToast(`${label} deleted`, "success");
  } catch (err) {
    showToast("Failed to delete: " + err.message, "error");
  }
}

// ---------- Sidebar & Navigation ----------

function setSidebarMobileOpen(open) {
  appSection.classList.toggle("sidebar-open", open);
  const menuBtn = document.getElementById("mobile-menu-btn");
  if (menuBtn) menuBtn.setAttribute("aria-expanded", String(open));
}

function applyCompactSidebar(compact) {
  state.settings.compactSidebar = Boolean(compact);
  appSection.classList.toggle("sidebar-collapsed", state.settings.compactSidebar);
  const chk = document.getElementById("set-compact-sidebar");
  if (chk) chk.checked = state.settings.compactSidebar;
}

function setActiveView(viewId, focusSelector = null) {
  if (!VIEW_META[viewId]) viewId = "dashboard";
  state.activeView = viewId;

  document.querySelectorAll(".view-panel").forEach((panel) => {
    panel.classList.toggle("active", panel.id === `view-${viewId}`);
  });

  document.querySelectorAll(".sidebar-nav .nav-item").forEach((btn) => {
    const isCurrent = btn.dataset.view === viewId;
    btn.classList.toggle("active", isCurrent);
    if (isCurrent) {
      btn.setAttribute("aria-current", "page");
    } else {
      btn.removeAttribute("aria-current");
    }
  });

  pageTitleEl.textContent = VIEW_META[viewId].title;
  pageSubtitleEl.textContent = VIEW_META[viewId].subtitle;
  setSidebarMobileOpen(false);

  if (window.location.hash !== `#${viewId}`) {
    history.replaceState(null, "", `#${viewId}`);
  }

  if (focusSelector) {
    const target = document.querySelector(focusSelector);
    if (target) setTimeout(() => target.focus(), 60);
  }
}

function setActiveLedgerTab(tabName) {
  const tab = tabName === "account" ? "account" : "supplier";
  state.activeLedgerTab = tab;

  const supBtn = document.getElementById("ledger-tab-supplier");
  const accBtn = document.getElementById("ledger-tab-account");
  const supPane = document.getElementById("ledger-pane-supplier");
  const accPane = document.getElementById("ledger-pane-account");

  if (supBtn && accBtn && supPane && accPane) {
    const isSup = tab === "supplier";
    supBtn.classList.toggle("active", isSup);
    supBtn.setAttribute("aria-selected", String(isSup));
    accBtn.classList.toggle("active", !isSup);
    accBtn.setAttribute("aria-selected", String(!isSup));
    supPane.classList.toggle("active", isSup);
    accPane.classList.toggle("active", !isSup);
  }
}

function wireSidebarAndNavigation() {
  document.querySelectorAll(".sidebar-nav .nav-item").forEach((btn) => {
    btn.addEventListener("click", () => setActiveView(btn.dataset.view));
  });

  document.querySelectorAll("[data-nav]").forEach((el) => {
    el.addEventListener("click", () => {
      const targetView = el.dataset.nav;
      if (targetView === "ledger" && el.dataset.ledgerOpen) {
        setActiveLedgerTab(el.dataset.ledgerOpen);
      }
      const focusMap = { income: "#inc-title", expense: "#exp-title" };
      setActiveView(targetView, focusMap[targetView] || null);
    });
  });

  document.querySelectorAll("[data-ledger-tab]").forEach((btn) => {
    btn.addEventListener("click", () => setActiveLedgerTab(btn.dataset.ledgerTab));
  });

  document.getElementById("mobile-menu-btn")?.addEventListener("click", () => {
    setSidebarMobileOpen(!appSection.classList.contains("sidebar-open"));
  });

  document.getElementById("sidebar-close-btn")?.addEventListener("click", () => {
    setSidebarMobileOpen(false);
  });

  document.getElementById("sidebar-backdrop")?.addEventListener("click", () => {
    setSidebarMobileOpen(false);
  });

  document.getElementById("sidebar-collapse-btn")?.addEventListener("click", () => {
    const next = !state.settings.compactSidebar;
    applyCompactSidebar(next);
    if (state.user) {
      safeStorageSet(`rafin_compact_${state.user.uid}`, next ? "1" : "0");
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && appSection.classList.contains("sidebar-open")) {
      setSidebarMobileOpen(false);
    }
  });

  window.addEventListener("hashchange", () => {
    const hashView = window.location.hash.replace("#", "");
    if (VIEW_META[hashView]) setActiveView(hashView);
  });
}

// ---------- Authentication ----------

const loginBtn = document.getElementById("login-btn");
const signupBtn = document.getElementById("signup-btn");
const authModeToggleBtn = document.getElementById("auth-mode-toggle");
const togglePwBtn = document.getElementById("toggle-pw-btn");
const authForgotBtn = document.getElementById("auth-forgot-btn");
let authMode = "login";
let authBusy = false;

function setAuthMode(nextMode) {
  authMode = nextMode === "signup" ? "signup" : "login";
  const isSignup = authMode === "signup";
  authError.textContent = "";

  document.getElementById("auth-heading").textContent = isSignup ? "Create Account" : "Log In";
  document.getElementById("auth-username-row").classList.toggle("hidden", !isSignup);
  document.getElementById("auth-terms-row").classList.toggle("hidden", !isSignup);
  document.getElementById("auth-forgot-row").classList.toggle("hidden", isSignup);
  loginBtn.classList.toggle("hidden", isSignup);
  signupBtn.classList.toggle("hidden", !isSignup);

  passwordInput.setAttribute("autocomplete", isSignup ? "new-password" : "current-password");
  document.getElementById("auth-side-title").textContent = isSignup ? "Welcome Back!" : "Get Started";
  document.getElementById("auth-side-sub").textContent = isSignup ? "Already have an account?" : "Don't have an account?";
  authModeToggleBtn.textContent = isSignup ? "Log in" : "Sign Up";
}

authModeToggleBtn.addEventListener("click", () => {
  setAuthMode(authMode === "login" ? "signup" : "login");
});

togglePwBtn.addEventListener("click", () => {
  const isHidden = passwordInput.type === "password";
  passwordInput.type = isHidden ? "text" : "password";
  togglePwBtn.setAttribute("aria-label", isHidden ? "Hide password" : "Show password");
});

authForgotBtn.addEventListener("click", async () => {
  const email = emailInput.value.trim();
  authError.textContent = "";
  if (!email) {
    authError.textContent = "Enter your e-mail address above, then click Forgot password.";
    emailInput.focus();
    return;
  }
  try {
    await sendPasswordResetEmail(auth, email);
    showToast(`Password reset email sent to ${email}`, "success");
  } catch (error) {
    authError.textContent = error.message;
  }
});

async function handleLogin() {
  if (authBusy) return;
  const email = emailInput.value.trim();
  const password = passwordInput.value;
  authError.textContent = "";

  if (!email || !password) {
    authError.textContent = "Please enter your email and password.";
    return;
  }

  authBusy = true;
  loginBtn.disabled = true;
  loginBtn.textContent = "Logging in...";
  try {
    await signInWithEmailAndPassword(auth, email, password);
  } catch (error) {
    console.error("Login error:", error);
    authError.textContent = error.message;
  } finally {
    authBusy = false;
    loginBtn.disabled = false;
    loginBtn.textContent = "Log In";
  }
}

async function handleSignup() {
  if (authBusy) return;
  const username = (document.getElementById("auth-username")?.value || "").trim();
  const email = emailInput.value.trim();
  const password = passwordInput.value;
  const termsAccepted = document.getElementById("auth-terms")?.checked ?? true;
  authError.textContent = "";

  if (!termsAccepted) {
    authError.textContent = "Please accept the terms of the agreement.";
    return;
  }

  if (!email || password.length < 6) {
    authError.textContent = "Enter a valid email and password (at least 6 characters).";
    return;
  }

  authBusy = true;
  signupBtn.disabled = true;
  signupBtn.textContent = "Creating...";
  try {
    const cred = await createUserWithEmailAndPassword(auth, email, password);
    if (username && cred?.user?.uid) {
      try {
        await addDoc(collection(db, "transactions"), {
          uid: cred.user.uid,
          recordType: "setting",
          businessName: "My Accounts",
          ownerName: username,
          currency: "৳",
          compactSidebar: false,
          createdAt: serverTimestamp()
        });
      } catch {
        // Non-fatal if user settings doc saves later
      }
    }
  } catch (error) {
    console.error("Signup error:", error);
    authError.textContent = error.message;
  } finally {
    authBusy = false;
    signupBtn.disabled = false;
    signupBtn.textContent = "Sign Up";
  }
}

authForm.addEventListener("submit", (e) => {
  e.preventDefault();
  if (authMode === "signup") handleSignup();
  else handleLogin();
});

[emailInput, passwordInput].forEach((inputEl) => {
  inputEl.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      if (authMode === "signup") handleSignup();
      else handleLogin();
    }
  });
});

loginBtn.addEventListener("click", handleLogin);
signupBtn.addEventListener("click", handleSignup);

function handleLogout() {
  signOut(auth);
}

document.getElementById("logout-btn").addEventListener("click", handleLogout);
document.getElementById("set-logout-btn").addEventListener("click", handleLogout);

onAuthStateChanged(auth, (user) => {
  if (state.unsubscribe) {
    state.unsubscribe();
    state.unsubscribe = null;
  }

  if (user) {
    state.user = user;
    userEmailDisplay.textContent = user.email || "";
    sidebarUserAvatar.textContent = (user.email || "U").charAt(0).toUpperCase();
    document.getElementById("set-user-email").textContent = user.email || "-";
    document.getElementById("set-uid").textContent = user.uid;

    const savedCompact = safeStorageGet(`rafin_compact_${user.uid}`) === "1";
    applyCompactSidebar(savedCompact);

    authSection.classList.add("hidden");
    appSection.classList.remove("hidden");
    setDefaultDates();

    const hashView = window.location.hash.replace("#", "");
    setActiveView(VIEW_META[hashView] ? hashView : "dashboard");

    subscribeUserRecords();
  } else {
    state.user = null;
    state.rawDocs = [];
    state.txs = [];
    state.sales = [];
    state.couriers = [];
    state.suppliers = [];
    state.supplierTxs = [];
    state.branches = [];
    state.assets = [];
    state.cheques = [];
    state.loans = [];
    state.accounts = [];
    state.settingDoc = null;
    state.settings = {
      businessName: "My Accounts",
      ownerName: "",
      phone: "",
      address: "",
      currency: "৳",
      compactSidebar: false
    };
    applyCompactSidebar(false);
    sidebarBrandName.textContent = "My Accounts";
    authSection.classList.remove("hidden");
    appSection.classList.add("hidden");
  }
});

// ---------- Firestore Real-time Sync ----------

function subscribeUserRecords() {
  const orderedQuery = query(
    collection(db, "transactions"),
    where("uid", "==", state.user.uid),
    orderBy("createdAt", "desc")
  );

  const handleSnapshot = (snapshot) => {
    const docs = [];
    snapshot.forEach((docSnap) => {
      const data = docSnap.data();
      docs.push({
        id: docSnap.id,
        ...data,
        isoDate: normalizeISO(data),
        sortMs: toTimestampMillis(data.createdAt)
      });
    });

    docs.sort((a, b) => {
      if (a.isoDate !== b.isoDate) return b.isoDate.localeCompare(a.isoDate);
      return b.sortMs - a.sortMs;
    });

    processRecords(docs);
    renderAll();
  };

  state.unsubscribe = onSnapshot(orderedQuery, handleSnapshot, (error) => {
    console.warn("Ordered query error, falling back to basic uid query:", error.code);
    if (error.code === "failed-precondition") {
      if (state.unsubscribe) state.unsubscribe();
      const fallbackQuery = query(
        collection(db, "transactions"),
        where("uid", "==", state.user.uid)
      );
      state.unsubscribe = onSnapshot(fallbackQuery, handleSnapshot, (err) => {
        showToast("Firestore sync error: " + err.message, "error");
      });
    } else {
      showToast("Firestore error: " + error.message, "error");
    }
  });
}

function processRecords(docs) {
  state.rawDocs = docs;
  state.txs = [];
  state.sales = [];
  state.couriers = [];
  state.suppliers = [];
  state.supplierTxs = [];
  state.branches = [];
  state.assets = [];
  state.cheques = [];
  state.loans = [];
  state.accounts = [];
  state.settingDoc = null;

  for (const item of docs) {
    const kind = item.recordType || "tx";
    if (kind === "account") {
      state.accounts.push(item);
    } else if (kind === "sale") {
      state.sales.push(item);
    } else if (kind === "courier") {
      state.couriers.push(item);
    } else if (kind === "supplier") {
      state.suppliers.push(item);
    } else if (kind === "supplier_tx") {
      state.supplierTxs.push(item);
    } else if (kind === "branch") {
      state.branches.push(item);
    } else if (kind === "asset") {
      state.assets.push(item);
    } else if (kind === "cheque") {
      state.cheques.push(item);
    } else if (kind === "loan") {
      state.loans.push(item);
    } else if (kind === "setting") {
      if (!state.settingDoc) state.settingDoc = item;
    } else {
      const txItem = {
        ...item,
        channel: item.channel || "cash",
        module: item.module || (item.type === "income" ? "income" : "expense"),
        amount: Number(item.amount || 0),
        charge: Number(item.charge || 0)
      };
      state.txs.push(txItem);

      if (txItem.type === "expense" && String(txItem.category || "").trim().toLowerCase() === "asset") {
        state.assets.push({
          id: txItem.id,
          fromExpense: true,
          branchId: txItem.branchId || "__general__",
          branchName: txItem.branchName || "Head Office / General",
          name: txItem.title,
          category: "Asset (From Expense)",
          qty: Number(txItem.assetQty || 1),
          amount: txItem.amount,
          note: txItem.note || "",
          isoDate: txItem.isoDate,
          sortMs: txItem.sortMs
        });
      }
    }
  }

  if (state.settingDoc) {
    state.settings = {
      businessName: state.settingDoc.businessName || "My Accounts",
      ownerName: state.settingDoc.ownerName || "",
      phone: state.settingDoc.phone || "",
      address: state.settingDoc.address || "",
      currency: state.settingDoc.currency || "৳",
      compactSidebar: Boolean(state.settingDoc.compactSidebar)
    };
    applyCompactSidebar(state.settings.compactSidebar);
  }
}

// ---------- Accounting Engine (Single Source of Truth) ----------

function buildFinancialSummary() {
  const accountBalances = {};
  const accountStats = {};

  for (const acc of state.accounts) {
    const open = Number(acc.openingBalance || 0);
    accountBalances[acc.id] = open;
    accountStats[acc.id] = { opening: open, inflow: 0, outflow: 0 };
  }

  let cashBalance = 0;
  let unlinkedBankBalance = 0;
  let unlinkedMfsBalance = 0;
  let totalIncome = 0;
  let totalExpense = 0;

  const creditChannel = (channel, accountId, amt) => {
    if (amt === 0) return;
    if (channel === "cash") {
      cashBalance += amt;
    } else if (accountId && accountId in accountBalances) {
      accountBalances[accountId] += amt;
      if (amt >= 0) accountStats[accountId].inflow += amt;
      else accountStats[accountId].outflow += Math.abs(amt);
    } else if (channel === "bank") {
      unlinkedBankBalance += amt;
    } else if (channel === "mobile_bank") {
      unlinkedMfsBalance += amt;
    } else {
      cashBalance += amt;
    }
  };

  // Ledger entries normalized across all modules
  const ledgerEntries = [];

  for (const tx of state.txs) {
    const amt = Number(tx.amount || 0);
    const chg = Number(tx.charge || 0);

    if (tx.type === "income") {
      totalIncome += amt;
      creditChannel(tx.channel, tx.accountId, amt);
      ledgerEntries.push({
        id: tx.id,
        isoDate: tx.isoDate,
        sortMs: tx.sortMs,
        title: tx.title,
        module: tx.module || "income",
        category: tx.category || "Income",
        channel: tx.channel,
        accountName: tx.accountName,
        credit: amt,
        debit: 0,
        note: [tx.branchName ? `Branch: ${tx.branchName}` : "", tx.note || ""].filter(Boolean).join(" • ")
      });
    } else if (tx.type === "expense") {
      const totalOut = amt + chg;
      totalExpense += totalOut;
      creditChannel(tx.channel, tx.accountId, -totalOut);
      ledgerEntries.push({
        id: tx.id,
        isoDate: tx.isoDate,
        sortMs: tx.sortMs,
        title: chg > 0 ? `${tx.title} (incl. fee ${formatMoney(chg)})` : tx.title,
        module: tx.module || "expense",
        category: tx.category || "Expense",
        channel: tx.channel,
        accountName: tx.accountName,
        credit: 0,
        debit: totalOut,
        note: [tx.branchName ? `Branch: ${tx.branchName}` : "", tx.note || ""].filter(Boolean).join(" • ")
      });
    } else if (tx.type === "transfer") {
      creditChannel(tx.channel, tx.accountId, -(amt + chg));
      creditChannel(tx.toChannel, tx.toAccountId, amt);
      totalExpense += chg;
      ledgerEntries.push({
        id: tx.id,
        isoDate: tx.isoDate,
        sortMs: tx.sortMs,
        title: `${tx.title} (${formatMoney(amt)} ${channelLabel(tx.channel, tx.accountName)} → ${channelLabel(tx.toChannel, tx.toAccountName)})`,
        module: tx.module || "bank",
        category: "Transfer",
        channel: tx.channel,
        accountName: tx.accountName,
        transferAmount: amt,
        credit: 0,
        debit: chg,
        note: tx.branchName ? `Branch: ${tx.branchName}` : "Internal transfer"
      });
    }
  }

  for (const sale of state.sales) {
    const paid = Number(sale.paidAmount || 0);
    if (paid > 0) {
      totalIncome += paid;
      creditChannel(sale.channel || "cash", sale.accountId, paid);
      ledgerEntries.push({
        id: sale.id,
        isoDate: sale.isoDate,
        sortMs: sale.sortMs,
        title: `Sale: ${sale.item} (${sale.customer})`,
        module: "sale",
        category: sale.status === "paid" ? "Full Sale" : "Partial Sale",
        channel: sale.channel || "cash",
        accountName: sale.accountName,
        credit: paid,
        debit: 0,
        note: sale.dueAmount > 0 ? `Due: ${formatMoney(sale.dueAmount)}` : ""
      });
    }
  }

  for (const cour of state.couriers) {
    if (cour.includeInAccounts === false) continue;
    const isDaily = cour.entryMode === "daily";
    const collected = isDaily
      ? Number(cour.collectedAmount || 0)
      : cour.status === "delivered"
      ? Number(cour.codAmount || 0)
      : 0;
    const fee = isDaily || cour.status === "delivered" ? Number(cour.deliveryCharge || 0) : 0;

    if (collected > 0) {
      totalIncome += collected;
      creditChannel(cour.channel || "cash", cour.accountId, collected);
      ledgerEntries.push({
        id: cour.id,
        isoDate: cour.isoDate,
        sortMs: cour.sortMs,
        title: isDaily
          ? `Courier Collection: ${cour.service || "Courier"}${cour.qty ? ` (${cour.qty} pcs)` : ""}`
          : `Courier COD: ${cour.customer} (${cour.service})`,
        module: "courier",
        category: "Courier Collection",
        channel: cour.channel || "cash",
        accountName: cour.accountName,
        credit: collected,
        debit: 0,
        note: isDaily ? cour.note || "" : cour.trackingId || ""
      });
    }
    if (fee > 0) {
      totalExpense += fee;
      creditChannel(cour.channel || "cash", cour.accountId, -fee);
      ledgerEntries.push({
        id: `${cour.id}-fee`,
        isoDate: cour.isoDate,
        sortMs: cour.sortMs + 1,
        title: isDaily
          ? `Courier Charge: ${cour.service || "Courier"}`
          : `Delivery Charge: ${cour.customer} (${cour.service})`,
        module: "courier",
        category: "Courier Charge",
        channel: cour.channel || "cash",
        accountName: cour.accountName,
        credit: 0,
        debit: fee,
        note: isDaily ? cour.note || "" : cour.trackingId || ""
      });
    }
  }

  for (const st of state.supplierTxs) {
    if (st.txKind === "payment" && Number(st.amount || 0) > 0) {
      const amt = Number(st.amount || 0);
      totalExpense += amt;
      creditChannel(st.channel || "cash", st.accountId, -amt);
      ledgerEntries.push({
        id: st.id,
        isoDate: st.isoDate,
        sortMs: st.sortMs,
        title: `Supplier Payment: ${st.supplierName || "Supplier"}${st.item ? ` (${st.item})` : ""}`,
        module: "supplier",
        category: "Supplier Payment",
        channel: st.channel || "cash",
        accountName: st.accountName,
        credit: 0,
        debit: amt,
        note: st.note || st.supplierPhone || ""
      });
    }
  }

  for (const chq of state.cheques) {
    if (chq.status === "deposited" && chq.bankAccountId && Number(chq.amount || 0) > 0) {
      const amt = Number(chq.amount || 0);
      const isRec = chq.direction !== "issued";
      const effDate = chq.depositDate || chq.isoDate;
      if (isRec) {
        totalIncome += amt;
        creditChannel("bank", chq.bankAccountId, amt);
        ledgerEntries.push({
          id: chq.id,
          isoDate: effDate,
          sortMs: chq.sortMs,
          title: `Cheque Deposited: ${chq.party} (${chq.bankName} #${chq.serial})`,
          module: "cheque",
          category: "Cheque Cleared",
          channel: "bank",
          accountName: chq.bankAccountName || chq.bankName,
          credit: amt,
          debit: 0,
          note: chq.note || ""
        });
      } else {
        totalExpense += amt;
        creditChannel("bank", chq.bankAccountId, -amt);
        ledgerEntries.push({
          id: chq.id,
          isoDate: effDate,
          sortMs: chq.sortMs,
          title: `Issued Cheque Cleared: ${chq.party} (${chq.bankName} #${chq.serial})`,
          module: "cheque",
          category: "Cheque Paid",
          channel: "bank",
          accountName: chq.bankAccountName || chq.bankName,
          credit: 0,
          debit: amt,
          note: chq.note || ""
        });
      }
    }
  }

  for (const loan of state.loans) {
    if (loan.channel && loan.channel !== "none") {
      const principal = Number(loan.principal || 0);
      const emiAmt = Number(loan.emiAmount || 0);
      const isGiven = loan.loanType === "loan_given";
      if (principal > 0) {
        if (isGiven) {
          totalExpense += principal;
          creditChannel(loan.channel, loan.accountId, -principal);
          ledgerEntries.push({
            id: `${loan.id}-prin`,
            isoDate: loan.startDate || loan.isoDate,
            sortMs: loan.sortMs,
            title: `Loan / Investment Given: ${loan.party}`,
            module: "loan",
            category: "Loan Given",
            channel: loan.channel,
            accountName: loan.accountName,
            credit: 0,
            debit: principal,
            note: loan.note || ""
          });
        } else {
          totalIncome += principal;
          creditChannel(loan.channel, loan.accountId, principal);
          ledgerEntries.push({
            id: `${loan.id}-prin`,
            isoDate: loan.startDate || loan.isoDate,
            sortMs: loan.sortMs,
            title: `${loan.loanType === "investment_received" ? "Investment" : "Loan"} Received: ${loan.party}`,
            module: "loan",
            category: "Loan Principal",
            channel: loan.channel,
            accountName: loan.accountName,
            credit: principal,
            debit: 0,
            note: loan.note || ""
          });
        }
      }
      const paidMap = loan.paidMonths && typeof loan.paidMonths === "object" ? loan.paidMonths : {};
      Object.entries(paidMap).forEach(([instIdx, paidDate]) => {
        if (!paidDate || !(emiAmt > 0)) return;
        const idxNum = Number(instIdx);
        if (isGiven) {
          totalIncome += emiAmt;
          creditChannel(loan.channel, loan.accountId, emiAmt);
          ledgerEntries.push({
            id: `${loan.id}-emi-${idxNum}`,
            isoDate: paidDate,
            sortMs: loan.sortMs + idxNum,
            title: `EMI Received (#${idxNum}): ${loan.party}`,
            module: "loan",
            category: "EMI Collection",
            channel: loan.channel,
            accountName: loan.accountName,
            credit: emiAmt,
            debit: 0,
            note: ""
          });
        } else {
          totalExpense += emiAmt;
          creditChannel(loan.channel, loan.accountId, -emiAmt);
          ledgerEntries.push({
            id: `${loan.id}-emi-${idxNum}`,
            isoDate: paidDate,
            sortMs: loan.sortMs + idxNum,
            title: `EMI Paid (#${idxNum}): ${loan.party}`,
            module: "loan",
            category: "Loan EMI",
            channel: loan.channel,
            accountName: loan.accountName,
            credit: 0,
            debit: emiAmt,
            note: ""
          });
        }
      });
    }
  }

  let totalOpeningBalance = 0;
  let totalBankBalance = unlinkedBankBalance;
  let totalMfsBalance = unlinkedMfsBalance;

  for (const acc of state.accounts) {
    totalOpeningBalance += Number(acc.openingBalance || 0);
    if (acc.accountGroup === "bank") totalBankBalance += accountBalances[acc.id] || 0;
    if (acc.accountGroup === "mobile_bank") totalMfsBalance += accountBalances[acc.id] || 0;
  }

  const totalBalance = totalOpeningBalance + totalIncome - totalExpense;

  // Sort chronologically ascending for running balance
  ledgerEntries.sort((a, b) => {
    if (a.isoDate !== b.isoDate) return a.isoDate.localeCompare(b.isoDate);
    return a.sortMs - b.sortMs;
  });

  let running = totalOpeningBalance;
  for (const entry of ledgerEntries) {
    running = running + entry.credit - entry.debit;
    entry.runningBalance = running;
  }

  return {
    totalIncome,
    totalExpense,
    totalOpeningBalance,
    totalBalance,
    cashBalance,
    totalBankBalance,
    totalMfsBalance,
    accountBalances,
    accountStats,
    ledgerEntries
  };
}

// ---------- Render Functions ----------

function renderAll() {
  const summary = buildFinancialSummary();
  refreshAllAccountPickers();
  renderGlobalChrome(summary);
  renderDashboard(summary);
  renderExpenseView(summary);
  renderSupplierLedgerView();
  renderLedgerView(summary);
  renderIncomeView(summary);
  renderCourierView();
  renderSaleView();
  renderReportView(summary);
  renderBankView(summary);
  renderMobileBankView(summary);
  renderAssetView();
  renderChequeView();
  renderLoanView();
  renderSettingView();
}

function getCourierNormalized(c) {
  const isDaily = c.entryMode === "daily";
  const qty = isDaily ? Number(c.qty || 0) : 1;
  const sentAmount = isDaily ? Number(c.sentAmount || 0) : Number(c.codAmount || 0);
  const returnQty = isDaily ? Number(c.returnQty || 0) : c.status === "returned" ? 1 : 0;
  const returnAmount = isDaily ? Number(c.returnAmount || 0) : c.status === "returned" ? Number(c.codAmount || 0) : 0;
  const collectedAmount = isDaily
    ? Number(c.collectedAmount || 0)
    : c.status === "delivered"
    ? Number(c.codAmount || 0)
    : 0;
  const deliveryCharge = Number(c.deliveryCharge || 0);
  const noteText = isDaily
    ? c.note || ""
    : [c.customer, c.phone, c.trackingId, c.address].filter(Boolean).join(" • ");
  return { isDaily, qty, sentAmount, returnQty, returnAmount, collectedAmount, deliveryCharge, noteText };
}

function renderGlobalChrome(summary) {
  sidebarBrandName.textContent = state.settings.businessName || "My Accounts";
  topbarBalanceEl.textContent = formatMoney(summary.totalBalance);

  const servicePending = {};
  for (const c of state.couriers) {
    const norm = getCourierNormalized(c);
    const svc = c.service || "Courier";
    servicePending[svc] =
      (servicePending[svc] || 0) + norm.sentAmount - norm.returnAmount - norm.collectedAmount - norm.deliveryCharge;
  }
  const activePendingCouriers = Object.values(servicePending).filter((v) => v > 0.005).length;
  const courBadge = document.getElementById("badge-courier");
  courBadge.textContent = String(activePendingCouriers);
  courBadge.classList.toggle("hidden", activePendingCouriers === 0);

  const dueSales = state.sales.filter((s) => Number(s.dueAmount || 0) > 0).length;
  const saleBadge = document.getElementById("badge-sale");
  saleBadge.textContent = String(dueSales);
  saleBadge.classList.toggle("hidden", dueSales === 0);

  const inHandCheques = state.cheques.filter((c) => (c.status || "in_hand") === "in_hand").length;
  const chqBadge = document.getElementById("badge-cheque");
  chqBadge.textContent = String(inHandCheques);
  chqBadge.classList.toggle("hidden", inHandCheques === 0);

  const today = todayISO();
  let dueOrOverdueEmis = 0;
  for (const loan of state.loans) {
    const months = Number(loan.months || 1);
    const paidMap = loan.paidMonths && typeof loan.paidMonths === "object" ? loan.paidMonths : {};
    const firstEmi = loan.firstEmiDate || addMonthsClamp(loan.startDate || loan.isoDate, 1);
    for (let i = 1; i <= months; i++) {
      if (!paidMap[String(i)]) {
        const dueDate = addMonthsClamp(firstEmi, i - 1);
        if (dueDate <= today) dueOrOverdueEmis += 1;
      }
    }
  }
  const loanBadge = document.getElementById("badge-loan");
  loanBadge.textContent = String(dueOrOverdueEmis);
  loanBadge.classList.toggle("hidden", dueOrOverdueEmis === 0);
}

function computeTodayClosingStats(summary) {
  const today = todayISO();
  let todayIn = 0;
  let todayOut = 0;
  let todayInCount = 0;
  let todayOutCount = 0;
  const todayEntries = [];

  for (const entry of summary.ledgerEntries) {
    if (entry.isoDate === today) {
      todayEntries.push(entry);
      if (entry.credit > 0) {
        todayIn += entry.credit;
        todayInCount += 1;
      }
      if (entry.debit > 0) {
        todayOut += entry.debit;
        todayOutCount += 1;
      }
    }
  }

  return {
    today,
    todayIn,
    todayOut,
    todayNet: todayIn - todayOut,
    todayInCount,
    todayOutCount,
    todayEntries,
    available: summary.totalBalance
  };
}

function renderDailySummaryTarget(summary, ids) {
  const stats = computeTodayClosingStats(summary);
  document.getElementById(ids.inId).textContent = formatMoney(stats.todayIn);
  document.getElementById(ids.outId).textContent = formatMoney(stats.todayOut);
  document.getElementById(ids.netId).textContent = formatMoney(stats.todayNet);
  document.getElementById(ids.availId).textContent = formatMoney(stats.available);
  return stats;
}

function renderDashboard(summary) {
  const monthPrefix = todayISO().slice(0, 7);
  const today = todayISO();
  let monthIncome = 0;
  let monthExpense = 0;

  for (const entry of summary.ledgerEntries) {
    if (entry.isoDate.startsWith(monthPrefix)) {
      monthIncome += entry.credit;
      monthExpense += entry.debit;
    }
  }

  const totalSalesVal = state.sales.reduce((sum, s) => sum + Number(s.totalAmount || 0), 0);
  let todayCourierQty = 0;
  let courierReceivable = 0;
  for (const c of state.couriers) {
    const norm = getCourierNormalized(c);
    if (c.isoDate === today) todayCourierQty += norm.qty;
    courierReceivable += norm.sentAmount - norm.returnAmount - norm.collectedAmount - norm.deliveryCharge;
  }

  document.getElementById("total-balance").textContent = formatMoney(summary.totalBalance);
  document.getElementById("total-income").textContent = formatMoney(summary.totalIncome);
  document.getElementById("total-expense").textContent = formatMoney(summary.totalExpense);
  document.getElementById("dash-income-note").textContent = `This month: ${formatMoney(monthIncome)}`;
  document.getElementById("dash-expense-note").textContent = `This month: ${formatMoney(monthExpense)}`;
  document.getElementById("dash-sales-total").textContent = formatMoney(totalSalesVal);
  document.getElementById("dash-courier-note").textContent = `Today: ${todayCourierQty} pcs • Pending: ${formatMoney(Math.max(0, courierReceivable))}`;

  document.getElementById("dash-cash-balance").textContent = formatMoney(summary.cashBalance);
  document.getElementById("dash-bank-balance").textContent = formatMoney(summary.totalBankBalance);
  document.getElementById("dash-mobile-balance").textContent = formatMoney(summary.totalMfsBalance);

  renderDailySummaryTarget(summary, {
    inId: "dash-rep-today-in",
    outId: "dash-rep-today-out",
    netId: "dash-rep-today-net",
    availId: "dash-rep-available"
  });

  const tbody = document.getElementById("transaction-list");
  const recent = summary.ledgerEntries.slice(-10).reverse();

  if (recent.length === 0) {
    tbody.innerHTML = `<tr class="empty-row"><td colspan="7">No transactions yet. Add your first entry above!</td></tr>`;
    return;
  }

  tbody.innerHTML = recent
    .map((entry) => {
      const isCredit = entry.credit > 0;
      const isTransfer = entry.category === "Transfer";
      const typeBadge = isTransfer
        ? `<span class="badge transfer">TRANSFER</span>`
        : isCredit
        ? `<span class="badge income">INCOME</span>`
        : `<span class="badge expense">EXPENSE</span>`;
      const amountVal = isTransfer ? entry.transferAmount || entry.debit : isCredit ? entry.credit : entry.debit;
      const rawId = String(entry.id).replace(/-fee$/, "");
      const canDirectDelete = state.txs.some((t) => t.id === rawId);

      return `
        <tr>
          <td>${escapeHtml(formatDisplayDate(entry.isoDate))}</td>
          <td>${escapeHtml(entry.title)}</td>
          <td>${escapeHtml(entry.category)}</td>
          <td>${channelBadgeHtml(entry.channel, entry.accountName)}</td>
          <td>${typeBadge}</td>
          <td class="num">${formatMoney(amountVal)}</td>
          <td>
            ${
              canDirectDelete
                ? `<button type="button" class="btn delete-btn" data-delete-id="${escapeHtml(rawId)}" data-delete-label="transaction">Delete</button>`
                : `<span class="hint">${escapeHtml(formatModuleLabel(entry.module))}</span>`
            }
          </td>
        </tr>
      `;
    })
    .join("");
}

function renderFilteredTxModule({ type, listId, searchId, channelFilterId, totalId, monthId, todayId, countId, filteredTotalId }) {
  const today = todayISO();
  const monthPrefix = today.slice(0, 7);
  const allOfType = state.txs.filter((t) => t.type === type);
  const effectiveAmt = (t) => (type === "expense" ? Number(t.amount || 0) + Number(t.charge || 0) : Number(t.amount || 0));

  let total = 0;
  let monthTotal = 0;
  let todayTotal = 0;
  for (const t of allOfType) {
    const val = effectiveAmt(t);
    total += val;
    if (t.isoDate.startsWith(monthPrefix)) monthTotal += val;
    if (t.isoDate === today) todayTotal += val;
  }

  document.getElementById(totalId).textContent = formatMoney(total);
  document.getElementById(monthId).textContent = formatMoney(monthTotal);
  document.getElementById(todayId).textContent = formatMoney(todayTotal);
  document.getElementById(countId).textContent = String(allOfType.length);

  const searchVal = (document.getElementById(searchId)?.value || "").trim().toLowerCase();
  const channelVal = document.getElementById(channelFilterId)?.value || "all";

  const filtered = allOfType.filter((t) => {
    const matchesChannel = channelVal === "all" || t.channel === channelVal;
    const hay = `${t.title} ${t.category} ${t.note || ""} ${t.accountName || ""} ${t.branchName || ""}`.toLowerCase();
    return matchesChannel && (!searchVal || hay.includes(searchVal));
  });

  const filteredSum = filtered.reduce((acc, t) => acc + effectiveAmt(t), 0);
  document.getElementById(filteredTotalId).textContent = formatMoney(filteredSum);

  const tbody = document.getElementById(listId);
  if (filtered.length === 0) {
    tbody.innerHTML = `<tr class="empty-row"><td colspan="7">No ${type} entries match your filter.</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered
    .map((t) => {
      const val = effectiveAmt(t);
      const feeHint = type === "expense" && t.charge > 0 ? ` (incl. fee ${formatMoney(t.charge)})` : "";
      const branchMeta = t.branchName
        ? `<span class="sub-cell">${String(t.category || "").trim().toLowerCase() === "asset" ? "Asset → " : "Branch: "}${escapeHtml(t.branchName)}</span>`
        : "";
      return `
      <tr>
        <td>${escapeHtml(formatDisplayDate(t.isoDate))}</td>
        <td>${escapeHtml(t.title + feeHint)}</td>
        <td>${escapeHtml(t.category || "-")}${branchMeta}</td>
        <td>${channelBadgeHtml(t.channel, t.accountName)}</td>
        <td>${escapeHtml(t.note || "-")}</td>
        <td class="num">${formatMoney(val)}</td>
        <td><button type="button" class="btn delete-btn" data-delete-id="${escapeHtml(t.id)}" data-delete-label="${type}">Delete</button></td>
      </tr>
    `;
    })
    .join("");
}

function renderExpenseView(summary) {
  renderDailySummaryTarget(summary, {
    inId: "exp-foot-today-in",
    outId: "exp-foot-today-out",
    netId: "exp-foot-today-net",
    availId: "exp-foot-available"
  });
  renderFilteredTxModule({
    type: "expense",
    listId: "expense-list",
    searchId: "exp-search",
    channelFilterId: "exp-filter-channel",
    totalId: "exp-total",
    monthId: "exp-month",
    todayId: "exp-today",
    countId: "exp-count",
    filteredTotalId: "exp-filtered-total"
  });
}

function renderIncomeView(summary) {
  renderDailySummaryTarget(summary, {
    inId: "inc-foot-today-in",
    outId: "inc-foot-today-out",
    netId: "inc-foot-today-net",
    availId: "inc-foot-available"
  });
  renderFilteredTxModule({
    type: "income",
    listId: "income-list",
    searchId: "inc-search",
    channelFilterId: "inc-filter-channel",
    totalId: "inc-total",
    monthId: "inc-month",
    todayId: "inc-today",
    countId: "inc-count",
    filteredTotalId: "inc-filtered-total"
  });
}

function renderLedgerView(summary) {
  const search = (document.getElementById("led-search")?.value || "").trim().toLowerCase();
  const modFilter = document.getElementById("led-module")?.value || "all";
  const chanFilter = document.getElementById("led-channel")?.value || "all";
  const fromDate = document.getElementById("led-from")?.value || "";
  const toDate = document.getElementById("led-to")?.value || "";

  const filtered = summary.ledgerEntries.filter((e) => {
    if (modFilter !== "all" && e.module !== modFilter) return false;
    if (chanFilter !== "all" && e.channel !== chanFilter) return false;
    if (fromDate && e.isoDate < fromDate) return false;
    if (toDate && e.isoDate > toDate) return false;
    if (search) {
      const hay = `${e.title} ${e.category} ${e.module} ${e.note || ""} ${e.accountName || ""}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  });

  const periodCredit = filtered.reduce((s, e) => s + e.credit, 0);
  const periodDebit = filtered.reduce((s, e) => s + e.debit, 0);

  document.getElementById("led-opening").textContent = formatMoney(summary.totalOpeningBalance);
  document.getElementById("led-credit").textContent = formatMoney(periodCredit);
  document.getElementById("led-debit").textContent = formatMoney(periodDebit);
  document.getElementById("led-closing").textContent = formatMoney(summary.totalBalance);

  const tbody = document.getElementById("ledger-list");
  if (filtered.length === 0) {
    tbody.innerHTML = `<tr class="empty-row"><td colspan="7">No ledger records found for selected filters.</td></tr>`;
    return;
  }

  // Show newest first while preserving chronological running balance on each entry
  const displayRows = [...filtered].reverse();
  tbody.innerHTML = displayRows
    .map(
      (e) => `
      <tr>
        <td>${escapeHtml(formatDisplayDate(e.isoDate))}</td>
        <td>
          ${escapeHtml(e.title)}
          ${e.note ? `<span class="sub-cell">${escapeHtml(e.note)}</span>` : ""}
        </td>
        <td>
          <strong>${escapeHtml(formatModuleLabel(e.module))}</strong>
          <span class="sub-cell">${escapeHtml(e.category)}</span>
        </td>
        <td>${channelBadgeHtml(e.channel, e.accountName)}</td>
        <td class="num">${e.debit > 0 ? formatMoney(e.debit) : "-"}</td>
        <td class="num">${e.credit > 0 ? formatMoney(e.credit) : "-"}</td>
        <td class="num"><strong>${formatMoney(e.runningBalance)}</strong></td>
      </tr>
    `
    )
    .join("");
}

function renderCourierView() {
  const today = todayISO();
  let totalSent = 0;
  let totalQty = 0;
  let totalReturnQty = 0;
  let totalReturnAmt = 0;
  let totalCollected = 0;
  let totalCharge = 0;
  let todaySent = 0;
  let todayQty = 0;
  let todayReturnAmt = 0;
  let todayCollected = 0;

  const serviceStats = {};

  for (const c of state.couriers) {
    const norm = getCourierNormalized(c);
    totalSent += norm.sentAmount;
    totalQty += norm.qty;
    totalReturnQty += norm.returnQty;
    totalReturnAmt += norm.returnAmount;
    totalCollected += norm.collectedAmount;
    totalCharge += norm.deliveryCharge;

    if (c.isoDate === today) {
      todaySent += norm.sentAmount;
      todayQty += norm.qty;
      todayReturnAmt += norm.returnAmount;
      todayCollected += norm.collectedAmount;
    }

    const svc = c.service || "Other";
    if (!serviceStats[svc]) {
      serviceStats[svc] = {
        service: svc,
        qty: 0,
        sent: 0,
        returnQty: 0,
        returnAmt: 0,
        collected: 0,
        charge: 0,
        todayQty: 0
      };
    }
    const ss = serviceStats[svc];
    ss.qty += norm.qty;
    ss.sent += norm.sentAmount;
    ss.returnQty += norm.returnQty;
    ss.returnAmt += norm.returnAmount;
    ss.collected += norm.collectedAmount;
    ss.charge += norm.deliveryCharge;
    if (c.isoDate === today) {
      ss.todayQty += norm.qty;
    }
  }

  const pendingReceivable = totalSent - totalReturnAmt - totalCollected - totalCharge;

  document.getElementById("cour-total-sent").textContent = formatMoney(totalSent);
  document.getElementById("cour-today-sent-note").textContent = `Today: ${formatMoney(todaySent)}`;
  document.getElementById("cour-total-qty").textContent = String(totalQty);
  document.getElementById("cour-today-qty-note").textContent = `Today: ${todayQty} pcs`;
  document.getElementById("cour-total-collected").textContent = formatMoney(totalCollected);
  document.getElementById("cour-today-collected-note").textContent = `Today: ${formatMoney(todayCollected)}`;
  document.getElementById("cour-total-return-amt").textContent = formatMoney(totalReturnAmt);
  document.getElementById("cour-return-qty-note").textContent = `${totalReturnQty} return pcs • Today: ${formatMoney(todayReturnAmt)}`;
  document.getElementById("cour-pending-cod").textContent = formatMoney(pendingReceivable);
  document.getElementById("cour-total-charge-note").textContent = `Charges: ${formatMoney(totalCharge)}`;

  const serviceFilter = document.getElementById("cour-filter-service")?.value || "all";
  const serviceGrid = document.getElementById("cour-service-grid");
  const serviceList = Object.values(serviceStats);
  if (serviceList.length === 0) {
    serviceGrid.innerHTML = `<div class="card"><p class="hint">No courier entries yet. Add today's Steadfast or courier batch above.</p></div>`;
  } else {
    serviceGrid.innerHTML = serviceList
      .map((ss) => {
        const due = ss.sent - ss.returnAmt - ss.collected - ss.charge;
        const isSel = serviceFilter === ss.service;
        return `
          <div class="account-card branch-card ${isSel ? "selected" : ""}">
            <div class="account-card-top">
              <div>
                <div class="account-card-title">${escapeHtml(ss.service)}</div>
                <div class="account-card-sub">Sent: ${ss.qty} pcs • Return: ${ss.returnQty} pcs</div>
              </div>
              <span class="badge ${due > 0.005 ? "pending" : "delivered"}">${due > 0.005 ? "Due" : "Clear"}</span>
            </div>
            <div class="supplier-stats-mini">
              <div><span>Sent</span><strong>${formatMoney(ss.sent)}</strong></div>
              <div><span>Collected</span><strong>${formatMoney(ss.collected)}</strong></div>
              <div><span>Return</span><strong>${formatMoney(ss.returnAmt)}</strong></div>
              <div><span>Charge</span><strong>${formatMoney(ss.charge)}</strong></div>
            </div>
            <div class="branch-stats-line">
              <span>Pending Receivable</span>
              <strong>${formatMoney(due)}</strong>
            </div>
            <div class="btn-group">
              <button type="button" class="btn soft-income btn-sm" data-cour-add-service="${escapeHtml(ss.service)}">+ Today Entry</button>
              <button type="button" class="btn secondary btn-sm" data-cour-service-filter="${escapeHtml(ss.service)}">${isSel ? "Show All" : "Filter"}</button>
            </div>
          </div>
        `;
      })
      .join("");
  }

  const search = (document.getElementById("cour-search")?.value || "").trim().toLowerCase();
  const fromDate = document.getElementById("cour-from")?.value || "";
  const toDate = document.getElementById("cour-to")?.value || "";

  const filtered = state.couriers.filter((c) => {
    if (serviceFilter !== "all" && (c.service || "Other") !== serviceFilter) return false;
    if (fromDate && c.isoDate < fromDate) return false;
    if (toDate && c.isoDate > toDate) return false;
    if (search) {
      const norm = getCourierNormalized(c);
      const hay = `${c.service} ${norm.noteText} ${c.accountName || ""}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  });

  const tbody = document.getElementById("courier-list");
  const tfoot = document.getElementById("cour-table-foot");
  if (filtered.length === 0) {
    tbody.innerHTML = `<tr class="empty-row"><td colspan="9">No courier entries found for selected filters.</td></tr>`;
    tfoot.innerHTML = "";
    return;
  }

  let fQty = 0;
  let fSent = 0;
  let fReturnQty = 0;
  let fReturnAmt = 0;
  let fCollected = 0;
  let fCharge = 0;

  tbody.innerHTML = filtered
    .map((c) => {
      const norm = getCourierNormalized(c);
      fQty += norm.qty;
      fSent += norm.sentAmount;
      fReturnQty += norm.returnQty;
      fReturnAmt += norm.returnAmount;
      fCollected += norm.collectedAmount;
      fCharge += norm.deliveryCharge;
      const returnCell =
        norm.returnQty > 0 || norm.returnAmount > 0
          ? `${formatMoney(norm.returnAmount)}<span class="sub-cell">${norm.returnQty} pcs</span>`
          : "-";

      return `
      <tr>
        <td>${escapeHtml(formatDisplayDate(c.isoDate))}</td>
        <td><strong>${escapeHtml(c.service || "Courier")}</strong></td>
        <td class="num">${norm.qty}</td>
        <td class="num">${formatMoney(norm.sentAmount)}</td>
        <td class="num">${returnCell}</td>
        <td class="num"><strong>${formatMoney(norm.collectedAmount)}</strong></td>
        <td class="num">${norm.deliveryCharge > 0 ? formatMoney(norm.deliveryCharge) : "-"}</td>
        <td>
          ${channelBadgeHtml(c.channel || "cash", c.accountName)}
          ${norm.noteText ? `<span class="sub-cell">${escapeHtml(norm.noteText)}</span>` : ""}
        </td>
        <td>
          <button type="button" class="btn delete-btn" data-delete-id="${escapeHtml(c.id)}" data-delete-label="courier entry">Delete</button>
        </td>
      </tr>
    `;
    })
    .join("");

  tfoot.innerHTML = `
    <tr class="total-row">
      <td colspan="2">Total (${filtered.length} entr${filtered.length === 1 ? "y" : "ies"})</td>
      <td class="num">${fQty}</td>
      <td class="num">${formatMoney(fSent)}</td>
      <td class="num">${formatMoney(fReturnAmt)} (${fReturnQty} pcs)</td>
      <td class="num">${formatMoney(fCollected)}</td>
      <td class="num">${formatMoney(fCharge)}</td>
      <td colspan="2"></td>
    </tr>
  `;
}

function renderSaleView() {
  let totalAmount = 0;
  let totalPaid = 0;
  let totalDue = 0;

  for (const s of state.sales) {
    totalAmount += Number(s.totalAmount || 0);
    totalPaid += Number(s.paidAmount || 0);
    totalDue += Number(s.dueAmount || 0);
  }

  document.getElementById("sale-total-amount").textContent = formatMoney(totalAmount);
  document.getElementById("sale-total-paid").textContent = formatMoney(totalPaid);
  document.getElementById("sale-total-due").textContent = formatMoney(totalDue);
  document.getElementById("sale-count").textContent = String(state.sales.length);

  const search = (document.getElementById("sale-search")?.value || "").trim().toLowerCase();
  const statusFilter = document.getElementById("sale-filter-status")?.value || "all";

  const filtered = state.sales.filter((s) => {
    if (statusFilter !== "all" && s.status !== statusFilter) return false;
    if (search) {
      const hay = `${s.customer} ${s.phone || ""} ${s.item} ${s.note || ""}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  });

  const tbody = document.getElementById("sale-list");
  if (filtered.length === 0) {
    tbody.innerHTML = `<tr class="empty-row"><td colspan="8">No sales recorded yet.</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered
    .map((s) => {
      const due = Number(s.dueAmount || 0);
      return `
      <tr>
        <td>${escapeHtml(formatDisplayDate(s.isoDate))}</td>
        <td>
          <strong>${escapeHtml(s.customer)}</strong>
          ${s.phone ? `<span class="sub-cell">${escapeHtml(s.phone)}</span>` : ""}
        </td>
        <td>
          ${escapeHtml(s.item)} (${escapeHtml(s.qty)} × ${formatMoney(s.unitPrice)})
          <span class="sub-cell">${escapeHtml(channelLabel(s.channel, s.accountName))}${s.note ? " • " + escapeHtml(s.note) : ""}</span>
        </td>
        <td class="num">${formatMoney(s.totalAmount)}</td>
        <td class="num">${formatMoney(s.paidAmount)}</td>
        <td class="num">${due > 0 ? formatMoney(due) : "-"}</td>
        <td><span class="badge ${escapeHtml(s.status)}">${escapeHtml(s.status.toUpperCase())}</span></td>
        <td>
          <div class="btn-group">
            ${
              due > 0
                ? `<button type="button" class="btn collect-btn" data-collect-sale-id="${escapeHtml(s.id)}">Collect Due</button>`
                : ""
            }
            <button type="button" class="btn delete-btn" data-delete-id="${escapeHtml(s.id)}" data-delete-label="sale">Delete</button>
          </div>
        </td>
      </tr>
    `;
    })
    .join("");
}

function getReportDateBounds() {
  const period = document.getElementById("rep-period")?.value || "all";
  const today = new Date();
  const isoToday = todayISO();

  if (period === "today") return { from: isoToday, to: isoToday };
  if (period === "7d") {
    const d = new Date(today);
    d.setDate(d.getDate() - 6);
    const from = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    return { from, to: isoToday };
  }
  if (period === "month") {
    return { from: `${isoToday.slice(0, 7)}-01`, to: isoToday };
  }
  if (period === "last_month") {
    const firstThis = new Date(today.getFullYear(), today.getMonth(), 1);
    const lastPrev = new Date(firstThis - 86400000);
    const y = lastPrev.getFullYear();
    const m = String(lastPrev.getMonth() + 1).padStart(2, "0");
    const lastDay = String(lastPrev.getDate()).padStart(2, "0");
    return { from: `${y}-${m}-01`, to: `${y}-${m}-${lastDay}` };
  }
  if (period === "custom") {
    return {
      from: document.getElementById("rep-from")?.value || "",
      to: document.getElementById("rep-to")?.value || ""
    };
  }
  return { from: "", to: "" };
}

function renderBarBreakdown(containerId, map, total, variant) {
  const container = document.getElementById(containerId);
  const entries = Object.entries(map).sort((a, b) => b[1] - a[1]);
  if (entries.length === 0) {
    container.innerHTML = `<p class="hint">No data in selected period.</p>`;
    return;
  }

  container.innerHTML = entries
    .slice(0, 8)
    .map(([name, val]) => {
      const pct = total > 0 ? Math.min(100, (val / total) * 100) : 0;
      return `
        <div>
          <div class="bar-item-head">
            <span>${escapeHtml(name)}</span>
            <strong>${formatMoney(val)} (${pct.toFixed(1)}%)</strong>
          </div>
          <div class="bar-track">
            <div class="bar-fill ${variant}" style="width: ${pct.toFixed(1)}%"></div>
          </div>
        </div>
      `;
    })
    .join("");
}

function renderReportView(summary) {
  const period = document.getElementById("rep-period")?.value || "all";
  const customFrom = document.getElementById("rep-from");
  const customTo = document.getElementById("rep-to");
  if (customFrom && customTo) {
    const isCustom = period === "custom";
    customFrom.classList.toggle("hidden", !isCustom);
    customTo.classList.toggle("hidden", !isCustom);
  }

  const { from, to } = getReportDateBounds();
  const entries = summary.ledgerEntries.filter((e) => {
    if (from && e.isoDate < from) return false;
    if (to && e.isoDate > to) return false;
    return true;
  });

  let periodIncome = 0;
  let periodExpense = 0;
  const incomeCats = {};
  const expenseCats = {};
  const moduleNet = { income: 0, expense: 0, sale: 0, courier: 0, supplier: 0, cheque: 0, loan: 0, bank: 0, mobile_bank: 0 };
  const channelFlow = { cash: 0, bank: 0, mobile_bank: 0 };

  for (const e of entries) {
    if (e.credit > 0) {
      periodIncome += e.credit;
      incomeCats[e.category] = (incomeCats[e.category] || 0) + e.credit;
      moduleNet[e.module] = (moduleNet[e.module] || 0) + e.credit;
      channelFlow[e.channel] = (channelFlow[e.channel] || 0) + e.credit;
    }
    if (e.debit > 0) {
      periodExpense += e.debit;
      expenseCats[e.category] = (expenseCats[e.category] || 0) + e.debit;
      moduleNet[e.module] = (moduleNet[e.module] || 0) - e.debit;
      channelFlow[e.channel] = (channelFlow[e.channel] || 0) - e.debit;
    }
  }

  const net = periodIncome - periodExpense;
  const margin = periodIncome > 0 ? ((net / periodIncome) * 100).toFixed(1) : "0.0";

  document.getElementById("rep-income").textContent = formatMoney(periodIncome);
  document.getElementById("rep-expense").textContent = formatMoney(periodExpense);
  document.getElementById("rep-net").textContent = formatMoney(net);
  document.getElementById("rep-margin").textContent = `${margin}%`;

  renderBarBreakdown("rep-income-cats", incomeCats, periodIncome, "income");
  renderBarBreakdown("rep-expense-cats", expenseCats, periodExpense, "expense");

  document.getElementById("rep-module-summary").innerHTML = `
    <div><span>Direct Income</span><strong>${formatMoney(moduleNet.income)}</strong></div>
    <div><span>Direct Expense</span><strong>${formatMoney(moduleNet.expense)}</strong></div>
    <div><span>Sales Collected</span><strong>${formatMoney(moduleNet.sale)}</strong></div>
    <div><span>Courier Net (COD - Fee)</span><strong>${formatMoney(moduleNet.courier)}</strong></div>
    <div><span>Supplier Payments</span><strong>${formatMoney(moduleNet.supplier)}</strong></div>
    <div><span>Cheques / Loans (Synced)</span><strong>${formatMoney(moduleNet.cheque + moduleNet.loan)}</strong></div>
    <div><span>Bank / MFS Charges &amp; Net</span><strong>${formatMoney(moduleNet.bank + moduleNet.mobile_bank)}</strong></div>
  `;

  const totalAssetsVal = state.assets.reduce((s, a) => s + Number(a.amount || 0), 0);

  document.getElementById("rep-channel-summary").innerHTML = `
    <div><span>Cash Net Flow</span><strong>${formatMoney(channelFlow.cash)}</strong></div>
    <div><span>Bank Net Flow</span><strong>${formatMoney(channelFlow.bank)}</strong></div>
    <div><span>Mobile Bank Net Flow</span><strong>${formatMoney(channelFlow.mobile_bank)}</strong></div>
    <div><span>Current Liquid Balance</span><strong>${formatMoney(summary.totalBalance)}</strong></div>
    <div><span>Branch Fixed Assets Value</span><strong>${formatMoney(totalAssetsVal)}</strong></div>
  `;

  // Today's Top Sheet summary
  const todayStats = renderDailySummaryTarget(summary, {
    inId: "rep-today-in",
    outId: "rep-today-out",
    netId: "rep-today-net",
    availId: "rep-available-balance"
  });
  document.getElementById("rep-today-date-label").textContent = `Date: ${formatDisplayDate(todayStats.today)}`;
  document.getElementById("rep-today-in-note").textContent = `${todayStats.todayInCount} credit entr${todayStats.todayInCount === 1 ? "y" : "ies"}`;
  document.getElementById("rep-today-out-note").textContent = `${todayStats.todayOutCount} debit entr${todayStats.todayOutCount === 1 ? "y" : "ies"}`;
  document.getElementById("rep-available-note").textContent = `Cash: ${formatMoney(summary.cashBalance)} • Bank: ${formatMoney(summary.totalBankBalance)} • MFS: ${formatMoney(summary.totalMfsBalance)}`;

  // Today's credit & debit entries table
  const todayTbody = document.getElementById("rep-today-entries-list");
  const todayTfoot = document.getElementById("rep-today-entries-foot");
  if (todayStats.todayEntries.length === 0) {
    todayTbody.innerHTML = `<tr class="empty-row"><td colspan="6">No transactions recorded today yet.</td></tr>`;
    todayTfoot.innerHTML = "";
  } else {
    todayTbody.innerHTML = [...todayStats.todayEntries]
      .reverse()
      .map(
        (e) => `
        <tr>
          <td>${escapeHtml(formatDisplayDate(e.isoDate))}</td>
          <td>${escapeHtml(e.title)}${e.note ? `<span class="sub-cell">${escapeHtml(e.note)}</span>` : ""}</td>
          <td>${escapeHtml(e.category)}</td>
          <td>${channelBadgeHtml(e.channel, e.accountName)}</td>
          <td class="num">${e.debit > 0 ? formatMoney(e.debit) : "-"}</td>
          <td class="num">${e.credit > 0 ? formatMoney(e.credit) : "-"}</td>
        </tr>
      `
      )
      .join("");
    todayTfoot.innerHTML = `
      <tr class="total-row">
        <td colspan="4">Today Total (${todayStats.todayEntries.length} entries) — Available Balance: ${formatMoney(summary.totalBalance)}</td>
        <td class="num">${formatMoney(todayStats.todayOut)}</td>
        <td class="num">${formatMoney(todayStats.todayIn)}</td>
      </tr>
    `;
  }

  // Date-wise Daily Closing Statement (Credit, Debit, Net, Closing Balance)
  const dayMap = {};
  let todayClosing = summary.totalOpeningBalance;
  for (const e of summary.ledgerEntries) {
    if (e.isoDate <= todayStats.today) todayClosing = e.runningBalance;
    if (!dayMap[e.isoDate]) {
      dayMap[e.isoDate] = { isoDate: e.isoDate, dayIn: 0, dayOut: 0, closingBalance: e.runningBalance };
    }
    dayMap[e.isoDate].dayIn += e.credit;
    dayMap[e.isoDate].dayOut += e.debit;
    dayMap[e.isoDate].closingBalance = e.runningBalance;
  }
  if (!dayMap[todayStats.today]) {
    dayMap[todayStats.today] = { isoDate: todayStats.today, dayIn: 0, dayOut: 0, closingBalance: todayClosing };
  }

  const dailyRows = Object.values(dayMap)
    .filter((d) => !from || d.isoDate >= from)
    .filter((d) => !to || d.isoDate <= to)
    .sort((a, b) => b.isoDate.localeCompare(a.isoDate));

  const dailyTbody = document.getElementById("rep-daily-closing-list");
  if (dailyRows.length === 0) {
    dailyTbody.innerHTML = `<tr class="empty-row"><td colspan="5">No daily records in selected date range.</td></tr>`;
  } else {
    dailyTbody.innerHTML = dailyRows
      .slice(0, 45)
      .map((d) => {
        const netDay = d.dayIn - d.dayOut;
        const isToday = d.isoDate === todayStats.today;
        return `
          <tr>
            <td>
              <strong>${escapeHtml(formatDisplayDate(d.isoDate))}</strong>
              ${isToday ? ` <span class="badge income">Today</span>` : ""}
            </td>
            <td class="num">${formatMoney(d.dayIn)}</td>
            <td class="num">${formatMoney(d.dayOut)}</td>
            <td class="num">${formatMoney(netDay)}</td>
            <td class="num"><strong>${formatMoney(d.closingBalance)}</strong></td>
          </tr>
        `;
      })
      .join("");
  }
}

function renderAccountModule({
  group,
  totalBalanceVal,
  totalBalId,
  inId,
  outId,
  countId,
  gridId,
  txListId,
  summary
}) {
  const accounts = getAccountsByGroup(group);
  let totalIn = 0;
  let totalOut = 0;

  // Compute inflows/outflows across ledger & transfers touching this group
  for (const tx of state.txs) {
    const amt = Number(tx.amount || 0);
    const chg = Number(tx.charge || 0);
    if (tx.type === "income" && tx.channel === group) totalIn += amt;
    if (tx.type === "expense" && tx.channel === group) totalOut += amt + chg;
    if (tx.type === "transfer") {
      if (tx.toChannel === group) totalIn += amt;
      if (tx.channel === group) totalOut += amt + chg;
    }
  }
  for (const s of state.sales) {
    if (s.channel === group && Number(s.paidAmount || 0) > 0) totalIn += Number(s.paidAmount || 0);
  }
  for (const c of state.couriers) {
    if (c.includeInAccounts !== false && c.channel === group) {
      const norm = getCourierNormalized(c);
      if (norm.collectedAmount > 0) totalIn += norm.collectedAmount;
      if (norm.deliveryCharge > 0 && (norm.isDaily || c.status === "delivered")) totalOut += norm.deliveryCharge;
    }
  }
  for (const st of state.supplierTxs) {
    if (st.txKind === "payment" && st.channel === group && Number(st.amount || 0) > 0) {
      totalOut += Number(st.amount || 0);
    }
  }
  if (group === "bank") {
    for (const chq of state.cheques) {
      if (chq.status === "deposited" && chq.bankAccountId && Number(chq.amount || 0) > 0) {
        if (chq.direction === "issued") totalOut += Number(chq.amount || 0);
        else totalIn += Number(chq.amount || 0);
      }
    }
  }
  for (const loan of state.loans) {
    if (loan.channel === group) {
      const prin = Number(loan.principal || 0);
      const emiAmt = Number(loan.emiAmount || 0);
      const isGiven = loan.loanType === "loan_given";
      const paidCnt = Object.values(loan.paidMonths || {}).filter(Boolean).length;
      if (isGiven) {
        totalOut += prin;
        totalIn += paidCnt * emiAmt;
      } else {
        totalIn += prin;
        totalOut += paidCnt * emiAmt;
      }
    }
  }

  document.getElementById(totalBalId).textContent = formatMoney(totalBalanceVal);
  document.getElementById(inId).textContent = formatMoney(totalIn);
  document.getElementById(outId).textContent = formatMoney(totalOut);
  document.getElementById(countId).textContent = String(accounts.length);

  const grid = document.getElementById(gridId);
  if (accounts.length === 0) {
    grid.innerHTML = `<div class="card"><p class="hint">No ${group === "bank" ? "bank accounts" : "mobile bank wallets"} added yet. Add one above!</p></div>`;
  } else {
    grid.innerHTML = accounts
      .map((acc) => {
        const bal = summary.accountBalances[acc.id] ?? Number(acc.openingBalance || 0);
        const providerSlug = String(acc.provider || "").toLowerCase().replace(/[^a-z]/g, "");
        return `
          <div class="account-card provider-${escapeHtml(providerSlug)}">
            <div class="account-card-top">
              <div>
                <div class="account-card-title">${escapeHtml(acc.provider)} — ${escapeHtml(acc.title)}</div>
                <div class="account-card-sub">${escapeHtml(acc.accountType || "Account")}${acc.number ? " • " + escapeHtml(acc.number) : ""}</div>
              </div>
              <button type="button" class="btn delete-btn" data-delete-id="${escapeHtml(acc.id)}" data-delete-label="account">Delete</button>
            </div>
            <div class="account-card-balance">${formatMoney(bal)}</div>
            <div class="account-card-sub">Opening: ${formatMoney(acc.openingBalance || 0)}</div>
          </div>
        `;
      })
      .join("");
  }

  const channelRows = [];
  for (const t of state.txs) {
    if (t.channel !== group && t.toChannel !== group) continue;
    const isIn = t.type === "income" || (t.type === "transfer" && t.toChannel === group);
    const badgeCls = t.type === "transfer" ? "transfer" : isIn ? "income" : "expense";
    const label = t.type === "transfer" ? (isIn ? "TRANSFER IN" : "TRANSFER OUT") : isIn ? "DEPOSIT / IN" : "WITHDRAW / OUT";
    const accDisplay = t.toChannel === group ? t.toAccountName : t.accountName;
    const accIdMatch = t.toChannel === group ? t.toAccountId : t.accountId;
    channelRows.push({
      id: t.id,
      isoDate: t.isoDate,
      sortMs: t.sortMs,
      accountId: accIdMatch || "",
      accDisplay,
      branchId: t.branchId || "",
      branchName: t.branchName || "",
      title: t.title,
      isIn,
      badgeCls,
      label,
      amount: t.amount,
      charge: t.charge,
      deletable: true
    });
  }
  for (const s of state.sales) {
    if (s.channel === group && Number(s.paidAmount || 0) > 0) {
      channelRows.push({
        id: s.id,
        isoDate: s.isoDate,
        sortMs: s.sortMs,
        accountId: s.accountId || "",
        accDisplay: s.accountName || formatModuleLabel(group),
        branchId: "",
        branchName: "",
        title: `Sale: ${s.item} (${s.customer})`,
        isIn: true,
        badgeCls: "income",
        label: "SALE IN",
        amount: Number(s.paidAmount || 0),
        charge: 0,
        deletable: false
      });
    }
  }
  for (const c of state.couriers) {
    if (c.includeInAccounts !== false && c.channel === group) {
      const norm = getCourierNormalized(c);
      if (norm.collectedAmount > 0) {
        channelRows.push({
          id: c.id,
          isoDate: c.isoDate,
          sortMs: c.sortMs,
          accountId: c.accountId || "",
          accDisplay: c.accountName || formatModuleLabel(group),
          branchId: "",
          branchName: "",
          title: norm.isDaily ? `Courier Collected: ${c.service}` : `Courier COD: ${c.customer} (${c.service})`,
          isIn: true,
          badgeCls: "income",
          label: "COURIER IN",
          amount: norm.collectedAmount,
          charge: norm.deliveryCharge,
          deletable: false
        });
      }
    }
  }
  for (const st of state.supplierTxs) {
    if (st.txKind === "payment" && st.channel === group && Number(st.amount || 0) > 0) {
      channelRows.push({
        id: st.id,
        isoDate: st.isoDate,
        sortMs: st.sortMs,
        accountId: st.accountId || "",
        accDisplay: st.accountName || formatModuleLabel(group),
        branchId: "",
        branchName: "",
        title: `Supplier Payment: ${st.supplierName || "Supplier"}`,
        isIn: false,
        badgeCls: "expense",
        label: "SUPPLIER PAY",
        amount: Number(st.amount || 0),
        charge: 0,
        deletable: false
      });
    }
  }
  if (group === "bank") {
    for (const chq of state.cheques) {
      if (chq.status === "deposited" && chq.bankAccountId && Number(chq.amount || 0) > 0) {
        const isRec = chq.direction !== "issued";
        channelRows.push({
          id: chq.id,
          isoDate: chq.depositDate || chq.isoDate,
          sortMs: chq.sortMs,
          accountId: chq.bankAccountId,
          accDisplay: chq.bankAccountName || chq.bankName,
          branchId: "",
          branchName: "",
          title: `${isRec ? "Cheque Deposited" : "Issued Cheque Cleared"}: ${chq.party} (#${chq.serial})`,
          isIn: isRec,
          badgeCls: isRec ? "income" : "expense",
          label: isRec ? "CHEQUE IN" : "CHEQUE OUT",
          amount: Number(chq.amount || 0),
          charge: 0,
          deletable: false
        });
      }
    }
  }
  for (const loan of state.loans) {
    if (loan.channel === group) {
      const prin = Number(loan.principal || 0);
      const emiAmt = Number(loan.emiAmount || 0);
      const isGiven = loan.loanType === "loan_given";
      if (prin > 0) {
        channelRows.push({
          id: `${loan.id}-prin`,
          isoDate: loan.startDate || loan.isoDate,
          sortMs: loan.sortMs,
          accountId: loan.accountId || "",
          accDisplay: loan.accountName || formatModuleLabel(group),
          branchId: "",
          branchName: "",
          title: `${isGiven ? "Loan Given" : "Loan/Inv Received"}: ${loan.party}`,
          isIn: !isGiven,
          badgeCls: isGiven ? "expense" : "income",
          label: isGiven ? "LOAN OUT" : "LOAN IN",
          amount: prin,
          charge: 0,
          deletable: false
        });
      }
      Object.entries(loan.paidMonths || {}).forEach(([idx, paidDate]) => {
        if (!paidDate || !(emiAmt > 0)) return;
        channelRows.push({
          id: `${loan.id}-emi-${idx}`,
          isoDate: paidDate,
          sortMs: loan.sortMs + Number(idx),
          accountId: loan.accountId || "",
          accDisplay: loan.accountName || formatModuleLabel(group),
          branchId: "",
          branchName: "",
          title: `EMI #${idx}: ${loan.party}`,
          isIn: isGiven,
          badgeCls: isGiven ? "income" : "expense",
          label: isGiven ? "EMI IN" : "EMI PAID",
          amount: emiAmt,
          charge: 0,
          deletable: false
        });
      });
    }
  }

  channelRows.sort((a, b) => {
    if (a.isoDate !== b.isoDate) return b.isoDate.localeCompare(a.isoDate);
    return b.sortMs - a.sortMs;
  });

  const isBank = group === "bank";
  let filteredRows = channelRows;

  if (isBank) {
    const today = todayISO();
    const monthPrefix = today.slice(0, 7);
    const branchStats = {};
    for (const b of state.branches) {
      branchStats[b.id] = { branch: b, totalIn: 0, monthIn: 0, todayIn: 0, totalOut: 0, count: 0 };
    }
    for (const r of channelRows) {
      if (!r.branchId || !branchStats[r.branchId]) continue;
      const st = branchStats[r.branchId];
      st.count += 1;
      if (r.isIn) {
        st.totalIn += r.amount;
        if (r.isoDate.startsWith(monthPrefix)) st.monthIn += r.amount;
        if (r.isoDate === today) st.todayIn += r.amount;
      } else {
        st.totalOut += r.amount + (r.charge || 0);
      }
    }

    const activeBranchFilter = document.getElementById("bank-filter-branch")?.value || "all";
    const activeAccFilter = document.getElementById("bank-filter-account")?.value || "all";
    const searchVal = (document.getElementById("bank-tx-search")?.value || "").trim().toLowerCase();

    const branchesGrid = document.getElementById("bank-branches-grid");
    if (branchesGrid) {
      if (state.branches.length === 0) {
        branchesGrid.innerHTML = `<div class="card"><p class="hint">No branches added yet. Add your branches above to track branch-wise bank deposits.</p></div>`;
      } else {
        branchesGrid.innerHTML = state.branches
          .map((b) => {
            const st = branchStats[b.id];
            const isSel = activeBranchFilter === b.id;
            return `
              <div class="account-card branch-card ${isSel ? "selected" : ""}">
                <div class="account-card-top">
                  <div>
                    <div class="account-card-title">${escapeHtml(b.name)}</div>
                    <div class="account-card-sub">${escapeHtml(b.location || "Branch")} • ${st.count} entr${st.count === 1 ? "y" : "ies"}</div>
                  </div>
                  <button type="button" class="btn delete-btn" data-delete-id="${escapeHtml(b.id)}" data-delete-label="branch">Delete</button>
                </div>
                <div class="account-card-balance">${formatMoney(st.totalIn)}</div>
                <div class="branch-stats-line">
                  <span>Today: <strong>${formatMoney(st.todayIn)}</strong></span>
                  <span>Month: <strong>${formatMoney(st.monthIn)}</strong></span>
                </div>
                <div class="btn-group">
                  <button type="button" class="btn soft-income btn-sm" data-branch-deposit-id="${escapeHtml(b.id)}">+ Deposit</button>
                  <button type="button" class="btn secondary btn-sm" data-branch-filter-id="${escapeHtml(b.id)}">${isSel ? "Show All" : "Filter Tx"}</button>
                </div>
              </div>
            `;
          })
          .join("");
      }
    }

    filteredRows = channelRows.filter((r) => {
      if (activeBranchFilter === "__none__" && r.branchId) return false;
      if (activeBranchFilter !== "all" && activeBranchFilter !== "__none__" && r.branchId !== activeBranchFilter) return false;
      if (activeAccFilter !== "all" && r.accountId !== activeAccFilter) return false;
      if (searchVal) {
        const hay = `${r.title} ${r.accDisplay || ""} ${r.branchName || ""} ${r.label}`.toLowerCase();
        if (!hay.includes(searchVal)) return false;
      }
      return true;
    });

    const filteredIn = filteredRows.reduce((s, r) => s + (r.isIn ? r.amount : 0), 0);
    const totalPill = document.getElementById("bank-filtered-total");
    if (totalPill) totalPill.textContent = `In: ${formatMoney(filteredIn)}`;
  }

  const colSpan = isBank ? 8 : 7;
  const tbody = document.getElementById(txListId);
  if (filteredRows.length === 0) {
    tbody.innerHTML = `<tr class="empty-row"><td colspan="${colSpan}">No transactions for this filter yet.</td></tr>`;
    return;
  }

  tbody.innerHTML = filteredRows
    .map(
      (r) => `
      <tr>
        <td>${escapeHtml(formatDisplayDate(r.isoDate))}</td>
        <td>${escapeHtml(r.accDisplay || "-")}</td>
        ${isBank ? `<td>${r.branchName ? `<span class="badge cash">${escapeHtml(r.branchName)}</span>` : `<span class="hint">-</span>`}</td>` : ""}
        <td>${escapeHtml(r.title)}</td>
        <td><span class="badge ${r.badgeCls}">${r.label}</span></td>
        <td class="num">${formatMoney(r.amount)}</td>
        <td class="num">${r.charge > 0 ? formatMoney(r.charge) : "-"}</td>
        <td>
          ${
            r.deletable
              ? `<button type="button" class="btn delete-btn" data-delete-id="${escapeHtml(r.id)}" data-delete-label="transaction">Delete</button>`
              : `<span class="hint">Linked</span>`
          }
        </td>
      </tr>
    `
    )
    .join("");
}

function renderBankView(summary) {
  renderAccountModule({
    group: "bank",
    totalBalanceVal: summary.totalBankBalance,
    totalBalId: "bank-total-balance",
    inId: "bank-total-in",
    outId: "bank-total-out",
    countId: "bank-account-count",
    gridId: "bank-accounts-grid",
    txListId: "bank-tx-list",
    summary
  });
}

function renderMobileBankView(summary) {
  renderAccountModule({
    group: "mobile_bank",
    totalBalanceVal: summary.totalMfsBalance,
    totalBalId: "mfs-total-balance",
    inId: "mfs-total-in",
    outId: "mfs-total-out",
    countId: "mfs-account-count",
    gridId: "mfs-accounts-grid",
    txListId: "mfs-tx-list",
    summary
  });
}

function renderSettingView() {
  document.getElementById("set-business-name").value = state.settings.businessName || "";
  document.getElementById("set-owner-name").value = state.settings.ownerName || "";
  document.getElementById("set-phone").value = state.settings.phone || "";
  document.getElementById("set-address").value = state.settings.address || "";
  document.getElementById("set-currency").value = state.settings.currency || "৳";
  document.getElementById("set-compact-sidebar").checked = Boolean(state.settings.compactSidebar);
}

// ---------- Asset Management & Branch Report ----------

function getAssetBranchMeta(asset) {
  const bid = asset.branchId || "__general__";
  const matched = bid !== "__general__" ? state.branches.find((b) => b.id === bid) : null;
  const branchName = matched ? matched.name : asset.branchName || "Head Office / General";
  return { branchId: matched ? matched.id : bid === "__general__" ? "__general__" : bid, branchName };
}

function getFilteredAssets() {
  const branchFilter = document.getElementById("asset-filter-branch")?.value || "all";
  const catFilter = document.getElementById("asset-filter-category")?.value || "all";
  const search = (document.getElementById("asset-search")?.value || "").trim().toLowerCase();

  return state.assets.filter((a) => {
    const meta = getAssetBranchMeta(a);
    const cat = (a.category || "Uncategorized").trim();
    if (branchFilter !== "all" && meta.branchId !== branchFilter) return false;
    if (catFilter !== "all" && cat !== catFilter) return false;
    if (search) {
      const hay = `${a.name} ${cat} ${meta.branchName} ${a.note || ""}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  });
}

function renderAssetView() {
  const branchFilter = document.getElementById("asset-filter-branch")?.value || "all";
  const branchStatsMap = {};

  for (const b of state.branches) {
    branchStatsMap[b.id] = { id: b.id, name: b.name, total: 0, count: 0, units: 0, items: {} };
  }

  let grandTotal = 0;
  let grandUnits = 0;
  for (const a of state.assets) {
    const amt = Number(a.amount || 0);
    const qty = Number(a.qty || 1);
    const meta = getAssetBranchMeta(a);
    grandTotal += amt;
    grandUnits += qty;

    if (!branchStatsMap[meta.branchId]) {
      branchStatsMap[meta.branchId] = { id: meta.branchId, name: meta.branchName, total: 0, count: 0, units: 0, items: {} };
    }
    const bs = branchStatsMap[meta.branchId];
    bs.total += amt;
    bs.count += 1;
    bs.units += qty;
    const itemKey = (a.name || "Asset").trim();
    bs.items[itemKey] = (bs.items[itemKey] || 0) + qty;
  }

  const branchCardsList = Object.values(branchStatsMap).filter((b) => b.id !== "__general__" || b.count > 0);
  const branchesWithAssets = branchCardsList.filter((b) => b.count > 0);
  const topBranch = [...branchesWithAssets].sort((a, b) => b.total - a.total)[0] || null;

  const filtered = getFilteredAssets();
  const filteredTotal = filtered.reduce((s, a) => s + Number(a.amount || 0), 0);
  const filteredUnits = filtered.reduce((s, a) => s + Number(a.qty || 1), 0);

  const selectedScopeLabel =
    branchFilter === "all"
      ? "All Branches Combined"
      : branchStatsMap[branchFilter]?.name || (branchFilter === "__general__" ? "Head Office / General" : "Selected Branch");

  document.getElementById("asset-kpi-total").textContent = formatMoney(branchFilter === "all" ? grandTotal : filteredTotal);
  document.getElementById("asset-kpi-scope-note").textContent =
    branchFilter === "all" ? "All branches combined" : `${selectedScopeLabel} (All: ${formatMoney(grandTotal)})`;
  document.getElementById("asset-kpi-items").textContent = String(filtered.length);
  document.getElementById("asset-kpi-qty-note").textContent = `${filteredUnits} total unit${filteredUnits === 1 ? "" : "s"}`;
  document.getElementById("asset-kpi-branches").textContent = String(branchesWithAssets.length);
  document.getElementById("asset-kpi-top-branch").textContent = topBranch ? topBranch.name : "-";
  document.getElementById("asset-kpi-top-val").textContent = topBranch ? formatMoney(topBranch.total) : formatMoney(0);

  // Branch-wise summary cards
  const grid = document.getElementById("asset-branches-grid");
  const allCardHtml = `
    <div class="account-card asset-branch-card ${branchFilter === "all" ? "selected" : ""}">
      <div class="account-card-top">
        <div>
          <div class="account-card-title">All Branches (Combined)</div>
          <div class="account-card-sub">${state.assets.length} assets • ${grandUnits} units</div>
        </div>
        <span class="badge transfer">TOTAL</span>
      </div>
      <div class="account-card-balance">${formatMoney(grandTotal)}</div>
      <div class="branch-stats-line">
        <span>Active Branches</span>
        <strong>${branchesWithAssets.length}</strong>
      </div>
      <div class="btn-group">
        <button type="button" class="btn primary btn-sm" data-asset-branch-filter="all">Combined Report</button>
      </div>
    </div>
  `;

  const perBranchCardsHtml = branchCardsList
    .map((bs) => {
      const isSel = branchFilter === bs.id;
      const previewItems = Object.entries(bs.items)
        .slice(0, 3)
        .map(([k, q]) => `${escapeHtml(k)} (${q})`)
        .join(", ");
      return `
        <div class="account-card asset-branch-card ${isSel ? "selected" : ""}">
          <div class="account-card-top">
            <div>
              <div class="account-card-title">${escapeHtml(bs.name)}</div>
              <div class="account-card-sub">${bs.count} entr${bs.count === 1 ? "y" : "ies"} • ${bs.units} units</div>
            </div>
          </div>
          <div class="account-card-balance">${formatMoney(bs.total)}</div>
          <div class="account-card-sub">${previewItems || "No assets recorded yet"}</div>
          <div class="btn-group">
            <button type="button" class="btn soft-income btn-sm" data-asset-add-branch="${escapeHtml(bs.id)}">+ Add Asset</button>
            <button type="button" class="btn secondary btn-sm" data-asset-branch-filter="${escapeHtml(bs.id)}">${isSel ? "Show All" : "Branch Report"}</button>
          </div>
        </div>
      `;
    })
    .join("");

  grid.innerHTML = allCardHtml + perBranchCardsHtml;

  // Report heading & scope banner
  document.getElementById("asset-report-heading").textContent =
    branchFilter === "all" ? "Combined Asset Report (All Branches)" : `Branch Asset Report — ${selectedScopeLabel}`;

  const banner = document.getElementById("asset-report-banner");
  banner.innerHTML = `
    <span>Scope: <strong>${escapeHtml(selectedScopeLabel)}</strong></span>
    <span>Entries: <strong>${filtered.length}</strong></span>
    <span>Total Units: <strong>${filteredUnits}</strong></span>
    <span>Total Asset Value: <strong>${formatMoney(filteredTotal)}</strong></span>
  `;

  // Branch-wise breakdown bars (from filtered set)
  const branchAgg = {};
  const itemAgg = {};
  for (const a of filtered) {
    const amt = Number(a.amount || 0);
    const qty = Number(a.qty || 1);
    const meta = getAssetBranchMeta(a);
    if (!branchAgg[meta.branchName]) branchAgg[meta.branchName] = { amount: 0, count: 0, units: 0 };
    branchAgg[meta.branchName].amount += amt;
    branchAgg[meta.branchName].count += 1;
    branchAgg[meta.branchName].units += qty;

    const itemName = (a.name || "Asset").trim();
    if (!itemAgg[itemName]) itemAgg[itemName] = { amount: 0, units: 0, branches: new Set() };
    itemAgg[itemName].amount += amt;
    itemAgg[itemName].units += qty;
    itemAgg[itemName].branches.add(meta.branchName);
  }

  const branchRepEl = document.getElementById("asset-rep-branches");
  const branchEntries = Object.entries(branchAgg).sort((a, b) => b[1].amount - a[1].amount);
  if (branchEntries.length === 0) {
    branchRepEl.innerHTML = `<p class="hint">No branch assets in selected filter.</p>`;
  } else {
    branchRepEl.innerHTML = branchEntries
      .map(([bName, info]) => {
        const pct = filteredTotal > 0 ? Math.min(100, (info.amount / filteredTotal) * 100) : 0;
        return `
          <div>
            <div class="bar-item-head">
              <span>${escapeHtml(bName)} (${info.count} items, ${info.units} pcs)</span>
              <strong>${formatMoney(info.amount)} (${pct.toFixed(1)}%)</strong>
            </div>
            <div class="bar-track">
              <div class="bar-fill accent" style="width: ${pct.toFixed(1)}%"></div>
            </div>
          </div>
        `;
      })
      .join("");
  }

  const itemRepEl = document.getElementById("asset-rep-items");
  const itemEntries = Object.entries(itemAgg).sort((a, b) => b[1].amount - a[1].amount);
  if (itemEntries.length === 0) {
    itemRepEl.innerHTML = `<p class="hint">No asset items in selected filter.</p>`;
  } else {
    itemRepEl.innerHTML = itemEntries
      .map(([itemName, info]) => {
        const pct = filteredTotal > 0 ? Math.min(100, (info.amount / filteredTotal) * 100) : 0;
        const brNote = info.branches.size > 1 ? `${info.branches.size} branches` : [...info.branches][0];
        return `
          <div>
            <div class="bar-item-head">
              <span>${escapeHtml(itemName)} (${info.units} pcs • ${escapeHtml(brNote)})</span>
              <strong>${formatMoney(info.amount)} (${pct.toFixed(1)}%)</strong>
            </div>
            <div class="bar-track">
              <div class="bar-fill income" style="width: ${pct.toFixed(1)}%"></div>
            </div>
          </div>
        `;
      })
      .join("");
  }

  // Detailed asset table
  const tbody = document.getElementById("asset-list");
  const tfoot = document.getElementById("asset-table-foot");
  if (filtered.length === 0) {
    tbody.innerHTML = `<tr class="empty-row"><td colspan="8">No assets recorded yet. Add branch assets above!</td></tr>`;
    tfoot.innerHTML = "";
    return;
  }

  tbody.innerHTML = filtered
    .map((a) => {
      const meta = getAssetBranchMeta(a);
      const cat = (a.category || "-").trim();
      const noteText = a.fromExpense
        ? [a.note, "Recorded via Expense"].filter(Boolean).join(" • ")
        : a.note || "-";
      return `
        <tr>
          <td>${escapeHtml(formatDisplayDate(a.isoDate))}</td>
          <td><span class="badge cash">${escapeHtml(meta.branchName)}</span></td>
          <td><strong>${escapeHtml(a.name)}</strong></td>
          <td>${escapeHtml(cat)}</td>
          <td class="num">${escapeHtml(String(a.qty || 1))}</td>
          <td class="num"><strong>${formatMoney(a.amount)}</strong></td>
          <td>${escapeHtml(noteText)}</td>
          <td class="no-print"><button type="button" class="btn delete-btn" data-delete-id="${escapeHtml(a.id)}" data-delete-label="asset">Delete</button></td>
        </tr>
      `;
    })
    .join("");

  tfoot.innerHTML = `
    <tr class="total-row">
      <td colspan="4">Total (${escapeHtml(selectedScopeLabel)})</td>
      <td class="num">${filteredUnits}</td>
      <td class="num">${formatMoney(filteredTotal)}</td>
      <td colspan="2"></td>
    </tr>
  `;
}

// ---------- Cheque List & Loan / EMI Schedule ----------

function renderChequeView() {
  let inHandAmt = 0;
  let inHandCount = 0;
  let depositedAmt = 0;
  let depositedCount = 0;
  let bouncedAmt = 0;
  let bouncedCount = 0;
  let totalAmt = 0;

  for (const c of state.cheques) {
    const amt = Number(c.amount || 0);
    const st = c.status || "in_hand";
    totalAmt += amt;
    if (st === "deposited") {
      depositedAmt += amt;
      depositedCount += 1;
    } else if (st === "bounced" || st === "cancelled") {
      bouncedAmt += amt;
      bouncedCount += 1;
    } else {
      inHandAmt += amt;
      inHandCount += 1;
    }
  }

  document.getElementById("chq-kpi-total").textContent = String(state.cheques.length);
  document.getElementById("chq-kpi-total-amt").textContent = formatMoney(totalAmt);
  document.getElementById("chq-kpi-inhand-amt").textContent = formatMoney(inHandAmt);
  document.getElementById("chq-kpi-inhand-count").textContent = `${inHandCount} cheque${inHandCount === 1 ? "" : "s"} pending deposit`;
  document.getElementById("chq-kpi-deposited-amt").textContent = formatMoney(depositedAmt);
  document.getElementById("chq-kpi-deposited-count").textContent = `${depositedCount} cheque${depositedCount === 1 ? "" : "s"} cleared`;
  document.getElementById("chq-kpi-bounced-amt").textContent = formatMoney(bouncedAmt);
  document.getElementById("chq-kpi-bounced-count").textContent = `${bouncedCount} cheque${bouncedCount === 1 ? "" : "s"}`;

  const search = (document.getElementById("chq-search")?.value || "").trim().toLowerCase();
  const statusFilter = document.getElementById("chq-filter-status")?.value || "all";
  const dirFilter = document.getElementById("chq-filter-direction")?.value || "all";

  const filtered = state.cheques.filter((c) => {
    const st = c.status || "in_hand";
    const dir = c.direction || "received";
    if (statusFilter !== "all" && st !== statusFilter) return false;
    if (dirFilter !== "all" && dir !== dirFilter) return false;
    if (search) {
      const hay = `${c.party} ${c.bankName} ${c.serial} ${c.note || ""} ${c.bankAccountName || ""}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  });

  const tbody = document.getElementById("cheque-list");
  const tfoot = document.getElementById("chq-table-foot");
  if (filtered.length === 0) {
    tbody.innerHTML = `<tr class="empty-row"><td colspan="7">No cheques found. Add a cheque entry above!</td></tr>`;
    tfoot.innerHTML = "";
    return;
  }

  let filteredSum = 0;
  tbody.innerHTML = filtered
    .map((c) => {
      const st = c.status || "in_hand";
      const dir = c.direction || "received";
      const amt = Number(c.amount || 0);
      filteredSum += amt;
      const dirLabel = dir === "issued" ? "Issued (Paid)" : "Received";
      const depositNote = c.depositDate ? `Deposit: ${formatDisplayDate(c.depositDate)}` : "";
      const syncNote = c.bankAccountName ? `Synced: ${c.bankAccountName}` : "";

      return `
        <tr>
          <td>
            ${escapeHtml(formatDisplayDate(c.isoDate))}
            ${depositNote ? `<span class="sub-cell">${escapeHtml(depositNote)}</span>` : ""}
          </td>
          <td>
            <strong>${escapeHtml(c.party)}</strong>
            <span class="sub-cell"><span class="badge ${escapeHtml(dir)}">${dirLabel}</span></span>
          </td>
          <td>
            <strong>${escapeHtml(c.bankName)}</strong>
            <span class="sub-cell">Serial: ${escapeHtml(c.serial)}${syncNote ? " • " + escapeHtml(syncNote) : ""}</span>
          </td>
          <td class="num"><strong>${formatMoney(amt)}</strong></td>
          <td>
            <select class="inline-status-select" data-cheque-status-id="${escapeHtml(c.id)}" aria-label="Cheque status">
              <option value="in_hand" ${st === "in_hand" ? "selected" : ""}>In Hand (Not Deposited)</option>
              <option value="deposited" ${st === "deposited" ? "selected" : ""}>Deposited / Cleared</option>
              <option value="bounced" ${st === "bounced" ? "selected" : ""}>Bounced</option>
              <option value="cancelled" ${st === "cancelled" ? "selected" : ""}>Cancelled</option>
            </select>
          </td>
          <td>${escapeHtml(c.note || "-")}</td>
          <td>
            <div class="btn-group">
              ${
                st === "in_hand"
                  ? `<button type="button" class="btn collect-btn" data-cheque-deposit-id="${escapeHtml(c.id)}">Deposited</button>`
                  : ""
              }
              <button type="button" class="btn delete-btn" data-delete-id="${escapeHtml(c.id)}" data-delete-label="cheque">Delete</button>
            </div>
          </td>
        </tr>
      `;
    })
    .join("");

  tfoot.innerHTML = `
    <tr class="total-row">
      <td colspan="3">Total (${filtered.length} cheque${filtered.length === 1 ? "" : "s"})</td>
      <td class="num">${formatMoney(filteredSum)}</td>
      <td colspan="3"></td>
    </tr>
  `;
}

function buildLoanScheduleItems() {
  const today = todayISO();
  const scheduleRows = [];
  const loanSummaries = [];

  for (const loan of state.loans) {
    const months = Math.max(1, Number(loan.months || 1));
    const emiAmt = Number(loan.emiAmount || 0);
    const principal = Number(loan.principal || 0);
    const startDate = loan.startDate || loan.isoDate;
    const firstEmi = loan.firstEmiDate || addMonthsClamp(startDate, 1);
    const paidMap = loan.paidMonths && typeof loan.paidMonths === "object" ? loan.paidMonths : {};

    let doneCount = 0;
    let pendingCount = 0;
    let paidTotal = 0;
    let remainingTotal = 0;
    let nextPending = null;

    for (let i = 1; i <= months; i++) {
      const dueDate = addMonthsClamp(firstEmi, i - 1);
      const paidDate = paidMap[String(i)] || "";
      const isDone = Boolean(paidDate);
      const daysDiff = diffDaysISO(dueDate, today);

      if (isDone) {
        doneCount += 1;
        paidTotal += emiAmt;
      } else {
        pendingCount += 1;
        remainingTotal += emiAmt;
        if (!nextPending) {
          nextPending = { index: i, dueDate, daysDiff, emiAmt };
        }
      }

      scheduleRows.push({
        loanId: loan.id,
        party: loan.party,
        loanType: loan.loanType || "loan_taken",
        index: i,
        totalMonths: months,
        monthIso: dueDate.slice(0, 7),
        monthLabel: formatMonthYear(dueDate),
        dueDate,
        emiAmt,
        isDone,
        paidDate,
        daysDiff
      });
    }

    loanSummaries.push({
      loan,
      months,
      principal,
      emiAmt,
      startDate,
      firstEmi,
      doneCount,
      pendingCount,
      paidTotal,
      remainingTotal,
      nextPending
    });
  }

  return { loanSummaries, scheduleRows };
}

function formatDueCountdown(isDone, paidDate, daysDiff) {
  if (isDone) {
    return { cls: "paid", text: `Paid on ${formatDisplayDate(paidDate)}` };
  }
  if (daysDiff < 0) {
    const d = Math.abs(daysDiff);
    return { cls: "overdue", text: `Overdue by ${d} day${d === 1 ? "" : "s"}` };
  }
  if (daysDiff === 0) {
    return { cls: "today", text: "Due Today!" };
  }
  return { cls: "upcoming", text: `Due in ${daysDiff} day${daysDiff === 1 ? "" : "s"}` };
}

function renderLoanView() {
  const { loanSummaries, scheduleRows } = buildLoanScheduleItems();

  let totalPrincipal = 0;
  let totalPaidAmt = 0;
  let totalPaidCount = 0;
  let totalRemainingAmt = 0;
  let totalPendingCount = 0;
  let nextPendingRow = null;
  let overdueCount = 0;

  for (const ls of loanSummaries) {
    totalPrincipal += ls.principal;
    totalPaidAmt += ls.paidTotal;
    totalPaidCount += ls.doneCount;
    totalRemainingAmt += ls.remainingTotal;
    totalPendingCount += ls.pendingCount;
  }

  for (const r of scheduleRows) {
    if (!r.isDone) {
      if (r.daysDiff <= 0) overdueCount += 1;
      if (!nextPendingRow || r.dueDate < nextPendingRow.dueDate) {
        nextPendingRow = r;
      }
    }
  }

  document.getElementById("loan-kpi-principal").textContent = formatMoney(totalPrincipal);
  document.getElementById("loan-kpi-count").textContent = `${loanSummaries.length} active account${loanSummaries.length === 1 ? "" : "s"}`;
  document.getElementById("loan-kpi-paid").textContent = formatMoney(totalPaidAmt);
  document.getElementById("loan-kpi-paid-count").textContent = `${totalPaidCount} EMI${totalPaidCount === 1 ? "" : "s"} done`;
  document.getElementById("loan-kpi-remaining").textContent = formatMoney(totalRemainingAmt);
  document.getElementById("loan-kpi-rem-count").textContent = `${totalPendingCount} EMI${totalPendingCount === 1 ? "" : "s"} pending`;
  document.getElementById("loan-kpi-pending-emi").textContent = nextPendingRow ? formatMoney(nextPendingRow.emiAmt) : formatMoney(0);
  document.getElementById("loan-kpi-next-note").textContent = nextPendingRow
    ? `${overdueCount > 0 ? overdueCount + " due/overdue • " : ""}Next: ${formatDisplayDate(nextPendingRow.dueDate)} (${nextPendingRow.party})`
    : "All EMIs paid";

  const selectedLoan = document.getElementById("loan-filter-loan")?.value || "all";
  const cardsGrid = document.getElementById("loan-cards-grid");
  if (loanSummaries.length === 0) {
    cardsGrid.innerHTML = `<div class="card"><p class="hint">No loans or investments added yet. Add one above to track monthly EMI dates!</p></div>`;
  } else {
    cardsGrid.innerHTML = loanSummaries
      .map((ls) => {
        const l = ls.loan;
        const pct = Math.min(100, (ls.doneCount / ls.months) * 100);
        const typeLabel =
          l.loanType === "investment_received"
            ? "Investment"
            : l.loanType === "loan_given"
            ? "Loan Given"
            : "Loan Taken";
        const nextTxt = ls.nextPending
          ? `${formatDisplayDate(ls.nextPending.dueDate)} (${formatDueCountdown(false, "", ls.nextPending.daysDiff).text})`
          : "All EMIs Done";
        const isSel = selectedLoan === l.id;

        return `
          <div class="account-card loan-card ${isSel ? "selected" : ""}">
            <div class="account-card-top">
              <div>
                <div class="account-card-title">${escapeHtml(l.party)}</div>
                <div class="account-card-sub">${typeLabel} • Taken: ${escapeHtml(formatMonthYear(ls.startDate))} (${escapeHtml(formatDisplayDate(ls.startDate))})</div>
              </div>
              <button type="button" class="btn delete-btn" data-delete-id="${escapeHtml(l.id)}" data-delete-label="loan">Delete</button>
            </div>
            <div class="account-card-balance">${formatMoney(ls.principal)}</div>
            <div class="loan-emi-pill">
              <span>Monthly EMI</span>
              <span>${formatMoney(ls.emiAmt)} / mo</span>
            </div>
            <div class="bar-track">
              <div class="bar-fill income" style="width: ${pct.toFixed(1)}%"></div>
            </div>
            <div class="branch-stats-line">
              <span>${ls.doneCount}/${ls.months} Done • ${ls.pendingCount} Pending</span>
              <strong>Rem: ${formatMoney(ls.remainingTotal)}</strong>
            </div>
            <div class="account-card-sub">Next EMI: <strong>${escapeHtml(nextTxt)}</strong></div>
            <div class="btn-group">
              <button type="button" class="btn secondary btn-sm" data-loan-view-id="${escapeHtml(l.id)}">${isSel ? "Show All" : "Schedule"}</button>
              ${
                ls.nextPending
                  ? `<button type="button" class="btn soft-income btn-sm" data-loan-toggle-emi="${escapeHtml(l.id)}" data-emi-index="${ls.nextPending.index}" data-emi-action="done">Pay EMI #${ls.nextPending.index}</button>`
                  : `<span class="badge done">COMPLETED</span>`
              }
            </div>
          </div>
        `;
      })
      .join("");
  }

  // Monthly Schedule table
  const statusFilter = document.getElementById("loan-filter-status")?.value || "all";
  const monthFilter = document.getElementById("loan-filter-month")?.value || "";

  const filtered = scheduleRows
    .filter((r) => {
      if (selectedLoan !== "all" && r.loanId !== selectedLoan) return false;
      if (statusFilter === "done" && !r.isDone) return false;
      if (statusFilter === "pending" && r.isDone) return false;
      if (monthFilter && r.monthIso !== monthFilter) return false;
      return true;
    })
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.index - b.index);

  const tbody = document.getElementById("loan-schedule-list");
  const tfoot = document.getElementById("loan-table-foot");
  if (filtered.length === 0) {
    tbody.innerHTML = `<tr class="empty-row"><td colspan="6">No EMI schedule items match your filter.</td></tr>`;
    tfoot.innerHTML = "";
    return;
  }

  let filteredSum = 0;
  tbody.innerHTML = filtered
    .map((r) => {
      filteredSum += r.emiAmt;
      const cd = formatDueCountdown(r.isDone, r.paidDate, r.daysDiff);
      return `
        <tr>
          <td>
            <strong>${escapeHtml(r.monthLabel)}</strong>
            <span class="sub-cell">EMI #${r.index} of ${r.totalMonths}</span>
          </td>
          <td><strong>${escapeHtml(r.party)}</strong></td>
          <td>
            ${escapeHtml(formatDisplayDate(r.dueDate))}
            <span class="sub-cell due-countdown ${cd.cls}">${escapeHtml(cd.text)}</span>
          </td>
          <td class="num"><strong>${formatMoney(r.emiAmt)}</strong></td>
          <td>
            <span class="badge ${r.isDone ? "done" : "pending"}">${r.isDone ? "DONE" : "PENDING"}</span>
          </td>
          <td>
            ${
              r.isDone
                ? `<button type="button" class="btn secondary btn-sm" data-loan-toggle-emi="${escapeHtml(r.loanId)}" data-emi-index="${r.index}" data-emi-action="undo">Undo</button>`
                : `<button type="button" class="btn soft-income btn-sm" data-loan-toggle-emi="${escapeHtml(r.loanId)}" data-emi-index="${r.index}" data-emi-action="done">Mark Done</button>`
            }
          </td>
        </tr>
      `;
    })
    .join("");

  tfoot.innerHTML = `
    <tr class="total-row">
      <td colspan="3">Total (${filtered.length} installment${filtered.length === 1 ? "" : "s"})</td>
      <td class="num">${formatMoney(filteredSum)}</td>
      <td colspan="2"></td>
    </tr>
  `;
}

// ---------- Supplier Ledger Engine & Renderer ----------

function syncSupplierTxFormFields() {
  const kindEl = document.getElementById("sup-tx-kind");
  if (!kindEl) return;
  const kind = kindEl.value;

  const itemLabel = document.getElementById("sup-tx-item-label");
  const itemInput = document.getElementById("sup-tx-item");
  const qtyWrap = document.getElementById("sup-tx-qty-wrap");
  const amtLabel = document.getElementById("sup-tx-amount-label");
  const chanWrap = document.getElementById("sup-tx-channel-wrap");
  const accWrap = document.getElementById("sup-tx-account-wrap");

  if (kind === "purchase") {
    itemLabel.textContent = "Product / Description";
    itemInput.placeholder = "e.g. Cotton Fabric, Invoice #12";
    amtLabel.textContent = "Purchase Amount";
    qtyWrap.classList.remove("hidden");
    chanWrap.classList.add("hidden");
    accWrap.classList.add("hidden");
  } else if (kind === "payment") {
    itemLabel.textContent = "Payment Reference (Optional)";
    itemInput.placeholder = "e.g. Cash paid, Cheque #21, TrxID";
    amtLabel.textContent = "Payment Amount";
    qtyWrap.classList.add("hidden");
    chanWrap.classList.remove("hidden");
    syncChannelAccountPicker("sup-tx-channel", "sup-tx-account-wrap", "sup-tx-account");
  } else if (kind === "return") {
    itemLabel.textContent = "Returned Product";
    itemInput.placeholder = "e.g. Damaged piece return";
    amtLabel.textContent = "Return Amount";
    qtyWrap.classList.remove("hidden");
    chanWrap.classList.add("hidden");
    accWrap.classList.add("hidden");
  } else {
    itemLabel.textContent = "Discount / Bonus Type";
    itemInput.placeholder = "e.g. Cash Discount, Target Bonus";
    amtLabel.textContent = "Discount / Bonus Amount";
    qtyWrap.classList.add("hidden");
    chanWrap.classList.add("hidden");
    accWrap.classList.add("hidden");
  }
}

function buildSupplierLedgerModel() {
  const statsBySupplier = {};
  for (const s of state.suppliers) {
    const open = Number(s.openingDue || 0);
    statsBySupplier[s.id] = {
      supplier: s,
      openingDue: open,
      purchase: 0,
      payment: 0,
      returnAmt: 0,
      discount: 0,
      due: open
    };
  }

  // Chronological ascending order for per-supplier running due
  const chronological = [...state.supplierTxs].sort((a, b) => {
    if (a.isoDate !== b.isoDate) return a.isoDate.localeCompare(b.isoDate);
    return a.sortMs - b.sortMs;
  });

  const runningPerSupplier = {};
  for (const s of state.suppliers) {
    runningPerSupplier[s.id] = Number(s.openingDue || 0);
  }

  const enrichedTxs = chronological.map((tx) => {
    const amt = Number(tx.amount || 0);
    const sid = tx.supplierId;
    const st = statsBySupplier[sid];
    let bill = 0;
    let adj = 0;

    if (tx.txKind === "purchase") {
      bill = amt;
      if (st) st.purchase += amt;
      runningPerSupplier[sid] = (runningPerSupplier[sid] || 0) + amt;
    } else {
      adj = amt;
      if (st) {
        if (tx.txKind === "payment") st.payment += amt;
        else if (tx.txKind === "return") st.returnAmt += amt;
        else st.discount += amt;
      }
      runningPerSupplier[sid] = (runningPerSupplier[sid] || 0) - amt;
    }

    if (st) {
      st.due = st.openingDue + st.purchase - st.payment - st.returnAmt - st.discount;
    }

    return {
      ...tx,
      bill,
      adj,
      runningDue: runningPerSupplier[sid] ?? 0
    };
  });

  return { statsBySupplier, enrichedTxs };
}

function renderSupplierLedgerView() {
  const { statsBySupplier, enrichedTxs } = buildSupplierLedgerModel();

  let totalPurchase = 0;
  let totalPaid = 0;
  let totalReturn = 0;
  let totalDiscount = 0;
  let netDue = 0;

  for (const sid of Object.keys(statsBySupplier)) {
    const st = statsBySupplier[sid];
    totalPurchase += st.purchase;
    totalPaid += st.payment;
    totalReturn += st.returnAmt;
    totalDiscount += st.discount;
    netDue += st.due;
  }

  document.getElementById("sup-kpi-count").textContent = String(state.suppliers.length);
  document.getElementById("sup-kpi-purchase").textContent = formatMoney(totalPurchase);
  document.getElementById("sup-kpi-paid").textContent = formatMoney(totalPaid);
  document.getElementById("sup-kpi-adj-note").textContent = `Return: ${formatMoney(totalReturn)} • Bonus/Disc: ${formatMoney(totalDiscount)}`;
  document.getElementById("sup-kpi-due").textContent = formatMoney(netDue);

  const supSearch = (document.getElementById("sup-search")?.value || "").trim().toLowerCase();
  const selectedFilterSup = document.getElementById("sup-filter-supplier")?.value || "all";

  const visibleSuppliers = state.suppliers.filter((s) => {
    if (!supSearch) return true;
    const hay = `${s.name} ${s.phone || ""} ${s.address || ""}`.toLowerCase();
    return hay.includes(supSearch);
  });

  const grid = document.getElementById("sup-cards-grid");
  if (visibleSuppliers.length === 0) {
    grid.innerHTML = `<div class="card"><p class="hint">No suppliers yet. Add a supplier with name &amp; phone number above.</p></div>`;
  } else {
    grid.innerHTML = visibleSuppliers
      .map((s) => {
        const st = statsBySupplier[s.id];
        const due = st.due;
        const dueCls = due > 0.005 ? "owed" : due < -0.005 ? "advance" : "settled";
        const dueLabel = due > 0.005 ? "Due Payable" : due < -0.005 ? "Advance" : "Settled";
        const isSel = selectedFilterSup === s.id;
        return `
          <div class="supplier-card ${isSel ? "selected" : ""}">
            <div class="supplier-card-head">
              <div>
                <div class="supplier-card-name">${escapeHtml(s.name)}</div>
                <div class="supplier-card-phone">${escapeHtml(s.phone || "-")}${s.address ? " • " + escapeHtml(s.address) : ""}</div>
              </div>
              <button type="button" class="btn delete-btn" data-delete-id="${escapeHtml(s.id)}" data-delete-label="supplier">Delete</button>
            </div>
            <div class="supplier-stats-mini">
              <div><span>Purchase</span><strong>${formatMoney(st.purchase)}</strong></div>
              <div><span>Paid</span><strong>${formatMoney(st.payment)}</strong></div>
              <div><span>Return</span><strong>${formatMoney(st.returnAmt)}</strong></div>
              <div><span>Disc/Bonus</span><strong>${formatMoney(st.discount)}</strong></div>
            </div>
            <div class="supplier-card-due">
              <span>${dueLabel}</span>
              <span class="due-val ${dueCls}">${formatMoney(Math.abs(due))}</span>
            </div>
            <div class="btn-group">
              <button type="button" class="btn secondary btn-sm" data-sup-view-id="${escapeHtml(s.id)}">Statement</button>
              <button type="button" class="btn collect-btn" data-sup-action-id="${escapeHtml(s.id)}" data-sup-action-kind="purchase">+ Purchase</button>
              <button type="button" class="btn soft-income btn-sm" data-sup-action-id="${escapeHtml(s.id)}" data-sup-action-kind="payment">Pay</button>
              <button type="button" class="btn secondary btn-sm" data-sup-action-id="${escapeHtml(s.id)}" data-sup-action-kind="return">Return</button>
              <button type="button" class="btn secondary btn-sm" data-sup-action-id="${escapeHtml(s.id)}" data-sup-action-kind="discount">Bonus</button>
            </div>
          </div>
        `;
      })
      .join("");
  }

  // Selected supplier strip
  const summaryStrip = document.getElementById("sup-selected-summary");
  if (selectedFilterSup !== "all" && statsBySupplier[selectedFilterSup]) {
    const st = statsBySupplier[selectedFilterSup];
    summaryStrip.classList.remove("hidden");
    summaryStrip.innerHTML = `
      <span>Supplier: <strong>${escapeHtml(st.supplier.name)}</strong> (${escapeHtml(st.supplier.phone || "")})</span>
      <span>Opening: <strong>${formatMoney(st.openingDue)}</strong></span>
      <span>Purchase: <strong>${formatMoney(st.purchase)}</strong></span>
      <span>Paid: <strong>${formatMoney(st.payment)}</strong></span>
      <span>Return: <strong>${formatMoney(st.returnAmt)}</strong></span>
      <span>Discount/Bonus: <strong>${formatMoney(st.discount)}</strong></span>
      <span>Net Due: <strong>${formatMoney(st.due)}</strong></span>
    `;
  } else {
    summaryStrip.classList.add("hidden");
    summaryStrip.innerHTML = "";
  }

  // Statement table filters
  const kindFilter = document.getElementById("sup-filter-kind")?.value || "all";
  const txSearch = (document.getElementById("sup-tx-search")?.value || "").trim().toLowerCase();
  const fromDate = document.getElementById("sup-from")?.value || "";
  const toDate = document.getElementById("sup-to")?.value || "";

  const filtered = enrichedTxs.filter((tx) => {
    if (selectedFilterSup !== "all" && tx.supplierId !== selectedFilterSup) return false;
    if (kindFilter !== "all" && tx.txKind !== kindFilter) return false;
    if (fromDate && tx.isoDate < fromDate) return false;
    if (toDate && tx.isoDate > toDate) return false;
    if (txSearch) {
      const supObj = statsBySupplier[tx.supplierId]?.supplier;
      const hay = `${supObj?.name || tx.supplierName || ""} ${supObj?.phone || tx.supplierPhone || ""} ${tx.item || ""} ${tx.note || ""}`.toLowerCase();
      if (!hay.includes(txSearch)) return false;
    }
    return true;
  });

  const tbody = document.getElementById("supplier-tx-list");
  if (filtered.length === 0) {
    tbody.innerHTML = `<tr class="empty-row"><td colspan="9">No supplier ledger entries found.</td></tr>`;
    return;
  }

  const kindLabelMap = {
    purchase: "PURCHASE",
    payment: "PAYMENT",
    return: "RETURN",
    discount: "DISCOUNT / BONUS"
  };

  const displayRows = [...filtered].reverse();
  tbody.innerHTML = displayRows
    .map((tx) => {
      const supObj = statsBySupplier[tx.supplierId]?.supplier;
      const supName = supObj?.name || tx.supplierName || "Unknown";
      const supPhone = supObj?.phone || tx.supplierPhone || "";
      const qtyDisplay = tx.txKind === "purchase" || tx.txKind === "return" ? String(tx.qty || 1) : "-";
      const extraChannel = tx.txKind === "payment" ? channelLabel(tx.channel || "cash", tx.accountName) : "";
      const subDetail = [extraChannel, tx.note].filter(Boolean).join(" • ");

      return `
        <tr>
          <td>${escapeHtml(formatDisplayDate(tx.isoDate))}</td>
          <td>
            <strong>${escapeHtml(supName)}</strong>
            ${supPhone ? `<span class="sub-cell">${escapeHtml(supPhone)}</span>` : ""}
          </td>
          <td>
            ${escapeHtml(tx.item || kindLabelMap[tx.txKind] || "-")}
            ${subDetail ? `<span class="sub-cell">${escapeHtml(subDetail)}</span>` : ""}
          </td>
          <td><span class="badge ${escapeHtml(tx.txKind)}">${kindLabelMap[tx.txKind] || escapeHtml(tx.txKind)}</span></td>
          <td class="num">${escapeHtml(qtyDisplay)}</td>
          <td class="num">${tx.bill > 0 ? formatMoney(tx.bill) : "-"}</td>
          <td class="num">${tx.adj > 0 ? formatMoney(tx.adj) : "-"}</td>
          <td class="num"><strong>${formatMoney(tx.runningDue)}</strong></td>
          <td><button type="button" class="btn delete-btn" data-delete-id="${escapeHtml(tx.id)}" data-delete-label="supplier entry">Delete</button></td>
        </tr>
      `;
    })
    .join("");
}

// ---------- Form Submissions & Event Delegation ----------

async function saveTxDocument(payload) {
  await addDoc(collection(db, "transactions"), {
    uid: state.user.uid,
    recordType: "tx",
    createdAt: serverTimestamp(),
    ...payload
  });
}

function getSelectedBranchMeta(selectId) {
  const bid = document.getElementById(selectId)?.value || "__general__";
  const matched = bid !== "__general__" ? state.branches.find((b) => b.id === bid) : null;
  return {
    branchId: matched ? matched.id : "__general__",
    branchName: matched ? matched.name : "Head Office / General"
  };
}

function syncQuickTxAssetFields() {
  const typeVal = document.getElementById("type")?.value;
  const catVal = (document.getElementById("category")?.value || "").trim().toLowerCase();
  const branchWrap = document.getElementById("tx-branch-wrap");
  if (branchWrap) {
    branchWrap.classList.toggle("hidden", !(typeVal === "expense" && catVal === "asset"));
  }
}

function syncExpenseAssetFields() {
  const catVal = (document.getElementById("exp-category")?.value || "").trim().toLowerCase();
  const isAsset = catVal === "asset";
  document.getElementById("exp-qty-wrap")?.classList.toggle("hidden", !isAsset);
  document.getElementById("exp-asset-hint")?.classList.toggle("hidden", !isAsset);
}

// 1. Dashboard Quick Entry
document.getElementById("tx-channel").addEventListener("change", () => {
  syncChannelAccountPicker("tx-channel", "tx-account-wrap", "tx-account");
});
document.getElementById("type").addEventListener("change", (e) => {
  const catInput = document.getElementById("category");
  if (catInput) {
    catInput.setAttribute("list", e.target.value === "expense" ? "expense-categories" : "income-categories");
  }
  syncQuickTxAssetFields();
});
document.getElementById("category").addEventListener("input", syncQuickTxAssetFields);

document.getElementById("transaction-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!state.user) return;
  const title = document.getElementById("title").value.trim();
  const amount = parseFloat(document.getElementById("amount").value);
  const type = document.getElementById("type").value;
  const category = document.getElementById("category").value.trim();
  const isoDate = document.getElementById("tx-date").value || todayISO();
  const meta = getSelectedAccountMeta("tx-channel", "tx-account");
  const isAssetExpense = type === "expense" && category.toLowerCase() === "asset";
  const branchMeta = isAssetExpense ? getSelectedBranchMeta("tx-branch") : {};

  if (!title || !(amount > 0)) return;
  try {
    await saveTxDocument({
      module: type,
      type,
      title,
      amount,
      charge: 0,
      category,
      ...meta,
      ...branchMeta,
      ...(isAssetExpense ? { assetQty: 1 } : {}),
      isoDate,
      date: formatDisplayDate(isoDate)
    });
    e.target.reset();
    document.getElementById("tx-date").value = todayISO();
    syncChannelAccountPicker("tx-channel", "tx-account-wrap", "tx-account");
    syncQuickTxAssetFields();
    showToast(isAssetExpense ? `Saved to Expense & ${branchMeta.branchName} Asset` : "Entry saved", "success");
  } catch (err) {
    showToast("Error saving entry: " + err.message, "error");
  }
});

// 2. Expense Form
document.getElementById("exp-channel").addEventListener("change", () => {
  syncChannelAccountPicker("exp-channel", "exp-account-wrap", "exp-account");
});
document.getElementById("exp-category").addEventListener("input", syncExpenseAssetFields);
document.getElementById("exp-category").addEventListener("change", syncExpenseAssetFields);

document.getElementById("expense-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!state.user) return;
  const title = document.getElementById("exp-title").value.trim();
  const amount = parseFloat(document.getElementById("exp-amount").value);
  const category = document.getElementById("exp-category").value.trim();
  const isoDate = document.getElementById("exp-date").value || todayISO();
  const note = document.getElementById("exp-note").value.trim();
  const meta = getSelectedAccountMeta("exp-channel", "exp-account");
  const isAsset = category.toLowerCase() === "asset";
  const branchSelVal = document.getElementById("exp-branch")?.value || "__general__";
  const shouldStoreBranch = isAsset || branchSelVal !== "__general__";
  const branchMeta = shouldStoreBranch ? getSelectedBranchMeta("exp-branch") : {};
  const assetQty = isAsset ? parseFloat(document.getElementById("exp-asset-qty")?.value) || 1 : 0;

  if (!title || !(amount > 0)) return;
  try {
    await saveTxDocument({
      module: "expense",
      type: "expense",
      title,
      amount,
      charge: 0,
      category,
      note,
      ...meta,
      ...branchMeta,
      ...(isAsset ? { assetQty } : {}),
      isoDate,
      date: formatDisplayDate(isoDate)
    });
    e.target.reset();
    document.getElementById("exp-date").value = todayISO();
    document.getElementById("exp-asset-qty").value = "1";
    syncChannelAccountPicker("exp-channel", "exp-account-wrap", "exp-account");
    syncExpenseAssetFields();
    showToast(isAsset ? `Expense recorded & added to ${branchMeta.branchName} Asset` : "Expense recorded", "success");
  } catch (err) {
    showToast("Error adding expense: " + err.message, "error");
  }
});

// 3. Income Form
document.getElementById("inc-channel").addEventListener("change", () => {
  syncChannelAccountPicker("inc-channel", "inc-account-wrap", "inc-account");
});
document.getElementById("income-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!state.user) return;
  const title = document.getElementById("inc-title").value.trim();
  const amount = parseFloat(document.getElementById("inc-amount").value);
  const category = document.getElementById("inc-category").value.trim();
  const isoDate = document.getElementById("inc-date").value || todayISO();
  const note = document.getElementById("inc-note").value.trim();
  const meta = getSelectedAccountMeta("inc-channel", "inc-account");

  if (!title || !(amount > 0)) return;
  try {
    await saveTxDocument({
      module: "income",
      type: "income",
      title,
      amount,
      charge: 0,
      category,
      note,
      ...meta,
      isoDate,
      date: formatDisplayDate(isoDate)
    });
    e.target.reset();
    document.getElementById("inc-date").value = todayISO();
    syncChannelAccountPicker("inc-channel", "inc-account-wrap", "inc-account");
    showToast("Income recorded", "success");
  } catch (err) {
    showToast("Error adding income: " + err.message, "error");
  }
});

// 4. Courier Daily Entry Form
document.getElementById("cour-channel").addEventListener("change", () => {
  syncChannelAccountPicker("cour-channel", "cour-account-wrap", "cour-account");
});
document.getElementById("courier-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!state.user) return;
  const service = document.getElementById("cour-service").value;
  const isoDate = document.getElementById("cour-date").value || todayISO();
  const qty = parseFloat(document.getElementById("cour-qty").value) || 0;
  const sentAmount = parseFloat(document.getElementById("cour-sent").value) || 0;
  const returnQty = parseFloat(document.getElementById("cour-return-qty").value) || 0;
  const returnAmount = parseFloat(document.getElementById("cour-return-amt").value) || 0;
  const collectedAmount = parseFloat(document.getElementById("cour-collected").value) || 0;
  const deliveryCharge = parseFloat(document.getElementById("cour-charge").value) || 0;
  const note = document.getElementById("cour-note").value.trim();
  const includeInAccounts = document.getElementById("cour-sync").checked;
  const meta = getSelectedAccountMeta("cour-channel", "cour-account");

  if (qty <= 0 && sentAmount <= 0 && returnQty <= 0 && returnAmount <= 0 && collectedAmount <= 0) {
    showToast("Enter parcel quantity, sent, return, or collected amount", "error");
    return;
  }

  try {
    await addDoc(collection(db, "transactions"), {
      uid: state.user.uid,
      recordType: "courier",
      entryMode: "daily",
      module: "courier",
      service,
      qty,
      sentAmount,
      returnQty,
      returnAmount,
      collectedAmount,
      deliveryCharge,
      includeInAccounts,
      note,
      ...meta,
      isoDate,
      date: formatDisplayDate(isoDate),
      createdAt: serverTimestamp()
    });
    document.getElementById("cour-qty").value = "0";
    document.getElementById("cour-sent").value = "0";
    document.getElementById("cour-return-qty").value = "0";
    document.getElementById("cour-return-amt").value = "0";
    document.getElementById("cour-collected").value = "0";
    document.getElementById("cour-charge").value = "0";
    document.getElementById("cour-note").value = "";
    document.getElementById("cour-date").value = todayISO();
    document.getElementById("cour-sync").checked = true;
    syncChannelAccountPicker("cour-channel", "cour-account-wrap", "cour-account");
    showToast("Courier daily entry saved", "success");
  } catch (err) {
    showToast("Error saving courier: " + err.message, "error");
  }
});

document.getElementById("cour-reset-btn").addEventListener("click", () => {
  document.getElementById("cour-search").value = "";
  document.getElementById("cour-filter-service").value = "all";
  document.getElementById("cour-from").value = "";
  document.getElementById("cour-to").value = "";
  renderCourierView();
});

document.getElementById("cour-export-btn").addEventListener("click", () => {
  const headers = ["Date", "Courier", "Quantity", "Parcel Sent", "Return Qty", "Return Amount", "Collected", "Charge", "Channel", "Note"];
  const rows = state.couriers.map((c) => {
    const norm = getCourierNormalized(c);
    return [
      c.isoDate,
      c.service || "Courier",
      String(norm.qty),
      norm.sentAmount.toFixed(2),
      String(norm.returnQty),
      norm.returnAmount.toFixed(2),
      norm.collectedAmount.toFixed(2),
      norm.deliveryCharge.toFixed(2),
      channelLabel(c.channel || "cash", c.accountName),
      norm.noteText
    ];
  });
  const csvCell = (val) => `"${String(val ?? "").replace(/"/g, '""')}"`;
  const csv = [headers.map(csvCell).join(","), ...rows.map((r) => r.map(csvCell).join(","))].join("\n");
  downloadBlob(csv, `courier-report-${todayISO()}.csv`, "text/csv;charset=utf-8;");
});

// 5. Sale Form & Live Preview
function computeSalePreview() {
  const qty = parseFloat(document.getElementById("sale-qty").value) || 0;
  const price = parseFloat(document.getElementById("sale-price").value) || 0;
  const discount = parseFloat(document.getElementById("sale-discount").value) || 0;
  const total = Math.max(0, qty * price - discount);
  const paidRaw = document.getElementById("sale-paid").value;
  const paid = paidRaw === "" ? 0 : Math.min(total, Math.max(0, parseFloat(paidRaw) || 0));
  const due = Math.max(0, total - paid);

  document.getElementById("sale-preview-total").textContent = formatMoney(total);
  document.getElementById("sale-preview-due").textContent = formatMoney(due);
  return { qty, price, discount, total, paid, due };
}

["sale-qty", "sale-price", "sale-discount", "sale-paid"].forEach((id) => {
  document.getElementById(id).addEventListener("input", computeSalePreview);
});

document.getElementById("sale-fill-paid-btn").addEventListener("click", () => {
  const { total } = computeSalePreview();
  document.getElementById("sale-paid").value = total.toFixed(2);
  computeSalePreview();
});

document.getElementById("sale-channel").addEventListener("change", () => {
  syncChannelAccountPicker("sale-channel", "sale-account-wrap", "sale-account");
});

document.getElementById("sale-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!state.user) return;

  const customer = document.getElementById("sale-customer").value.trim();
  const phone = document.getElementById("sale-phone").value.trim();
  const item = document.getElementById("sale-item").value.trim();
  const isoDate = document.getElementById("sale-date").value || todayISO();
  const note = document.getElementById("sale-note").value.trim();
  const meta = getSelectedAccountMeta("sale-channel", "sale-account");
  const { qty, price, discount, total, paid, due } = computeSalePreview();

  if (!customer || !item || total <= 0) {
    showToast("Enter valid item and unit price", "error");
    return;
  }

  const status = due === 0 ? "paid" : paid > 0 ? "partial" : "due";

  try {
    await addDoc(collection(db, "transactions"), {
      uid: state.user.uid,
      recordType: "sale",
      module: "sale",
      customer,
      phone,
      item,
      qty,
      unitPrice: price,
      discount,
      totalAmount: total,
      paidAmount: paid,
      dueAmount: due,
      status,
      note,
      ...meta,
      isoDate,
      date: formatDisplayDate(isoDate),
      createdAt: serverTimestamp()
    });
    e.target.reset();
    document.getElementById("sale-qty").value = "1";
    document.getElementById("sale-discount").value = "0";
    document.getElementById("sale-date").value = todayISO();
    computeSalePreview();
    syncChannelAccountPicker("sale-channel", "sale-account-wrap", "sale-account");
    showToast("Sale recorded", "success");
  } catch (err) {
    showToast("Error recording sale: " + err.message, "error");
  }
});

// 6. Bank & Mobile Bank Account + Transaction Forms
document.getElementById("bank-account-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!state.user) return;
  const provider = document.getElementById("bank-acc-name").value.trim();
  const title = document.getElementById("bank-acc-holder").value.trim();
  const number = document.getElementById("bank-acc-number").value.trim();
  const openingBalance = parseFloat(document.getElementById("bank-acc-opening").value) || 0;

  if (!provider || !title) return;
  try {
    await addDoc(collection(db, "transactions"), {
      uid: state.user.uid,
      recordType: "account",
      accountGroup: "bank",
      provider,
      title,
      number,
      accountType: "Bank Account",
      openingBalance,
      createdAt: serverTimestamp()
    });
    e.target.reset();
    document.getElementById("bank-acc-opening").value = "0";
    showToast("Bank account added", "success");
  } catch (err) {
    showToast("Error adding bank account: " + err.message, "error");
  }
});

document.getElementById("mfs-account-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!state.user) return;
  const provider = document.getElementById("mfs-provider").value;
  const accountType = document.getElementById("mfs-type").value;
  const number = document.getElementById("mfs-number").value.trim();
  const title = document.getElementById("mfs-label").value.trim() || `${provider} ${accountType}`;
  const openingBalance = parseFloat(document.getElementById("mfs-opening").value) || 0;

  if (!number) return;
  try {
    await addDoc(collection(db, "transactions"), {
      uid: state.user.uid,
      recordType: "account",
      accountGroup: "mobile_bank",
      provider,
      title,
      number,
      accountType,
      openingBalance,
      createdAt: serverTimestamp()
    });
    e.target.reset();
    document.getElementById("mfs-opening").value = "0";
    showToast("Mobile bank wallet added", "success");
  } catch (err) {
    showToast("Error adding wallet: " + err.message, "error");
  }
});

async function submitChannelTx({
  group,
  accountSelectId,
  branchSelectId = null,
  actionSelectId,
  amountId,
  chargeId,
  titleId,
  dateId,
  formEl
}) {
  if (!state.user) return;
  const accountId = document.getElementById(accountSelectId).value;
  const acc = getAccountById(accountId);
  if (!acc) {
    showToast(`Please add a ${group === "bank" ? "bank account" : "mobile bank wallet"} first`, "error");
    return;
  }

  const branchId = branchSelectId ? document.getElementById(branchSelectId)?.value || "" : "";
  const branchObj = branchId ? state.branches.find((b) => b.id === branchId) : null;
  const branchMeta = branchObj ? { branchId: branchObj.id, branchName: branchObj.name } : { branchId: "", branchName: "" };

  const action = document.getElementById(actionSelectId).value;
  const amount = parseFloat(document.getElementById(amountId).value);
  const charge = parseFloat(document.getElementById(chargeId).value) || 0;
  const title = document.getElementById(titleId).value.trim();
  const isoDate = document.getElementById(dateId).value || todayISO();
  const accountName = formatAccountOptionText(acc);

  if (!title || !(amount > 0)) return;

  let payload;
  if (action === "deposit_income" || action === "cash_in_income") {
    payload = {
      module: group,
      type: "income",
      title,
      amount,
      charge: 0,
      category: group === "bank" ? "Bank Deposit" : "Mobile Bank Cash In",
      channel: group,
      accountId,
      accountName,
      ...branchMeta,
      isoDate,
      date: formatDisplayDate(isoDate)
    };
  } else if (action === "withdraw_expense" || action === "payment_expense") {
    payload = {
      module: group,
      type: "expense",
      title,
      amount,
      charge,
      category: group === "bank" ? "Bank Payment" : "Mobile Bank Payment",
      channel: group,
      accountId,
      accountName,
      ...branchMeta,
      isoDate,
      date: formatDisplayDate(isoDate)
    };
  } else if (action === "transfer_cash_to_bank" || action === "transfer_cash_to_mfs") {
    payload = {
      module: group,
      type: "transfer",
      title,
      amount,
      charge,
      category: "Transfer",
      channel: "cash",
      accountId: "",
      accountName: "Cash",
      toChannel: group,
      toAccountId: accountId,
      toAccountName: accountName,
      ...branchMeta,
      isoDate,
      date: formatDisplayDate(isoDate)
    };
  } else {
    payload = {
      module: group,
      type: "transfer",
      title,
      amount,
      charge,
      category: "Transfer",
      channel: group,
      accountId,
      accountName,
      toChannel: "cash",
      toAccountId: "",
      toAccountName: "Cash",
      ...branchMeta,
      isoDate,
      date: formatDisplayDate(isoDate)
    };
  }

  try {
    await saveTxDocument(payload);
    formEl.reset();
    document.getElementById(dateId).value = todayISO();
    document.getElementById(chargeId).value = "0";
    if (accountId) document.getElementById(accountSelectId).value = accountId;
    if (branchSelectId && branchId) document.getElementById(branchSelectId).value = branchId;
    showToast("Transaction saved", "success");
  } catch (err) {
    showToast("Error saving transaction: " + err.message, "error");
  }
}

document.getElementById("branch-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!state.user) return;
  const name = document.getElementById("branch-name").value.trim();
  const location = document.getElementById("branch-location").value.trim();
  if (!name) return;

  try {
    await addDoc(collection(db, "transactions"), {
      uid: state.user.uid,
      recordType: "branch",
      name,
      location,
      createdAt: serverTimestamp()
    });
    e.target.reset();
    showToast("Branch added", "success");
  } catch (err) {
    showToast("Error adding branch: " + err.message, "error");
  }
});

document.getElementById("bank-tx-form").addEventListener("submit", (e) => {
  e.preventDefault();
  submitChannelTx({
    group: "bank",
    accountSelectId: "bank-tx-account",
    branchSelectId: "bank-tx-branch",
    actionSelectId: "bank-tx-action",
    amountId: "bank-tx-amount",
    chargeId: "bank-tx-charge",
    titleId: "bank-tx-title",
    dateId: "bank-tx-date",
    formEl: e.target
  });
});

document.getElementById("mfs-tx-form").addEventListener("submit", (e) => {
  e.preventDefault();
  submitChannelTx({
    group: "mobile_bank",
    accountSelectId: "mfs-tx-account",
    actionSelectId: "mfs-tx-action",
    amountId: "mfs-tx-amount",
    chargeId: "mfs-tx-charge",
    titleId: "mfs-tx-title",
    dateId: "mfs-tx-date",
    formEl: e.target
  });
});

// 7. Settings Form, Password Reset & Exports
document.getElementById("settings-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!state.user) return;

  const newSettings = {
    businessName: document.getElementById("set-business-name").value.trim() || "My Accounts",
    ownerName: document.getElementById("set-owner-name").value.trim(),
    phone: document.getElementById("set-phone").value.trim(),
    address: document.getElementById("set-address").value.trim(),
    currency: document.getElementById("set-currency").value || "৳",
    compactSidebar: document.getElementById("set-compact-sidebar").checked
  };

  safeStorageSet(`rafin_compact_${state.user.uid}`, newSettings.compactSidebar ? "1" : "0");

  try {
    if (state.settingDoc) {
      await updateDoc(doc(db, "transactions", state.settingDoc.id), newSettings);
    } else {
      await addDoc(collection(db, "transactions"), {
        uid: state.user.uid,
        recordType: "setting",
        createdAt: serverTimestamp(),
        ...newSettings
      });
    }
    showToast("Settings saved", "success");
  } catch (err) {
    showToast("Failed to save settings: " + err.message, "error");
  }
});

document.getElementById("set-reset-pw-btn").addEventListener("click", async () => {
  if (!state.user?.email) return;
  try {
    await sendPasswordResetEmail(auth, state.user.email);
    showToast(`Password reset email sent to ${state.user.email}`, "success");
  } catch (err) {
    showToast("Reset failed: " + err.message, "error");
  }
});

function exportLedgerCsv() {
  const summary = buildFinancialSummary();
  const headers = ["Date", "Particulars", "Module", "Category", "Channel", "Debit", "Credit", "Balance"];
  const rows = summary.ledgerEntries.map((e) => [
    e.isoDate,
    e.title,
    formatModuleLabel(e.module),
    e.category,
    channelLabel(e.channel, e.accountName),
    e.debit.toFixed(2),
    e.credit.toFixed(2),
    e.runningBalance.toFixed(2)
  ]);

  const csvCell = (val) => `"${String(val ?? "").replace(/"/g, '""')}"`;
  const csv = [headers.map(csvCell).join(","), ...rows.map((r) => r.map(csvCell).join(","))].join("\n");
  downloadBlob(csv, `accounts-ledger-${todayISO()}.csv`, "text/csv;charset=utf-8;");
}

function downloadBlob(content, filename, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

document.getElementById("led-export-btn").addEventListener("click", exportLedgerCsv);
document.getElementById("rep-export-btn").addEventListener("click", exportLedgerCsv);
document.getElementById("set-export-csv-btn").addEventListener("click", exportLedgerCsv);

document.getElementById("set-export-json-btn").addEventListener("click", () => {
  const json = JSON.stringify(state.rawDocs, null, 2);
  downloadBlob(json, `accounts-backup-${todayISO()}.json`, "application/json");
});

document.getElementById("rep-print-btn").addEventListener("click", () => {
  window.print();
});

// 8. Supplier & Supplier Ledger Forms
document.getElementById("supplier-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!state.user) return;
  const name = document.getElementById("sup-name").value.trim();
  const phone = document.getElementById("sup-phone").value.trim();
  const address = document.getElementById("sup-address").value.trim();
  const openingDue = parseFloat(document.getElementById("sup-opening").value) || 0;

  if (!name || !phone) return;
  try {
    await addDoc(collection(db, "transactions"), {
      uid: state.user.uid,
      recordType: "supplier",
      name,
      phone,
      address,
      openingDue,
      createdAt: serverTimestamp()
    });
    e.target.reset();
    document.getElementById("sup-opening").value = "0";
    showToast("Supplier added", "success");
  } catch (err) {
    showToast("Error adding supplier: " + err.message, "error");
  }
});

document.getElementById("sup-tx-kind").addEventListener("change", syncSupplierTxFormFields);
document.getElementById("sup-tx-channel").addEventListener("change", () => {
  syncChannelAccountPicker("sup-tx-channel", "sup-tx-account-wrap", "sup-tx-account");
});

document.getElementById("supplier-tx-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!state.user) return;
  const supplierId = document.getElementById("sup-tx-supplier").value;
  const supplier = state.suppliers.find((s) => s.id === supplierId);
  if (!supplier) {
    showToast("Please add a supplier first", "error");
    return;
  }

  const txKind = document.getElementById("sup-tx-kind").value;
  const isoDate = document.getElementById("sup-tx-date").value || todayISO();
  const item = document.getElementById("sup-tx-item").value.trim();
  const qty = parseFloat(document.getElementById("sup-tx-qty").value) || 0;
  const amount = parseFloat(document.getElementById("sup-tx-amount").value);
  const note = document.getElementById("sup-tx-note").value.trim();
  const meta =
    txKind === "payment"
      ? getSelectedAccountMeta("sup-tx-channel", "sup-tx-account")
      : { channel: "", accountId: "", accountName: "" };

  if (!(amount > 0)) {
    showToast("Enter a valid amount", "error");
    return;
  }

  try {
    await addDoc(collection(db, "transactions"), {
      uid: state.user.uid,
      recordType: "supplier_tx",
      supplierId: supplier.id,
      supplierName: supplier.name,
      supplierPhone: supplier.phone || "",
      txKind,
      item,
      qty: txKind === "purchase" || txKind === "return" ? qty || 1 : 0,
      amount,
      note,
      ...meta,
      isoDate,
      date: formatDisplayDate(isoDate),
      createdAt: serverTimestamp()
    });
    document.getElementById("sup-tx-item").value = "";
    document.getElementById("sup-tx-qty").value = "1";
    document.getElementById("sup-tx-amount").value = "";
    document.getElementById("sup-tx-note").value = "";
    document.getElementById("sup-tx-date").value = todayISO();
    showToast("Supplier ledger entry saved", "success");
  } catch (err) {
    showToast("Error saving supplier entry: " + err.message, "error");
  }
});

function exportSupplierCsv() {
  const { statsBySupplier, enrichedTxs } = buildSupplierLedgerModel();
  const selectedFilterSup = document.getElementById("sup-filter-supplier")?.value || "all";
  const rows = enrichedTxs
    .filter((tx) => selectedFilterSup === "all" || tx.supplierId === selectedFilterSup)
    .map((tx) => {
      const sup = statsBySupplier[tx.supplierId]?.supplier;
      return [
        tx.isoDate,
        sup?.name || tx.supplierName || "",
        sup?.phone || tx.supplierPhone || "",
        tx.txKind.toUpperCase(),
        tx.item || "",
        tx.txKind === "purchase" || tx.txKind === "return" ? tx.qty || 1 : "",
        tx.bill.toFixed(2),
        tx.adj.toFixed(2),
        tx.runningDue.toFixed(2),
        tx.note || ""
      ];
    });

  const headers = ["Date", "Supplier", "Phone", "Type", "Item / Ref", "Qty", "Purchase", "Paid / Adj", "Running Due", "Note"];
  const csvCell = (val) => `"${String(val ?? "").replace(/"/g, '""')}"`;
  const csv = [headers.map(csvCell).join(","), ...rows.map((r) => r.map(csvCell).join(","))].join("\n");
  downloadBlob(csv, `supplier-ledger-${todayISO()}.csv`, "text/csv;charset=utf-8;");
}

document.getElementById("sup-export-btn").addEventListener("click", exportSupplierCsv);
document.getElementById("sup-reset-btn").addEventListener("click", () => {
  document.getElementById("sup-filter-supplier").value = "all";
  document.getElementById("sup-filter-kind").value = "all";
  document.getElementById("sup-tx-search").value = "";
  document.getElementById("sup-from").value = "";
  document.getElementById("sup-to").value = "";
  renderAll();
});

// 9. Branch Asset & Quick Branch Forms
document.getElementById("asset-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!state.user) return;
  const branchId = document.getElementById("asset-branch").value || "__general__";
  const matched = branchId !== "__general__" ? state.branches.find((b) => b.id === branchId) : null;
  const branchName = matched ? matched.name : "Head Office / General";

  const name = document.getElementById("asset-name").value.trim();
  const category = document.getElementById("asset-category").value.trim() || "General Asset";
  const qty = parseFloat(document.getElementById("asset-qty").value) || 1;
  const amount = parseFloat(document.getElementById("asset-amount").value);
  const isoDate = document.getElementById("asset-date").value || todayISO();
  const note = document.getElementById("asset-note").value.trim();

  if (!name || !(amount > 0)) {
    showToast("Enter asset name and valid amount", "error");
    return;
  }

  try {
    await addDoc(collection(db, "transactions"), {
      uid: state.user.uid,
      recordType: "asset",
      branchId: matched ? matched.id : "__general__",
      branchName,
      name,
      category,
      qty,
      amount,
      note,
      isoDate,
      date: formatDisplayDate(isoDate),
      createdAt: serverTimestamp()
    });
    document.getElementById("asset-name").value = "";
    document.getElementById("asset-category").value = "";
    document.getElementById("asset-qty").value = "1";
    document.getElementById("asset-amount").value = "";
    document.getElementById("asset-note").value = "";
    document.getElementById("asset-date").value = todayISO();
    showToast("Branch asset saved", "success");
  } catch (err) {
    showToast("Error saving asset: " + err.message, "error");
  }
});

document.getElementById("asset-branch-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!state.user) return;
  const name = document.getElementById("asset-branch-name").value.trim();
  const location = document.getElementById("asset-branch-location").value.trim();
  if (!name) return;

  try {
    await addDoc(collection(db, "transactions"), {
      uid: state.user.uid,
      recordType: "branch",
      name,
      location,
      createdAt: serverTimestamp()
    });
    e.target.reset();
    showToast("Branch added", "success");
  } catch (err) {
    showToast("Error adding branch: " + err.message, "error");
  }
});

document.getElementById("asset-show-all-btn").addEventListener("click", () => {
  document.getElementById("asset-filter-branch").value = "all";
  renderAssetView();
  document.getElementById("asset-report-card")?.scrollIntoView({ behavior: "smooth", block: "start" });
});

document.getElementById("asset-reset-btn").addEventListener("click", () => {
  document.getElementById("asset-filter-branch").value = "all";
  document.getElementById("asset-filter-category").value = "all";
  document.getElementById("asset-search").value = "";
  renderAssetView();
});

document.getElementById("asset-print-btn").addEventListener("click", () => {
  window.print();
});

document.getElementById("asset-export-btn").addEventListener("click", () => {
  const rowsData = getFilteredAssets();
  const headers = ["Date", "Branch", "Asset Name", "Category", "Qty", "Amount", "Note"];
  const rows = rowsData.map((a) => {
    const meta = getAssetBranchMeta(a);
    return [
      a.isoDate,
      meta.branchName,
      a.name || "",
      a.category || "",
      String(a.qty || 1),
      Number(a.amount || 0).toFixed(2),
      a.note || ""
    ];
  });
  const totalAmt = rowsData.reduce((s, a) => s + Number(a.amount || 0), 0);
  const totalQty = rowsData.reduce((s, a) => s + Number(a.qty || 1), 0);
  rows.push(["", "TOTAL", "", "", String(totalQty), totalAmt.toFixed(2), ""]);

  const csvCell = (val) => `"${String(val ?? "").replace(/"/g, '""')}"`;
  const csv = [headers.map(csvCell).join(","), ...rows.map((r) => r.map(csvCell).join(","))].join("\n");
  downloadBlob(csv, `asset-report-${todayISO()}.csv`, "text/csv;charset=utf-8;");
});

// 10. Cheque List Form & Export
document.getElementById("cheque-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!state.user) return;
  const direction = document.getElementById("chq-direction").value;
  const party = document.getElementById("chq-party").value.trim();
  const bankName = document.getElementById("chq-bank").value.trim();
  const serial = document.getElementById("chq-serial").value.trim();
  const amount = parseFloat(document.getElementById("chq-amount").value);
  const isoDate = document.getElementById("chq-date").value || todayISO();
  const depositDate = document.getElementById("chq-deposit-date").value || "";
  const status = document.getElementById("chq-status").value;
  const bankAccountId = document.getElementById("chq-bank-account").value || "";
  const bankAcc = bankAccountId ? getAccountById(bankAccountId) : null;
  const bankAccountName = bankAcc ? formatAccountOptionText(bankAcc) : "";
  const note = document.getElementById("chq-note").value.trim();

  if (!party || !bankName || !serial || !(amount > 0)) {
    showToast("Fill party name, bank, serial and amount", "error");
    return;
  }

  try {
    await addDoc(collection(db, "transactions"), {
      uid: state.user.uid,
      recordType: "cheque",
      direction,
      party,
      bankName,
      serial,
      amount,
      status,
      depositDate: status === "deposited" && !depositDate ? todayISO() : depositDate,
      bankAccountId,
      bankAccountName,
      note,
      isoDate,
      date: formatDisplayDate(isoDate),
      createdAt: serverTimestamp()
    });
    e.target.reset();
    document.getElementById("chq-date").value = todayISO();
    showToast("Cheque entry saved", "success");
  } catch (err) {
    showToast("Error saving cheque: " + err.message, "error");
  }
});

document.getElementById("chq-export-btn").addEventListener("click", () => {
  const headers = ["Date", "Type", "Party", "Bank", "Serial", "Amount", "Status", "Deposit Date", "Note"];
  const rows = state.cheques.map((c) => [
    c.isoDate,
    c.direction === "issued" ? "Issued" : "Received",
    c.party || "",
    c.bankName || "",
    c.serial || "",
    Number(c.amount || 0).toFixed(2),
    c.status || "in_hand",
    c.depositDate || "",
    c.note || ""
  ]);
  const csvCell = (val) => `"${String(val ?? "").replace(/"/g, '""')}"`;
  const csv = [headers.map(csvCell).join(","), ...rows.map((r) => r.map(csvCell).join(","))].join("\n");
  downloadBlob(csv, `cheque-list-${todayISO()}.csv`, "text/csv;charset=utf-8;");
});

// 11. Loan & Investment Form, Schedule Reset & Export
document.getElementById("loan-start-date").addEventListener("change", (e) => {
  if (e.target.value) {
    document.getElementById("loan-emi-date").value = addMonthsClamp(e.target.value, 1);
  }
});
document.getElementById("loan-channel").addEventListener("change", () => {
  syncChannelAccountPicker("loan-channel", "loan-account-wrap", "loan-account");
});

document.getElementById("loan-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!state.user) return;
  const loanType = document.getElementById("loan-type").value;
  const party = document.getElementById("loan-party").value.trim();
  const principal = parseFloat(document.getElementById("loan-amount").value);
  const emiAmount = parseFloat(document.getElementById("loan-emi").value);
  const months = parseInt(document.getElementById("loan-months").value, 10) || 1;
  const startDate = document.getElementById("loan-start-date").value || todayISO();
  const firstEmiDate = document.getElementById("loan-emi-date").value || addMonthsClamp(startDate, 1);
  const channel = document.getElementById("loan-channel").value || "none";
  const accountMeta = channel === "none" ? { channel: "none", accountId: "", accountName: "" } : getSelectedAccountMeta("loan-channel", "loan-account");
  const note = document.getElementById("loan-note").value.trim();

  if (!party || !(principal > 0) || !(emiAmount > 0)) {
    showToast("Enter valid party name, principal and monthly EMI amount", "error");
    return;
  }

  try {
    await addDoc(collection(db, "transactions"), {
      uid: state.user.uid,
      recordType: "loan",
      loanType,
      party,
      principal,
      emiAmount,
      months,
      startDate,
      firstEmiDate,
      paidMonths: {},
      note,
      ...accountMeta,
      isoDate: startDate,
      date: formatDisplayDate(startDate),
      createdAt: serverTimestamp()
    });
    e.target.reset();
    document.getElementById("loan-months").value = "12";
    document.getElementById("loan-start-date").value = todayISO();
    document.getElementById("loan-emi-date").value = addMonthsClamp(todayISO(), 1);
    syncChannelAccountPicker("loan-channel", "loan-account-wrap", "loan-account");
    showToast("Loan / Investment saved", "success");
  } catch (err) {
    showToast("Error saving loan: " + err.message, "error");
  }
});

document.getElementById("loan-reset-btn").addEventListener("click", () => {
  document.getElementById("loan-filter-loan").value = "all";
  document.getElementById("loan-filter-status").value = "all";
  document.getElementById("loan-filter-month").value = "";
  renderLoanView();
});

document.getElementById("loan-export-btn").addEventListener("click", () => {
  const { scheduleRows } = buildLoanScheduleItems();
  const headers = ["Month", "EMI #", "Lender / Investor", "Due Date", "EMI Amount", "Status", "Paid Date"];
  const rows = scheduleRows.map((r) => [
    r.monthLabel,
    `${r.index}/${r.totalMonths}`,
    r.party,
    r.dueDate,
    r.emiAmt.toFixed(2),
    r.isDone ? "DONE" : "PENDING",
    r.paidDate || ""
  ]);
  const csvCell = (val) => `"${String(val ?? "").replace(/"/g, '""')}"`;
  const csv = [headers.map(csvCell).join(","), ...rows.map((r) => r.map(csvCell).join(","))].join("\n");
  downloadBlob(csv, `loan-emi-schedule-${todayISO()}.csv`, "text/csv;charset=utf-8;");
});

function buildTodayTopSheetHtml(summary) {
  const stats = computeTodayClosingStats(summary);
  let openingBeforeToday = summary.totalOpeningBalance;
  for (const e of summary.ledgerEntries) {
    if (e.isoDate < stats.today) {
      openingBeforeToday += e.credit - e.debit;
    }
  }
  const closingToday = openingBeforeToday + stats.todayIn - stats.todayOut;
  const bizName = state.settings.businessName || "My Accounts";
  const metaParts = [state.settings.ownerName, state.settings.phone, state.settings.address].filter(Boolean);

  const rowsHtml =
    stats.todayEntries.length === 0
      ? `<tr><td colspan="6" style="text-align:center;color:#64748b;padding:18px;">No debit or credit entries recorded today (${escapeHtml(formatDisplayDate(stats.today))}).</td></tr>`
      : stats.todayEntries
          .map(
            (e, idx) => `
            <tr>
              <td>${idx + 1}</td>
              <td>${escapeHtml(e.title)}${e.note ? ` <small style="color:#64748b;">(${escapeHtml(e.note)})</small>` : ""}</td>
              <td>${escapeHtml(e.category)}</td>
              <td>${escapeHtml(channelLabel(e.channel, e.accountName))}</td>
              <td class="num">${e.debit > 0 ? formatMoney(e.debit) : "-"}</td>
              <td class="num">${e.credit > 0 ? formatMoney(e.credit) : "-"}</td>
            </tr>
          `
          )
          .join("");

  return `
    <div class="top-sheet-doc">
      <div class="top-sheet-head">
        <div>
          <h2>${escapeHtml(bizName)}</h2>
          ${metaParts.length ? `<p style="color:#475569;">${escapeHtml(metaParts.join(" • "))}</p>` : ""}
        </div>
        <div class="top-sheet-head-right">
          <div class="top-sheet-badge">DAILY TOP SHEET</div>
          <div>Date: <strong>${escapeHtml(formatDisplayDate(stats.today))}</strong></div>
          <div style="font-size:11px;color:#475569;">Printed: ${escapeHtml(new Date().toLocaleString())}</div>
        </div>
      </div>

      <div class="top-sheet-summary">
        <div class="top-sheet-box"><span>Opening Balance</span><strong>${formatMoney(openingBeforeToday)}</strong></div>
        <div class="top-sheet-box"><span>Today's Credit (+)</span><strong>${formatMoney(stats.todayIn)}</strong></div>
        <div class="top-sheet-box"><span>Today's Debit (-)</span><strong>${formatMoney(stats.todayOut)}</strong></div>
        <div class="top-sheet-box"><span>Today's Net</span><strong>${formatMoney(stats.todayNet)}</strong></div>
        <div class="top-sheet-box"><span>Closing Balance</span><strong>${formatMoney(closingToday)}</strong></div>
      </div>

      <div class="top-sheet-channels">
        <span>Cash in Hand: <strong>${formatMoney(summary.cashBalance)}</strong></span>
        <span>Bank Accounts: <strong>${formatMoney(summary.totalBankBalance)}</strong></span>
        <span>Mobile Bank: <strong>${formatMoney(summary.totalMfsBalance)}</strong></span>
        <span>Total Available: <strong>${formatMoney(summary.totalBalance)}</strong></span>
      </div>

      <table class="top-sheet-table">
        <thead>
          <tr>
            <th style="width:36px;">#</th>
            <th>Particulars</th>
            <th>Category</th>
            <th>Channel</th>
            <th class="num">Debit (-)</th>
            <th class="num">Credit (+)</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
        <tfoot>
          <tr class="total-row">
            <td colspan="4">Today Total (${stats.todayEntries.length} entries)</td>
            <td class="num">${formatMoney(stats.todayOut)}</td>
            <td class="num">${formatMoney(stats.todayIn)}</td>
          </tr>
        </tfoot>
      </table>

      <div class="top-sheet-signatures">
        <div class="top-sheet-sig-line">Prepared By</div>
        <div class="top-sheet-sig-line">Checked / Approved By</div>
      </div>
    </div>
  `;
}

function printTodayTopSheet() {
  const printArea = document.getElementById("top-sheet-print-area");
  if (!printArea) return;
  const summary = buildFinancialSummary();
  printArea.innerHTML = buildTodayTopSheetHtml(summary);
  document.body.classList.add("printing-top-sheet");

  const cleanup = () => {
    document.body.classList.remove("printing-top-sheet");
  };
  window.addEventListener("afterprint", cleanup, { once: true });
  window.print();
  setTimeout(cleanup, 1500);
}

// ---------- Filter Listeners & Table Actions ----------

[
  "exp-search",
  "exp-filter-channel",
  "inc-search",
  "inc-filter-channel",
  "led-search",
  "led-module",
  "led-channel",
  "led-from",
  "led-to",
  "sup-search",
  "sup-filter-supplier",
  "sup-filter-kind",
  "sup-tx-search",
  "sup-from",
  "sup-to",
  "bank-tx-search",
  "bank-filter-branch",
  "bank-filter-account",
  "asset-filter-branch",
  "asset-filter-category",
  "asset-search",
  "chq-search",
  "chq-filter-status",
  "chq-filter-direction",
  "loan-filter-loan",
  "loan-filter-status",
  "loan-filter-month",
  "cour-search",
  "cour-filter-service",
  "cour-from",
  "cour-to",
  "sale-search",
  "sale-filter-status",
  "rep-period",
  "rep-from",
  "rep-to"
].forEach((id) => {
  const el = document.getElementById(id);
  if (!el) return;
  el.addEventListener("input", renderAll);
  el.addEventListener("change", renderAll);
});

document.getElementById("led-reset-btn").addEventListener("click", () => {
  document.getElementById("led-search").value = "";
  document.getElementById("led-module").value = "all";
  document.getElementById("led-channel").value = "all";
  document.getElementById("led-from").value = "";
  document.getElementById("led-to").value = "";
  renderAll();
});

// Global delegated click & change handlers for dynamic table rows
document.getElementById("main-content").addEventListener("click", async (e) => {
  if (e.target.closest("[data-print-top-sheet]")) {
    printTodayTopSheet();
    return;
  }

  const brDepositBtn = e.target.closest("[data-branch-deposit-id]");
  if (brDepositBtn) {
    const brSel = document.getElementById("bank-tx-branch");
    const actSel = document.getElementById("bank-tx-action");
    if (brSel) brSel.value = brDepositBtn.dataset.branchDepositId;
    if (actSel) actSel.value = "deposit_income";
    const formEl = document.getElementById("bank-tx-form");
    formEl?.scrollIntoView({ behavior: "smooth", block: "center" });
    const amtEl = document.getElementById("bank-tx-amount");
    if (amtEl) setTimeout(() => amtEl.focus(), 120);
    return;
  }

  const brFilterBtn = e.target.closest("[data-branch-filter-id]");
  if (brFilterBtn) {
    const brFilter = document.getElementById("bank-filter-branch");
    if (brFilter) {
      const targetId = brFilterBtn.dataset.branchFilterId;
      brFilter.value = brFilter.value === targetId ? "all" : targetId;
      renderAll();
      document.getElementById("bank-tx-table-card")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    return;
  }

  const assetAddBtn = e.target.closest("[data-asset-add-branch]");
  if (assetAddBtn) {
    const brSel = document.getElementById("asset-branch");
    if (brSel) brSel.value = assetAddBtn.dataset.assetAddBranch;
    const formEl = document.getElementById("asset-form");
    formEl?.scrollIntoView({ behavior: "smooth", block: "center" });
    const nameEl = document.getElementById("asset-name");
    if (nameEl) setTimeout(() => nameEl.focus(), 120);
    return;
  }

  const assetFilterBtn = e.target.closest("[data-asset-branch-filter]");
  if (assetFilterBtn) {
    const sel = document.getElementById("asset-filter-branch");
    if (sel) {
      const targetId = assetFilterBtn.dataset.assetBranchFilter;
      sel.value = targetId === "all" ? "all" : sel.value === targetId ? "all" : targetId;
      renderAssetView();
      document.getElementById("asset-report-card")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    return;
  }

  const courAddBtn = e.target.closest("[data-cour-add-service]");
  if (courAddBtn) {
    const svcSel = document.getElementById("cour-service");
    if (svcSel) svcSel.value = courAddBtn.dataset.courAddService;
    document.getElementById("courier-form")?.scrollIntoView({ behavior: "smooth", block: "center" });
    const qtyEl = document.getElementById("cour-qty");
    if (qtyEl) setTimeout(() => qtyEl.focus(), 120);
    return;
  }

  const courFilterBtn = e.target.closest("[data-cour-service-filter]");
  if (courFilterBtn) {
    const sel = document.getElementById("cour-filter-service");
    if (sel) {
      const targetSvc = courFilterBtn.dataset.courServiceFilter;
      sel.value = sel.value === targetSvc ? "all" : targetSvc;
      renderCourierView();
      document.getElementById("courier-table-card")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    return;
  }

  const supViewBtn = e.target.closest("[data-sup-view-id]");
  if (supViewBtn) {
    const sel = document.getElementById("sup-filter-supplier");
    if (sel) sel.value = supViewBtn.dataset.supViewId;
    renderSupplierLedgerView();
    document.getElementById("supplier-statement-card")?.scrollIntoView({ behavior: "smooth", block: "start" });
    return;
  }

  const supActionBtn = e.target.closest("[data-sup-action-id]");
  if (supActionBtn) {
    const supSel = document.getElementById("sup-tx-supplier");
    const kindSel = document.getElementById("sup-tx-kind");
    if (supSel) supSel.value = supActionBtn.dataset.supActionId;
    if (kindSel) kindSel.value = supActionBtn.dataset.supActionKind || "purchase";
    syncSupplierTxFormFields();
    const formEl = document.getElementById("supplier-tx-form");
    formEl?.scrollIntoView({ behavior: "smooth", block: "center" });
    const targetInput =
      supActionBtn.dataset.supActionKind === "payment" || supActionBtn.dataset.supActionKind === "discount"
        ? document.getElementById("sup-tx-amount")
        : document.getElementById("sup-tx-item");
    if (targetInput) setTimeout(() => targetInput.focus(), 120);
    return;
  }

  const chqDepBtn = e.target.closest("[data-cheque-deposit-id]");
  if (chqDepBtn) {
    const chqId = chqDepBtn.dataset.chequeDepositId;
    try {
      await updateDoc(doc(db, "transactions", chqId), {
        status: "deposited",
        depositDate: todayISO()
      });
      showToast("Cheque marked as Deposited", "success");
    } catch (err) {
      showToast("Failed to update cheque: " + err.message, "error");
    }
    return;
  }

  const loanViewBtn = e.target.closest("[data-loan-view-id]");
  if (loanViewBtn) {
    const sel = document.getElementById("loan-filter-loan");
    if (sel) {
      const targetId = loanViewBtn.dataset.loanViewId;
      sel.value = sel.value === targetId ? "all" : targetId;
      renderLoanView();
      document.getElementById("loan-schedule-card")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    return;
  }

  const loanToggleBtn = e.target.closest("[data-loan-toggle-emi]");
  if (loanToggleBtn) {
    const loanId = loanToggleBtn.dataset.loanToggleEmi;
    const emiIdx = String(loanToggleBtn.dataset.emiIndex);
    const action = loanToggleBtn.dataset.emiAction;
    const loan = state.loans.find((l) => l.id === loanId);
    if (!loan) return;

    const nextPaid = { ...(loan.paidMonths || {}) };
    if (action === "undo") {
      delete nextPaid[emiIdx];
    } else {
      nextPaid[emiIdx] = todayISO();
    }

    try {
      await updateDoc(doc(db, "transactions", loanId), { paidMonths: nextPaid });
      showToast(action === "undo" ? `EMI #${emiIdx} marked Pending` : `EMI #${emiIdx} marked Done`, "success");
    } catch (err) {
      showToast("Failed to update EMI: " + err.message, "error");
    }
    return;
  }

  const delBtn = e.target.closest("[data-delete-id]");
  if (delBtn) {
    deleteFirestoreDoc(delBtn.dataset.deleteId, delBtn.dataset.deleteLabel || "record");
    return;
  }

  const collectBtn = e.target.closest("[data-collect-sale-id]");
  if (collectBtn) {
    const sale = state.sales.find((s) => s.id === collectBtn.dataset.collectSaleId);
    if (!sale) return;
    const due = Number(sale.dueAmount || 0);
    const ok = await confirmAction({
      title: "Collect Due Payment",
      message: `Mark remaining due of ${formatMoney(due)} from ${sale.customer} as Paid?`,
      okText: "Mark Paid",
      okVariant: "success"
    });
    if (!ok) return;
    try {
      await updateDoc(doc(db, "transactions", sale.id), {
        paidAmount: Number(sale.totalAmount || 0),
        dueAmount: 0,
        status: "paid"
      });
      showToast("Due payment collected", "success");
    } catch (err) {
      showToast("Failed to update sale: " + err.message, "error");
    }
  }
});

document.getElementById("main-content").addEventListener("change", async (e) => {
  const chqSelect = e.target.closest("[data-cheque-status-id]");
  if (chqSelect) {
    const id = chqSelect.dataset.chequeStatusId;
    const nextStatus = chqSelect.value;
    const existing = state.cheques.find((c) => c.id === id);
    const updates = { status: nextStatus };
    if (nextStatus === "deposited" && !existing?.depositDate) {
      updates.depositDate = todayISO();
    }
    try {
      await updateDoc(doc(db, "transactions", id), updates);
      showToast(`Cheque status updated to ${nextStatus.replace("_", " ")}`, "success");
    } catch (err) {
      showToast("Failed to update cheque: " + err.message, "error");
    }
    return;
  }

  const statusSelect = e.target.closest("[data-courier-status-id]");
  if (statusSelect) {
    const id = statusSelect.dataset.courierStatusId;
    const nextStatus = statusSelect.value;
    try {
      await updateDoc(doc(db, "transactions", id), { status: nextStatus });
      showToast(`Courier status updated to ${nextStatus.replace("_", " ")}`, "success");
    } catch (err) {
      showToast("Failed to update courier: " + err.message, "error");
    }
  }
});

wireSidebarAndNavigation();
window.__accountsAppReady = true;
