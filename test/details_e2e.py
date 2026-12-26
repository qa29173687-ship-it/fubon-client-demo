"""保單明細（主約＋附約）測試：範例資料與假的 Sheets 回應，不碰任何真實資料。
執行：python3 test/details_e2e.py（需要 playwright 與 google-chrome）"""
import asyncio, copy, json, os, sys
from urllib.parse import unquote
from playwright.async_api import async_playwright
HERE = os.path.dirname(os.path.abspath(__file__))
URL = "file://" + os.path.dirname(HERE) + "/index.html"
FIX = json.load(open(os.path.join(HERE, "fixture-batchget.json"), encoding="utf-8"))
FAKE_ID = "FAKEFAKEFAKEFAKEFAKEFAKEFAKEFAKEFAKE0000"
APP = "export const getApps=()=>[];export const getApp=()=>({});export const initializeApp=()=>({});"
AUTH = """
export class GoogleAuthProvider{addScope(s){}setCustomParameters(){}static credentialFromResult(r){return {accessToken:r.__tok}}}
export const getAuth=()=>({});export const setPersistence=async()=>{};export const browserSessionPersistence={};
export const signInWithPopup=async()=>({__tok:'fake-token',user:{email:'tester@example.com'}});
export const signInWithRedirect=async()=>{};export const getRedirectResult=async()=>null;
export const signOut=async()=>{};"""
H = ["保單號碼", "客戶編號", "被保險人區塊", "主附約", "狀態", "險種代碼", "險種名稱", "幣別", "保險金額", "職業等級", "繳費期滿日", "保障期滿日", "保險費", "解約生效日", "排序"]
# 假-L-001：故意把排序打亂放，且眷屬列夾在中間；含空白的保單號碼
DET = [
  ["假-L-001", "F9001", "眷屬:假家人一（配偶）", "附約", "有效", "FKS1", "假眷屬住院附約", "TWD", "計劃 B", "1", "2045/12/15", "2045/12/15", "4800", "", "4"],
  ["假-L-001", "F9001", "主被保險人", "附約", "繳清", "FKW1", "假豁免附約", "TWD", "", "1", "2030-12-15", "2030-12-15", "", "", "3"],
  ["假-L-001", "F9001", "主被保險人", "主約", "有效", "FKL1", "假終身壽險", "TWD", "100 單位", "1", "2035-12-15", "終身", "36000", "", "1"],
  [" 假-L-001 ", "F9001", "主被保險人", "附約", "有效", "FKH1", "假住院附約", "TWD", "計劃 C", "1", "2045-12-15", "2045-12-15", "6200", "2026-11-30", "2"],
  ["假-L-003", "F9002", "主被保險人", "主約", "自動墊繳", "FKU1", "假美元年金", "USD", "100,000美元", "1", "2029-12-22", "2030-12-22", "2000", "", "1"],
  ["假-L-005", "F9003", "主被保險人", "主約", "停效", "FKH3", "假停效險", "TWD", "20單位", "1", "2031-03-15", "已停效", "4200", "", "1"],
]
def fixture(detail="yes", headers=None):
    f = copy.deepcopy(FIX)
    if detail == "yes":
        f["valueRanges"].append({"range": "'保單明細'!A1:O7", "majorDimension": "ROWS", "values": [headers or H] + DET})
    elif detail == "empty":
        f["valueRanges"].append({"range": "'保單明細'!A1:O1", "majorDimension": "ROWS"})
    return json.dumps(f, ensure_ascii=False)

fails = []
def check(name, cond, extra=""):
    print(("PASS " if cond else "FAIL ") + name + (" " + str(extra) if (not cond and extra) else ""))
    if not cond: fails.append(name)

