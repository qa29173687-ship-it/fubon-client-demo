# 富邦客戶資料

預設為「範例資料」（虛構，不含任何真實個資）。登入 Google 後可切換成讀取使用者私人試算表的真實資料模式。

隱私規則
- 程式碼與 repo 不含任何客戶資料，也不含試算表 ID；ID 由使用者在「設定」貼一次，只存在該瀏覽器的 localStorage
- 真實資料只由瀏覽器用使用者自己的 OAuth token（spreadsheets.readonly）即時讀取，只放記憶體；token 與 email 只放 sessionStorage，登出即清除

檔案
- `data.js` 範例資料；`real.js` Google 登入與 Sheets API；`app.js` 介面
- `test/` 用假資料模擬登入與 Sheets 回應的測試（`python3 test/e2e.py`）

設計整理參考 unslop by Damir Sokolovsky, CC BY 4.0（https://github.com/heydamir/unslop）
