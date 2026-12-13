# Quick Prompt 0.9.1 維護候選分流

2026-12-13，基準為 `master` 的 `14c8c2ae`。候選快照 `298a350` 只在本機整合，沿用 0.9.0 的版本號，沒有建立發版 PR、合併遠端 PR、加標籤或發布。現有 0.8.0 正式版和 0.9.0 預覽版維持不變。

**決策更新**　通用版保留首句標題及選用的 OpenAI 相容 API。本機模型移到獨立實驗版，無須等候 Transformers.js 的跨平台交付即可評估 0.9.1。下方原始快照的測試結果保留供追溯。

## 輕量通用版複驗

- 通用版 VSIX 為 3.97 MB，SHA-256 為 `2A8A35F46D0689D3488D158D55143AAB3C6F1A8F3F84D5BACD959B745BFD40C9`。根目錄依賴與鎖檔不含 Transformers.js、ONNX Runtime 或 sharp。[封裝檢查](checkStandardVsix.mjs) 確認 VSIX 沒有本機 Worker、模型權重或原生依賴，且可攔下誤用的 Windows 實驗包。
- 使用 Windows x64 的 VS Code 1.150.0 與最低支援版 1.79.0，在隔離設定檔安裝通用包。兩版皆自動啟用並註冊 33 個命令，模型快取清除命令只在實驗版提供。1.79.0 的 Node 16.17.1 缺少全域 fetch，已用內建 HTTP 與 HTTPS 模組補足，實測使用本機 HTTP 回環端點。
- 兩版都以合成文字連續執行三次快速新增。舊 `local-qwen` 設定產生首句標題，未呼叫 API。明確選用 `openai-compatible` 且兩個開關都開啟時，模擬端點收到一次請求，標題更新成功。改回 `none` 後再次使用首句，未增加請求。未測試外部模型服務或完整 Selenium UI 流程。
- 根目錄、MCP 與 UI TypeScript 檢查通過。Jest 25 套共 180 項通過，含獨立 MCP 設定再次驗證的 12 項。從通用 VSIX 解出的 MCP 伺服器提供 17 個工具，已測試輸入結構與 Prompt 新增、編輯、讀取和版本清單。
- [實驗版](../../experiments/local-ai/package.json) 有獨立鎖檔，Windows x64 診斷包約 52 MB。模型測試採 SmolLM2 135M，確認可回傳標題。實驗版不隨通用版交付。

## 21 張開啟中的 PR

截至查核時共 20 張 Draft，只有 #92 非 Draft。GitHub 對 21 張皆回報可個別合併。下表 CI 指各自遠端分支的檢查結果。整合候選的證據來自本機。15 張納入候選，4 張延後，1 張重複，1 張待修後重驗。