async def open_page(b, width, mode):
    ctx = await b.new_context(viewport={"width": width, "height": 900})
    pg = await ctx.new_page()
    errs, reqs = [], []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    async def sdk(route):
        await route.fulfill(content_type="text/javascript", body=APP if "firebase-app" in route.request.url else AUTH)
    await pg.route("https://www.gstatic.com/firebasejs/**", sdk)
    async def sheets(route):
        u = unquote(route.request.url); reqs.append(u)
        if mode == "missing" and "保單明細" in u:
            await route.fulfill(status=400, content_type="application/json", body='{"error":{"code":400,"message":"Unable to parse range: 保單明細","status":"INVALID_ARGUMENT"}}'); return
        body = fixture("empty" if mode == "empty" else ("yes" if "保單明細" in u else "no"), [" 保單號碼 ", "客戶編號", "被保險人", "主/附約", "狀態", "險種代碼", "險種(商品名稱)", "幣別", "保險金額", "職業等級", "繳費期滿日", "保障期滿日", "保費", "解約生效日", "順序"] if mode == "alias" else None)
        await route.fulfill(status=200, content_type="application/json", body=body)
    await pg.route("https://sheets.googleapis.com/**", sheets)
    return ctx, pg, errs, reqs

async def login(pg):
    await pg.goto(URL + "#/settings")
    await pg.fill("#sheetId", FAKE_ID)
    await pg.click("#btnLogin")
    await pg.wait_for_timeout(900)

