import { initializeApp } from "https://www.gstatic.com/firebasejs/11.0.0/firebase-app.js";
import { 
  getAuth, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut, onAuthStateChanged 
} from "https://www.gstatic.com/firebasejs/11.0.0/firebase-auth.js";
import { 
  getFirestore, collection, addDoc, deleteDoc, doc, query, where, orderBy, onSnapshot, serverTimestamp 
} from "https://www.gstatic.com/firebasejs/11.0.0/firebase-firestore.js";

// Apnar Firebase project configuration (Already bosiye dewa hoyeche)
const firebaseConfig = {
  apiKey: "AIzaSyB3yACjhU5Fy3CkP_EpRn7L65onLEfY2PM",
  authDomain: "accounts-6cc17.firebaseapp.com",
  projectId: "accounts-6cc17",
  storageBucket: "accounts-6cc17.firebasestorage.app",
  messagingSenderId: "629377583364",
  appId: "1:629377583364:web:c8d8091a05f40d6b0b2851",
  measurementId: "G-72G6C6XX41"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

// DOM Elements
const authSection = document.getElementById("auth-section");
const appSection = document.getElementById("app-section");
const authError = document.getElementById("auth-error");
const emailInput = document.getElementById("email");
const passwordInput = document.getElementById("password");
const userEmailDisplay = document.getElementById("user-email");

const transactionForm = document.getElementById("transaction-form");
const transactionList = document.getElementById("transaction-list");
const totalBalanceEl = document.getElementById("total-balance");
const totalIncomeEl = document.getElementById("total-income");
const totalExpenseEl = document.getElementById("total-expense");

let currentUser = null;
let unsubscribe = null;

// Login Button
document.getElementById("login-btn").addEventListener("click", async () => {
  authError.textContent = "";
  try {
    await signInWithEmailAndPassword(auth, emailInput.value, passwordInput.value);
  } catch (error) {
    authError.textContent = error.message;
  }
});

// Sign Up Button
document.getElementById("signup-btn").addEventListener("click", async () => {
  authError.textContent = "";
  try {
    await createUserWithEmailAndPassword(auth, emailInput.value, passwordInput.value);
  } catch (error) {
    authError.textContent = error.message;
  }
});

// Logout Button
document.getElementById("logout-btn").addEventListener("click", () => {
  signOut(auth);
});

// Monitor Login State
onAuthStateChanged(auth, (user) => {
  if (user) {
    currentUser = user;
    userEmailDisplay.textContent = user.email;
    authSection.classList.add("hidden");
    appSection.classList.remove("hidden");
    loadTransactions();
  } else {
    currentUser = null;
    authSection.classList.remove("hidden");
    appSection.classList.add("hidden");
    if (unsubscribe) unsubscribe();
  }
});

// Add New Transaction
transactionForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!currentUser) return;

  const title = document.getElementById("title").value.trim();
  const amount = parseFloat(document.getElementById("amount").value);
  const type = document.getElementById("type").value;
  const category = document.getElementById("category").value.trim();

  try {
    await addDoc(collection(db, "transactions"), {
      uid: currentUser.uid,
      title,
      amount,
      type,
      category,
      createdAt: serverTimestamp(),
      date: new Date().toLocaleDateString("en-GB")
    });
    transactionForm.reset();
  } catch (error) {
    alert("Error adding data: " + error.message);
  }
});

// Real-time Load Transactions
function loadTransactions() {
  const q = query(
    collection(db, "transactions"),
    where("uid", "==", currentUser.uid),
    orderBy("createdAt", "desc")
  );

  unsubscribe = onSnapshot(q, (snapshot) => {
    transactionList.innerHTML = "";
    let totalIncome = 0;
    let totalExpense = 0;

    snapshot.forEach((docSnap) => {
      const data = docSnap.data();
      const id = docSnap.id;

      if (data.type === "income") {
        totalIncome += data.amount;
      } else {
        totalExpense += data.amount;
      }

      const row = document.createElement("tr");
      row.innerHTML = `
        <td>${data.date || ""}</td>
        <td>${data.title}</td>
        <td>${data.category}</td>
        <td class="${data.type === 'income' ? 'type-income' : 'type-expense'}">
          ${data.type.toUpperCase()}
        </td>
        <td>৳ ${data.amount.toFixed(2)}</td>
        <td><button class="btn delete-btn" data-id="${id}">Delete</button></td>
      `;
      transactionList.appendChild(row);
    });

    // Update Summary Cards
    const balance = totalIncome - totalExpense;
    totalIncomeEl.textContent = `৳ ${totalIncome.toFixed(2)}`;
    totalExpenseEl.textContent = `৳ ${totalExpense.toFixed(2)}`;
    totalBalanceEl.textContent = `৳ ${balance.toFixed(2)}`;

    // Attach Delete Handlers
    document.querySelectorAll(".delete-btn").forEach((btn) => {
      btn.addEventListener("click", async (e) => {
        const docId = e.target.getAttribute("data-id");
        if (confirm("Are you sure you want to delete this entry?")) {
          await deleteDoc(doc(db, "transactions", docId));
        }
      });
    });
  }, (error) => {
    console.error("Firestore error:", error);
  });
}
