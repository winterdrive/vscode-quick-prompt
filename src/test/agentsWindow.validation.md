# Quick Prompt #109 驗證紀錄

Windows x64。以 [#109](https://github.com/winterdrive/vscode-quick-prompt/issues/109) 為驗收依據。使用方式見[繁中說明](../../docs/zh-TW/README.md)，重跑方式見[測試指南](../../docs/zh-TW/TESTING.zh-TW.md)。

## 已驗證

- **面板**：`npm run test:agents` 在 VS Code 1.151.1 的真實 Agents Window 以滑鼠與鍵盤操作，涵蓋每個面板命令，並逐一比對側邊欄的右鍵選單。
- **MCP**：`node src/test/agentsWindow.mjs` 以 stdio 用戶端測試兩個程序競爭編輯同一份 Prompt，成功寫入或明確回報忙碌並重試後，原版和兩版修改均可讀取，還原後內容及版本數一致。另驗證固定 worktree、空與變動的 Roots、拒絕未指定範圍的多根目錄新增、剪貼簿隔離、敏感資訊和已遮罩 Prompt 的歷史存取限制。

## 尚未驗證與限制

- 未登入 Copilot、Claude 或 Codex 驗證工具選單、Skill 自動載入或聊天輸入。面板以複製後自行貼上的方式使用，不會自動送出對話。
- 僅支援本機資料夾。固定工作區的 MCP 使用內建敏感資訊模式，無法讀取編輯器的 SecretStorage。
- 寫入衝突會中止操作，須重新整理後重試。程序異常終止可能留下 `.vscode/.quickprompt-write.lock`。鎖不會依時間自動失效，跨檔案寫入也不保證斷電復原。
