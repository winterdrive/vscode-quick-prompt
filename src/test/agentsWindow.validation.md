# Quick Prompt #109 驗證紀錄

2026-12-13，Windows x64。以 [#109](https://github.com/winterdrive/vscode-quick-prompt/issues/109) 為驗收依據，工作分支從 `master` 的 `14c8c2a` 建立。使用方式見[繁中說明](../../docs/zh-TW/README.md)，重跑自動化測試見[測試指南](../../docs/zh-TW/TESTING.zh-TW.md)。

## 已驗證

本機 VSIX 以 `vsce package --no-dependencies` 建立，未變更版本號。各環境使用獨立的使用者資料、擴充套件目錄與預設設定檔。未設定 `extensions.supportAgentsWindow`。測試擴充套件先檢查 Quick Prompt 是否已自行啟用，再查詢命令並執行操作。

| VS Code | 視窗 | 實測結果 |
|---|---|---|
| 1.150.0 穩定版 | Agents Window | 自動啟用，取得 5 個命令，執行搜尋後可關閉選擇器。當次回報的工作區資料夾清單為空 |
| 1.150.0 | Editor Window | 空白視窗自動啟用，取得 34 個命令，重新整理成功 |
| 1.79.0 | Editor Window | 空白視窗自動啟用，取得 34 個命令，重新整理成功 |

三個環境部署的 MCP 程式均與本機建置的 SHA-256 相符。以 MCP SDK stdio 用戶端執行 Agents Window 部署的程式，測得兩個程序競爭編輯同一份 Prompt 時，成功寫入或明確回報忙碌並重試後，原版和兩版修改均可讀取，還原後內容及版本數一致。另驗證固定 worktree、空與變動的 Roots、拒絕未指定範圍的多根目錄新增、剪貼簿隔離、敏感資訊和已遮罩 Prompt 的歷史存取限制。

TypeScript 檢查通過。根目錄 Jest 在 `src` 與 `mcp-server/src` 共 21 套、168 項通過。MCP 獨立設定的 8 項也通過，與前述結果重疊。命令的資料夾選擇、建立、複製、警告、遮罩與過期寫入使用模擬 VS Code API 及實體暫存檔測試。

## 尚未驗證與限制

- 未登入 Copilot、Claude 或 Codex 驗證工具選單、Skill 自動載入或聊天輸入。使用複製後自行貼上的流程，未自動送出任何對話。
- 空白編輯器的啟動與重新整理不涵蓋完整 Selenium UI 回歸。未在兩個已登入的互動視窗同時手動編輯同一份 Prompt。
- 原生命令僅支援本機資料夾。固定工作區的 MCP 使用內建敏感資訊模式，無法讀取編輯器的 SecretStorage。命令選擇器提供的永久遮罩沒有還原對照表。
- 寫入衝突會中止操作，須重新整理後重試。程序異常終止可能留下 `.vscode/.quickprompt-write.lock`。鎖不會依時間自動失效，跨檔案寫入也不保證斷電復原。
