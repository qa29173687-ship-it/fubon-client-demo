(function () {
  "use strict";
  const S = window.FUBON_SHEETS;
  const CLIENTS = S["客戶"], POLICIES = S["保單"], REMINDERS = S["提醒"];
  const TODAY = "2026-12-09"; // DEMO 固定今天
  const OFFICE_URL = "https://magent.fubonlife.com.tw/SAVLife/";

  // ---------- helpers ----------
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const toDate = (s) => { const [y, m, d] = s.split("-").map(Number); return Date.UTC(y, m - 1, d); };
  const dayDiff = (a, b) => Math.round((toDate(a) - toDate(b)) / 86400000);
  const WD = ["日", "一", "二", "三", "四", "五", "六"];
  const wd = (s) => WD[new Date(toDate(s)).getUTCDay()];
  const md = (s) => s.slice(5).replace("-", "/");
  const fmtMoney = (n) => "NT$" + Number(n).toLocaleString("en-US");
  const clientById = (id) => CLIENTS.find((c) => c["客戶編號"] === id);
  const policyByNo = (no) => POLICIES.find((p) => p["保單號碼"] === no);

  const ICONS = {
    home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M10 21v-6h4v6"/>',
    users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
    file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M8 13h8"/><path d="M8 17h6"/>',
    calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4"/><path d="M8 2v4"/><path d="M3 10h18"/>',
    bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
    search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
    chevR: '<path d="m9 18 6-6-6-6"/>',
    chevL: '<path d="m15 18-6-6 6-6"/>',
    down: '<path d="m6 9 6 6 6-6"/>',
    ext: '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
    clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
    x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>'
  };
  const icon = (n, cls) => `<svg class="ic ${cls || ""}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n]}</svg>`;

  const TABS = [
    { id: "home", label: "首頁", icon: "home" },
    { id: "clients", label: "客戶", icon: "users" },
    { id: "policies", label: "保單", icon: "file" },
    { id: "calendar", label: "行事曆", icon: "calendar" },
    { id: "reminders", label: "提醒", icon: "bell" }
  ];

  // ---------- due events ----------
  const KIND = {
    due: { label: "應繳", full: "應繳日（扣款）", cls: "due" },
    renew: { label: "續保", full: "續保日", cls: "renew" },
    end: { label: "終期", full: "保單到期（契約終期）", cls: "end" },
    remind: { label: "提醒", full: "提醒到期日", cls: "remind" }
  };
  const EVENTS = [];
  POLICIES.forEach((p) => {
    if (p["應繳日"]) EVENTS.push({ date: p["應繳日"], kind: "due", policyNo: p["保單號碼"], clientId: p["客戶編號"] });
    if (p["續保日"]) EVENTS.push({ date: p["續保日"], kind: "renew", policyNo: p["保單號碼"], clientId: p["客戶編號"] });
    if (p["契約終期"] && p["契約終期"] !== p["續保日"]) EVENTS.push({ date: p["契約終期"], kind: "end", policyNo: p["保單號碼"], clientId: p["客戶編號"] });
  });
  REMINDERS.forEach((r, i) => {
    if (r["到期日"]) EVENTS.push({ date: r["到期日"], kind: "remind", reminderIdx: i, policyNo: r["相關保單號碼"], clientId: r["相關客戶編號"] });
  });
  EVENTS.sort((a, b) => a.date.localeCompare(b.date));

  function urgency(date) {
    const d = dayDiff(date, TODAY);
    if (d < 0) return { tier: "over", days: d, text: "逾期 " + (-d) + " 天" };
    if (d === 0) return { tier: "today", days: 0, text: "今天" };
    if (d <= 7) return { tier: "week", days: d, text: "還有 " + d + " 天" };
    if (d <= 30) return { tier: "month", days: d, text: "還有 " + d + " 天" };
    return { tier: "later", days: d, text: "還有 " + d + " 天" };
  }

  function upcoming(includePastDays) {
    const from = includePastDays ? -includePastDays : 0;
    return EVENTS.filter((e) => dayDiff(e.date, TODAY) >= from);
  }

  function evTitle(e) {
    if (e.kind === "remind") return REMINDERS[e.reminderIdx]["標題"];
    const p = policyByNo(e.policyNo);
    return p ? p["險種"] : "";
  }

  function dueRow(e) {
    const u = urgency(e.date);
    const c = clientById(e.clientId);
    const p = policyByNo(e.policyNo);
    const k = KIND[e.kind];
    const target = c ? "#/clients/" + c["客戶編號"] + (p ? "?p=" + encodeURIComponent(p["保單號碼"]) : "") : "#/reminders";
    const sub = e.kind === "remind"
      ? (c ? esc(c["姓名"]) + " · " : "") + esc(REMINDERS[e.reminderIdx]["標題"])
      : esc(p ? p["險種"] : "") + (p ? ' <span class="mono">' + esc(p["保單號碼"]) + "</span>" : "");
    return `<button class="due u-${u.tier}" data-go="${esc(target)}">
      <span class="due-bar"></span>
      <span class="due-date"><span class="due-md">${md(e.date)}</span><span class="due-wd">週${wd(e.date)}</span></span>
      <span class="due-body">
        <span class="due-top"><span class="tag tag-${k.cls}">${k.label}</span><span class="due-name">${c && e.kind !== "remind" ? esc(c["姓名"]) : (e.kind === "remind" ? k.full : "未指定客戶")}</span>${p ? '<span class="pill ' + (p["類別"] === "壽險" ? "life" : "prop") + '">' + p["類別"] + "</span>" : ""}</span>
        <span class="due-sub">${sub}</span>
      </span>
      <span class="countdown">${u.text}</span>
    </button>`;
  }

  const listNote = '<div class="list-note">範例資料</div>';

  function dueList(limit) {
    const list = upcoming(14);
    const shown = limit ? list.slice(0, limit) : list;
    return `<div class="list">${shown.length ? shown.map(dueRow).join("") : '<div class="empty">目前沒有即將到期的事項</div>'}</div>`;
  }

  // ---------- search ----------
  function searchClients(q) {
    q = q.trim().toLowerCase().replace(/\s/g, "");
    if (!q) return [];
    const hits = new Map();
    CLIENTS.forEach((c) => {
      const hay = (c["姓名"] + c["電話"] + c["客戶編號"]).toLowerCase().replace(/\s/g, "");
      if (hay.includes(q)) hits.set(c["客戶編號"], { client: c, via: "" });
    });
    POLICIES.forEach((p) => {
      if (p["保單號碼"].toLowerCase().includes(q) && !hits.has(p["客戶編號"])) {
        const c = clientById(p["客戶編號"]);
        if (c) hits.set(c["客戶編號"], { client: c, via: p["保單號碼"] });
      }
    });
    return [...hits.values()];
  }

  function searchBox(id, big, value) {
    return `<label class="search ${big ? "big" : ""}">${icon("search")}<input id="${id}" type="search" autocomplete="off" placeholder="${big ? "搜尋姓名、電話或保單號碼" : "搜尋姓名、電話或客戶編號"}" value="${esc(value || "")}" aria-label="搜尋客戶"></label>`;
  }
  function updatedLine() {
    return `<div class="updated">${icon("clock")}<span>資料更新：${esc(S.lastUpdated)}（範例）</span></div>`;
  }

  function clientRow(c, via) {
    const ps = POLICIES.filter((p) => p["客戶編號"] === c["客戶編號"]);
    const life = ps.filter((p) => p["類別"] === "壽險").length;
    const prop = ps.length - life;
    const next = EVENTS.filter((e) => e.clientId === c["客戶編號"] && dayDiff(e.date, TODAY) >= 0)[0];
    return `<button class="row" data-go="#/clients/${c["客戶編號"]}">
      <span class="avatar">${esc(c["客戶編號"])}</span>
      <span class="row-main">
        <span class="row-title">${esc(c["姓名"])}</span>
        <span class="row-sub mono">${esc(c["電話"])}</span>
        <span class="row-meta">壽險 ${life} · 產險 ${prop}${via ? " · 保單 " + esc(via) : ""}</span>
      </span>
      ${next ? '<span class="row-right"><span class="row-meta">' + KIND[next.kind].label + " " + md(next.date) + '</span><br><span class="row-meta">' + urgency(next.date).text + "</span></span>" : ""}
      ${icon("chevR", "row-chev")}
    </button>`;
  }

  // ---------- views ----------
  const state = { q: "", cq: "", cat: "全部", pay: "全部", status: "全部", calY: 2026, calM: 11, calSel: TODAY };

  function viewHome() {
    const res = searchClients(state.q);
    return `
      ${searchBox("homeSearch", true, state.q)}
      ${updatedLine()}
      ${state.q.trim() ? `<div class="search-results"><div class="section-head"><h2 class="section-title">搜尋結果</h2><span class="page-count">${res.length} 位</span></div>${listNote}<div class="list">${res.length ? res.map((r) => clientRow(r.client, r.via)).join("") : '<div class="empty">找不到符合的客戶或保單</div>'}</div></div>` : ""}
      <div class="home-grid">
        <section class="section">
          <div class="section-head"><h2 class="section-title">即將到期</h2><button class="link-more" data-go="#/calendar">看行事曆${icon("chevR")}</button></div>
          ${listNote}
          ${dueList(12)}
        </section>
        <section class="section">
          <div class="section-head"><h2 class="section-title">今日提醒</h2><button class="link-more" data-go="#/reminders">全部提醒${icon("chevR")}</button></div>
          ${listNote}
          ${reminderList(REMINDERS.filter((r) => r["日期"] === REMINDERS.map((x) => x["日期"]).sort().pop()))}
        </section>
      </div>`;
  }

  function viewClients() {
    const q = state.cq.trim().toLowerCase();
    const list = CLIENTS.filter((c) => !q || (c["姓名"] + c["電話"] + c["客戶編號"]).toLowerCase().includes(q));
    return `
      <div class="page-head"><h1 class="page-title">客戶</h1><span class="page-count">${list.length} / ${CLIENTS.length} 位</span></div>
      ${searchBox("clientSearch", false, state.cq)}
      ${updatedLine()}
      ${listNote}
      <div class="list">${list.length ? list.map((c) => clientRow(c)).join("") : '<div class="empty">找不到符合的客戶</div>'}</div>`;
  }

  function dateItem(label, date, cls, nextDate) {
    if (!date) return `<div class="date-item"><span class="k"><i class="mk mk-${cls}"></i>${label}</span><span class="v">—</span></div>`;
    const u = urgency(date);
    return `<div class="date-item ${date === nextDate ? "next" : ""}"><span class="k"><i class="mk mk-${cls}"></i>${label}</span><span class="v">${esc(date)}${u.days >= 0 ? '<span class="cd-inline">' + u.text + "</span>" : ""}</span></div>`;
  }

  function policyCard(p, hl) {
    const nexts = [p["應繳日"], p["續保日"], p["契約終期"]].filter((d) => d && dayDiff(d, TODAY) >= 0).sort();
    const next = nexts[0] || "";
    const st = p["狀態"];
    const bad = st !== "有效";
    return `<div class="policy ${hl ? "hl" : ""}" id="pol-${esc(p["保單號碼"])}">
      <div class="policy-top">
        <div><div class="policy-name">${esc(p["險種"])}<span class="pill ${p["類別"] === "壽險" ? "life" : "prop"}">${p["類別"]}</span>${bad ? '<span class="pill status-bad">' + esc(st) + "</span>" : ""}</div><div class="policy-no">${esc(p["保單號碼"])} · ${esc(p["繳別"])}</div></div>
        <div class="policy-prem">${fmtMoney(p["保費"])}</div>
      </div>
      <div class="dates">
        ${dateItem("應繳日", p["應繳日"], "due", next)}
        ${dateItem("續保日", p["續保日"], "renew", next)}
        ${dateItem("契約終期", p["契約終期"], "end", next)}
        <div class="date-item"><span class="k">生效日</span><span class="v">${esc(p["生效日"]) || "—"}</span></div>
      </div>
    </div>`;
  }

  function viewClient(id, hlPolicy) {
    const c = clientById(id);
    if (!c) return '<div class="empty">找不到這位客戶</div>';
    const ps = POLICIES.filter((p) => p["客戶編號"] === id);
    const life = ps.filter((p) => p["類別"] === "壽險");
    const prop = ps.filter((p) => p["類別"] === "產險");
    const rems = REMINDERS.filter((r) => r["相關客戶編號"] === id).sort((a, b) => b["日期"].localeCompare(a["日期"]));
    const group = (title, arr, dot) => `<section class="section"><div class="section-head"><h2 class="section-title"><i class="dot ${dot}"></i>${title}</h2><span class="page-count">${arr.length} 張</span></div><div class="list">${arr.length ? arr.map((p) => policyCard(p, p["保單號碼"] === hlPolicy)).join("") : '<div class="empty">沒有' + title + "保單</div>"}</div></section>`;
    return `
      <button class="back" data-back>${icon("chevL")}返回</button>
      <div class="detail-head">
        <div><h1 class="detail-name">${esc(c["姓名"])}</h1><div class="detail-id">${esc(c["客戶編號"])}</div></div>
        <a class="btn-outline" href="${OFFICE_URL}" target="_blank" rel="noopener noreferrer">${icon("ext")}開啟行動辦公室</a>
      </div>
      <p class="note">行動辦公室需要驗證碼才能登入，所以本 APP 改用每月更新一次的試算表副本</p>
      ${listNote}
      <div class="kv">
        <div class="kv-row"><div class="kv-k">電話</div><div class="kv-v mono">${esc(c["電話"])}</div></div>
        <div class="kv-row"><div class="kv-k">生日</div><div class="kv-v">${esc(c["生日"])}</div></div>
        <div class="kv-row"><div class="kv-k">備註</div><div class="kv-v">${esc(c["備註"]) || "—"}</div></div>
      </div>
      ${group("壽險", life, "dot-life")}
      ${group("產險", prop, "dot-prop")}
      ${rems.length ? `<section class="section"><div class="section-head"><h2 class="section-title">相關提醒</h2></div>${reminderList(rems)}</section>` : ""}`;
  }

  function nextUpcomingOfPolicy(p) {
    const ds = [p["應繳日"], p["續保日"], p["契約終期"]].filter(Boolean);
    const fut = ds.filter((d) => dayDiff(d, TODAY) >= 0).sort();
    if (fut.length) return fut[0];
    return ds.sort().pop() || "9999-12-31";
  }

  function viewPolicies() {
    let list = POLICIES.slice();
    if (state.cat !== "全部") list = list.filter((p) => p["類別"] === state.cat);
    if (state.pay !== "全部") list = list.filter((p) => p["繳別"] === state.pay);
    if (state.status !== "全部") list = list.filter((p) => p["狀態"] === state.status);
    list.sort((a, b) => {
      const na = nextUpcomingOfPolicy(a), nb = nextUpcomingOfPolicy(b);
      const fa = dayDiff(na, TODAY) >= 0, fb = dayDiff(nb, TODAY) >= 0;
      if (fa !== fb) return fa ? -1 : 1;
      return na.localeCompare(nb);
    });
    const pays = ["全部", ...new Set(POLICIES.map((p) => p["繳別"]))];
    const sts = ["全部", ...new Set(POLICIES.map((p) => p["狀態"]))];
    const opt = (arr, cur, key) => arr.map((v) => `<option value="${esc(v)}" ${v === cur ? "selected" : ""}>${key}：${esc(v)}</option>`).join("");
    return `
      <div class="page-head"><h1 class="page-title">保單</h1><span class="page-count">${list.length} / ${POLICIES.length} 張</span></div>
      <div class="filters">
        <div class="seg" role="group" aria-label="類別">${["全部", "壽險", "產險"].map((v) => `<button data-cat="${v}" aria-pressed="${state.cat === v}">${v}</button>`).join("")}</div>
        <div class="selects">
          <span class="sel"><select id="paySel" aria-label="繳別">${opt(pays, state.pay, "繳別")}</select>${icon("down")}</span>
          <span class="sel"><select id="stSel" aria-label="狀態">${opt(sts, state.status, "狀態")}</select>${icon("down")}</span>
        </div>
      </div>
      <div class="list-note">範例資料 · 依最近到期日排序</div>
      <div class="list">${list.length ? list.map((p) => {
        const c = clientById(p["客戶編號"]);
        const nd = nextUpcomingOfPolicy(p);
        const u = urgency(nd);
        return `<button class="row" data-go="#/clients/${p["客戶編號"]}?p=${encodeURIComponent(p["保單號碼"])}">
          <span class="row-main">
            <span class="row-title">${c ? esc(c["姓名"]) : ""}<span class="pill ${p["類別"] === "壽險" ? "life" : "prop"}">${p["類別"]}</span>${p["狀態"] !== "有效" ? '<span class="pill status-bad">' + esc(p["狀態"]) + "</span>" : ""}</span>
            <span class="row-sub">${esc(p["險種"])} · ${esc(p["繳別"])} · <span class="mono">${fmtMoney(p["保費"])}</span></span>
            <span class="row-meta"><span class="mono">${esc(p["保單號碼"])}</span></span>
          </span>
          <span class="row-right"><span class="row-meta mono">${md(nd)}</span><br><span class="countdown" style="display:inline-block;margin-top:4px">${u.text}</span></span>
        </button>`;
      }).join("") : '<div class="empty">沒有符合條件的保單</div>'}</div>`;
  }

  function viewCalendar() {
    const y = state.calY, m = state.calM;
    const first = new Date(Date.UTC(y, m, 1));
    const startDow = first.getUTCDay();
    const daysIn = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    const prevDays = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const cells = [];
    const iso = (yy, mm, dd) => { const d = new Date(Date.UTC(yy, mm, dd)); return d.toISOString().slice(0, 10); };
    for (let i = startDow - 1; i >= 0; i--) cells.push({ iso: iso(y, m - 1, prevDays - i), other: true });
    for (let d = 1; d <= daysIn; d++) cells.push({ iso: iso(y, m, d), other: false });
    while (cells.length % 7) { const last = cells[cells.length - 1]; const [yy, mm, dd] = last.iso.split("-").map(Number); cells.push({ iso: iso(yy, mm - 1, dd + 1), other: true }); }
    const maxTags = window.innerWidth >= 900 ? 3 : 2;
    const grid = cells.map((c) => {
      const evs = EVENTS.filter((e) => e.date === c.iso);
      const tags = evs.slice(0, maxTags).map((e) => `<span class="tag tag-${KIND[e.kind].cls}">${KIND[e.kind].label}</span>`).join("");
      const more = evs.length > maxTags ? `<span class="tag-more">+${evs.length - maxTags}</span>` : "";
      const cls = ["day", c.other ? "other" : "", c.iso === TODAY ? "today" : "", c.iso === state.calSel ? "sel" : ""].join(" ");
      return `<button class="${cls}" data-day="${c.iso}" aria-label="${c.iso}，${evs.length} 項"><span class="day-num">${Number(c.iso.slice(8))}</span><span class="day-tags">${tags}${more}</span></button>`;
    }).join("");
    const selEvs = EVENTS.filter((e) => e.date === state.calSel);
    const su = urgency(state.calSel);
    return `
      <div class="page-head"><h1 class="page-title">富邦行事曆</h1><span class="page-count">範例資料</span></div>
      <section class="section">
        <div class="section-head"><h2 class="section-title">即將到期</h2></div>
        ${listNote}
        ${dueList(5)}
      </section>
      <div class="cal-wrap">
        <div class="cal">
          <div class="cal-nav">
            <div class="cal-month">${y} 年 ${m + 1} 月</div>
            <div class="cal-btns"><button class="icon-btn" data-month="-1" aria-label="上個月">${icon("chevL")}</button><button class="icon-btn" data-month="1" aria-label="下個月">${icon("chevR")}</button></div>
          </div>
          <div class="cal-grid">${WD.map((w) => `<div class="cal-wd">${w}</div>`).join("")}${grid}</div>
          <div class="legend">${Object.values(KIND).map((k) => `<span><i class="mk mk-${k.cls}"></i>${k.full}</span>`).join("")}</div>
        </div>
        <div class="day-panel">
          <div class="day-panel-head"><div class="day-panel-title">${state.calSel} 週${wd(state.calSel)}</div><span class="page-count">${selEvs.length} 項 · ${su.days >= -9999 ? su.text : ""}</span></div>
          ${selEvs.length ? selEvs.map(eventItem).join("") : '<div class="empty">這天沒有到期事項</div>'}
        </div>
      </div>`;
  }

  function eventItem(e) {
    const c = clientById(e.clientId);
    const p = policyByNo(e.policyNo);
    const k = KIND[e.kind];
    const r = e.kind === "remind" ? REMINDERS[e.reminderIdx] : null;
    return `<div class="ev">
      <span class="ev-bar mk-${k.cls}" style="background:var(--t-${k.cls})"></span>
      <div class="ev-body">
        <div class="ev-type">${k.full}${r ? " · " + esc(r["類型"]) : ""}</div>
        <div class="ev-title">${esc(r ? r["標題"] : (p ? p["險種"] : ""))}</div>
        ${r ? '<div class="rem-text">' + esc(r["內容"]) + "</div>" : ""}
        <div class="ev-links">
          ${c ? `<button class="link-chip" data-go="#/clients/${c["客戶編號"]}${p ? "?p=" + encodeURIComponent(p["保單號碼"]) : ""}">${icon("users")}${esc(c["姓名"])}</button>` : ""}
          ${p ? `<button class="link-chip" data-go="#/clients/${p["客戶編號"]}?p=${encodeURIComponent(p["保單號碼"])}">${icon("file")}<span class="mono">${esc(p["保單號碼"])}</span></button>` : ""}
          ${!c && !p ? '<span class="ev-type">無相關客戶或保單</span>' : ""}
        </div>
      </div>
    </div>`;
  }

  function reminderList(list) {
    if (!list.length) return '<div class="list"><div class="empty">沒有提醒</div></div>';
    let html = "", lastDay = "";
    list.forEach((r) => {
      if (r["日期"] !== lastDay) { html += `<div class="rem-day">${esc(r["日期"])} 週${wd(r["日期"])}</div>`; lastDay = r["日期"]; }
      const c = clientById(r["相關客戶編號"]);
      const p = policyByNo(r["相關保單號碼"]);
      html += `<div class="list" style="margin-bottom:8px"><div class="rem ${r["是否重要"] ? "important" : ""}">
        <div class="rem-body">
          <div class="rem-top"><span class="rem-type">${esc(r["類型"])}</span>${r["是否重要"] ? '<span class="imp-label">重要</span>' : ""}</div>
          <div class="rem-title">${esc(r["標題"])}</div>
          <div class="rem-text">${esc(r["內容"])}</div>
          ${r["到期日"] ? '<div class="rem-due">到期日 ' + esc(r["到期日"]) + " · " + urgency(r["到期日"]).text + "</div>" : ""}
          ${c || p ? `<div class="ev-links">${c ? `<button class="link-chip" data-go="#/clients/${c["客戶編號"]}${p ? "?p=" + encodeURIComponent(p["保單號碼"]) : ""}">${icon("users")}${esc(c["姓名"])}</button>` : ""}${p ? `<button class="link-chip" data-go="#/clients/${p["客戶編號"]}?p=${encodeURIComponent(p["保單號碼"])}">${icon("file")}<span class="mono">${esc(p["保單號碼"])}</span></button>` : ""}</div>` : ""}
        </div>
      </div></div>`;
    });
    return html;
  }

  function viewReminders() {
    const list = REMINDERS.slice().sort((a, b) => b["日期"].localeCompare(a["日期"]));
    return `
      <div class="page-head"><h1 class="page-title">提醒</h1><span class="page-count">${list.length} 則</span></div>
      <div class="rem-actions">
        <button class="btn" id="simPush">${icon("bell")}模擬推播</button>
        <span class="hint">模擬「到期前提醒」：到期前 3 天與當天各提醒一次</span>
      </div>
      ${listNote}
      ${reminderList(list)}`;
  }

  // ---------- push simulation ----------
  function pushModel() {
    const fut = EVENTS.filter((e) => dayDiff(e.date, TODAY) >= 0);
    const three = fut.find((e) => dayDiff(e.date, TODAY) === 3);
    const pick = three || fut[0];
    if (!pick) return { title: "到期前提醒（範例資料）", body: "近期沒有到期事項" };
    const d = dayDiff(pick.date, TODAY);
    const c = clientById(pick.clientId);
    const when = d === 0 ? "今天到期" : d + " 天後到期";
    return {
      title: "到期前提醒（範例資料）",
      body: `${KIND[pick.kind].full} ${pick.date}（${when}）：${c ? c["姓名"] + " · " : ""}${evTitle(pick)}`,
      target: c ? "#/clients/" + c["客戶編號"] + (pick.policyNo ? "?p=" + encodeURIComponent(pick.policyNo) : "") : "#/calendar"
    };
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

  // ---------- router ----------
  const main = document.getElementById("main");
  function parseHash() {
    const h = location.hash.replace(/^#\/?/, "");
    const [path, qs] = h.split("?");
    const parts = path.split("/").filter(Boolean);
    return { parts, params: new URLSearchParams(qs || "") };
  }
  let lastTab = null;
  function render() {
    const { parts, params } = parseHash();
    const tab = parts[0] || "home";
    let html = "";
    if (tab === "clients" && parts[1]) html = viewClient(parts[1], params.get("p"));
    else if (tab === "clients") html = viewClients();
    else if (tab === "policies") html = viewPolicies();
    else if (tab === "calendar") html = viewCalendar();
    else if (tab === "reminders") html = viewReminders();
    else html = viewHome();
    main.innerHTML = html;
    renderNav(tab);
    if (lastTab !== location.hash) { window.scrollTo(0, 0); lastTab = location.hash; }
    if (tab === "clients" && parts[1] && params.get("p")) {
      const el = document.getElementById("pol-" + params.get("p"));
      if (el) el.scrollIntoView({ block: "center" });
    }
    bindInputs();
  }

  function navHtml() {
    return TABS.map((t) => `<button class="tab" data-go="#/${t.id}" data-tab="${t.id}">${icon(t.icon)}<span>${t.label}</span></button>`).join("");
  }
  function renderNav(tab) {
    ["tabbar", "sidenav"].forEach((id) => {
      const el = document.getElementById(id);
      if (!el.innerHTML) el.innerHTML = navHtml();
      el.querySelectorAll(".tab").forEach((b) => { if (b.dataset.tab === tab) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); });
    });
  }

  function bindInputs() {
    const hs = document.getElementById("homeSearch");
    if (hs) hs.addEventListener("input", (e) => { state.q = e.target.value; const pos = e.target.selectionStart; render(); const n = document.getElementById("homeSearch"); n.focus(); try { n.setSelectionRange(pos, pos); } catch (_) {} });
    const cs = document.getElementById("clientSearch");
    if (cs) cs.addEventListener("input", (e) => { state.cq = e.target.value; const pos = e.target.selectionStart; render(); const n = document.getElementById("clientSearch"); n.focus(); try { n.setSelectionRange(pos, pos); } catch (_) {} });
    const pay = document.getElementById("paySel");
    if (pay) pay.onchange = () => { state.pay = pay.value; render(); };
    const st = document.getElementById("stSel");
    if (st) st.onchange = () => { state.status = st.value; render(); };
    const sp = document.getElementById("simPush");
    if (sp) sp.onclick = simulatePush;
  }

  document.addEventListener("click", (e) => {
    const go = e.target.closest("[data-go]");
    if (go) { const t = go.getAttribute("data-go"); if (location.hash === t) render(); else location.hash = t; return; }
    const back = e.target.closest("[data-back]");
    if (back) { if (history.length > 1) history.back(); else location.hash = "#/clients"; return; }
    const cat = e.target.closest("[data-cat]");
    if (cat) { state.cat = cat.dataset.cat; render(); return; }
    const day = e.target.closest("[data-day]");
    if (day) { state.calSel = day.dataset.day; const [yy, mm] = state.calSel.split("-").map(Number); state.calY = yy; state.calM = mm - 1; render(); return; }
    const mo = e.target.closest("[data-month]");
    if (mo) { let m = state.calM + Number(mo.dataset.month), y = state.calY; if (m < 0) { m = 11; y--; } if (m > 11) { m = 0; y++; } state.calM = m; state.calY = y; render(); }
  });

  document.getElementById("todayLabel").textContent = "今天 " + TODAY + "（範例）";
  window.addEventListener("hashchange", render);
  render();
})();
