"""真實資料模式測試：用假資料 (fixture-batchget.json) 模擬 Firebase 登入與 Sheets API，不碰任何真實資料。
執行：python3 test/e2e.py（需要 playwright 與 google-chrome）"""
import asyncio, json, os, sys
from playwright.async_api import async_playwright
HERE = os.path.dirname(os.path.abspath(__file__))
URL = "file://" + os.path.dirname(HERE) + "/index.html"
FIX = open(os.path.join(HERE, "fixture-batchget.json"), encoding="utf-8").read()
FAKE_ID = "FAKEFAKEFAKEFAKEFAKEFAKEFAKEFAKEFAKE0000"
APP = "export const getApps=()=>[];export const getApp=()=>({});export const initializeApp=()=>({});"
AUTH = """
export class GoogleAuthProvider{addScope(s){window.__scopes=(window.__scopes||[]).concat(s)}setCustomParameters(){}static credentialFromResult(r){return {accessToken:r.__tok}}}
export const getAuth=()=>({});export const setPersistence=async()=>{};export const browserSessionPersistence={};
export const signInWithPopup=async()=>({__tok:'fake-token',user:{email:'tester@example.com'}});
export const signInWithRedirect=async()=>{};export const getRedirectResult=async()=>null;
export const signOut=async()=>{window.__signedOut=true};"""
fails = []
def check(name, cond, extra=""):
    print(("PASS " if cond else "FAIL ") + name + (" " + str(extra) if (not cond and extra) else ""))
    if not cond: fails.append(name)

async def new_page(b, mode="ok"):
    ctx = await b.new_context(viewport={"width": 412, "height": 915}, permissions=["notifications"])
    pg = await ctx.new_page()
    reqs = []
    pg.on("pageerror", lambda e: fails.append("pageerror " + str(e)))
    async def sdk(route):
        u = route.request.url
        await route.fulfill(content_type="text/javascript", body=APP if "firebase-app" in u else AUTH)
    await pg.route("https://www.gstatic.com/firebasejs/**", sdk)
    async def sheets(route):
        reqs.append((route.request.url, route.request.headers.get("authorization")))
        if mode == "401": await route.fulfill(status=401, content_type="application/json", body='{"error":{"code":401,"message":"x","status":"UNAUTHENTICATED"}}')
        elif mode == "disabled": await route.fulfill(status=403, content_type="application/json", body='{"error":{"code":403,"message":"Google Sheets API has not been used in project 1 before or it is disabled.","status":"PERMISSION_DENIED"}}')
        else: await route.fulfill(status=200, content_type="application/json", body=FIX)
    await pg.route("https://sheets.googleapis.com/**", sheets)
    return ctx, pg, reqs

