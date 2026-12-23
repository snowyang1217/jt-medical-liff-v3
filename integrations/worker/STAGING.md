# 員工綁定測試環境

獨立測試 Worker，勿覆蓋正式服務。使用兩個 mjs 檔及 wrangler.staging.jsonc。部署前核對帳號、方案、SQLite 額度及現有設定。勿將密鑰放入版本庫。執行 node --test tests/*.mjs。

測試用 LINE_CHANNEL_ID 需符合 LIFF 登入頻道。原有七項動作只連測試 MAKE_WEBHOOK_URL 及 GATEWAY_SECRET，未設定則拒絕。BIND_COMPANY 為伺服器固定公司識別字串，不接受前端傳公司。設定獨立 BIND_PIN_SECRET、BIND_DIRECTORY_SECRET 與測試專用 BIND_DIRECTORY_URL，綁定讀取時才切換 BIND_ENABLED。未驗證寫入前保留 BIND_WRITES=false。

## 獨立 Make 情境合約（尚未建置）

Make Custom webhook 啟用 API Key authentication，金鑰與測試 Worker 的 BIND_DIRECTORY_SECRET 相同，由 x-make-apikey 傳送。先驗固定公司，再依 operation 處理 params。失敗需回錯誤，禁止把逾時或重複紀錄當作查無資料。成功回傳 {ok:true,data:...}。禁止記錄完整憑證及員工資料。

- lookup 使用 lineId 核對所有綁定含停用，僅確認無綁定才回 null。管理者需有獨立查證的後台權限 canReview，角色值為內勤或老闆。
- employee 使用 id 讀取單筆。list 回傳可申請的在職員工陣列，排除歸戶專用人員。欄位 id 數值、company 字串、name、area、department、role、active、enabled、allowBinding、lineId、stamp 版本。布林欄位不可傳字串。
- bindIfUnchanged 需驗證 reviewer、employee、stamp、lineId 及 request，防止重複及覆蓋異動。未能保證一致性前禁止開啟寫入。僅成功提交才回 data.committed=true。writing 狀態需核對 Odoo 再解鎖。

## 正式啟用前

補齊 LIFF 畫面、跨帳號限流、申請人與內勤配對核對、稽核紀錄與失敗復原。確認正式公司別、綁定許可及人員權限對照。勿把測試頁角色切換與示範碼帶到正式環境。
