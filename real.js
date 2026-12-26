/* 真實資料模式：Google 登入 + 即時讀取使用者私人的 Google 試算表
   隱私規則：
   - 試算表 ID 不寫在程式裡，由使用者貼在「設定」，存在 localStorage
   - 資料只用使用者自己的 OAuth token 即時抓取，只放在記憶體；token 與 email 只放 sessionStorage
   - 不 console.log 任何資料列、不快取到檔案或 repo */
(function () {
  "use strict";
  const SDK = "https://www.gstatic.com/firebasejs/10.14.1/";
  const SCOPE = "https://www.googleapis.com/auth/spreadsheets.readonly";
  const LS_ID = "fubon.sheetId";
  const SS = { token: "fubon.token", exp: "fubon.exp", email: "fubon.email", redirect: "fubon.pendingRedirect" };

  // ---------- 欄位標題：去掉括號說明，用名稱而不是位置對應 ----------
  const normHeader = (h) => String(h == null ? "" : h).replace(/[(（][^)）]*[)）]/g, "").replace(/\s+/g, "");

  function normDate(v) {
    const s = String(v == null ? "" : v).trim();
    if (!s) return "";
    const m = s.match(/^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})$/);
    if (!m) return s; // 非日期文字（例如「終身」）原樣保留
    return m[1] + "-" + String(m[2]).padStart(2, "0") + "-" + String(m[3]).padStart(2, "0");
  }
  const DATE_FIELDS = new Set(["生效日", "應繳日", "續保日", "契約終期", "日期", "到期日", "最後更新日期", "繳費期滿日", "保障期滿日", "解約生效日"]);

  function rowsToObjects(values) {
    if (!values || !values.length) return { headers: [], rows: [] };
    const headers = values[0].map(normHeader);
    const rows = [];
    for (let i = 1; i < values.length; i++) {
      const r = values[i] || [];
      if (!r.some((c) => String(c == null ? "" : c).trim() !== "")) continue;
      const o = {};
      headers.forEach((h, j) => {
        if (!h || h in o) return; // 同名欄位只取第一個
        const raw = r[j] == null ? "" : String(r[j]).trim();
        o[h] = DATE_FIELDS.has(h) ? normDate(raw) : raw;
      });
      rows.push(o);
    }
    return { headers, rows };
  }

  const REQUIRED = {
    客戶: ["客戶編號", "姓名"],
    保單: ["保單號碼", "險種"],
    提醒: ["標題"]
  };
  const EXPECTED = {
    客戶: ["客戶編號", "姓名", "性別", "保險年齡", "身分證", "住家電話", "行動電話", "收費地址", "加費", "批註", "備註"],
    保單: ["保單號碼", "類別", "客戶編號", "要保人", "被保險人", "險種", "保險金額", "幣別", "保費", "繳別", "繳費方式", "生效日", "應繳日", "續保日", "契約終期", "狀態", "備註"],
    提醒: ["日期", "類型", "標題", "內容", "相關客戶編號", "相關保單號碼", "是否重要", "到期日"]
  };

  // batchGet 回應 -> 內部資料。ranges 依序：客戶, 保單, 提醒, 設定!A1:B1, 保單明細（選用）
  function parseBatch(resp) {
    const vr = (resp && resp.valueRanges) || [];
    const names = ["客戶", "保單", "提醒"];
    const out = { warnings: [] };
    names.forEach((n, i) => {
      const t = rowsToObjects((vr[i] && vr[i].values) || []);
      const miss = REQUIRED[n].filter((k) => !t.headers.includes(k));
      if (miss.length) throw new Error("「" + n + "」分頁找不到欄位：" + miss.join("、") + "（請確認第 1 列標題）");
      const soft = EXPECTED[n].filter((k) => !t.headers.includes(k));
      if (soft.length) out.warnings.push("「" + n + "」缺少：" + soft.join("、"));
      out[n] = t.rows;
    });
    const set = (vr[3] && vr[3].values && vr[3].values[0]) || [];
    out.lastUpdated = normDate(set[1] || "");
    out["保單明細"] = parseDetails((vr[4] && vr[4].values) || []);
    return out;
  }

  // ---------- 保單明細（主約＋附約）：選用分頁，沒有或格式不符時回傳 [] ----------
  const DETAIL_COLS = ["保單號碼", "客戶編號", "被保險人區塊", "主附約", "狀態", "險種代碼", "險種名稱", "幣別", "保險金額", "職業等級", "繳費期滿日", "保障期滿日", "保險費", "解約生效日", "排序"];
  const DETAIL_ALIAS = {
    "保單號碼": ["保單號碼", "保單編號"],
    "被保險人區塊": ["被保險人區塊", "被保險人", "區塊"],
    "主附約": ["主附約", "主附約別", "主約附約", "主約/附約", "主/附約"],
    "險種名稱": ["險種名稱", "險種", "商品名稱"],
    "險種代碼": ["險種代碼", "商品代碼"],
    "保險費": ["保險費", "保費"],
    "排序": ["排序", "順序"]
  };
  function parseDetails(values) {
    const t = rowsToObjects(values);
    if (!t.headers.length) return [];
    const pick = {};
    DETAIL_COLS.forEach((c) => {
      const names = DETAIL_ALIAS[c] || [c];
      const hit = names.find((n) => t.headers.includes(n));
      if (hit) pick[c] = hit;
    });
    if (!pick["保單號碼"]) return [];
    return t.rows.map((r, i) => {
      const o = { _i: i };
      DETAIL_COLS.forEach((c) => { o[c] = pick[c] ? String(r[pick[c]] == null ? "" : r[pick[c]]).trim() : ""; });
      return o;
    }).filter((o) => o["保單號碼"] !== "");
  }

  // ---------- Android APP 原生橋接（有 AndroidBridge 時改用原生 Google 授權，不用 Firebase 彈出視窗） ----------
  const AB = window.AndroidBridge || null;
  const inApp = !!AB;
  const cbs = {}; let seq = 0;
  function call(method) {
    const args = Array.prototype.slice.call(arguments, 1);
    return new Promise((resolve) => { const id = "c" + (++seq); cbs[id] = resolve; AB[method].apply(AB, [id].concat(args)); });
  }
  window.__abResolve = function (id, json) { const f = cbs[id]; delete cbs[id]; let v = {}; try { v = JSON.parse(json); } catch (_) {} if (f) f(v); };

  // ---------- 試算表 ID ----------
  function extractSheetId(input) {
    const s = String(input || "").trim();
    const m = s.match(/\/spreadsheets\/d\/([A-Za-z0-9_-]{20,})/);
    if (m) return m[1];
    return /^[A-Za-z0-9_-]{20,}$/.test(s) ? s : "";
  }
  const getSheetId = () => { if (inApp) return AB.getSheetId() || ""; try { return localStorage.getItem(LS_ID) || ""; } catch (_) { return ""; } };
  const setSheetId = (id) => { if (inApp) { AB.setSheetId(id || ""); return; } try { if (id) localStorage.setItem(LS_ID, id); else localStorage.removeItem(LS_ID); } catch (_) {} };

  // ---------- 登入（Firebase GoogleAuthProvider） ----------
  let sdkP = null;
  function loadSdk() {
    if (!sdkP) {
      sdkP = Promise.all([import(SDK + "firebase-app.js"), import(SDK + "firebase-auth.js")]).then(([app, auth]) => {
        const a = app.getApps().length ? app.getApp() : app.initializeApp(window.FUBON_FIREBASE_CONFIG);
        return { auth, instance: auth.getAuth(a) };
      });
      sdkP.catch(() => { sdkP = null; });
    }
    return sdkP;
  }
  function makeProvider(auth) {
    const p = new auth.GoogleAuthProvider();
    p.addScope(SCOPE);
    p.setCustomParameters({ prompt: "select_account" });
    return p;
  }
  function saveSession(token, email) {
    try {
      sessionStorage.setItem(SS.token, token);
      sessionStorage.setItem(SS.exp, String(Date.now() + 55 * 60 * 1000));
      sessionStorage.setItem(SS.email, email || "");
    } catch (_) {}
  }
  function getSession() {
    try {
      const token = sessionStorage.getItem(SS.token), exp = Number(sessionStorage.getItem(SS.exp) || 0);
      if (token && exp > Date.now()) return { token, email: sessionStorage.getItem(SS.email) || "" };
    } catch (_) {}
    return null;
  }
  function clearSession() { try { Object.values(SS).forEach((k) => sessionStorage.removeItem(k)); } catch (_) {} }

  // 必須在使用者點擊時呼叫
  async function signIn() {
    if (inApp) {
      const r = await call("signIn");
      if (r.ok && r.token) { saveSession(r.token, r.email); return { token: r.token, email: r.email || "" }; }
      throw Object.assign(new Error(r.message || ""), { code: "android/" + (r.code || "error"), detail: r.message || "" });
    }
    const { auth, instance } = await loadSdk();
    try { await auth.setPersistence(instance, auth.browserSessionPersistence); } catch (_) {}
    const provider = makeProvider(auth);
    let result;
    try {
      result = await auth.signInWithPopup(instance, provider);
    } catch (e) {
      if (e && e.code === "auth/popup-blocked") {
        try { sessionStorage.setItem(SS.redirect, "1"); } catch (_) {}
        await auth.signInWithRedirect(instance, provider);
        return null; // 頁面會跳轉
      }
      throw e;
    }
    return fromCredential(auth, result);
  }
  function fromCredential(auth, result) {
    const cred = auth.GoogleAuthProvider.credentialFromResult(result);
    const token = cred && cred.accessToken;
    if (!token) throw Object.assign(new Error("no token"), { code: "app/no-token" });
    const email = (result.user && result.user.email) || "";
    saveSession(token, email);
    return { token, email };
  }
  async function resumeRedirect() {
    let pending = false;
    try { pending = sessionStorage.getItem(SS.redirect) === "1"; sessionStorage.removeItem(SS.redirect); } catch (_) {}
    if (!pending) return null;
    const { auth, instance } = await loadSdk();
    const result = await auth.getRedirectResult(instance);
    return result ? fromCredential(auth, result) : null;
  }
  // APP：開啟時不跳畫面地取得 token（已授權過才會成功）
  async function silent() {
    if (!inApp) return null;
    const r = await call("silentToken");
    if (r.ok && r.token) { saveSession(r.token, r.email); return { token: r.token, email: r.email || "" }; }
    return null;
  }
  async function signOutAll() {
    clearSession();
    if (inApp) { AB.signOut(); return; }
    try { const { auth, instance } = await loadSdk(); await auth.signOut(instance); } catch (_) {}
  }

  // ---------- Sheets API v4 values:batchGet ----------
  function explain(status, body) {
    const msg = (body && body.error && body.error.message) || "";
    const reason = (body && body.error && body.error.status) || "";
    if (status === 401) return { code: "expired", text: "登入已過期（Google 授權約一小時），請重新登入" };
    if (status === 403 && (/has not been used|is disabled|SERVICE_DISABLED|API.*not.*enabled/i.test(msg) || reason === "SERVICE_DISABLED"))
      return { code: "api-disabled", text: "Google Sheets API 尚未在專案 triphelper-27b5a 啟用（API not enabled），啟用後再試" };
    if (status === 403) return { code: "forbidden", text: "這個 Google 帳號沒有這份試算表的讀取權限，請用擁有試算表的帳號登入" };
    if (status === 404) return { code: "not-found", text: "找不到試算表，請檢查貼上的試算表 ID" };
    if (status === 400) return { code: "bad-range", text: "讀取失敗：試算表需要有「客戶」「保單」「提醒」「設定」四個分頁" };
    if (status === 429) return { code: "quota", text: "請求太頻繁，請稍後再試" };
    return { code: "http-" + status, text: "讀取失敗（HTTP " + status + "）" };
  }
  async function batchGet(token, sheetId, ranges) {
    const url = "https://sheets.googleapis.com/v4/spreadsheets/" + encodeURIComponent(sheetId) + "/values:batchGet?majorDimension=ROWS&valueRenderOption=FORMATTED_VALUE&" + ranges.map((r) => "ranges=" + encodeURIComponent(r)).join("&");
    let res;
    try { res = await fetch(url, { headers: { Authorization: "Bearer " + token }, cache: "no-store", referrerPolicy: "no-referrer" }); }
    catch (_) { throw Object.assign(new Error("網路連線失敗，請檢查網路後再試"), { code: "network" }); }
    if (!res.ok) {
      let body = null; try { body = await res.json(); } catch (_) {}
      const ex = explain(res.status, body);
      throw Object.assign(new Error(ex.text), { code: ex.code, status: res.status });
    }
    return res.json();
  }
  async function fetchSheet(token, sheetId) {
    const ranges = ["'客戶'", "'保單'", "'提醒'", "'設定'!A1:B1"];
    let resp;
    try {
      // 保單明細是選用分頁：一起讀，若分頁不存在（HTTP 400）就退回只讀原本四個範圍
      resp = await batchGet(token, sheetId, ranges.concat(["'保單明細'"]));
    } catch (e) {
      if (!e || e.status !== 400) throw e;
      resp = await batchGet(token, sheetId, ranges);
    }
    return parseBatch(resp);
  }

  function authMessage(e) {
    const c = (e && e.code) || "";
    if (c === "auth/popup-closed-by-user" || c === "auth/cancelled-popup-request") return "已取消登入";
    if (c === "auth/unauthorized-domain") return "這個網址尚未加入 Firebase 授權網域（auth/unauthorized-domain）";
    if (c === "auth/operation-not-allowed") return "專案尚未啟用 Google 登入方式（auth/operation-not-allowed）";
    if (c === "auth/network-request-failed") return "網路連線失敗，請稍後再試";
    if (c === "android/canceled") return "已取消登入";
    if (c === "android/setup") return "Google 登入尚未生效（Android OAuth 用戶端剛建立，可能要等幾分鐘到幾小時），請稍後再試";
    if (c === "android/no-play") return "這支手機的 Google Play 服務無法使用";
    if (c.indexOf("android/") === 0) return "登入失敗" + (e.detail ? "：" + e.detail : "（" + c + "）");
    if (c === "app/no-token") return "登入成功但沒有取得試算表授權，請重新登入並勾選「查看試算表」權限";
    return "登入失敗" + (c ? "（" + c + "）" : "");
  }

  const app = inApp ? {
    checkNow: () => call("checkNow"),
    notifStatus: () => AB.notifStatus(),
    requestNotif: () => call("requestNotif"),
    version: () => AB.version()
  } : null;
  window.FubonReal = { inApp, app, silent, normHeader, rowsToObjects, parseBatch, parseDetails, extractSheetId, getSheetId, setSheetId, getSession, clearSession, signIn, resumeRedirect, signOutAll, fetchSheet, authMessage, preload: () => (inApp ? null : loadSdk().catch(() => {})), SCOPE };
})();