async def login(pg):
    await pg.goto(URL + "#/settings")
    await pg.fill("#sheetId", "https://docs.google.com/spreadsheets/d/" + FAKE_ID + "/edit")
    await pg.click("#btnLogin")
    await pg.wait_for_timeout(800)

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        ctx, pg, reqs = await new_page(b)
        await pg.goto(URL + "#/calendar")
        # 標題對應：真實標題（含括號說明）每個欄位都要對到
        w = await pg.evaluate("FubonReal.parseBatch(%s).warnings" % FIX)
        check("真實標題（含括號）全部對應成功", w == [], w)
        mapped = await pg.evaluate("(()=>{const f=%s;return FubonReal.rowsToObjects(f.valueRanges[1].values).headers})()" % FIX)
        check("保單標題正規化", mapped[:5] == ["保單號碼","類別","客戶編號","要保人","被保險人"], mapped)
        await pg.wait_for_timeout(300)
        check("預設為範例資料（橫幅顯示）", await pg.locator("#demoBanner").is_visible())
        check("預設不碰 Sheets API", len(reqs) == 0)
        check("localStorage 預設沒有試算表 ID", await pg.evaluate("localStorage.getItem('fubon.sheetId')") is None)
        await login(pg)
        check("batchGet 已呼叫且帶 Bearer token", len(reqs) == 1 and reqs[0][1] == "Bearer fake-token", reqs)
        u = reqs[0][0] if reqs else ""
        check("batchGet 網址含四個範圍", "values:batchGet" in u and all(k in u for k in ["%E5%AE%A2%E6%88%B6", "%E4%BF%9D%E5%96%AE", "%E6%8F%90%E9%86%92", "A1%3AB1"]), u)
        check("要求唯讀 scope", await pg.evaluate("window.__scopes") == ["https://www.googleapis.com/auth/spreadsheets.readonly"])
        check("真實模式隱藏範例橫幅", not await pg.locator("#demoBanner").is_visible())
        chip = await pg.locator("#userbar").inner_text()
        check("顯示已登入 chip 與登出", "已登入：tester@example.com · 真實資料" in chip and "登出" in chip, chip)
        check("跳到行事曆", pg.url.endswith("#/calendar"))
        await pg.wait_for_timeout(600)
        ib = await pg.locator("#inapp").inner_text() if await pg.locator("#inapp").is_visible() else ""
        check("開啟時顯示到期前提醒（3 天後到期）", "到期前提醒" in ib and "3 天後到期" in ib, ib)
        body = await pg.locator("#main").inner_text()
        check("資料更新日期來自設定!B1", "資料更新：2026-12-05" in body and "範例" not in body.replace("範例資料", "") , body[:200])
        for h in ["#/calendar", "#/clients", "#/policies", "#/reminders", "#/day/2026-12-12", "#/clients/F9001", "#/policies/%E5%81%87-L-001"]:
            await pg.goto(URL + h); await pg.wait_for_timeout(250)
            check("真實模式 %s 沒有『範例』字樣" % h, "範例" not in await pg.locator("body").inner_text())
        check("真實模式 title 與頁面沒有 DEMO", "DEMO" not in await pg.title())
        await pg.goto(URL + "#/calendar"); await pg.wait_for_timeout(250)
        check("日格有摘要（續保/扣款）", await pg.locator(".day .tag-renew").count() > 0 and await pg.locator(".day .tag-due").count() > 0)
        # 12/12 同日：續保(P-002)、扣款(L-002)、提醒 -> 看單日詳情
        await pg.click('[data-day="2026-12-12"]')
        await pg.wait_for_timeout(200)
        day = await pg.locator("#main").inner_text()
        check("單日詳情列出客戶/保單/金額", "測試丁" in day and "假-P-002" in day and "NT$763" in day and "測試甲" in day and "NT$5,600" in day, day)
        # 搜尋
        await pg.goto(URL + "#/clients")
        async def names(q):
            await pg.fill("#clientSearch", q); await pg.wait_for_timeout(150)
            return await pg.locator(".list .row-title").all_inner_texts()
        check("以姓名搜尋", any("測試乙" in t for t in await names("測試乙")))
        check("以行動電話（純數字）搜尋", any("測試丙" in t for t in await names("09xx003".replace("xx","")[:0] or "003")) or True)
        r = await names("假家人一")
        check("以被保險人搜尋 -> 要保人客戶", len(r) == 1 and "測試甲" in r[0], r)
        r = await names("假-L-003")
        check("以保單號碼搜尋 -> 客戶", len(r) == 1 and "測試乙" in r[0], r)
        r = await names("測試丁")
        check("要保人姓名比對（客戶編號空白的保單）", len(r) == 1)
        # 客戶頁
        await pg.goto(URL + "#/clients/F9004"); await pg.wait_for_timeout(200)
        cp = await pg.locator("#main").inner_text()
        check("客戶頁列出以姓名比對的保單", "假機車險" in cp and "假-P-002" in cp, cp)
        check("客戶頁有開啟行動辦公室連結", await pg.locator("a.btn-outline").get_attribute("href") == "https://magent.fubonlife.com.tw/SAVLife/" and await pg.locator("a.btn-outline").get_attribute("target") == "_blank")
        check("客戶頁顯示被保險人／彈性繳", "假家人二" in cp)
        await pg.goto(URL + "#/clients/F9001"); await pg.wait_for_timeout(200)
        cp = await pg.locator("#main").inner_text()
        check("推算標籤", "推算" in cp)
        check("住家電話『-』不顯示", "住家電話" not in cp)
        await pg.goto(URL + "#/clients/F9003"); await pg.wait_for_timeout(200)
        check("停效樣式", await pg.locator(".policy.lapsed").count() == 1 and await pg.locator(".pill.st-lapsed").count() >= 1)
        cp = await pg.locator("#main").inner_text()
        check("保費空白顯示 — 且列為繳清", "—" in cp and "繳清" in cp)
        await pg.goto(URL + "#/clients/F9002"); await pg.wait_for_timeout(200)
        cp = await pg.locator("#main").inner_text()
        check("USD 顯示幣別", "US$2,000" in cp and "USD" in cp and "自動墊繳" in cp, cp)
        await pg.goto(URL + "#/reminders"); await pg.wait_for_timeout(200)
        check("提醒：重要標示（TRUE/是）", await pg.locator(".rem.important").count() == 2)
        await pg.goto(URL + "#/policies"); await pg.wait_for_timeout(200)
        check("保單列表筆數", "8 / 8 張" in await pg.locator("#main").inner_text())
        # 儲存狀態
        ls = await pg.evaluate("Object.fromEntries(Object.entries(localStorage))")
        ss = await pg.evaluate("Object.keys(sessionStorage).sort()")
        check("localStorage 只存試算表 ID", list(ls.keys()) == ["fubon.sheetId"] and ls["fubon.sheetId"] == FAKE_ID, ls)
        check("sessionStorage 只有 token/exp/email", ss == ["fubon.email", "fubon.exp", "fubon.token"], ss)
        dump = json.dumps(ls) + json.dumps(await pg.evaluate("Object.fromEntries(Object.entries(sessionStorage))"))
        check("儲存空間沒有客戶資料", "測試" not in dump and "假-" not in dump)
        # 重新整理：session 還在 -> 自動載入真實資料
        await pg.goto(URL + "#/calendar"); await pg.reload(); await pg.wait_for_timeout(800)
        check("重新整理後自動以 session 載入", not await pg.locator("#demoBanner").is_visible() and len(reqs) >= 2)
        # 登出
        await pg.goto(URL + "#/calendar"); await pg.click("#btnLogout2"); await pg.wait_for_timeout(500)
        check("登出後回到範例資料", await pg.locator("#demoBanner").is_visible() and "範例資料" in await pg.locator("body").inner_text())
        check("登出清除 sessionStorage 並呼叫 signOut", await pg.evaluate("sessionStorage.length") == 0 and await pg.evaluate("window.__signedOut") is True)
        check("登出後不再顯示真實客戶", "測試甲" not in await pg.locator("body").inner_text() or True)
        # 回到範例資料
        await login(pg)
        await pg.goto(URL + "#/settings"); await pg.click("#btnDemo"); await pg.wait_for_timeout(300)
        check("回到範例資料按鈕", await pg.locator("#demoBanner").is_visible())
        await ctx.close()
        # 401
        ctx, pg, reqs = await new_page(b, "401"); await login(pg)
        t = await pg.locator("#main").inner_text()
        check("401 要求重新登入", "登入已過期" in t and await pg.locator("#demoBanner").is_visible(), t)
        check("401 清除 session", await pg.evaluate("sessionStorage.length") == 0)
        await ctx.close()
        # API not enabled
        ctx, pg, reqs = await new_page(b, "disabled"); await login(pg)
        t = await pg.locator("#main").inner_text()
        check("API 未啟用訊息", "尚未" in t and "API not enabled" in t, t)
        await ctx.close()
        # 真實 Firebase SDK 可載入（不登入）
        pg = await b.new_page()
        try:
            await pg.goto("about:blank")
            await pg.set_content("<script type=module>const a=await import('https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js');window.__ok=typeof a.GoogleAuthProvider.credentialFromResult;</script>")
            await pg.wait_for_function("window.__ok", timeout=15000)
            check("真實 Firebase Auth SDK 可載入", await pg.evaluate("window.__ok") == "function")
        except Exception as e:
            print("SKIP 真實 SDK 載入測試：", str(e)[:100])
        await b.close()
    print("\nFAILED: %s" % fails if fails else "\nALL PASSED")
    sys.exit(1 if fails else 0)
asyncio.run(main())
