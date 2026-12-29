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
  courier: { title: "Courier", subtitle: "Manage COD parcels, delivery charges & status" },
  sale: { title: "Sale", subtitle: "Invoices, customer payments & dues" },
  report: { title: "Report", subtitle: "Profit & loss, category breakdown & export" },
  bank: { title: "Bank", subtitle: "Bank accounts, deposits, withdrawals & transfers" },
  "mobile-bank": { title: "Mobile Bank", subtitle: "bKash, Nagad, Rocket & MFS wallets" },
  setting: { title: "Setting", subtitle: "Business profile, security & backups" }
};

// App state
const state = {
  user: null,
  activeView: "dashboard",
  unsubscribe: null,
  rawDocs: [],
  txs: [],
  sales: [],
  couriers: [],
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
  ["tx-date", "exp-date", "inc-date", "cour-date", "sale-date", "bank-tx-date", "mfs-tx-date"].forEach((id) => {
    const el = document.getElementById(id);
    if (el && !el.value) el.value = today;
  });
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

  // Bank & MFS dedicated transaction selects
  const bankSel = document.getElementById("bank-tx-account");
  const banks = getAccountsByGroup("bank");
  if (bankSel) {
    bankSel.innerHTML = banks.length
      ? banks.map((a) => `<option value="${escapeHtml(a.id)}">${escapeHtml(formatAccountOptionText(a))}</option>`).join("")
      : `<option value="">Add a bank account first</option>`;
  }

  const mfsSel = document.getElementById("mfs-tx-account");
  const wallets = getAccountsByGroup("mobile_bank");
  if (mfsSel) {
    mfsSel.innerHTML = wallets.length
      ? wallets.map((a) => `<option value="${escapeHtml(a.id)}">${escapeHtml(formatAccountOptionText(a))}</option>`).join("")
      : `<option value="">Add a mobile wallet first</option>`;
  }
}

