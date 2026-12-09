/* 桌面小工具 DEMO（範例資料）：用 split-demo 的資料與行事曆畫面，只是在前面多一個手機桌面 */
(function () {
  "use strict";
  const F = window.FubonDemo;
  const launcher = document.getElementById("launcher");

  const icon = (p) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${p}</svg>`;
  const I = {
    mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
    refresh: '<path d="M3 12a9 9 0 0 1 15.5-6.2L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-15.5 6.2L3 16"/><path d="M3 21v-5h5"/>',
    camera: '<path d="M4 7h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1 -1 1H4a1 1 0 0 1 -1-1V8a1 1 0 0 1 1-1z"/><circle cx="12" cy="13" r="3.5"/>',
    msg: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/>',
    phone: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/>',
    browser: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a14 14 0 0 1 0 18"/><path d="M12 3a14 14 0 0 0 0 18"/>',
    wallet: '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18"/><circle cx="16.5" cy="14.5" r="1.2"/>'
  };

  function mailRows() {
    const T = F.today();
    return F.reminders().map((r, i) => ({ r, i })).filter((x) => x.r["日期"] === T)
      .sort((a, b) => (F.isTrue(b.r["是否重要"]) ? 1 : 0) - (F.isTrue(a.r["是否重要"]) ? 1 : 0));
  }
  function dueByCat(cat, n) {
    const T = F.today();
    return F.events().filter((e) => F.dayDiff(e.date, T) >= -14)
      .filter((e) => { const p = F.policyByNo(e.policyNo); return p && p["類別"] === cat; })
      .sort((a, b) => a.date.localeCompare(b.date)).slice(0, n);
  }

  function mailLine({ r, i }) {
    const imp = F.isTrue(r["是否重要"]);
    const c = F.clientById(r["相關客戶編號"]);
    return `<button class="m-line" data-wgo="#/reminder/${i}">
      <i class="m-dot ${imp ? "imp" : ""}"></i>
      <span class="m-title">${F.esc(r["標題"])}</span>
      ${c ? `<span class="m-name">${F.esc(F.shortName(c["姓名"]))}</span>` : ""}
    </button>`;
  }

  function dueCount(cat) {
    const T = F.today();
    return F.events().filter((e) => { const d = F.dayDiff(e.date, T); return d >= -14 && d <= 30; })
      .filter((e) => { const p = F.policyByNo(e.policyNo); return p && p["類別"] === cat; }).length; // 30 天內（含 14 天內逾期）
  }

  function mailWidget() {
    const mails = mailRows();
    const more = Math.max(0, mails.length - 2);
    return `<div class="widget wmail">
      <div class="wg-head" data-wgo="#/calendar">
        <span class="wg-brand"><span class="brand-mark"></span>富邦客戶</span>
        <span class="wg-upd">今天 08:00 更新</span>
      </div>
      <div class="wg-sec-title">信箱提醒</div>
      <div class="m-lines">${mails.length ? mails.slice(0, 2).map(mailLine).join("") : '<div class="wg-empty">今天還沒有新的信箱提醒</div>'}</div>
      <div class="wg-bottom">
        <button class="wg-bottom-btn" data-wgo="#/calendar">壽險 ${dueCount("壽險")} 筆・產險 ${dueCount("產險")} 筆 即將到期</button>
        ${more > 0 ? `<button class="wg-bottom-btn wg-more" data-wgo="#/reminders">+${more} 則提醒</button>` : ""}
      </div>
    </div>`;
  }

  function dueCol(cat, cls) {
    const T = F.today();
    const items = dueByCat(cat, 1);
    const e = items[0];
    const near = e ? `<button class="d-near" data-wgo="${F.esc(F.targetOf(e))}"><span class="d-md">${F.md(e.date)}</span><span class="d-name">${F.esc(F.shortName(F.evClientName(e)))}</span></button>`
      : '<div class="d-near muted">沒有即將到期</div>';
    return `<div class="d-col d-${cls}">
      <button class="d-top" data-wgo="#/calendar"><span class="d-cat"><i class="dot ${cls === "life" ? "dot-life" : "dot-prop"}"></i>${cat}</span><span class="d-count">${dueCount(cat)}</span></button>
      ${near}
    </div>`;
  }
  function dueWidget() {
    return `<div class="widget wdue">${dueCol("壽險", "life")}${dueCol("產險", "prop")}</div>`;
  }

  const appIcon = (name, ic, cls, go) => `<button class="hicon" ${go ? `data-wgo="${go}"` : ""}><span class="hicon-box ${cls || ""}">${icon(ic)}</span><span class="hicon-name">${name}</span></button>`;

  function render() {
    launcher.innerHTML = `
      <div class="wstage">
        <div class="wtitle">
          <h1>富邦客戶 · 桌面小工具 DEMO</h1>
          <span class="demo-tag dark">範例資料</span>
        </div>
        <div class="phone">
          <div class="pstatus"><span class="mono">08:35</span><span class="pstatus-r"><i></i><i></i><i class="bat"></i></span></div>
          <div class="phome">
            ${mailWidget()}
            ${dueWidget()}
            <div class="hicons">${appIcon("富邦客戶", '<rect x="6" y="4" width="12" height="16" rx="2"/><path d="M9 9h6M9 13h6M9 17h3"/>', "fubon", "#/calendar")}${appIcon("相機", I.camera, "cam")}${appIcon("訊息", I.msg, "msg")}${appIcon("瀏覽器", I.browser, "br")}</div>
          </div>
          <div class="pdock">${appIcon("", I.phone, "ph")}${appIcon("", I.msg, "msg")}${appIcon("", I.browser, "br")}${appIcon("", I.wallet, "wal")}</div>
          <div class="pnav"><i class="tri"></i><i class="cir"></i><i class="sq"></i></div>
        </div>
        <ul class="wnotes">
          <li>兩個小工具可以分開擺放；在每天 08:30 的背景檢查後更新，信箱提醒是富邦小幫手每天 08:00 整理的「提醒」分頁</li>
          <li>鎖定畫面上的通知只顯示「有 N 項到期提醒」，不顯示客戶姓名</li>
        </ul>
      </div>`;
  }

  function reminderDetail(i) {
    let fromLauncher = false;
    try { fromLauncher = sessionStorage.getItem("widget.from") === "1"; sessionStorage.removeItem("widget.from"); } catch (_) {}
    const r = F.reminders()[i];
    if (!r) return '<div class="empty">找不到這則提醒</div>';
    const c = F.clientById(r["相關客戶編號"]), p = F.policyByNo(r["相關保單號碼"]);
    const imp = F.isTrue(r["是否重要"]);
    return `
      ${fromLauncher ? "" : `<button class="back" data-back><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>返回</button>`}
      <div class="detail-head"><div><h1 class="detail-name">信箱提醒</h1><div class="detail-id">收到日期 ${F.esc(r["日期"])}</div></div></div>
      <div class="list-note">範例資料</div>
      <div class="list"><div class="rem ${imp ? "important" : ""}"><div class="rem-body">
        <div class="rem-top"><span class="rem-type">${F.esc(r["類型"])}</span>${imp ? '<span class="imp-label">重要</span>' : ""}</div>
        <div class="rem-title">${F.esc(r["標題"])}</div>
        <div class="rem-text">${F.esc(r["內容"])}</div>
        ${F.isDate(r["到期日"]) ? `<div class="rem-due">到期日 ${F.esc(r["到期日"])} · ${F.urgency(r["到期日"]).text}</div>` : ""}
        ${c || p ? `<div class="ev-links">${c ? `<button class="link-chip" data-go="#/clients/${encodeURIComponent(c["客戶編號"])}">${F.esc(c["姓名"])}</button>` : ""}${p ? `<button class="link-chip" data-go="#/policies/${encodeURIComponent(p["保單號碼"])}">${F.esc(p["保單號碼"])}</button>` : ""}${F.isDate(r["到期日"]) ? `<button class="link-chip" data-go="#/day/${r["到期日"]}">看 ${F.md(r["到期日"])} 當天</button>` : ""}</div>` : ""}
      </div></div></div>`;
  }

  // 小工具點擊：開 APP 畫面
  launcher.addEventListener("click", (e) => {
    const go = e.target.closest("[data-wgo]");
    if (go) {
      const t = go.getAttribute("data-wgo");
      try { sessionStorage.setItem("widget.from", "1"); } catch (_) {}
      location.hash = t;
    }
  });

  // 攔截 #/reminder/i 路由（app.js 不認得，渲染後補上）
  function patchReminder() {
    const m = location.hash.match(/^#\/reminder\/(\d+)/);
    if (!m) return;
    const main = document.getElementById("main");
    const back = main.querySelector(".w-back");
    main.innerHTML = (back ? back.outerHTML : "") + reminderDetail(Number(m[1]));
  }
  window.addEventListener("hashchange", () => setTimeout(patchReminder, 0));

  window.WidgetDemo = { render };
  render();
  setTimeout(patchReminder, 0);
})();