| PR | 查核版本 | CI | 分流 | 依據 |
|---|---|---|---|---|
| [#85](https://github.com/winterdrive/vscode-quick-prompt/pull/85) | `03bd5d35` | 成功 | 候選 | 剪貼簿載入失敗只記錄錯誤代碼。 |
| [#86](https://github.com/winterdrive/vscode-quick-prompt/pull/86) | `394bcf10` | 成功 | 候選 | 版本命令通知移除原始錯誤。本機另將同一路徑的主控台輸出改用共用代碼。 |
| [#87](https://github.com/winterdrive/vscode-quick-prompt/pull/87) | `ef2843f4` | 成功 | 候選 | 重建工作區時釋放舊監看器，避免持續累積訂閱。 |
| [#88](https://github.com/winterdrive/vscode-quick-prompt/pull/88) | `aa909f58` | 成功 | 候選 | 版本 JSON 解析失敗時移除原始錯誤。 |
| [#92](https://github.com/winterdrive/vscode-quick-prompt/pull/92) | `e15c0aca` | 成功及中性 | 重複 | 只將 fast-uri 3.1.5 改為 3.1.7，#108 的兩份鎖檔均為 3.1.9。等替代版本落地再決定是否關閉。 |
| [#93](https://github.com/winterdrive/vscode-quick-prompt/pull/93) | `c4e9f5b5` | 成功 | 候選 | 模型快取清除失敗通知使用三語訊息與代碼。 |
| [#94](https://github.com/winterdrive/vscode-quick-prompt/pull/94) | `198f2912` | 成功 | 候選 | 本機模型啟動警告隱去路徑。原生執行依賴只納入獨立診斷包。 |
| [#95](https://github.com/winterdrive/vscode-quick-prompt/pull/95) | `6b99de58` | 成功 | 候選 | 通用 MCP 包裝層處理檔案錯誤。工具內部也會先捕獲例外，本機補上相同處理與測試。 |
| [#96](https://github.com/winterdrive/vscode-quick-prompt/pull/96) | `ac08b97e` | 成功 | 候選 | 補齊 Skill 產生失敗提示。原 PR 仍記錄原始例外，本機改為記錄代碼。 |
| [#97](https://github.com/winterdrive/vscode-quick-prompt/pull/97) | `89b8907f` | 成功 | 候選 | 原 PR 仍輸出 error.message。本機收斂為錯誤代碼並更改回歸斷言。 |
| [#98](https://github.com/winterdrive/vscode-quick-prompt/pull/98) | `07f808b5` | 成功 | 候選 | 背景標題產生失敗只記錄錯誤類型。 |
| [#99](https://github.com/winterdrive/vscode-quick-prompt/pull/99) | `bb71e9fa` | 成功 | 候選 | 語系初始化失敗時隱去檔案位置與堆疊。 |
| [#100](https://github.com/winterdrive/vscode-quick-prompt/pull/100) | `f6f559d6` | 成功 | 候選 | 無效字典規則的日誌改用項目 ID，不輸出規則內容。 |
| [#101](https://github.com/winterdrive/vscode-quick-prompt/pull/101) | `b453ac79` | 成功 | 候選 | MCP 入口啟動錯誤只記錄類型與代碼。 |
| [#102](https://github.com/winterdrive/vscode-quick-prompt/pull/102) | `6ed24a60` | 成功 | 延後 | 只排除非物件，缺 title 或 content 的物件仍會進入摘要流程。先補實際 list_prompts 與編輯器讀寫保全測試，再與 #106 處理。 |
| [#103](https://github.com/winterdrive/vscode-quick-prompt/pull/103) | `4d9d5970` | 成功 | 候選 | 將逾時保護延長至收到完整回應本文，涵蓋取得標頭後停滯的情況。 |
| [#104](https://github.com/winterdrive/vscode-quick-prompt/pull/104) | `a1604d43` | 成功 | 延後 | 全形標點切分會改變標題輸出。可併下次使用體驗更新，另與 #109 自動標題流程一起驗證。 |
| [#105](https://github.com/winterdrive/vscode-quick-prompt/pull/105) | `57a75895` | 成功 | 延後 | 缺失或異常日期改顯示佔位符。屬顯示修正，可併下次使用體驗更新。 |
| [#106](https://github.com/winterdrive/vscode-quick-prompt/pull/106) | `c8a4b11b` | 成功 | 延後 | 過濾無效版本後可能留下失效的 currentVersionId，下次寫入還可能永久丟棄原始紀錄。須先驗證備份與版本指標修復。 |
| [#107](https://github.com/winterdrive/vscode-quick-prompt/pull/107) | `e4cac89a` | 兩項失敗 | 待修後重驗 | 遠端 validate 缺少 tsc。隔離取出原始碼並使用 #108 本機工具鏈，編譯及 11 項字典測試通過。需重新跑遠端 CI，並避免無效規則的例外夾帶原文。此功能屬舊版 CLI。 |
| [#108](https://github.com/winterdrive/vscode-quick-prompt/pull/108) | `07ae46d3` | 成功 | 候選 | 導入 npm 12、SDK、Zod 4 及 Transformers.js 4。本機另修正工具型別結構、依賴與測試。通用包後續已移除本機模型選項與推論依賴。 |

[PR #107 的失敗紀錄](https://github.com/winterdrive/vscode-quick-prompt/actions/runs/41933917561/job/126937474987) 顯示 `tsc: command not found`，該次檢查未進入測試階段。#108 已改用專案內的編譯器。本機隔離測試不會改變 #107 的遠端狀態。

## 原始候選快照的本機整合驗證

- 以 #108 的 `07ae46d3` 為基底，套用 #85–88、#93–101、#103 共 14 張的變更，並在本機加入必要修正。原始 PR 各自合併無法直接得到這個結果。正式整合時要保留本機差異，避免重複套用。
- Node 24.22.1 與 npm 12.2.2 乾淨安裝兩份鎖檔。npm 預設阻擋部分安裝腳本，未開放額外權限。根目錄、獨立 MCP 與 UI 測試 TypeScript 檢查通過，`git diff --check` 通過。
- 根目錄 Jest 的 25 套共 172 項通過，設定覆蓋的三個核心檔案行覆蓋率 95.71%。MCP 獨立設定 4 套共 12 項通過，已計入前述 172 項。先前獨立測試曾有 ts-jest TS151002 警告，最終執行未再次出現。
- 使用 Zod 4 內建轉換修正工具輸入 schema。用 SDK 連上從通用 VSIX 解出的 stdio 程式，確認 17 個工具、選填欄位、布林、數值與列舉，並執行新增、編輯、讀取和版本清單。
- 通用包 3.97 MB。專案外的 Worker 測試回報 `Cannot find module '@huggingface/transformers'`。打包忽略 node_modules，編譯後的 Worker 仍以 require 載入依賴。此處未判定最早受影響的商店版本。
- [Windows x64 診斷包腳本](packageWindowsAI.mjs) 產生 52.07 MB 的本機 VSIX，含原生推論相依套件。專案外 Node Worker 以 SmolLM2 135M 量化模型及合成測試句產生非空標題。這項檢查僅確認推論能執行，未評估標題品質、其餘模型或其他平台。
- 將 Windows x64 診斷包安裝到獨立的 VS Code 1.150.0 設定檔，確認自動啟用、34 個命令和重新整理。在擴充功能主機直接啟動已安裝的 Worker，模型進入 ready 並回傳 50 字元。尚未執行完整 Selenium UI 流程或透過操作介面觸發模型。
- 診斷包 SHA-256 為 `74B7B9ED814B78B0C0576E7E082424C83A02DF6E4373219ABE520D9E559CE9FE`。

## 原始候選快照的相依套件稽核

| npm audit 範圍 | 原 #108 全部 | 候選全部 | 候選僅正式依賴 |
|---|---:|---:|---:|
| 根目錄 | 25 | 22 中度 | 0 |
| 獨立 MCP | 20 | 19 中度 | 0 |

數字是 npm 回報的受影響套件數，包含上游相依鏈，同一份公告可能影響多個套件，兩欄位的數量也不能合併視為獨立漏洞數。此結果僅反映當次 npm audit 的涵蓋範圍。

兩份鎖檔都將 [cross-spawn](https://github.com/advisories/GHSA-w3gc-668g-rf8f) 升到 7.1.2。根目錄的 vscode-extension-tester 升到 8.32.0，帶入 [tar](https://github.com/advisories/GHSA-7c32-79xj-j3jp) 8.1.8，受影響的 minimatch 11.x 已改為 11.0.13。剩餘告警都指向 Jest 或 Mocha 開發工具鏈的 [glob](https://github.com/advisories/GHSA-c6wh-w8c3-cv3g) 7 或 8。建議單獨驗證工具鏈升級，避免強制舊 API 使用不相容的大版本。使用 Node 24 執行測試以符合新版 Selenium 的引擎要求。

## 後續順序

1. 先審查候選與原 PR 的差異，補完輕量通用版的 UI 驗證。候選通過後再建立獨立發版變更，更新版本和 CHANGELOG。
2. 保留 #109 在後續 Agents Window 列車。以 Git 模擬 `298a350` 與 `02f9801` 合併，衝突在 `docs/TESTING.md`、`docs/zh-TW/TESTING.zh-TW.md`、`mcp-server/src/server.ts` 和 `src/extension.ts`。合併時保留錯誤遮蔽、工具結構、工作區固定與視窗識別，重建 CLI bundle 並重跑兩組測試。