async function deleteFirestoreDoc(docId, label = "entry") {
  const ok = await confirmAction({
    title: "Delete Record",
    message: `Are you sure you want to delete this ${label}? This cannot be undone.`,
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

function wireSidebarAndNavigation() {
  document.querySelectorAll(".sidebar-nav .nav-item").forEach((btn) => {
    btn.addEventListener("click", () => setActiveView(btn.dataset.view));
  });

  document.querySelectorAll("[data-nav]").forEach((el) => {
    el.addEventListener("click", () => {
      const targetView = el.dataset.nav;
      const focusMap = { income: "#inc-title", expense: "#exp-title" };
      setActiveView(targetView, focusMap[targetView] || null);
    });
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
      localStorage.setItem(`rafin_compact_${state.user.uid}`, next ? "1" : "0");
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

authForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  authError.textContent = "";
  try {
    await signInWithEmailAndPassword(auth, emailInput.value.trim(), passwordInput.value);
  } catch (error) {
    authError.textContent = error.message;
  }
});

document.getElementById("signup-btn").addEventListener("click", async () => {
  authError.textContent = "";
  try {
    await createUserWithEmailAndPassword(auth, emailInput.value.trim(), passwordInput.value);
  } catch (error) {
    authError.textContent = error.message;
  }
});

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

    const savedCompact = localStorage.getItem(`rafin_compact_${user.uid}`) === "1";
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
    } else if (kind === "setting") {
      if (!state.settingDoc) state.settingDoc = item;
    } else {
      state.txs.push({
        ...item,
        channel: item.channel || "cash",
        module: item.module || (item.type === "income" ? "income" : "expense"),
        amount: Number(item.amount || 0),
        charge: Number(item.charge || 0)
      });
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
        note: tx.note || ""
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
        note: tx.note || ""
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
        note: "Internal transfer"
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
    if (cour.status === "delivered" && cour.includeInAccounts !== false) {
      const cod = Number(cour.codAmount || 0);
      const fee = Number(cour.deliveryCharge || 0);
      if (cod > 0) {
        totalIncome += cod;
        creditChannel(cour.channel || "cash", cour.accountId, cod);
        ledgerEntries.push({
          id: cour.id,
          isoDate: cour.isoDate,
          sortMs: cour.sortMs,
          title: `Courier COD: ${cour.customer} (${cour.service})`,
          module: "courier",
          category: "Courier COD",
          channel: cour.channel || "cash",
          accountName: cour.accountName,
          credit: cod,
          debit: 0,
          note: cour.trackingId || ""
        });
      }
      if (fee > 0) {
        totalExpense += fee;
        creditChannel(cour.channel || "cash", cour.accountId, -fee);
        ledgerEntries.push({
          id: `${cour.id}-fee`,
          isoDate: cour.isoDate,
          sortMs: cour.sortMs + 1,
          title: `Delivery Charge: ${cour.customer} (${cour.service})`,
          module: "courier",
          category: "Courier Charge",
          channel: cour.channel || "cash",
          accountName: cour.accountName,
          credit: 0,
          debit: fee,
          note: cour.trackingId || ""
        });
      }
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
  renderLedgerView(summary);
  renderIncomeView(summary);
  renderCourierView();
  renderSaleView();
  renderReportView(summary);
  renderBankView(summary);
  renderMobileBankView(summary);
  renderSettingView();
}

function renderGlobalChrome(summary) {
  sidebarBrandName.textContent = state.settings.businessName || "My Accounts";
  topbarBalanceEl.textContent = formatMoney(summary.totalBalance);

  const pendingCouriers = state.couriers.filter((c) => c.status === "pending" || c.status === "in_transit").length;
  const courBadge = document.getElementById("badge-courier");
  courBadge.textContent = String(pendingCouriers);
  courBadge.classList.toggle("hidden", pendingCouriers === 0);

  const dueSales = state.sales.filter((s) => Number(s.dueAmount || 0) > 0).length;
  const saleBadge = document.getElementById("badge-sale");
  saleBadge.textContent = String(dueSales);
  saleBadge.classList.toggle("hidden", dueSales === 0);
}

function renderDashboard(summary) {
  const monthPrefix = todayISO().slice(0, 7);
  let monthIncome = 0;
  let monthExpense = 0;

  for (const entry of summary.ledgerEntries) {
    if (entry.isoDate.startsWith(monthPrefix)) {
      monthIncome += entry.credit;
      monthExpense += entry.debit;
    }
  }

  const totalSalesVal = state.sales.reduce((sum, s) => sum + Number(s.totalAmount || 0), 0);
  const pendingParcels = state.couriers.filter((c) => c.status === "pending" || c.status === "in_transit").length;

  document.getElementById("total-balance").textContent = formatMoney(summary.totalBalance);
  document.getElementById("total-income").textContent = formatMoney(summary.totalIncome);
  document.getElementById("total-expense").textContent = formatMoney(summary.totalExpense);
  document.getElementById("dash-income-note").textContent = `This month: ${formatMoney(monthIncome)}`;
  document.getElementById("dash-expense-note").textContent = `This month: ${formatMoney(monthExpense)}`;
  document.getElementById("dash-sales-total").textContent = formatMoney(totalSalesVal);
  document.getElementById("dash-courier-note").textContent = `${pendingParcels} active courier parcel${pendingParcels === 1 ? "" : "s"}`;

  document.getElementById("dash-cash-balance").textContent = formatMoney(summary.cashBalance);
  document.getElementById("dash-bank-balance").textContent = formatMoney(summary.totalBankBalance);
  document.getElementById("dash-mobile-balance").textContent = formatMoney(summary.totalMfsBalance);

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
    const hay = `${t.title} ${t.category} ${t.note || ""} ${t.accountName || ""}`.toLowerCase();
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
      return `
      <tr>
        <td>${escapeHtml(formatDisplayDate(t.isoDate))}</td>
        <td>${escapeHtml(t.title + feeHint)}</td>
        <td>${escapeHtml(t.category || "-")}</td>
        <td>${channelBadgeHtml(t.channel, t.accountName)}</td>
        <td>${escapeHtml(t.note || "-")}</td>
        <td class="num">${formatMoney(val)}</td>
        <td><button type="button" class="btn delete-btn" data-delete-id="${escapeHtml(t.id)}" data-delete-label="${type}">Delete</button></td>
      </tr>
    `;
    })
    .join("");
}

function renderExpenseView() {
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

function renderIncomeView() {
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
  let pendingCod = 0;
  let deliveredCod = 0;
  let totalCharge = 0;

  for (const c of state.couriers) {
    const cod = Number(c.codAmount || 0);
    const fee = Number(c.deliveryCharge || 0);
    totalCharge += fee;
    if (c.status === "delivered") deliveredCod += cod;
    else if (c.status === "pending" || c.status === "in_transit") pendingCod += cod;
  }

  document.getElementById("cour-total-count").textContent = String(state.couriers.length);
  document.getElementById("cour-pending-cod").textContent = formatMoney(pendingCod);
  document.getElementById("cour-delivered-cod").textContent = formatMoney(deliveredCod);
  document.getElementById("cour-total-charge").textContent = formatMoney(totalCharge);

  const search = (document.getElementById("cour-search")?.value || "").trim().toLowerCase();
  const statusFilter = document.getElementById("cour-filter-status")?.value || "all";

  const filtered = state.couriers.filter((c) => {
    if (statusFilter !== "all" && c.status !== statusFilter) return false;
    if (search) {
      const hay = `${c.customer} ${c.phone} ${c.service} ${c.trackingId || ""} ${c.address || ""}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  });

  const tbody = document.getElementById("courier-list");
  if (filtered.length === 0) {
    tbody.innerHTML = `<tr class="empty-row"><td colspan="7">No courier bookings found.</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered
    .map(
      (c) => `
      <tr>
        <td>${escapeHtml(formatDisplayDate(c.isoDate))}</td>
        <td>
          <strong>${escapeHtml(c.customer)}</strong>
          <span class="sub-cell">${escapeHtml(c.phone || "")}${c.address ? " • " + escapeHtml(c.address) : ""}</span>
        </td>
        <td>
          <strong>${escapeHtml(c.service)}</strong>
          <span class="sub-cell">${escapeHtml(c.trackingId || "No tracking ID")} • ${escapeHtml(channelLabel(c.channel, c.accountName))}</span>
        </td>
        <td class="num">${formatMoney(c.codAmount)}</td>
        <td class="num">${formatMoney(c.deliveryCharge)}</td>
        <td>
          <select class="inline-status-select" data-courier-status-id="${escapeHtml(c.id)}" aria-label="Courier status">
            <option value="pending" ${c.status === "pending" ? "selected" : ""}>Pending</option>
            <option value="in_transit" ${c.status === "in_transit" ? "selected" : ""}>In Transit</option>
            <option value="delivered" ${c.status === "delivered" ? "selected" : ""}>Delivered</option>
            <option value="returned" ${c.status === "returned" ? "selected" : ""}>Returned</option>
          </select>
        </td>
        <td>
          <button type="button" class="btn delete-btn" data-delete-id="${escapeHtml(c.id)}" data-delete-label="courier parcel">Delete</button>
        </td>
      </tr>
    `
    )
    .join("");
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
  const moduleNet = { income: 0, expense: 0, sale: 0, courier: 0, bank: 0, mobile_bank: 0 };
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
    <div><span>Bank / MFS Charges &amp; Net</span><strong>${formatMoney(moduleNet.bank + moduleNet.mobile_bank)}</strong></div>
  `;

  document.getElementById("rep-channel-summary").innerHTML = `
    <div><span>Cash Net Flow</span><strong>${formatMoney(channelFlow.cash)}</strong></div>
    <div><span>Bank Net Flow</span><strong>${formatMoney(channelFlow.bank)}</strong></div>
    <div><span>Mobile Bank Net Flow</span><strong>${formatMoney(channelFlow.mobile_bank)}</strong></div>
    <div><span>Current Total Balance</span><strong>${formatMoney(summary.totalBalance)}</strong></div>
  `;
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
    if (c.status === "delivered" && c.includeInAccounts !== false && c.channel === group) {
      totalIn += Number(c.codAmount || 0);
      totalOut += Number(c.deliveryCharge || 0);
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
    channelRows.push({
      id: t.id,
      isoDate: t.isoDate,
      sortMs: t.sortMs,
      accDisplay,
      title: t.title,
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
        accDisplay: s.accountName || formatModuleLabel(group),
        title: `Sale: ${s.item} (${s.customer})`,
        badgeCls: "income",
        label: "SALE IN",
        amount: Number(s.paidAmount || 0),
        charge: 0,
        deletable: false
      });
    }
  }
  for (const c of state.couriers) {
    if (c.status === "delivered" && c.includeInAccounts !== false && c.channel === group) {
      channelRows.push({
        id: c.id,
        isoDate: c.isoDate,
        sortMs: c.sortMs,
        accDisplay: c.accountName || formatModuleLabel(group),
        title: `Courier COD: ${c.customer} (${c.service})`,
        badgeCls: "income",
        label: "COURIER COD",
        amount: Number(c.codAmount || 0),
        charge: Number(c.deliveryCharge || 0),
        deletable: false
      });
    }
  }

  channelRows.sort((a, b) => {
    if (a.isoDate !== b.isoDate) return b.isoDate.localeCompare(a.isoDate);
    return b.sortMs - a.sortMs;
  });

  const tbody = document.getElementById(txListId);
  if (channelRows.length === 0) {
    tbody.innerHTML = `<tr class="empty-row"><td colspan="7">No transactions for this channel yet.</td></tr>`;
    return;
  }

  tbody.innerHTML = channelRows
    .map(
      (r) => `
      <tr>
        <td>${escapeHtml(formatDisplayDate(r.isoDate))}</td>
        <td>${escapeHtml(r.accDisplay || "-")}</td>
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

// ---------- Form Submissions & Event Delegation ----------

async function saveTxDocument(payload) {
  await addDoc(collection(db, "transactions"), {
    uid: state.user.uid,
    recordType: "tx",
    createdAt: serverTimestamp(),
    ...payload
  });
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
});

document.getElementById("transaction-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!state.user) return;
  const title = document.getElementById("title").value.trim();
  const amount = parseFloat(document.getElementById("amount").value);
  const type = document.getElementById("type").value;
  const category = document.getElementById("category").value.trim();
  const isoDate = document.getElementById("tx-date").value || todayISO();
  const meta = getSelectedAccountMeta("tx-channel", "tx-account");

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
      isoDate,
      date: formatDisplayDate(isoDate)
    });
    e.target.reset();
    document.getElementById("tx-date").value = todayISO();
    syncChannelAccountPicker("tx-channel", "tx-account-wrap", "tx-account");
    showToast("Entry saved", "success");
  } catch (err) {
    showToast("Error saving entry: " + err.message, "error");
  }
});

// 2. Expense Form
document.getElementById("exp-channel").addEventListener("change", () => {
  syncChannelAccountPicker("exp-channel", "exp-account-wrap", "exp-account");
});
document.getElementById("expense-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!state.user) return;
  const title = document.getElementById("exp-title").value.trim();
  const amount = parseFloat(document.getElementById("exp-amount").value);
  const category = document.getElementById("exp-category").value.trim();
  const isoDate = document.getElementById("exp-date").value || todayISO();
  const note = document.getElementById("exp-note").value.trim();
  const meta = getSelectedAccountMeta("exp-channel", "exp-account");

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
      isoDate,
      date: formatDisplayDate(isoDate)
    });
    e.target.reset();
    document.getElementById("exp-date").value = todayISO();
    syncChannelAccountPicker("exp-channel", "exp-account-wrap", "exp-account");
    showToast("Expense recorded", "success");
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

// 4. Courier Form
document.getElementById("cour-channel").addEventListener("change", () => {
  syncChannelAccountPicker("cour-channel", "cour-account-wrap", "cour-account");
});
document.getElementById("courier-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!state.user) return;
  const customer = document.getElementById("cour-customer").value.trim();
  const phone = document.getElementById("cour-phone").value.trim();
  const service = document.getElementById("cour-service").value;
  const trackingId = document.getElementById("cour-tracking").value.trim();
  const codAmount = parseFloat(document.getElementById("cour-cod").value) || 0;
  const deliveryCharge = parseFloat(document.getElementById("cour-charge").value) || 0;
  const status = document.getElementById("cour-status").value;
  const isoDate = document.getElementById("cour-date").value || todayISO();
  const address = document.getElementById("cour-address").value.trim();
  const includeInAccounts = document.getElementById("cour-sync").checked;
  const meta = getSelectedAccountMeta("cour-channel", "cour-account");

  if (!customer) return;
  try {
    await addDoc(collection(db, "transactions"), {
      uid: state.user.uid,
      recordType: "courier",
      module: "courier",
      customer,
      phone,
      service,
      trackingId,
      codAmount,
      deliveryCharge,
      status,
      includeInAccounts,
      address,
      ...meta,
      isoDate,
      date: formatDisplayDate(isoDate),
      createdAt: serverTimestamp()
    });
    e.target.reset();
    document.getElementById("cour-date").value = todayISO();
    document.getElementById("cour-charge").value = "0";
    document.getElementById("cour-sync").checked = true;
    syncChannelAccountPicker("cour-channel", "cour-account-wrap", "cour-account");
    showToast("Courier parcel saved", "success");
  } catch (err) {
    showToast("Error saving courier: " + err.message, "error");
  }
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

async function submitChannelTx({ group, accountSelectId, actionSelectId, amountId, chargeId, titleId, dateId, formEl }) {
  if (!state.user) return;
  const accountId = document.getElementById(accountSelectId).value;
  const acc = getAccountById(accountId);
  if (!acc) {
    showToast(`Please add a ${group === "bank" ? "bank account" : "mobile bank wallet"} first`, "error");
    return;
  }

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
      isoDate,
      date: formatDisplayDate(isoDate)
    };
  }

  try {
    await saveTxDocument(payload);
    formEl.reset();
    document.getElementById(dateId).value = todayISO();
    document.getElementById(chargeId).value = "0";
    showToast("Transaction saved", "success");
  } catch (err) {
    showToast("Error saving transaction: " + err.message, "error");
  }
}

document.getElementById("bank-tx-form").addEventListener("submit", (e) => {
  e.preventDefault();
  submitChannelTx({
    group: "bank",
    accountSelectId: "bank-tx-account",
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

  localStorage.setItem(`rafin_compact_${state.user.uid}`, newSettings.compactSidebar ? "1" : "0");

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
  "cour-search",
  "cour-filter-status",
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