async def no_overflow(pg):
    return await pg.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1")

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        # ---------- 範例資料 ----------
        for width in (1366, 390):
            ctx, pg, errs, reqs = await open_page(b, width, "yes")
            await pg.goto(URL + "#/policies/" + "範例-L-0001"); await pg.wait_for_timeout(400)
            t = await pg.locator(".pd-section").inner_text()
            check("[%d] 範例 L-0001 顯示保單明細標題" % width, "保單明細（主約＋附約）" in t, t[:100])
            heads = await pg.locator(".pd-group-head").all_inner_texts()
            check("[%d] 範例 L-0001 分三區：主被保險人＋兩位眷屬" % width, len(heads) == 3 and heads[0].startswith("主被保險人") and "範例家人A" in heads[1] and "範例家人B" in heads[2], heads)
            check("[%d] 範例 L-0001 共 6 項，主約在最前" % width, await pg.locator(".pd-row").count() == 6 and (await pg.locator(".pd-row").first.locator(".pd-kind").inner_text()) == "主約")
            check("[%d] 範例 L-0001 狀態：有效與繳清" % width, await pg.locator(".pd-section .ds-ok").count() >= 1 and await pg.locator(".pd-section .ds-paid").count() == 1)
            check("[%d] 範例 L-0001 保險費用 幣別 格式" % width, "TWD 36,000" in t and "TWD 6,200" in t, t)
            check("[%d] 範例 L-0001 保險費空白顯示 —" % width, "—" in t)
            check("[%d] 範例 %d 無水平溢出" % (width, width), await no_overflow(pg))
            await pg.goto(URL + "#/policies/範例-L-0016"); await pg.wait_for_timeout(300)
            check("[%d] 範例停效保單明細" % width, await pg.locator(".pd-section .ds-lapsed").count() == 2 and "已停效" in await pg.locator(".pd-section").inner_text())
            await pg.goto(URL + "#/policies/範例-L-0009"); await pg.wait_for_timeout(300)
            t = await pg.locator(".pd-section").inner_text()
            check("[%d] 範例 USD 自動墊繳" % width, "USD 2,000" in t and await pg.locator(".pd-section .ds-adv").count() == 1, t)
            await pg.goto(URL + "#/policies/範例-L-0005"); await pg.wait_for_timeout(300)
            check("[%d] 解約生效日有值才顯示" % width, "解約生效日" in await pg.locator(".pd-section").inner_text() and "2026-11-30" in await pg.locator(".pd-section").inner_text())
            await pg.goto(URL + "#/policies/範例-P-0001"); await pg.wait_for_timeout(300)
            check("[%d] 產險無明細顯示提示" % width, "此保單尚無主附約明細（如產險保單或尚未匯入）" in await pg.locator(".pd-section").inner_text())
            await pg.goto(URL + "#/clients/C001"); await pg.wait_for_timeout(300)
            card = pg.locator('.policy-link[data-go="#/policies/%E7%AF%84%E4%BE%8B-L-0001"]')
            check("[%d] 客戶頁保單卡片可點且顯示 主約＋5 附約／含眷屬附約" % width, await card.count() == 1 and "主約＋5 附約" in await card.inner_text() and "含眷屬附約" in await card.inner_text(), await card.all_inner_texts())
            check("[%d] 客戶頁產險卡片沒有明細標記" % width, await pg.locator('.policy-link[data-go="#/policies/%E7%AF%84%E4%BE%8B-P-0001"] .pd-sum').count() == 0)
            await card.click(); await pg.wait_for_timeout(300)
            check("[%d] 點客戶頁保單卡片進入保單明細" % width, "%E7%AF%84%E4%BE%8B-L-0001" in pg.url and await pg.locator(".pd-section").count() == 1, pg.url)
            await pg.goto(URL + "#/policies"); await pg.wait_for_timeout(300)
            row = pg.locator('.row[data-go="#/policies/%E7%AF%84%E4%BE%8B-L-0001"]')
            check("[%d] 保單列表顯示明細標記" % width, "主約＋5 附約" in await row.inner_text() and "含眷屬附約" in await row.inner_text())
            check("[%d] 列表頁無水平溢出" % width, await no_overflow(pg))
            check("[%d] 範例模式沒有 JS 錯誤" % width, errs == [], errs)
            await ctx.close()

        # ---------- 真實資料（假回應） ----------
        for mode in ("yes", "alias", "missing", "empty"):
            ctx, pg, errs, reqs = await open_page(b, 390, mode)
            await login(pg)
            if mode in ("yes", "alias"):
                check("[%s] 一次 batchGet 同時讀保單明細" % mode, len(reqs) == 1 and "保單明細" in reqs[0], reqs)
                await pg.goto(URL + "#/policies/假-L-001"); await pg.wait_for_timeout(300)
                codes = await pg.locator(".pd-row .pd-code").all_inner_texts()
                check("[%s] 依排序排列（含保單號碼前後空白）" % mode, codes == ["FKL1", "FKH1", "FKW1", "FKS1"], codes)
                heads = await pg.locator(".pd-group-head").all_inner_texts()
                check("[%s] 主被保險人在前、眷屬分區" % mode, len(heads) == 2 and heads[0].startswith("主被保險人") and "假家人一" in heads[1] and "眷屬" in heads[1], heads)
                t = await pg.locator(".pd-section").inner_text()
                check("[%s] 日期正規化、解約生效日、保險費" % mode, "2045-12-15" in t and "解約生效日" in t and "TWD 36,000" in t and "終身" in t, t)
                await pg.goto(URL + "#/policies/假-P-001"); await pg.wait_for_timeout(300)
                check("[%s] 沒有明細的保單顯示提示" % mode, "此保單尚無主附約明細" in await pg.locator(".pd-section").inner_text())
                await pg.goto(URL + "#/clients/F9001"); await pg.wait_for_timeout(300)
                check("[%s] 客戶頁卡片標記 主約＋3 附約" % mode, "主約＋3 附約" in await pg.locator('.policy-link[data-go="#/policies/%E5%81%87-L-001"]').inner_text())
            else:
                if mode == "missing":
                    check("[missing] 分頁不存在時退回只讀四個範圍", len(reqs) == 2 and "保單明細" in reqs[0] and "保單明細" not in reqs[1], reqs)
                check("[%s] 仍成功載入真實資料" % mode, not await pg.locator("#demoBanner").is_visible())
                await pg.goto(URL + "#/policies/假-L-001"); await pg.wait_for_timeout(300)
                check("[%s] 保單頁正常且顯示無明細提示" % mode, "假終身壽險" in await pg.locator("#main").inner_text() and "此保單尚無主附約明細" in await pg.locator(".pd-section").inner_text())
                check("[%s] 沒有明細標記" % mode, await pg.locator(".pd-sum").count() == 0)
            check("[%s] 真實模式沒有 JS 錯誤" % mode, errs == [], errs)
            check("[%s] 390px 無水平溢出" % mode, await no_overflow(pg))
            await ctx.close()

        # 解析函式：沒有保單號碼欄 -> []
        ctx, pg, errs, reqs = await open_page(b, 390, "yes")
        await pg.goto(URL)
        r = await pg.evaluate("FubonReal.parseDetails([['甲','乙'],['1','2']])")
        check("保單明細缺少保單號碼欄時回傳 []", r == [], r)
        r = await pg.evaluate("FubonReal.parseDetails([])")
        check("保單明細空白時回傳 []", r == [], r)
        await ctx.close()
        await b.close()
    print("\nFAILED: %s" % fails if fails else "\nALL PASSED")
    sys.exit(1 if fails else 0)
asyncio.run(main())
