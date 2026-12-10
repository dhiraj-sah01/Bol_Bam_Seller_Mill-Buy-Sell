(() => {
  // Firebase Web App settings live in js/firebase-config.js.
  const FIREBASE_CONFIG = window.BOL_BAM_FIREBASE_CONFIG || {};
  const FIREBASE_PATH = "bolBamMill/data";
  let cloudDb = null,
    cloudReady = false,
    applyingCloud = false,
    cloudWritePending = false,
    cloudSaveQueued = false;

  function setCloudStatus(status, message) {
    const el = $("cloudStatus");
    if (!el) return;
    el.dataset.status = status;
    $("cloudStatusText").textContent = message;
  }

  function asArray(value) {
    if (Array.isArray(value)) return value.filter(Boolean);
    if (value && typeof value === "object")
      return Object.values(value).filter(Boolean);
    return [];
  }

  function groupTransactionsByDate(transactions) {
    const grouped = {};

    transactions.forEach((bill) => {
      const day = bill.day;
      if (!day) return;

      if (!grouped[day]) grouped[day] = {};

      const id =
        bill.billNumber ||
        `BBM-${String(bill.createdAt || Date.now()).replace(/[^0-9]/g, "")}`;

      grouped[day][id] = bill;
    });

    return grouped;
  }

  function flattenTransactionsByDate(data) {
    if (!data || typeof data !== "object") return [];

    return Object.values(data).flatMap((dayTransactions) =>
      asArray(dayTransactions),
    );
  }

  const ALLOWED_EMAILS = ["dhirajshah553072@gmail.com", "dipaksah9804840123@gmail.com"];

  async function connectFirebase() {
    const required = [
      "apiKey",
      "authDomain",
      "databaseURL",
      "projectId",
      "appId",
    ];

    const missing = required.filter(
      (key) =>
        !FIREBASE_CONFIG[key] ||
        String(FIREBASE_CONFIG[key]).includes("PASTE_") ||
        String(FIREBASE_CONFIG[key]).includes("YOUR_"),
    );

    if (missing.length) {
      setCloudStatus("setup", "Firebase config incomplete");
      console.info("Missing Firebase config:", missing.join(", "));
      return;
    }

    if (!window.firebase) {
      setCloudStatus("error", "Firebase SDK did not load");
      showToast("Could not load Firebase. Check your internet connection.");
      return;
    }

    try {
      if (!firebase.apps.length) {
        firebase.initializeApp(FIREBASE_CONFIG);
      }

      cloudDb = firebase.database();

      const auth = firebase.auth();
      const provider = new firebase.auth.GoogleAuthProvider();

      const loginScreen = $("loginScreen");
      const loginButton = $("googleLoginBtn");
      const loginMessage = $("loginMessage");

      let cloudListenerAttached = false;

      setCloudStatus("connecting", "Waiting for Google sign-in");

      // Google login button
      if (loginButton && !loginButton.dataset.initialized) {
        loginButton.dataset.initialized = "true";

        loginButton.addEventListener("click", async () => {
          try {
            loginMessage.textContent = "Opening Google sign-in...";
            loginButton.disabled = true;

            await auth.signInWithPopup(provider);
          } catch (error) {
            console.error("Google login error:", error);
            loginMessage.textContent =
              error.message || "Google sign-in failed.";
          } finally {
            loginButton.disabled = false;
          }
        });
      }

      // Check the signed-in Google account
      auth.onAuthStateChanged(async (user) => {
        cloudReady = false;

        if (!user) {
          if (loginScreen) loginScreen.style.display = "flex";
          setCloudStatus("setup", "Please sign in with Google");
          return;
        }

        const email = (user.email || "").toLowerCase();

        if (
          !user.emailVerified ||
          !ALLOWED_EMAILS.map((e) => e.toLowerCase()).includes(email)
        ) {
          if (loginMessage) {
            loginMessage.textContent =
              "Access denied. This Google account is not authorized.";
          }

          await auth.signOut();
          return;
        }

        // Authorized account
        if (loginScreen) loginScreen.style.display = "none";

        setCloudStatus("connected", "Firebase connected");

        cloudReady = true;

        // Attach Firebase listener only once
        if (cloudListenerAttached) return;
        cloudListenerAttached = true;

        cloudDb.ref(FIREBASE_PATH).on(
          "value",
          (snapshot) => {
            if (applyingCloud) return;

            if (!snapshot.exists()) {
              cloudSave();
              return;
            }

            const remote = snapshot.val() || {};

            applyingCloud = true;

            try {
              state.data = {
                buy: asArray(remote.buy),
                sell: asArray(remote.sell),
              };

              state.transactions = remote.transactionsByDate
                ? flattenTransactionsByDate(remote.transactionsByDate)
                : asArray(remote.transactions);

              localStorage.setItem(
                STORAGE_KEY,
                JSON.stringify({
                  ...state.data,
                  transactions: state.transactions,
                }),
              );

              if (!$("workspace").hidden) renderProducts();

              renderDailyTotals();

              setCloudStatus("connected", "Firebase synced");
            } finally {
              applyingCloud = false;
            }

            // Migrate old transaction format
            if (!remote.transactionsByDate && remote.transactions) {
              cloudSave();
            }
          },
          (error) => {
            console.error("Firebase listener error:", error);
            setCloudStatus("error", "Firebase read blocked");

            showToast(
              "Firebase could not read data. Check Realtime Database rules.",
            );
          },
        );
      });
    } catch (error) {
      console.error("Firebase connection error:", error);

      cloudReady = false;

      setCloudStatus(
        "error",
        `Sign-in failed: ${error.code || "unknown-error"}`,
      );

      showToast(error.message || "Firebase connection failed.");
    }
  }

  function cloudSave() {
    if (!cloudReady || !cloudDb || applyingCloud) return;
    if (cloudWritePending) {
      cloudSaveQueued = true;
      return;
    }
    cloudWritePending = true;
    const payload = {
      buy: state.data.buy,
      sell: state.data.sell,

      // Transactions separated by date
      transactionsByDate: groupTransactionsByDate(state.transactions),

      updatedAt: new Date().toISOString(),
    };
    cloudDb
      .ref(FIREBASE_PATH)
      .set(payload)
      .then(() => setCloudStatus("connected", "Firebase synced"))
      .catch((error) => {
        console.error("Firebase save error:", error);
        setCloudStatus("error", "Firebase save failed");
        showToast(
          "Cloud save failed. Check database rules and Authentication.",
        );
      })
      .finally(() => {
        cloudWritePending = false;
        if (cloudSaveQueued) {
          cloudSaveQueued = false;
          cloudSave();
        }
      });
  }

  const STORAGE_KEY = "bolBamMill_v1";
  let currentView = "home";
  let activeHistoryOverlay = null;
  let handlingPopState = false;
  const icons = [
    "🌾",
    "🍚",
    "🌽",
    "🌿",
    "🥜",
    "🫘",
    "🌻",
    "🥔",
    "🧅",
    "🌶️",
    "🍅",
    "📦",
    "🛍️",
    "🌱",
    "🥣",
    "🌰",
  ];
  const state = {
    mode: "buy",
    data: { buy: [], sell: [] },
    transactions: [],
    totalsVisible: false,
    homeTotalsVisible: false,
    editingId: null,
    selectedIcon: "🌾",
    calcProductId: null,
    toastTimer: null,
    lastSavedBillFingerprint: null,
    lastSavedBill: null,
  };
  const $ = (id) => document.getElementById(id);
  const money = (value) =>
    "Rs. " +
    (Number.isFinite(value) ? value : 0).toLocaleString("en-IN", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  const number = (value) => Number.parseFloat(value) || 0;
  const escapeHtml = (value) =>
    String(value).replace(
      /[&<>"']/g,
      (ch) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[ch],
    );
  const activeProducts = () => state.data[state.mode];
  const isBuy = () => state.mode === "buy";

  function load() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
      if (saved && saved.buy && saved.sell) {
        state.data = { buy: saved.buy, sell: saved.sell };
        state.transactions = saved.transactions || [];
      }
    } catch (e) {
      console.warn("Could not load saved mill data", e);
    }
  }
  function persist() {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ ...state.data, transactions: state.transactions }),
      );
      renderDailyTotals();
      cloudSave();
    } catch (e) {
      showToast("Could not save data in this browser.");
    }
  }
  function todayKey() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  function renderDailyTotals() {
    const todayRows = state.transactions.filter((t) => t.day === todayKey());

    const calculate = (rows, mode) =>
      rows
        .filter((t) => t.mode === mode)
        .reduce((a, t) => a + number(t.total), 0);

    // Navbar: today's totals
    const todayBuy = calculate(todayRows, "buy");
    const todaySell = calculate(todayRows, "sell");

    $("navDailyBuy").textContent = state.totalsVisible
      ? money(todayBuy)
      : "••••";

    $("navDailySell").textContent = state.totalsVisible
      ? money(todaySell)
      : "••••";

    // Home: till-date totals
    const totalBuy = calculate(state.transactions, "buy");
    const totalSell = calculate(state.transactions, "sell");

    $("homeDailyBuy").textContent = state.homeTotalsVisible
      ? money(totalBuy)
      : "••••";

    $("homeDailySell").textContent = state.homeTotalsVisible
      ? money(totalSell)
      : "••••";

    $("toggleTotals").textContent = state.totalsVisible ? "🙈" : "👁️";
  }

  function openReportDialog() {
    const today = todayKey();
    $("reportFrom").value = today;
    $("reportTo").value = today;
    showOverlay("reportOverlay");
  }
  function printDateRangeReport(from, to) {
    if (!from || !to || from > to) {
      showToast("Choose a valid date range.");
      return;
    }
    const rows = state.transactions
      .filter((t) => t.day >= from && t.day <= to)
      .sort((a, b) => (a.createdAt || "").localeCompare(b.createdAt || ""));
    const buy = rows
        .filter((t) => t.mode === "buy")
        .reduce((a, t) => a + number(t.total), 0),
      sell = rows
        .filter((t) => t.mode === "sell")
        .reduce((a, t) => a + number(t.total), 0);
    const bodyRows = rows
      .map(
        (t, i) =>
          `<tr><td>${i + 1}</td><td>${escapeHtml(t.day || "")}</td><td>${t.mode === "buy" ? "BUY" : "SELL"}</td><td>${escapeHtml(t.product || "")}</td><td>${Number(t.weight || 0).toLocaleString("en-IN")} kg</td><td>${money(number(t.rate))}</td><td>${money(number(t.total))}</td></tr>`,
      )
      .join("");
    const w = window.open("", "_blank", "width=1100,height=800");
    if (!w) {
      showToast("Allow pop-ups to print the report.");
      return;
    }
    w.document.write(
      `<!doctype html><html><head><meta charset="utf-8"><title>Bol Bam Seller Mill - 303845562 Report</title><style>@page{size:A4 landscape;margin:12mm}body{font:12px Arial;color:#172622}h1{margin:0 0 5px}.muted{color:#667}.totals{display:flex;gap:14px;margin:16px 0}.total{padding:10px 14px;border-radius:8px;font-weight:bold}.buy{background:#fbe9e9;color:#b93636}.sell{background:#e6f4eb;color:#168052}table{width:100%;border-collapse:collapse}th,td{padding:8px;border-bottom:1px solid #ddd;text-align:left}th{background:#f2f4f0}.right{text-align:right}</style></head><body><h1>🌾 BOL BAM Seller Mill - 303845562 — TRANSACTION REPORT</h1><div class="muted">Period: ${escapeHtml(from)} to ${escapeHtml(to)} · Printed: ${new Date().toLocaleString()}</div><div class="totals"><div class="total buy">Buying spent: ${money(buy)}</div><div class="total sell">Selling earned: ${money(sell)}</div><div class="total">Transactions: ${rows.length}</div></div><table><thead><tr><th>#</th><th>Date</th><th>Type</th><th>Product</th><th>Weight</th><th>Rate/kg</th><th>Total</th></tr></thead><tbody>${bodyRows || '<tr><td colspan="7">No transactions in this date range.</td></tr>'}</tbody></table><script>window.onload=()=>{window.focus();window.print();};</script></body></html>`,
    );
    w.document.close();
  }
  function currentBill() {
    const product = findProduct(state.calcProductId);
    if (!product) return null;
    const rate = number(product.rate);
    if (isBuy()) {
      const q = parseBagNotation($("buyBagInput")?.value);
      const bw = number($("buyBagWeight")?.value);
      const worker = number($("buyWorker")?.value);
      const bags = q.bags,
        weight = bags * bw + q.looseKg;
      return {
        mode: "buy",
        product: product.name,
        rate,
        weight,
        bags,
        workerPerBag: worker,
        workerCost: bags * worker,
        subtotal: weight * rate,
        total: weight * rate - bags * worker,
        detail: `${bags} bags + ${q.looseKg} kg loose · ${bw} kg/bag`,
      };
    }
    const weightPerBag = number($("sellWeight")?.value);
    const bags = Math.floor(number($("sellBags")?.value));
    const worker = number($("sellWorker")?.value);
    const weight = weightPerBag * bags;

    return {
      mode: "sell",
      product: product.name,
      rate,
      weight,
      bags,
      workerPerBag: worker,
      workerCost: bags * worker,
      subtotal: weight * rate,
      total: weight * rate + bags * worker,
      detail: `${bags} bags × ${weightPerBag} kg`,
    };
  }
  function billFingerprint(bill) {
    return JSON.stringify({
      mode: bill.mode,
      product: bill.product,
      rate: bill.rate,
      weight: bill.weight,
      bags: bill.bags,
      workerPerBag: bill.workerPerBag,
      workerCost: bill.workerCost,
      subtotal: bill.subtotal,
      total: bill.total,
      detail: bill.detail,
    });
  }
  function saveBill() {
    const bill = currentBill();
    if (!bill || !(bill.weight > 0)) {
      showToast("Enter weight or bags before saving.");
      return;
    }
    const fingerprint = billFingerprint(bill);
    if (state.lastSavedBillFingerprint === fingerprint) {
      showToast("This bill is already saved.");
      return;
    }
    bill.day = todayKey();
    bill.createdAt = new Date().toISOString();
    bill.billNumber = `BBM-${Date.now().toString().slice(-8)}`;
    state.transactions.push(bill);
    state.lastSavedBillFingerprint = fingerprint;
    state.lastSavedBill = bill;
    persist();
    updateSaveButton();
    showToast("Bill saved to this device and Firebase when connected.");
  }
  function updateSaveButton() {
    const button = $("saveBill");
    if (!button) return;
    const bill = currentBill();
    const isSaved =
      !!bill && state.lastSavedBillFingerprint === billFingerprint(bill);
    button.textContent = isSaved ? "✓ Saved" : "💾 Save bill";
    button.classList.toggle("is-saved", isSaved);
  }
  function printBill() {
    const bill = currentBill();
    const printTotal =
      bill.mode === "buy"
        ? bill.subtotal - bill.workerCost
        : bill.subtotal + bill.workerCost;
    if (!bill || !(bill.weight > 0)) {
      showToast("Enter weight or bags before printing.");
      return;
    }
    const now = new Date();
    const saved =
      state.lastSavedBill &&
      state.lastSavedBillFingerprint === billFingerprint(bill);
    const billTime =
      saved && state.lastSavedBill.createdAt
        ? new Date(state.lastSavedBill.createdAt)
        : now;
    const date = billTime.toLocaleDateString();
    const time = billTime.toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });
    const billNo = saved ? state.lastSavedBill.billNumber : "";
    const type = bill.mode === "buy" ? "PURCHASE" : "SALES";
    const copies = [1, 2]
      .map(
        (copy) => `
      <section class="bill-copy">
        <div class="bill-heading">
          <div class="mill-name">🌾 Bol Bam Seller Mill - 303845562</div>
          <div class="bill-type">${type} BILL</div>
        </div>
        <div class="bill-meta"><span>Date: ${date}</span><span>Time: ${time}</span><span>${saved && billNo ? `Bill: ${escapeHtml(billNo)}` : "Unposted copy"}</span></div>
        <table>
          <tr><td>Product</td><td class="value"><b>${escapeHtml(bill.product)}</b></td></tr>
          <tr><td>Rate / kg</td><td class="value">${money(bill.rate)}</td></tr>
          <tr><td>Weight / details</td><td class="value">${escapeHtml(bill.detail)}</td></tr>
          <tr><td>Total weight</td><td class="value">${bill.weight.toLocaleString("en-IN", { maximumFractionDigits: 2 })} kg</td></tr>
          <tr><td>Product amount</td><td class="value">${money(bill.subtotal)}</td></tr>
          <tr><td>Worker (${bill.bags} × ${money(bill.workerPerBag)})</td><td class="value">${bill.mode === "buy" ? "− " : "+ "}${money(bill.workerCost)}</td></tr>
        </table>
        <div class="bill-total"><span>${bill.mode === "buy" ? "TOTAL PURCHASE COST" : "TOTAL TO COLLECT"}</span><strong>${money(printTotal)}</strong></div>
        <div class="bill-foot">Copy: ${copy === 1 ? "Customer / Supplier" : "Mill Record"} · Thank you.</div>
      </section>`,
      )
      .join('<div class="tear-line">✂ &nbsp; CUT / TEAR HERE &nbsp; ✂</div>');

    const printWindow = window.open("", "_blank", "width=1100,height=800");
    if (!printWindow) {
      showToast("Allow pop-ups for this website to print the bill.");
      return;
    }
    printWindow.document.open();
    printWindow.document.write(`<!doctype html>
      <html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
      <title>Bol Bam Seller Mill - 303845562 — ${type} Bill</title>
      <style>
        @page { size: A4 landscape; margin: 7mm; }
        * { box-sizing: border-box; }
        html, body { margin: 0; padding: 0; width: 283mm; height: 196mm; font-family: Arial, Helvetica, sans-serif; color: #111; }
        body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        /* Use only the first/left half of the landscape sheet; keep both slips upright and stacked. */
        .bill-sheet { width: 141.5mm; height: 196mm; display: grid; grid-template-rows: 1fr 3mm 1fr; }
        .bill-copy { min-height: 0; width: 100%; border: .25mm solid #8b8b8b; padding: 3.5mm 4.5mm; overflow: hidden; display: flex; flex-direction: column; }
        .bill-heading { display: flex; align-items: baseline; justify-content: space-between; gap: 3mm; border-bottom: .25mm solid #333; padding-bottom: 1.5mm; }
        .mill-name { font-size: 12pt; font-weight: 900; letter-spacing: .2px; }
        .bill-type { font-size: 8pt; font-weight: 800; letter-spacing: .5px; }
        .bill-meta { display: flex; justify-content: space-between; flex-wrap: wrap; gap: 2mm; font-size: 7pt; color: #444; padding: 1.8mm 0; }
        table { width: 100%; border-collapse: collapse; font-size: 8pt; }
        td { padding: 1.15mm .5mm; border-bottom: .15mm solid #ddd; }
        td:first-child { color: #444; width: 53%; }
        td.value { text-align: right; font-weight: 700; }
        .bill-total { margin-top: auto; padding-top: 2mm; display: flex; justify-content: space-between; align-items: center; gap: 2mm; border-top: .3mm solid #333; font-size: 8pt; font-weight: 900; }
        .bill-total strong { font-size: 13pt; white-space: nowrap; }
        .bill-foot { margin-top: 1.5mm; font-size: 6.5pt; color: #555; text-align: center; }
        .tear-line { display: flex; align-items: center; justify-content: center; color: #777; font-size: 6.5pt; letter-spacing: .5px; border-top: .2mm dashed #888; border-bottom: .2mm dashed #888; }
        @media screen { body { background: #eee; } .bill-sheet { background: #fff; box-shadow: 0 2px 15px #0002; } }
      </style></head><body><main class="bill-sheet">${copies}</main>
      <script>window.addEventListener('load',()=>{setTimeout(()=>{window.focus();window.print();},250);});</script>
      </body></html>`);
    printWindow.document.close();
  }
  function showToast(message) {
    const toast = $("toast");
    toast.textContent = message;
    toast.classList.add("show");
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => toast.classList.remove("show"), 2300);
  }
  function showOverlay(id) {
    if (!activeHistoryOverlay) {
      history.pushState(
        { bbm: true, view: currentView, overlay: id },
        "",
        location.href,
      );
      activeHistoryOverlay = id;
    }

    $(id).classList.add("show");
    document.body.style.overflow = "hidden";
  }
  function closeOverlay(id) {
    $(id).classList.remove("show");

    if (activeHistoryOverlay === id) {
      activeHistoryOverlay = null;

      if (!handlingPopState) {
        history.back();
      }
    }

    if (
      !$("productOverlay").classList.contains("show") &&
      !$("calcOverlay").classList.contains("show")
    ) {
      document.body.style.overflow = "";
    }
  }
  function setMode(mode) {
    if (currentView === "home" && !handlingPopState) {
      history.pushState({ bbm: true, view: "workspace" }, "", location.href);
    }

    currentView = "workspace";
    state.mode = mode;
    $("home").hidden = true;
    $("workspace").hidden = false;
    $("workspaceTitle").textContent =
      mode === "buy" ? "Buy Products" : "Sell Products";
    $("workspaceKicker").textContent =
      mode === "buy"
        ? "Incoming stock · purchase desk"
        : "Outgoing stock · sales desk";
    $("modePill").className = "mode-pill " + mode;
    $("modePill").textContent =
      mode === "buy" ? "📥 Buying rate list" : "🛒 Selling rate list";
    $("addProductBtn").className = "btn btn-primary " + mode;
    $("emptyAddBtn").className = "btn btn-primary " + mode;
    $("switchModeBtn").className = "btn btn-soft";
    $("switchModeText").textContent =
      mode === "buy" ? "Go to Sell" : "Go to Buy";
    $("productGrid").classList.toggle("sell-mode", mode === "sell");
    $("searchInput").value = "";
    renderProducts();
  }
  function goHome() {
    closeOverlay("productOverlay");
    closeOverlay("calcOverlay");

    currentView = "home";

    $("workspace").hidden = true;
    $("home").hidden = false;

    history.replaceState({ bbm: true, view: "home" }, "", location.href);

    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  function renderProducts() {
    const query = $("searchInput").value.trim().toLowerCase();
    const list = activeProducts().filter((p) =>
      p.name.toLowerCase().includes(query),
    );
    $("productCount").textContent =
      activeProducts().length +
      (activeProducts().length === 1 ? " item" : " items");
    $("productGrid").innerHTML = list
      .map(
        (p) => `
      <div class="product-card" role="button" tabindex="0" data-product="${escapeHtml(p.id)}" aria-label="Open ${escapeHtml(p.name)} calculator">
        <span class="product-emoji">${escapeHtml(p.icon || "🌾")}</span>
        <span class="product-name">${escapeHtml(p.name)}</span>
        <span class="product-rate"><strong>${money(number(p.rate))}</strong> / kg</span>
        <button class="product-edit" type="button" data-edit="${escapeHtml(p.id)}" aria-label="Edit ${escapeHtml(p.name)}" title="Edit product">✎</button>
      </div>`,
      )
      .join("");
    const hasProducts = activeProducts().length > 0;
    $("emptyState").style.display = list.length ? "none" : "block";
    if (!hasProducts) {
      $("emptyState").innerHTML =
        `<div class="empty-icon">🌱</div><strong>No products added yet</strong><p>Add your first ${state.mode === "buy" ? "buying" : "selling"} product to start calculating.</p><button class="btn btn-primary ${state.mode}" id="emptyAddBtn" type="button">＋ Add first product</button>`;
    } else if (!list.length) {
      $("emptyState").innerHTML =
        `<div class="empty-icon">🔎</div><strong>No matching products</strong><p>Try another product name.</p>`;
    }
  }
  function renderIconPicker() {
    $("iconPicker").innerHTML = icons
      .map(
        (icon) =>
          `<button class="icon-option ${state.selectedIcon === icon ? "active" : ""}" type="button" data-icon="${icon}" aria-label="Choose ${icon}">${icon}</button>`,
      )
      .join("");
  }
  function openProductForm(id = null) {
    state.editingId = id;
    const p = id ? activeProducts().find((item) => item.id === id) : null;
    $("productForm").reset();
    $("productDialogTitle").textContent = p ? "Edit product" : "Add a product";
    $("productDialogSub").textContent = isBuy()
      ? "Set the buying rate for this product."
      : "Set the selling rate for this product.";
    $("productName").value = p ? p.name : "";
    $("productRate").value = p ? p.rate : "";
    $("defaultBagWeight").value =
      p && p.defaultBagWeight ? p.defaultBagWeight : 50;
    $("defaultBagRow").style.display = isBuy() ? "block" : "none";
    $("deleteProductBtn").hidden = !p;
    $("saveProductBtn").textContent = p ? "Save changes" : "Save product";
    $("saveProductBtn").className = "btn btn-primary " + state.mode;
    state.selectedIcon = p ? p.icon || "🌾" : "🌾";
    renderIconPicker();
    showOverlay("productOverlay");
    if (window.innerWidth > 768) {
      setTimeout(() => $("productName").focus(), 100);
    }
  }
  function saveProduct(event) {
    event.preventDefault();
    const name = $("productName").value.trim();
    const rate = number($("productRate").value);
    if (!name) {
      $("productName").focus();
      return;
    }
    if ($("productRate").value === "" || rate < 0) {
      $("productRate").focus();
      return;
    }
    const products = activeProducts();
    const existing = state.editingId
      ? products.find((p) => p.id === state.editingId)
      : null;
    const product = {
      id: existing
        ? existing.id
        : String(Date.now()) + Math.random().toString(16).slice(2, 6),
      name,
      rate,
      icon: state.selectedIcon,
      defaultBagWeight: isBuy()
        ? Math.max(0.01, number($("defaultBagWeight").value) || 50)
        : existing?.defaultBagWeight || 50,
    };
    if (existing) Object.assign(existing, product);
    else products.push(product);
    persist();
    closeOverlay("productOverlay");
    renderProducts();
    showToast(existing ? "Product updated." : "Product added.");
  }
  function deleteProduct() {
    if (!state.editingId) return;
    const product = activeProducts().find((p) => p.id === state.editingId);
    if (
      !product ||
      !confirm(`Delete ${product.name} from your ${state.mode} list?`)
    )
      return;
    state.data[state.mode] = activeProducts().filter(
      (p) => p.id !== state.editingId,
    );
    persist();
    closeOverlay("productOverlay");
    renderProducts();
    showToast("Product deleted.");
  }
  function findProduct(id) {
    return activeProducts().find((p) => p.id === id);
  }
  function openCalculator(id) {
    const product = findProduct(id);
    if (!product) return;
    state.calcProductId = id;
    state.lastSavedBillFingerprint = null;
    state.lastSavedBill = null;
    $("calcProductName").textContent = product.name;
    $("calcDialogSub").textContent = isBuy()
      ? "Buying calculator · live total"
      : "Selling calculator · live total";
    $("calcDialog").classList.toggle("sell-mode", !isBuy());
    const rateBanner = `<div class="rate-banner"><div><small>${isBuy() ? "Buying rate" : "Selling rate"}</small><strong>${money(number(product.rate))} <span style="font-size:12px;font-weight:750">/ kg</span></strong></div><div class="big-emoji">${escapeHtml(product.icon || "🌾")}</div></div>`;
    if (isBuy()) {
      $("calcBody").innerHTML = `${rateBanner}
        <div class="form-row"><label class="field-label" for="buyBagInput">Number of bags + extra kg <span>🧺</span></label>
          <input class="field" id="buyBagInput" type="text" inputmode="decimal" autocomplete="off" placeholder="e.g. 14.6" value="" />
          <div class="field-hint">Enter <b>14.6</b> for 14 full bags and 6 extra kg. Use 14 for 14 bags only.</div>
          <div class="quick-chips"><button class="chip" type="button" data-bags="1">1 bag</button><button class="chip" type="button" data-bags="5">5 bags</button><button class="chip" type="button" data-bags="10">10 bags</button><button class="chip" type="button" data-bags="20">20 bags</button></div>
        </div>
        <div class="form-grid">
          <div class="form-row"><label class="field-label" for="buyBagWeight">Weight per bag (kg)</label><div class="stepper"><button class="step-btn" type="button" data-step="buyBagWeight" data-delta="-1">−</button><input class="field" id="buyBagWeight" type="number" min="0.01" step="0.5" inputmode="decimal" value="${escapeHtml(product.defaultBagWeight || 50)}" /><button class="step-btn" type="button" data-step="buyBagWeight" data-delta="1">＋</button></div><div class="quick-chips"><button class="chip" type="button" data-weight="25">25 kg</button><button class="chip" type="button" data-weight="50">50 kg</button></div></div>
          <div class="form-row"><label class="field-label" for="buyWorker">Worker charge / bag (Rs.)</label><div class="stepper"><button class="step-btn" type="button" data-step="buyWorker" data-delta="-10">−</button><input class="field" id="buyWorker" type="number" min="0" step="1" inputmode="decimal" value="0" /><button class="step-btn" type="button" data-step="buyWorker" data-delta="10">＋</button></div><div class="field-hint">Charged for full bags.</div></div>
        </div>
        <div class="calc-box" id="calcResults"></div><div class="live-note"><span class="live-dot"></span> Live calculation · updates as you type</div><div class="bill-actions"><button class="btn btn-primary ${state.mode}" id="saveBill" type="button">💾 Save bill</button><button class="btn btn-soft" id="printBill" type="button">🖨️ Print bill</button></div>`;
    } else {
      $("calcBody").innerHTML = `${rateBanner}
        <div class="form-row"><label class="field-label" for="sellWeight">Weight per bag (kg) <span>⚖️</span></label><div class="stepper"><button class="step-btn" type="button" data-step="sellWeight" data-delta="-1">−</button><input class="field" id="sellWeight" type="number" min="0" step="0.1" inputmode="decimal" placeholder="Enter weight" value="" /><button class="step-btn" type="button" data-step="sellWeight" data-delta="1">＋</button></div><div class="quick-chips"><button class="chip" type="button" data-sellweight="25">25 kg</button><button class="chip" type="button" data-sellweight="30">30 kg</button><button class="chip" type="button" data-sellweight="35">35 kg</button><button class="chip" type="button" data-sellweight="50">50 kg</button><button class="chip" type="button" data-sellweight="60">60 kg</button><button class="chip" type="button" data-sellweight="80">80 kg</button><button class="chip" type="button" data-sellweight="100">100 kg</button></div></div>
        <div class="form-grid">
          <div class="form-row"><label class="field-label" for="sellBags">Number of bags</label><div class="stepper"><button class="step-btn" type="button" data-step="sellBags" data-delta="-1">−</button><input class="field" id="sellBags" type="number" min="0" step="1" inputmode="numeric" value="0" /><button class="step-btn" type="button" data-step="sellBags" data-delta="1">＋</button></div><div class="field-hint">For worker charge.</div></div>
          <div class="form-row"><label class="field-label" for="sellWorker">Worker charge / bag (Rs.)</label><div class="stepper"><button class="step-btn" type="button" data-step="sellWorker" data-delta="-10">−</button><input class="field" id="sellWorker" type="number" min="0" step="1" inputmode="decimal" value="0" /><button class="step-btn" type="button" data-step="sellWorker" data-delta="10">＋</button></div></div>
        </div>
        <div class="calc-box" id="calcResults"></div><div class="live-note"><span class="live-dot"></span> Live calculation · updates as you type</div><div class="bill-actions"><button class="btn btn-primary ${state.mode}" id="saveBill" type="button">💾 Save bill</button><button class="btn btn-soft" id="printBill" type="button">🖨️ Print bill</button></div>`;
    }
    recalculate();
    showOverlay("calcOverlay");
  }
  function parseBagNotation(raw) {
    const value = String(raw || "")
      .trim()
      .replace(",", ".");
    if (!value) return { bags: 0, looseKg: 0 };
    const match = value.match(/^(\d*)(?:\.(\d*))?$/);
    if (!match) return { bags: 0, looseKg: 0 };
    const bags = Math.max(0, Number.parseInt(match[1] || "0", 10) || 0);
    const looseKg = Math.max(0, Number.parseInt(match[2] || "0", 10) || 0);
    return { bags, looseKg };
  }
  function recalculate() {
    const product = findProduct(state.calcProductId);
    if (!product) return;
    const rate = number(product.rate);
    if (isBuy()) {
      const qty = parseBagNotation($("buyBagInput")?.value);
      const bagWeight = Math.max(0, number($("buyBagWeight")?.value));
      const worker = Math.max(0, number($("buyWorker")?.value));
      const totalWeight = qty.bags * bagWeight + qty.looseKg;
      const productCost = totalWeight * rate;
      const workerCost = qty.bags * worker;
      const total = productCost - workerCost;
      $("calcResults").innerHTML =
        `<div class="calc-title">Purchase breakdown</div>
        <div class="calc-line"><span>Full bags</span><strong>${qty.bags} × ${bagWeight.toLocaleString("en-IN")} kg</strong></div>
        <div class="calc-line"><span>Extra loose weight</span><strong>${qty.looseKg.toLocaleString("en-IN")} kg</strong></div>
        <div class="calc-line"><span>Total weight</span><strong>${totalWeight.toLocaleString("en-IN", { maximumFractionDigits: 2 })} kg</strong></div>
        <div class="calc-line"><span>Product cost (${totalWeight.toLocaleString("en-IN", { maximumFractionDigits: 2 })} kg × ${money(rate)})</span><strong>${money(productCost)}</strong></div>
        <div class="calc-line"><span>Worker (${qty.bags} bags × ${money(worker)})</span><strong>${money(workerCost)}</strong></div>
        <div class="calc-line total"><span>Total buying cost</span><strong>${money(total)}</strong></div>`;
    } else {
      const weightPerBag = Math.max(0, number($("sellWeight")?.value));
      const bags = Math.max(0, Math.floor(number($("sellBags")?.value)));
      const worker = Math.max(0, number($("sellWorker")?.value));

      const weight = weightPerBag * bags;
      const productCost = weight * rate;
      const workerCost = bags * worker;
      const total = productCost + workerCost;

      $("calcResults").innerHTML = `
    <div class="calc-title">Sales breakdown</div>
    <div class="calc-line"><span>Weight per bag</span><strong>${weightPerBag} kg</strong></div>
    <div class="calc-line"><span>Number of bags</span><strong>${bags}</strong></div>
    <div class="calc-line"><span>Total weight</span><strong>${weight} kg</strong></div>
    <div class="calc-line"><span>Product amount (${weight} kg × ${money(rate)})</span><strong>${money(productCost)}</strong></div>
    <div class="calc-line"><span>Worker (${bags} × ${money(worker)})</span><strong>${money(workerCost)}</strong></div>
    <div class="calc-line total"><span>Total to collect</span><strong>${money(total)}</strong></div>`;
    }
    updateSaveButton();
  }
  function adjustField(id, delta, min = 0) {
    const input = $(id);
    if (!input) return;
    const current = number(input.value);
    const step = Number(input.step) || 1;
    const precision = String(step).includes(".")
      ? String(step).split(".")[1].length
      : 0;
    input.value = Math.max(min, current + delta)
      .toFixed(precision)
      .replace(/\.0+$/, "")
      .replace(/(\.\d*?)0+$/, "$1");
    recalculate();
  }

  document.addEventListener("click", (event) => {
    const modeBtn = event.target.closest("[data-open-mode]");
    if (modeBtn) {
      setMode(modeBtn.dataset.openMode);
      return;
    }
    const emptyAdd = event.target.closest("#emptyAddBtn");
    if (emptyAdd) {
      openProductForm();
      return;
    }
    const close = event.target.closest("[data-close]");
    if (close) {
      closeOverlay(close.dataset.close);
      return;
    }
    const edit = event.target.closest("[data-edit]");
    if (edit) {
      event.stopPropagation();
      openProductForm(edit.dataset.edit);
      return;
    }
    const product = event.target.closest("[data-product]");
    if (product) {
      openCalculator(product.dataset.product);
      return;
    }
    const icon = event.target.closest("[data-icon]");
    if (icon) {
      state.selectedIcon = icon.dataset.icon;
      renderIconPicker();
      return;
    }
    const bags = event.target.closest("[data-bags]");
    if (bags) {
      $("buyBagInput").value = bags.dataset.bags;
      recalculate();
      return;
    }
    const weight = event.target.closest("[data-weight]");
    if (weight) {
      $("buyBagWeight").value = weight.dataset.weight;
      recalculate();
      return;
    }
    const sellWeight = event.target.closest("[data-sellweight]");
    if (sellWeight) {
      $("sellWeight").value = sellWeight.dataset.sellweight;
      $("sellBags").value = 1;
      recalculate();
      return;
    }
    const step = event.target.closest("[data-step]");
    if (step) {
      adjustField(
        step.dataset.step,
        number(step.dataset.delta),
        step.dataset.step === "buyBagWeight" ? 0.01 : 0,
      );
      return;
    }
  });
  document.addEventListener("input", (event) => {
    if (event.target.id === "searchInput") renderProducts();
    if (
      [
        "buyBagInput",
        "buyBagWeight",
        "buyWorker",
        "sellWeight",
        "sellBags",
        "sellWorker",
      ].includes(event.target.id)
    )
      recalculate();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      closeOverlay("productOverlay");
      closeOverlay("calcOverlay");
    }
    if (event.key === "Enter" && event.target.id === "searchInput")
      event.preventDefault();
    if (
      (event.key === "Enter" || event.key === " ") &&
      event.target.matches(".product-card")
    ) {
      event.preventDefault();
      openCalculator(event.target.dataset.product);
    }
  });
  $("homeBtn").addEventListener("click", goHome);
  document.addEventListener("click", (e) => {
    if (e.target.closest("#saveBill")) saveBill();
    if (e.target.closest("#printBill")) printBill();
    if (e.target.closest("#toggleTotals")) {
      state.totalsVisible = !state.totalsVisible;
      renderDailyTotals();
      return;
    }

    if (
      e.target.closest("#homeDailyBuy") ||
      e.target.closest("#homeDailySell")
    ) {
      state.homeTotalsVisible = !state.homeTotalsVisible;
      renderDailyTotals();
      return;
    }
    if (
      e.target.closest("#printDayBtn") ||
      e.target.closest("#homePrintDayBtn")
    )
      openReportDialog();
  });
  $("reportForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const from = $("reportFrom").value,
      to = $("reportTo").value;
    if (from > to) {
      showToast("From date must be before To date.");
      return;
    }
    closeOverlay("reportOverlay");
    printDateRangeReport(from, to);
  });
  $("reportOverlay").addEventListener("click", (e) => {
    if (e.target === $("reportOverlay")) closeOverlay("reportOverlay");
  });
  $("switchModeBtn").addEventListener("click", () =>
    setMode(isBuy() ? "sell" : "buy"),
  );
  $("addProductBtn").addEventListener("click", () => openProductForm());
  $("productForm").addEventListener("submit", saveProduct);
  $("deleteProductBtn").addEventListener("click", deleteProduct);
  $("productOverlay").addEventListener("click", (event) => {
    if (event.target === $("productOverlay")) closeOverlay("productOverlay");
  });
  $("calcOverlay").addEventListener("click", (event) => {
    if (event.target === $("calcOverlay")) closeOverlay("calcOverlay");
  });
  // Handle browser and Android mobile Back button
  history.replaceState({ bbm: true, view: "home" }, "", location.href);

  window.addEventListener("popstate", (event) => {
    handlingPopState = true;

    // Back from an open form or calculator
    if (activeHistoryOverlay) {
      const overlay = activeHistoryOverlay;
      activeHistoryOverlay = null;
      closeOverlay(overlay);
    }

    // Back from Buy/Sell to Home
    if (event.state?.bbm && event.state.view === "workspace") {
      currentView = "workspace";
      $("home").hidden = true;
      $("workspace").hidden = false;
    } else {
      currentView = "home";
      $("workspace").hidden = true;
      $("home").hidden = false;
      window.scrollTo({ top: 0, behavior: "smooth" });
    }

    handlingPopState = false;
  });
  load();
  renderDailyTotals();
  connectFirebase();
})();
