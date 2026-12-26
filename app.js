(function () {
  "use strict";
  // 真實資料模式（Google 登入）暫停：未載入 real.js 時，整段登入功能停用，只有範例資料
  const REAL_ENABLED = !!window.FubonReal;
  const R = window.FubonReal || { getSheetId: () => "", getSession: () => null, preload() {}, clearSession() {}, signOutAll: async () => {}, setSheetId() {} };
  const OFFICE_URL = "https://magent.fubonlife.com.tw/SAVLife/";
  const DEMO_TODAY = "2026-12-09";

  // ---------- 資料狀態（只放記憶體） ----------
  let D = null;        // { mode, clients, policies, reminders, lastUpdated, today, email }
  let TODAY = DEMO_TODAY;
  let EVENTS = [];
  let CMAP = new Map();
  const state = { sq: "", cat: "全部", pay: "全部", status: "全部", calY: 2026, calM: 11, msg: null, busy: false, loading: false };

  function buildDemo() {
    const raw = window.FUBON_SHEETS;
    return { mode: "demo", clients: raw["客戶"], policies: raw["保單"].map((p) => Object.assign({}, p)), reminders: raw["提醒"], policyDetails: Array.isArray(raw["保單明細"]) ? raw["保單明細"] : [], lastUpdated: raw.lastUpdated, today: DEMO_TODAY, email: "" };
  }
  function taipeiToday() { return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()); }
  function buildReal(parsed, email) {
    return { mode: "real", clients: parsed["客戶"], policies: parsed["保單"], reminders: parsed["提醒"], policyDetails: Array.isArray(parsed["保單明細"]) ? parsed["保單明細"] : [], lastUpdated: parsed.lastUpdated, today: taipeiToday(), email };
  }
  const isReal = () => D.mode === "real";

  // ---------- helpers ----------
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || "");
  const toDate = (s) => { const [y, m, d] = s.split("-").map(Number); return Date.UTC(y, m - 1, d); };
  const dayDiff = (a, b) => Math.round((toDate(a) - toDate(b)) / 86400000);
  const WD = ["日", "一", "二", "三", "四", "五", "六"];
  const wd = (s) => WD[new Date(toDate(s)).getUTCDay()];
  const md = (s) => s.slice(5).replace("-", "/");
  const isTrue = (v) => v === true || /^(true|1|y|yes|是|重要|✓|v)$/i.test(String(v == null ? "" : v).trim());
  const shortName = (n) => { n = String(n || ""); return n.length > 2 ? n.slice(-2) : n; }; // 月曆格子很窄，只放名字最後兩字
  function fmtMoney(n, cur) {
    if (n === "" || n == null) return "—";
    const num = Number(String(n).replace(/,/g, ""));
    const sym = !cur || cur === "TWD" ? "NT$" : cur === "USD" ? "US$" : cur + " ";
    return isNaN(num) ? esc(n) : sym + num.toLocaleString("en-US");
  }
  const clientById = (id) => CMAP.get(id);
  const policyByNo = (no) => (no ? D.policies.find((p) => p["保單號碼"] === no) : null);
  const lastDigits = (s) => String(s || "").replace(/\D/g, "");

  // ---------- 保單明細（主約＋附約） ----------
  let DMAP = new Map(); // 保單號碼（去空白） -> 明細列（已依排序）
  const noKey = (no) => String(no == null ? "" : no).replace(/\s+/g, "");
  const DETAILS = ["保單號碼", "客戶編號", "被保險人區塊", "主附約", "狀態", "險種代碼", "險種名稱", "幣別", "保險金額", "職業等級", "繳費期滿日", "保障期滿日", "保險費", "解約生效日", "排序"];
  function indexDetails() {
    DMAP = new Map();
    (D.policyDetails || []).forEach((r, i) => {
      const o = {};
      DETAILS.forEach((k) => { o[k] = String(r[k] == null ? "" : r[k]).trim(); });
      o._i = i;
      const key = noKey(o["保單號碼"]);
      if (!key) return;
      if (!DMAP.has(key)) DMAP.set(key, []);
      DMAP.get(key).push(o);
    });
    const num = (v) => { const n = Number(String(v).replace(/,/g, "")); return String(v).trim() !== "" && isFinite(n) ? n : null; };
    DMAP.forEach((arr) => arr.sort((a, b) => {
      const na = num(a["排序"]), nb = num(b["排序"]);
      if (na != null && nb != null && na !== nb) return na - nb;
      if ((na == null) !== (nb == null)) return na == null ? 1 : -1;
      return a._i - b._i;
    }));
  }
  const detailsOf = (no) => DMAP.get(noKey(no)) || [];
  function groupDetails(rows) {
    const groups = [];
    const byName = new Map();
    rows.forEach((r) => {
      const name = r["被保險人區塊"] || "主被保險人";
      if (!byName.has(name)) { const g = { name, rows: [] }; byName.set(name, g); groups.push(g); }
      byName.get(name).rows.push(r);
    });
    const isMain = (g) => !/^眷屬/.test(g.name);
    return groups.filter(isMain).concat(groups.filter((g) => !isMain(g)));
  }
  function detailSummary(no) {
    const rows = detailsOf(no);
    if (!rows.length) return "";
    const riders = rows.filter((r) => r["主附約"] !== "主約").length;
    const fam = rows.some((r) => /^眷屬/.test(r["被保險人區塊"]));
    const txt = riders ? "主約＋" + riders + " 附約" : "主約";
    return `<span class="pill pd-sum">${txt}</span>` + (fam ? '<span class="pill pd-fam">含眷屬附約</span>' : "");
  }
  function detailStatusPill(st) {
    if (!st) return "";
    const cls = { "有效": "ds-ok", "繳清": "ds-paid", "自動墊繳": "ds-adv", "停效": "ds-lapsed" }[st] || "";
    return `<span class="pill ds ${cls}">${esc(st)}</span>`;
  }
  function fmtPremium(v, cur) {
    if (v === "" || v == null) return "—";
    const num = Number(String(v).replace(/,/g, ""));
    const txt = isNaN(num) ? String(v) : num.toLocaleString("en-US");
    return (cur ? esc(cur) + " " : "") + esc(txt);
  }
  function detailRow(r) {
    const main = r["主附約"] === "主約";
    const kind = r["主附約"] ? `<span class="pill pd-kind ${main ? "is-main" : "is-rider"}">${esc(r["主附約"])}</span>` : "";
    const kv = (k, v, cls) => `<div class="pd-kv ${cls || ""}"><span class="k">${k}</span><span class="v">${v}</span></div>`;
    const dt = (v) => (v ? esc(v) : "—");
    return `<div class="pd-row ${main ? "pd-main" : ""}">
      <div class="pd-top">${kind}${detailStatusPill(r["狀態"])}${r["幣別"] && r["幣別"] !== "TWD" ? `<span class="pill">${esc(r["幣別"])}</span>` : ""}</div>
      <div class="pd-name">${r["險種代碼"] ? `<span class="pd-code mono">${esc(r["險種代碼"])}</span>` : ""}<span>${esc(r["險種名稱"] || "—")}</span></div>
      <div class="pd-grid">
        ${kv("保險金額", r["保險金額"] ? esc(r["保險金額"]) : "—")}
        ${kv("保險費", fmtPremium(r["保險費"], r["幣別"]))}
        ${kv("繳費期滿日", dt(r["繳費期滿日"]))}
        ${kv("保障期滿日", dt(r["保障期滿日"]))}
        ${r["職業等級"] ? kv("職業等級", esc(r["職業等級"])) : ""}
        ${r["解約生效日"] ? kv("解約生效日", esc(r["解約生效日"]), "pd-cancel") : ""}
      </div>
    </div>`;
  }
  function detailSection(no) {
    const rows = detailsOf(no);
    const head = `<div class="section-head"><h2 class="section-title">保單明細（主約＋附約）</h2>${rows.length ? `<span class="page-count">${rows.length} 項</span>` : ""}</div>`;
    if (!rows.length) return `<section class="section pd-section">${head}<div class="pd-none">此保單尚無主附約明細（如產險保單或尚未匯入）</div></section>`;
    const groups = groupDetails(rows);
    const body = groups.map((g) => {
      const fam = /^眷屬/.test(g.name);
      const label = fam ? g.name.replace(/^眷屬\s*[:：]\s*/, "") : g.name;
      return `<div class="pd-group ${fam ? "pd-family" : ""}"><div class="pd-group-head">${fam ? '<span class="pd-group-tag">眷屬</span>' : ""}${esc(label)}<span class="pd-group-count">${g.rows.length} 項</span></div>${g.rows.map(detailRow).join("")}</div>`;
    }).join("");
    return `<section class="section pd-section">${head}<div class="pd-groups">${body}</div></section>`;
  }

  function indexData() {
    indexDetails();
    CMAP = new Map(D.clients.map((c) => [c["客戶編號"], c]));
    const byName = new Map();
    D.clients.forEach((c) => { if (!byName.has(c["姓名"])) byName.set(c["姓名"], c["客戶編號"]); });
    D.policies.forEach((p) => {
      const id = p["客戶編號"];
      p._cid = id && CMAP.has(id) ? id : (byName.get(p["要保人"]) || "");
      p._holder = (CMAP.get(p._cid) || {})["姓名"] || p["要保人"] || "";
    });
    EVENTS = [];
    D.policies.forEach((p) => {
      const no = p["保單號碼"], cid = p._cid;
      if (isDate(p["應繳日"]) && p["狀態"] !== "繳清") EVENTS.push({ date: p["應繳日"], kind: "due", policyNo: no, clientId: cid });
      if (isDate(p["續保日"])) EVENTS.push({ date: p["續保日"], kind: "renew", policyNo: no, clientId: cid });
      if (isDate(p["契約終期"]) && p["契約終期"] !== p["續保日"]) EVENTS.push({ date: p["契約終期"], kind: "end", policyNo: no, clientId: cid });
    });
    D.reminders.forEach((r, i) => {
      if (isDate(r["到期日"])) EVENTS.push({ date: r["到期日"], kind: "remind", reminderIdx: i, policyNo: r["相關保單號碼"], clientId: r["相關客戶編號"] });
    });
    EVENTS.sort((a, b) => a.date.localeCompare(b.date));
  }
  function setData(d) {
    D = d; TODAY = d.today; indexData();
    const [y, m] = TODAY.split("-").map(Number);
    state.calY = y; state.calM = m - 1;
    document.body.classList.toggle("is-real", isReal());
    renderChrome();
  }

  const ICONS = {
    cal: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4"/><path d="M8 2v4"/><path d="M3 10h18"/>',
    users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
    file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M8 13h8"/><path d="M8 17h6"/>',
    bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
    sliders: '<path d="M4 21v-7"/><path d="M4 10V3"/><path d="M12 21v-9"/><path d="M12 8V3"/><path d="M20 21v-5"/><path d="M20 12V3"/><path d="M1 14h6"/><path d="M9 8h6"/><path d="M17 16h6"/>',
    search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
    chevR: '<path d="m9 18 6-6-6-6"/>', chevL: '<path d="m15 18-6-6 6-6"/>', down: '<path d="m6 9 6 6 6-6"/>',
    ext: '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
    clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
    x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
    alert: '<path d="m21.7 18-8-14a2 2 0 0 0-3.4 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.7-3Z"/><path d="M12 9v4"/><path d="M12 17h.01"/>'
  };
  const icon = (n, cls) => `<svg class="ic ${cls || ""}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n]}</svg>`;

  const TABS = [
    { id: "calendar", label: "行事曆", icon: "cal" },
    { id: "clients", label: "搜尋/客戶", icon: "users" },
    { id: "policies", label: "保單", icon: "file" },
    { id: "reminders", label: "提醒", icon: "bell" },
    { id: "settings", label: "設定", icon: "sliders" }
  ];
  const KIND = {
    due: { label: "扣款", full: "應繳日（扣款）", cls: "due" },
    renew: { label: "續保", full: "續保日", cls: "renew" },
    end: { label: "終期", full: "契約終期（保單到期）", cls: "end" },
    remind: { label: "提醒", full: "提醒到期日", cls: "remind" }
  };

  function urgency(date) {
    const d = dayDiff(date, TODAY);
    if (d < 0) return { tier: "over", days: d, text: "逾期 " + (-d) + " 天" };
    if (d === 0) return { tier: "today", days: 0, text: "今天" };
    if (d <= 7) return { tier: "week", days: d, text: "還有 " + d + " 天" };
    if (d <= 30) return { tier: "month", days: d, text: "還有 " + d + " 天" };
    return { tier: "later", days: d, text: "還有 " + d + " 天" };
  }
  const upcoming = (pastDays) => EVENTS.filter((e) => dayDiff(e.date, TODAY) >= -pastDays);
  const listNote = () => (isReal() ? "" : '<div class="list-note">範例資料</div>');
  const catPill = (c) => (c ? `<span class="pill ${c === "壽險" ? "life" : c === "產險" ? "prop" : ""}">${esc(c)}</span>` : "");
  function statusPill(st) {
    if (!st || st === "有效") return "";
    if (st === "停效") return `<span class="pill st-lapsed">${icon("alert")}停效</span>`;
    if (st === "無效") return '<span class="pill st-void">無效</span>';
    if (st === "自動墊繳") return '<span class="pill st-adv">自動墊繳</span>';
    if (st === "繳清") return '<span class="pill st-paid">繳清</span>';
    return `<span class="pill">${esc(st)}</span>`;
  }
  const lapsedCls = (p) => (p["狀態"] === "停效" ? "lapsed" : "");

  function targetOf(e) {
    const p = policyByNo(e.policyNo);
    if (p) return "#/policies/" + encodeURIComponent(p["保單號碼"]);
    if (e.clientId && clientById(e.clientId)) return "#/clients/" + encodeURIComponent(e.clientId);
    return "#/reminders";
  }
  const evClientName = (e) => { const c = clientById(e.clientId); const p = policyByNo(e.policyNo); return c ? c["姓名"] : (p ? p._holder : ""); };

  // ---------- 行事曆 ----------
  function updatedLine() {
    const d = D.lastUpdated;
    return `<div class="updated">${icon("clock")}<span>資料更新：${esc(d || "未提供")}${isReal() ? "" : "（範例）"}</span></div>`;
  }
  const mqDesktop = window.matchMedia("(min-width: 900px)");

  function groupDay(evs) {
    const groups = [];
    evs.forEach((e) => {
      let g = groups.find((x) => x.kind === e.kind);
      if (!g) { g = { kind: e.kind, items: [] }; groups.push(g); }
      g.items.push(e);
    });
    return groups;
  }
  function cellTags(evs, max) {
    const groups = groupDay(evs);
    const shown = groups.slice(0, max);
    const shownCount = shown.reduce((n, g) => n + g.items.length, 0);
    const tags = shown.map((g) => {
      const k = KIND[g.kind];
      const txt = g.items.length > 1 ? `${k.label}×${g.items.length}` : `${k.label}${shortName(evClientName(g.items[0]))}`;
      return `<span class="tag tag-${k.cls}">${esc(txt.trim())}</span>`;
    }).join("");
    const rest = evs.length - shownCount;
    return tags + (rest > 0 ? `<span class="tag-more">+${rest}</span>` : "");
  }

  function stripCard(e) {
    const u = urgency(e.date), k = KIND[e.kind];
    const nm = evClientName(e) || (e.kind === "remind" ? REM(e)["標題"] : "");
    return `<button class="scard u-${u.tier}" data-go="${esc(targetOf(e))}">
      <span class="scard-top"><span class="scard-md">${md(e.date)}</span><span class="countdown">${u.text}</span></span>
      <span class="scard-body"><span class="tag tag-${k.cls}">${k.label}</span><span class="scard-name">${esc(nm)}</span></span>
    </button>`;
  }
  const REM = (e) => D.reminders[e.reminderIdx];

  function viewCalendar() {
    const y = state.calY, m = state.calM;
    const startDow = new Date(Date.UTC(y, m, 1)).getUTCDay();
    const daysIn = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    const iso = (yy, mm, dd) => new Date(Date.UTC(yy, mm, dd)).toISOString().slice(0, 10);
    const cells = [];
    for (let i = startDow; i > 0; i--) cells.push({ iso: iso(y, m, 1 - i), other: true });
    for (let d = 1; d <= daysIn; d++) cells.push({ iso: iso(y, m, d), other: false });
    while (cells.length % 7) cells.push({ iso: iso(y, m, daysIn + (cells.length - startDow - daysIn + 1)), other: true });
    const max = mqDesktop.matches ? 3 : 2;
    const byDate = new Map();
    EVENTS.forEach((e) => { if (!byDate.has(e.date)) byDate.set(e.date, []); byDate.get(e.date).push(e); });
    const grid = cells.map((c) => {
      const evs = byDate.get(c.iso) || [];
      const cls = ["day", c.other ? "other" : "", c.iso === TODAY ? "today" : "", evs.length ? "has" : ""].join(" ");
      return `<button class="${cls}" data-day="${c.iso}" aria-label="${c.iso}，${evs.length} 項"><span class="day-num">${Number(c.iso.slice(8))}</span><span class="day-tags">${cellTags(evs, max)}</span></button>`;
    }).join("");
    const strip = upcoming(14).slice(0, 8);
    return `
      <div class="page-head"><h1 class="page-title">行事曆</h1>${isReal() ? "" : '<span class="page-count">範例資料</span>'}</div>
      ${updatedLine()}
      <section class="strip-sec">
        <div class="section-head"><h2 class="section-title">即將到期</h2><span class="page-count">${strip.length ? "最近 " + strip.length + " 項" : ""}</span></div>
        ${strip.length ? `<div class="strip">${strip.map(stripCard).join("")}</div>` : '<div class="empty-inline">目前沒有即將到期的事項</div>'}
      </section>
      <div class="cal">
        <div class="cal-nav">
          <div class="cal-month">${y} 年 ${m + 1} 月</div>
          <div class="cal-btns">
            <button class="today-btn" data-month-today>今天</button>
            <button class="icon-btn" data-month="-1" aria-label="上個月">${icon("chevL")}</button>
            <button class="icon-btn" data-month="1" aria-label="下個月">${icon("chevR")}</button>
          </div>
        </div>
        <div class="cal-grid">${WD.map((w) => `<div class="cal-wd">${w}</div>`).join("")}${grid}</div>
        <div class="legend">${Object.values(KIND).map((k) => `<span><i class="mk mk-${k.cls}"></i>${k.full}</span>`).join("")}</div>
      </div>`;
  }

  // ---------- 單日詳情 ----------
  function dayItem(e) {
    const k = KIND[e.kind];
    const c = clientById(e.clientId), p = policyByNo(e.policyNo);
    const r = e.kind === "remind" ? REM(e) : null;
    const u = urgency(e.date);
    const name = evClientName(e);
    const facts = [];
    if (p) {
      facts.push(`<span>保費 <b class="mono">${fmtMoney(p["保費"], p["幣別"])}</b>${p["繳別"] ? "（" + esc(p["繳別"]) + "）" : ""}</span>`);
      if (p["保險金額"]) facts.push(`<span>保額 <span class="mono">${fmtMoney(p["保險金額"], p["幣別"])}</span></span>`);
    }
    facts.push(`<span>${e.kind === "remind" ? "到期日" : k.full.split("（")[0]} <span class="mono">${esc(e.date)}</span></span>`);
    return `<div class="item u-${u.tier}">
      <button class="item-main" data-go="${esc(targetOf(e))}">
        <span class="ev-bar" style="background:var(--t-${k.cls})"></span>
        <span class="item-body">
          <span class="item-top"><span class="tag tag-${k.cls}">${k.label}</span><span class="item-client">${esc(name || "未指定客戶")}</span>${p ? catPill(p["類別"]) + statusPill(p["狀態"]) : ""}</span>
          <span class="item-sub">${r ? esc(r["標題"]) + (r["類型"] ? " · " + esc(r["類型"]) : "") : p ? esc(p["險種"]) + ' <span class="mono nowrap">' + esc(p["保單號碼"]) + "</span>" : ""}</span>
          ${r && r["內容"] ? `<span class="item-text">${esc(r["內容"])}</span>` : ""}
          <span class="item-facts">${facts.join("")}</span>
        </span>
        <span class="item-right"><span class="countdown">${u.text}</span>${icon("chevR", "row-chev")}</span>
      </button>
      <div class="ev-links">
        ${c ? `<button class="link-chip" data-go="#/clients/${encodeURIComponent(c["客戶編號"])}">${icon("users")}客戶 ${esc(c["姓名"])}</button>` : ""}
        ${p ? `<button class="link-chip" data-go="#/policies/${encodeURIComponent(p["保單號碼"])}">${icon("file")}保單 <span class="mono">${esc(p["保單號碼"])}</span></button>` : ""}
      </div>
    </div>`;
  }
  function viewDay(date) {
    if (!isDate(date)) return '<div class="empty">日期格式錯誤</div>';
    const evs = EVENTS.filter((e) => e.date === date);
    const u = urgency(date);
    const shift = (n) => new Date(toDate(date) + n * 86400000).toISOString().slice(0, 10);
    return `
      <button class="back" data-go="#/calendar" data-cal-of="${date}">${icon("chevL")}行事曆</button>
      <div class="day-head">
        <div><h1 class="detail-name num">${date} 週${wd(date)}</h1><div class="detail-id">${evs.length} 項 · ${u.text}</div></div>
        <div class="cal-btns"><button class="icon-btn" data-go="#/day/${shift(-1)}" aria-label="前一天">${icon("chevL")}</button><button class="icon-btn" data-go="#/day/${shift(1)}" aria-label="後一天">${icon("chevR")}</button></div>
      </div>
      ${listNote()}
      ${evs.length ? `<div class="items">${evs.map(dayItem).join("")}</div>` : '<div class="list"><div class="empty">這天沒有到期事項</div></div>'}`;
  }

  // ---------- 搜尋／客戶 ----------
  function matchClients(q) {
    q = q.trim().toLowerCase().replace(/\s/g, "");
    if (!q) return D.clients.map((c) => ({ client: c, via: "" }));
    const qd = lastDigits(q);
    const phoneQ = qd.length >= 3 && /^[\d\-()+]+$/.test(q);
    const hits = new Map();
    D.clients.forEach((c) => {
      const hay = (c["姓名"] + c["客戶編號"] + c["行動電話"] + c["住家電話"]).toLowerCase().replace(/\s/g, "");
      const byPhone = phoneQ && (lastDigits(c["行動電話"]).includes(qd) || lastDigits(c["住家電話"]).includes(qd));
      if (hay.includes(q) || byPhone) hits.set(c["客戶編號"], { client: c, via: "" });
    });
    D.policies.forEach((p) => {
      if (!p._cid || hits.has(p._cid)) return;
      const noHit = p["保單號碼"].toLowerCase().replace(/\s/g, "").includes(q);
      const insHit = (p["被保險人"] || "").toLowerCase().includes(q);
      const holdHit = (p["要保人"] || "").toLowerCase().includes(q);
      if (noHit || insHit || holdHit) {
        const c = clientById(p._cid);
        if (c) hits.set(p._cid, { client: c, via: (noHit ? "保單 " + p["保單號碼"] : "") + (insHit ? (noHit ? " · " : "") + "被保險人 " + p["被保險人"] : "") + (!noHit && !insHit ? "要保人 " + p["要保人"] : "") });
      }
    });
    return [...hits.values()];
  }
  function searchBox(id, big, value) {
    return `<label class="search ${big ? "big" : ""}">${icon("search")}<input id="${id}" type="search" autocomplete="off" placeholder="搜尋姓名、電話、保單號碼或被保險人" value="${esc(value || "")}" aria-label="搜尋客戶"></label>`;
  }
  function clientRow(c, via) {
    const ps = D.policies.filter((p) => p._cid === c["客戶編號"]);
    const life = ps.filter((p) => p["類別"] === "壽險").length;
    const prop = ps.filter((p) => p["類別"] === "產險").length;
    const lapsed = ps.some((p) => p["狀態"] === "停效");
    const next = EVENTS.find((e) => e.clientId === c["客戶編號"] && dayDiff(e.date, TODAY) >= 0);
    const phone = c["行動電話"] || (c["住家電話"] !== "-" ? c["住家電話"] : "");
    return `<button class="row" data-go="#/clients/${encodeURIComponent(c["客戶編號"])}">
      <span class="avatar">${esc((c["姓名"] || "").slice(0, 1))}</span>
      <span class="row-main">
        <span class="row-title">${esc(c["姓名"])}<span class="row-id mono">${esc(c["客戶編號"])}</span>${lapsed ? statusPill("停效") : ""}</span>
        <span class="row-sub mono">${esc(phone)}</span>
        <span class="row-meta">壽險 ${life} · 產險 ${prop}${via ? " · " + esc(via) : ""}</span>
      </span>
      ${next ? `<span class="row-right"><span class="row-meta">${KIND[next.kind].label} ${md(next.date)}</span><br><span class="row-meta">${urgency(next.date).text}</span></span>` : ""}
      ${icon("chevR", "row-chev")}
    </button>`;
  }
  function viewClients() {
    const res = matchClients(state.sq);
    return `
      ${searchBox("clientSearch", true, state.sq)}
      ${updatedLine()}
      <div class="section-head"><h2 class="section-title">${state.sq.trim() ? "搜尋結果" : "客戶"}</h2><span class="page-count">${res.length} / ${D.clients.length} 位</span></div>
      ${listNote()}
      <div class="list">${res.length ? res.map((r) => clientRow(r.client, r.via)).join("") : '<div class="empty">找不到符合的客戶或保單</div>'}</div>`;
  }

  // ---------- 客戶頁 / 保單 ----------
  function nextOf(p) {
    const ds = [p["應繳日"], p["續保日"], p["契約終期"]].filter(isDate);
    const fut = ds.filter((d) => dayDiff(d, TODAY) >= 0).sort();
    return fut[0] || "";
  }
  function dateItem(label, date, cls, nextDate, extra) {
    const body = !date ? "—" : isDate(date)
      ? esc(date) + (dayDiff(date, TODAY) >= 0 ? `<span class="cd-inline">${urgency(date).text}</span>` : `<span class="cd-inline past">${urgency(date).text}</span>`)
      : esc(date);
    return `<div class="date-item ${date && date === nextDate ? "next" : ""}"><span class="k"><i class="mk mk-${cls}"></i>${label}${extra || ""}</span><span class="v">${body}</span></div>`;
  }
  function policyCard(p, opts) {
    opts = opts || {};
    const next = nextOf(p);
    const est = /應繳日為推算/.test(p["備註"] || "") ? '<span class="est" title="應繳日為推算">推算</span>' : "";
    const fact = (k, v) => (v ? `<div class="date-item"><span class="k">${k}</span><span class="v">${v}</span></div>` : "");
    const link = opts.link ? ` data-go="#/policies/${encodeURIComponent(p["保單號碼"])}" role="link" tabindex="0"` : "";
    return `<div class="policy ${lapsedCls(p)}${opts.link ? " policy-link" : ""}" id="pol-${esc(p["保單號碼"])}"${link}>
      <div class="policy-top">
        <div>
          <div class="policy-name">${esc(p["險種"])}${catPill(p["類別"])}${statusPill(p["狀態"])}${opts.link ? detailSummary(p["保單號碼"]) : ""}</div>
          <div class="policy-no">${esc(p["保單號碼"])}${p["繳別"] ? " · " + esc(p["繳別"]) : ""}</div>
        </div>
        <div class="policy-prem-wrap"><div class="policy-prem">${fmtMoney(p["保費"], p["幣別"])}</div>${p["保費"] === "" ? '<div class="policy-no">未填或已繳清</div>' : ""}</div>
      </div>
      <div class="dates">
        ${dateItem("應繳日", p["應繳日"], "due", next, est)}
        ${dateItem("續保日", p["續保日"], "renew", next)}
        ${dateItem("契約終期", p["契約終期"], "end", next)}
        ${fact("生效日", esc(p["生效日"]))}
      </div>
      <div class="dates facts">
        ${fact("被保險人", esc(p["被保險人"]))}
        ${opts.holder ? fact("要保人", esc(p._holder)) : ""}
        ${fact("保險金額", p["保險金額"] === "" ? "" : fmtMoney(p["保險金額"], p["幣別"]) + (p["幣別"] ? ' <span class="cd-inline">' + esc(p["幣別"]) + "</span>" : ""))}
        ${fact("繳費方式", esc(p["繳費方式"]))}
      </div>
      ${p["備註"] ? `<div class="policy-note">備註：${esc(p["備註"])}</div>` : ""}
      ${opts.link ? `<div class="policy-more">查看保單明細${icon("chevR")}</div>` : ""}
    </div>`;
  }
  function officeButton() {
    return `<a class="btn-outline" href="${OFFICE_URL}" target="_blank" rel="noopener noreferrer">${icon("ext")}開啟行動辦公室</a>`;
  }
  const officeNote = '<p class="note">行動辦公室需要驗證碼才能登入，所以本 APP 改用每月更新一次的試算表副本</p>';

  function reminderBlock(r) {
    const c = clientById(r["相關客戶編號"]), p = policyByNo(r["相關保單號碼"]);
    const imp = isTrue(r["是否重要"]);
    return `<div class="list" style="margin-bottom:8px"><div class="rem ${imp ? "important" : ""}">
      <div class="rem-body">
        <div class="rem-top"><span class="rem-type">${esc(r["類型"])}</span>${imp ? '<span class="imp-label">重要</span>' : ""}</div>
        <div class="rem-title">${esc(r["標題"])}</div>
        <div class="rem-text">${esc(r["內容"])}</div>
        ${isDate(r["到期日"]) ? `<div class="rem-due">到期日 ${esc(r["到期日"])} · ${urgency(r["到期日"]).text}</div>` : ""}
        ${c || p ? `<div class="ev-links">${c ? `<button class="link-chip" data-go="#/clients/${encodeURIComponent(c["客戶編號"])}">${icon("users")}${esc(c["姓名"])}</button>` : ""}${p ? `<button class="link-chip" data-go="#/policies/${encodeURIComponent(p["保單號碼"])}">${icon("file")}<span class="mono">${esc(p["保單號碼"])}</span></button>` : ""}</div>` : ""}
      </div></div></div>`;
  }
  function reminderList(list) {
    if (!list.length) return '<div class="list"><div class="empty">沒有提醒</div></div>';
    let html = "", last = null;
    list.forEach((r) => {
      const d = r["日期"] || "";
      if (d !== last) { html += `<div class="rem-day">${esc(d || "未填日期")}${isDate(d) ? " 週" + wd(d) : ""}</div>`; last = d; }
      html += reminderBlock(r);
    });
    return html;
  }

  function viewClient(id) {
    const c = clientById(id);
    if (!c) return '<div class="empty">找不到這位客戶</div>';
    const ps = D.policies.filter((p) => p._cid === id);
    const cats = ["壽險", "產險"];
    const other = ps.filter((p) => !cats.includes(p["類別"]));
    const rems = D.reminders.filter((r) => r["相關客戶編號"] === id).sort((a, b) => (b["日期"] || "").localeCompare(a["日期"] || ""));
    const group = (title, arr, dot) => `<section class="section"><div class="section-head"><h2 class="section-title"><i class="dot ${dot}"></i>${title}</h2><span class="page-count">${arr.length} 張</span></div><div class="list">${arr.length ? arr.map((p) => policyCard(p, { link: true })).join("") : `<div class="empty">沒有${title}保單</div>`}</div></section>`;
    const kv = (k, v, mono) => (v ? `<div class="kv-row"><div class="kv-k">${k}</div><div class="kv-v ${mono ? "mono" : ""}">${esc(v)}</div></div>` : "");
    const home = c["住家電話"] && c["住家電話"] !== "-" ? c["住家電話"] : "";
    return `
      <button class="back" data-back>${icon("chevL")}返回</button>
      <div class="detail-head">
        <div><h1 class="detail-name">${esc(c["姓名"])}</h1><div class="detail-id">${esc(c["客戶編號"])}${c["性別"] ? " · " + esc(c["性別"]) : ""}${c["保險年齡"] ? " · " + esc(c["保險年齡"]) + " 歲" : ""}</div></div>
        ${officeButton()}
      </div>
      ${officeNote}
      ${listNote()}
      <div class="kv">
        ${kv("行動電話", c["行動電話"], true)}${kv("住家電話", home, true)}${kv("收費地址", c["收費地址"])}${kv("身分證", c["身分證"], true)}${kv("加費", c["加費"])}${kv("批註", c["批註"])}${kv("備註", c["備註"])}
      </div>
      ${group("壽險", ps.filter((p) => p["類別"] === "壽險"), "dot-life")}
      ${group("產險", ps.filter((p) => p["類別"] === "產險"), "dot-prop")}
      ${other.length ? group("其他", other, "dot-other") : ""}
      ${rems.length ? `<section class="section"><div class="section-head"><h2 class="section-title">相關提醒</h2></div>${rems.map(reminderBlock).join("")}</section>` : ""}`;
  }

  function viewPolicy(no) {
    const p = policyByNo(no);
    if (!p) return '<div class="empty">找不到這張保單</div>';
    const c = clientById(p._cid);
    const rems = D.reminders.filter((r) => noKey(r["相關保單號碼"]) === noKey(no));
    return `
      <button class="back" data-back>${icon("chevL")}返回</button>
      <div class="detail-head">
        <div><h1 class="detail-name">${esc(p["險種"])}</h1><div class="detail-id">${esc(p["保單號碼"])}</div></div>
        ${officeButton()}
      </div>
      ${officeNote}
      ${listNote()}
      <div class="list" style="margin-bottom:16px">${policyCard(p, { holder: true })}</div>
      ${detailSection(p["保單號碼"])}
      ${c ? `<div class="ev-links" style="margin-bottom:24px"><button class="link-chip" data-go="#/clients/${encodeURIComponent(c["客戶編號"])}">${icon("users")}要保人 ${esc(c["姓名"])}（看全部保單）</button></div>` : ""}
      ${rems.length ? `<section class="section"><div class="section-head"><h2 class="section-title">相關提醒</h2></div>${rems.map(reminderBlock).join("")}</section>` : ""}`;
  }

  function viewPolicies() {
    let list = D.policies.slice();
    if (state.cat !== "全部") list = list.filter((p) => p["類別"] === state.cat);
    if (state.pay !== "全部") list = list.filter((p) => p["繳別"] === state.pay);
    if (state.status !== "全部") list = list.filter((p) => p["狀態"] === state.status);
    list.sort((a, b) => {
      const na = nextOf(a), nb = nextOf(b);
      if (!!na !== !!nb) return na ? -1 : 1;
      return na.localeCompare(nb);
    });
    const uniq = (k) => ["全部", ...new Set(D.policies.map((p) => p[k]).filter(Boolean))];
    const opt = (arr, cur, key) => arr.map((v) => `<option value="${esc(v)}" ${v === cur ? "selected" : ""}>${key}：${esc(v)}</option>`).join("");
    return `
      <div class="page-head"><h1 class="page-title">保單</h1><span class="page-count">${list.length} / ${D.policies.length} 張</span></div>
      <div class="filters">
        <div class="seg" role="group" aria-label="類別">${["全部", "壽險", "產險"].map((v) => `<button data-cat="${v}" aria-pressed="${state.cat === v}">${v}</button>`).join("")}</div>
        <div class="selects">
          <span class="sel"><select id="paySel" aria-label="繳別">${opt(uniq("繳別"), state.pay, "繳別")}</select>${icon("down")}</span>
          <span class="sel"><select id="stSel" aria-label="狀態">${opt(uniq("狀態"), state.status, "狀態")}</select>${icon("down")}</span>
        </div>
      </div>
      <div class="list-note">${isReal() ? "依最近到期日排序" : "範例資料 · 依最近到期日排序"}</div>
      <div class="list">${list.length ? list.map((p) => {
        const nd = nextOf(p), u = nd ? urgency(nd) : null;
        const ins = p["被保險人"] && p["被保險人"] !== p._holder ? " · 被保險人 " + esc(p["被保險人"]) : "";
        return `<button class="row ${lapsedCls(p)}" data-go="#/policies/${encodeURIComponent(p["保單號碼"])}">
          <span class="row-main">
            <span class="row-title">${esc(p._holder)}${catPill(p["類別"])}${statusPill(p["狀態"])}${detailSummary(p["保單號碼"])}</span>
            <span class="row-sub">${esc(p["險種"])}${p["繳別"] ? " · " + esc(p["繳別"]) : ""} · <span class="mono nowrap">${fmtMoney(p["保費"], p["幣別"])}</span></span>
            <span class="row-meta"><span class="mono">${esc(p["保單號碼"])}</span>${ins}</span>
          </span>
          <span class="row-right">${nd ? `<span class="row-meta mono">${md(nd)}</span><br><span class="countdown" style="display:inline-block;margin-top:4px">${u.text}</span>` : '<span class="row-meta">無到期日</span>'}</span>
        </button>`;
      }).join("") : '<div class="empty">沒有符合條件的保單</div>'}</div>`;
  }

  function viewReminders() {
    const list = D.reminders.slice().sort((a, b) => (b["日期"] || "").localeCompare(a["日期"] || ""));
    return `
      <div class="page-head"><h1 class="page-title">提醒</h1><span class="page-count">${list.length} 則</span></div>
      <div class="rem-actions">
        <button class="btn" id="simPush">${icon("bell")}模擬推播</button>
        <span class="hint">模擬「到期前提醒」：到期前 3 天與當天各提醒一次</span>
      </div>
      ${listNote()}
      ${reminderList(list)}`;
  }

  // ---------- 設定 ----------
  function viewSettings() {
    if (!REAL_ENABLED) return `
      <div class="page-head"><h1 class="page-title">設定</h1></div>
      <section class="card-sec">
        <h2 class="section-title">資料來源</h2>
        <p class="set-line">目前：<b>範例資料</b></p>
        <p class="hint">這是版面確認版，所有客戶、保單與提醒都是虛構的範例資料。確認版面後，才會加入讀取你私人 Google 試算表的真實資料模式（需要 Google 登入）</p>
      </section>`;
    const id = R.getSheetId();
    const sess = R.getSession();
    const msg = state.msg ? `<div class="msg ${state.msg.kind}" role="status">${esc(state.msg.text)}</div>` : "";
    return `
      <div class="page-head"><h1 class="page-title">設定</h1></div>
      <section class="card-sec">
        <h2 class="section-title">資料來源</h2>
        <p class="set-line">目前：<b>${state.loading ? "讀取中…" : isReal() ? "真實資料（" + esc(D.email) + "）" : "範例資料"}</b></p>
        ${msg}
        <label class="field-label" for="sheetId">試算表網址或 ID</label>
        <input class="field" id="sheetId" type="text" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="貼上試算表網址或 ID">
        <p class="hint">${id ? "已儲存試算表 ID（結尾 " + esc(id.slice(-4)) + "），只存在這支手機" + (R.inApp ? "的 APP 裡" : "的瀏覽器") + "，不在程式碼裡；要更換就再貼一次" : "第一次使用請貼上一次，之後不用再貼"}</p>
        <div class="btn-row">
          <button class="btn" id="btnLogin" ${state.busy ? "disabled" : ""}>${icon("users")}${sess ? "載入真實資料" : "登入 Google 並載入真實資料"}</button>
          ${isReal() ? `<button class="btn-outline" id="btnReload" ${state.busy ? "disabled" : ""}>重新載入</button>` : ""}
        </div>
        <div class="btn-row">
          <button class="btn-outline" id="btnDemo">回到範例資料</button>
          ${sess || isReal() ? '<button class="btn-outline" id="btnLogout">登出並清除</button>' : ""}
          ${id ? '<button class="btn-outline" id="btnForget">清除已存的試算表 ID</button>' : ""}
        </div>
      </section>
      ${R.inApp ? appSettings() : `<section class="card-sec">
        <h2 class="section-title">第一次登入會看到什麼</h2>
        <ol class="steps">
          <li>按「登入 Google 並載入真實資料」，選擇擁有這份試算表的 Google 帳號</li>
          <li>若出現「Google 尚未驗證這個應用程式」，點左下的「進階」，再點「前往 triphelper-27b5a.firebaseapp.com（不安全）」</li>
          <li>勾選「查看您的 Google 試算表」並按「繼續」；這只是唯讀權限，無法修改試算表</li>
        </ol>
        <p class="hint">登入約一小時後 Google 授權會過期，到時按「載入真實資料」再登入一次即可</p>
      </section>`}
      <section class="card-sec">
        <h2 class="section-title">隱私</h2>
        <p class="hint">真實資料只由這個瀏覽器分頁直接向 Google 讀取，只放在記憶體；授權碼與 email 只存在 sessionStorage，關閉分頁或登出就清除。網站程式碼、公開網址與 repo 都不含任何客戶資料</p>
      </section>`;
  }

  function appSettings() {
    const ns = R.app.notifStatus();
    return `<section class="card-sec">
        <h2 class="section-title">每日到期提醒</h2>
        <p class="set-line">通知權限：<b>${ns === "granted" ? "已允許" : "未允許"}</b></p>
        <p class="hint">每天早上約 08:30，手機會在背景讀取試算表，提醒今天、3 天後到期與逾期的項目，以及新增的提醒。要允許通知才收得到</p>
        <div class="btn-row">
          ${ns === "granted" ? "" : '<button class="btn" id="btnNotif">允許通知</button>'}
          <button class="btn-outline" id="btnCheckNow" ${state.busy ? "disabled" : ""}>立即檢查一次</button>
        </div>
      </section>
      <section class="card-sec">
        <h2 class="section-title">第一次登入會看到什麼</h2>
        <ol class="steps">
          <li>按「登入 Google 並載入真實資料」，在帳號選單選擇擁有這份試算表的 Google 帳號</li>
          <li>若出現「這個應用程式未經 Google 驗證」，點「進階」，再點「前往 旅伴熊（不安全）」</li>
          <li>允許「查看您的 Google 試算表」；這只是唯讀權限，無法修改試算表</li>
        </ol>
        <p class="hint">之後開 APP 會自動登入，不用再選帳號</p>
      </section>`;
  }

  // ---------- 推播模擬 ----------
  function evTitle(e) {
    if (e.kind === "remind") return REM(e)["標題"];
    const p = policyByNo(e.policyNo);
    return p ? p["險種"] : "";
  }
  function pushModel() {
    const fut = EVENTS.filter((e) => dayDiff(e.date, TODAY) >= 0);
    const pick = fut.find((e) => dayDiff(e.date, TODAY) === 3) || fut[0];
    const title = isReal() ? "到期前提醒" : "到期前提醒（範例資料）";
    if (!pick) return { title, body: "近期沒有到期事項" };
    const d = dayDiff(pick.date, TODAY);
    const nm = evClientName(pick);
    return { title, body: `${KIND[pick.kind].full} ${pick.date}（${d === 0 ? "今天到期" : d + " 天後到期"}）：${nm ? nm + " · " : ""}${evTitle(pick)}`, target: targetOf(pick) };
  }
  async function simulatePush() {
    const m = pushModel();
    let status = "";
    if (!("Notification" in window)) status = "這個瀏覽器不支援系統通知，改用下方 APP 內橫幅顯示";
    else {
      let perm = Notification.permission;
      if (perm === "default") { try { perm = await Notification.requestPermission(); } catch (e) { perm = "denied"; } }
      if (perm === "granted") {
        try { const n = new Notification(m.title, { body: m.body, icon: "favicon.svg", tag: "fubon-due" }); n.onclick = () => { window.focus(); if (m.target) location.hash = m.target; }; status = "已送出瀏覽器通知"; }
        catch (e) { status = "瀏覽器無法顯示系統通知（部分手機瀏覽器需安裝成 APP），改用下方橫幅"; }
      } else status = "通知權限未允許，改用下方 APP 內橫幅顯示";
    }
    const box = document.getElementById("inapp");
    box.hidden = false;
    box.innerHTML = `${icon("bell")}<div class="inapp-body"><div class="inapp-title">${esc(m.title)}</div><div class="inapp-text">${esc(m.body)}</div><div class="inapp-meta">${esc(status)}</div></div><button class="inapp-close" id="inappClose" aria-label="關閉">${icon("x")}</button>`;
    document.getElementById("inappClose").onclick = () => { box.hidden = true; };
  }

  // 真實資料載入後，若有「今天」或「3 天後」到期的事項，開啟時顯示一次到期前提醒（只在 APP 開著時）
  let announcedFor = "";
  async function announceDue() {
    if (!isReal() || announcedFor === TODAY) return;
    const hit = EVENTS.filter((e) => { const d = dayDiff(e.date, TODAY); return d === 0 || d === 3; });
    announcedFor = TODAY;
    if (!hit.length) return;
    const t0 = hit.filter((e) => e.date === TODAY).length, t3 = hit.length - t0;
    const lines = hit.slice(0, 3).map((e) => `${KIND[e.kind].label} ${evClientName(e)} ${evTitle(e)}`.trim());
    const title = "到期前提醒";
    const body = [t0 ? "今天到期 " + t0 + " 項" : "", t3 ? "3 天後到期 " + t3 + " 項" : ""].filter(Boolean).join("、") + "：" + lines.join("；") + (hit.length > 3 ? "…" : "");
    let status = "只在 APP 開著時提醒";
    if ("Notification" in window && Notification.permission === "granted") {
      try { new Notification(title, { body, icon: "favicon.svg", tag: "fubon-due" }); status = "已送出瀏覽器通知"; } catch (_) {}
    }
    const box = document.getElementById("inapp");
    box.hidden = false;
    box.innerHTML = `${icon("bell")}<div class="inapp-body"><div class="inapp-title">${esc(title)}</div><div class="inapp-text">${esc(body)}</div><div class="inapp-meta">${esc(status)}</div></div><button class="inapp-close" id="inappClose" aria-label="關閉">${icon("x")}</button>`;
    document.getElementById("inappClose").onclick = () => { box.hidden = true; };
  }

  // ---------- 真實資料流程 ----------
  function note(kind, text) { state.msg = { kind, text }; }
  async function loadReal(session) {
    const id = R.getSheetId();
    if (!id) { note("err", "請先貼上試算表網址或 ID"); return false; }
    state.busy = true; note("info", "讀取中…"); render();
    try {
      const parsed = await R.fetchSheet(session.token, id);
      setData(buildReal(parsed, session.email));
      note("ok", "已載入真實資料" + (parsed.warnings.length ? "（提醒：" + parsed.warnings.join("；") + "）" : ""));
      state.busy = false;
      setTimeout(announceDue, 300);
      return true;
    } catch (e) {
      if (e.code === "expired") R.clearSession();
      note("err", e.message || "讀取失敗");
      state.busy = false;
      return false;
    }
  }
  function saveIdFromInput() {
    const el = document.getElementById("sheetId");
    const v = el ? el.value.trim() : "";
    if (!v) return R.getSheetId() ? true : (note("err", "請先貼上試算表網址或 ID"), false);
    const id = R.extractSheetId(v);
    if (!id) { note("err", "這看起來不是有效的試算表網址或 ID"); return false; }
    R.setSheetId(id);
    return true;
  }
  async function onLogin() {
    if (!saveIdFromInput()) { render(); return; }
    let session = R.getSession();
    if (!session) {
      state.busy = true; note("info", "正在開啟 Google 登入…"); render();
      try { session = await R.signIn(); }
      catch (e) { note("err", R.authMessage(e)); state.busy = false; render(); return; }
      if (!session) return; // redirect
    }
    const ok = await loadReal(session);
    if (ok) location.hash = "#/calendar"; else render();
  }
  async function onReload() {
    const session = R.getSession();
    if (!session) { await onLogin(); return; }
    const ok = await loadReal(session);
    if (ok) location.hash = "#/calendar"; else render();
  }
  async function onLogout() {
    await R.signOutAll();
    setData(buildDemo());
    note("ok", "已登出，記憶體與 session 資料已清除，回到範例資料");
    location.hash = "#/settings"; render();
  }
  function onDemo() {
    setData(buildDemo());
    note("ok", "已切換回範例資料，真實資料已從記憶體清除");
    render();
  }

  // ---------- 外框 ----------
  function renderChrome() {
    document.body.classList.toggle("in-app", !!R.inApp);
    const dl = document.getElementById("demoLink"); if (dl) dl.hidden = !REAL_ENABLED;
    const real = D && isReal();
    document.getElementById("demoBanner").hidden = !!real || state.loading;
    const fn = document.getElementById("footNote");
    if (fn) fn.textContent = real ? "資料由你的瀏覽器直接向 Google 讀取你私人的試算表，只放在這個分頁的記憶體，不會上傳、不會公開，登出就清除" : "正式版會在 Google 登入後讀取你私人的 Google 試算表，資料不會公開";
    document.getElementById("todayLabel").textContent = D ? "今天 " + TODAY + (real ? "" : "（範例）") : "";
    const ub = document.getElementById("userbar");
    ub.hidden = !real;
    ub.innerHTML = real ? `<span class="chip"><i class="live-dot"></i>已登入：${esc(D.email)} · 真實資料</span><button class="btn-sm" id="btnLogout2">登出</button>` : "";
    const lo = document.getElementById("btnLogout2");
    if (lo) lo.onclick = onLogout;
  }

  // ---------- 路由 ----------
  const main = document.getElementById("main");
  function parseHash() {
    const h = location.hash.replace(/^#\/?/, "");
    const [path, qs] = h.split("?");
    return { parts: path.split("/").filter(Boolean).map(decodeURIComponent), params: new URLSearchParams(qs || "") };
  }
  let lastHash = null;
  function render() {
    const { parts } = parseHash();
    const tab = parts[0] || "calendar";
    let html = "";
    if (state.loading) html = '<div class="empty">正在讀取真實資料…</div>';
    else if (tab === "clients" && parts[1]) html = viewClient(parts[1]);
    else if (tab === "clients") html = viewClients();
    else if (tab === "policies" && parts[1]) html = viewPolicy(parts[1]);
    else if (tab === "policies") html = viewPolicies();
    else if (tab === "day") html = viewDay(parts[1]);
    else if (tab === "reminders") html = viewReminders();
    else if (tab === "settings") html = viewSettings();
    else html = viewCalendar();
    main.innerHTML = html;
    renderNav(tab === "day" ? "calendar" : tab);
    if (lastHash !== location.hash) { window.scrollTo(0, 0); lastHash = location.hash; }
    if (tab === "settings") R.preload();
    bindInputs();
  }
  const navHtml = () => TABS.map((t) => `<button class="tab" data-go="#/${t.id}" data-tab="${t.id}">${icon(t.icon)}<span>${t.label}</span></button>`).join("");
  function renderNav(tab) {
    ["tabbar", "sidenav"].forEach((id) => {
      const el = document.getElementById(id);
      if (!el.innerHTML) el.innerHTML = navHtml();
      el.querySelectorAll(".tab").forEach((b) => { if (b.dataset.tab === tab) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); });
    });
  }
  function bindInputs() {
    const cs = document.getElementById("clientSearch");
    if (cs) cs.addEventListener("input", (e) => { state.sq = e.target.value; const pos = e.target.selectionStart; render(); const n = document.getElementById("clientSearch"); n.focus(); try { n.setSelectionRange(pos, pos); } catch (_) {} });
    const pay = document.getElementById("paySel"); if (pay) pay.onchange = () => { state.pay = pay.value; render(); };
    const st = document.getElementById("stSel"); if (st) st.onchange = () => { state.status = st.value; render(); };
    const sp = document.getElementById("simPush"); if (sp) sp.onclick = simulatePush;
    const on = (id, fn) => { const b = document.getElementById(id); if (b) b.onclick = fn; };
    on("btnLogin", onLogin); on("btnReload", onReload); on("btnLogout", onLogout); on("btnDemo", onDemo);
    on("btnNotif", async () => { await R.app.requestNotif(); render(); });
    on("btnCheckNow", async () => {
      state.busy = true; note("info", "檢查中…"); render();
      const r = await R.app.checkNow();
      state.busy = false; note(r.ok ? "ok" : "err", r.message || (r.ok ? "檢查完成" : "檢查失敗")); render();
    });
    on("btnForget", () => { R.setSheetId(""); note("ok", "已清除這支手機上儲存的試算表 ID"); render(); });
  }

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    const go = e.target.closest && e.target.closest('.policy-link[data-go]');
    if (go) { e.preventDefault(); go.click(); }
  });
  document.addEventListener("click", (e) => {
    const go = e.target.closest("[data-go]");
    if (go) { const t = go.getAttribute("data-go"); if (location.hash === t) render(); else location.hash = t; return; }
    const back = e.target.closest("[data-back]");
    if (back) { if (history.length > 1) history.back(); else location.hash = "#/clients"; return; }
    const cat = e.target.closest("[data-cat]"); if (cat) { state.cat = cat.dataset.cat; render(); return; }
    const day = e.target.closest("[data-day]");
    if (day) { location.hash = "#/day/" + day.dataset.day; return; }
    if (e.target.closest("[data-month-today]")) { const [y, m] = TODAY.split("-").map(Number); state.calY = y; state.calM = m - 1; render(); return; }
    const mo = e.target.closest("[data-month]");
    if (mo) { let m = state.calM + Number(mo.dataset.month), y = state.calY; if (m < 0) { m = 11; y--; } if (m > 11) { m = 0; y++; } state.calM = m; state.calY = y; render(); }
  });
  // 從單日詳情返回行事曆時，回到該日所在月份
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-cal-of]");
    if (b) { const [y, m] = b.dataset.calOf.split("-").map(Number); state.calY = y; state.calM = m - 1; }
  }, true);
  window.addEventListener("hashchange", render);
  (mqDesktop.addEventListener ? mqDesktop.addEventListener("change", render) : mqDesktop.addListener(render));

  // ---------- 啟動：預設範例資料；有尚未過期的登入就自動載入真實資料 ----------
  async function boot() {
    setData(buildDemo());
    const id = R.getSheetId();
    let session = R.getSession();
    if (!session && id && R.inApp) { try { session = await R.silent(); } catch (_) {} }
    let pendingRedirect = false;
    try { pendingRedirect = sessionStorage.getItem("fubon.pendingRedirect") === "1"; } catch (_) {}
    if (pendingRedirect) {
      state.loading = true; renderChrome(); render();
      try { session = (await R.resumeRedirect()) || session; } catch (e) { note("err", R.authMessage(e)); }
    }
    if (session && id) {
      state.loading = true; renderChrome(); render();
      await loadReal(session);
      state.loading = false; renderChrome();
      if (!isReal() && !location.hash.startsWith("#/settings")) location.hash = "#/settings";
    } else { state.loading = false; renderChrome(); }
    render();
  }
  boot();
})();
