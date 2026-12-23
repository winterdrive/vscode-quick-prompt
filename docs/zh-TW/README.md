# Quick Prompt – AI 工作時，同步捕捉想法與排隊任務

[![Visual Studio Marketplace Version](https://vsmarketplacebadges.dev/version-short/winterdrive.quick-prompt.svg)](https://marketplace.visualstudio.com/items?itemName=winterdrive.quick-prompt)
[![Open VSX Version](https://img.shields.io/open-vsx/v/winterdrive/quick-prompt)](https://open-vsx.org/extension/winterdrive/quick-prompt)
[![Open VSX Downloads](https://img.shields.io/open-vsx/dt/winterdrive/quick-prompt)](https://open-vsx.org/extension/winterdrive/quick-prompt)
[![AI-Ready Context](https://img.shields.io/badge/AI--Ready-LLMS.txt-blue?style=flat-square)](https://winterdrive.github.io/vscode-quick-prompt/llms.txt)
[![Presented at COSCUP 2026](https://img.shields.io/badge/Presented%20at-COSCUP%202026-orange?style=flat-square)](https://coscup.org/2026/session/9CYHJT/)
<!-- [![VS Marketplace Installs](https://vsmarketplacebadges.dev/installs-short/winterdrive.quick-prompt.svg)](https://marketplace.visualstudio.com/items?itemName=winterdrive.quick-prompt) -->
<!-- [![VS Marketplace Downloads](https://vsmarketplacebadges.dev/downloads-short/winterdrive.quick-prompt.svg)](https://marketplace.visualstudio.com/items?itemName=winterdrive.quick-prompt) -->

[繁體中文](./README.md) | [日本語](../ja/README.md) | [한국어](../ko/README.md) | [简体中文](../zh-CN/README.md) | [English](../../README.md)

![Quick Prompt - AI 協作時的 IDE 內建便條紙與任務排隊介面](../assets/hero_banner.png)

---

## 🚀 什麼是 Quick Prompt？

**AI Agent 在執行任務的時候，你的腦子不會停下來。** Quick Prompt 是你的 **IDE 內建便條紙** ——隨手記下下一步任務、暫存可重用片段、追蹤剪貼簿歷史——不用切換到 Notepad++，不打斷你的思維流。

它結合了**持久化片段庫**與**剪貼簿歷史追蹤**，讓你*在 AI 工作時*產生的想法，在它完成的那一刻就能立即派上用場。

*為什麼會有 Quick Prompt？[閱讀完整理念](PHILOSOPHY.md) → 曾在 [COSCUP 2026](https://coscup.org/2026/session/9CYHJT/) 發表*

---

![功能亮點](../assets/feature_highlights.png)

---

## VS Code Agents Window

請將 Quick Prompt 安裝到[預設設定檔](https://code.visualstudio.com/docs/agents/run/agents-window-configuration#_use-vs-code-extensions-in-the-agents-window)。在 Agents Window 的命令選擇區可搜尋 Prompt（Alt+P，macOS 為 Option+P）、新增 Prompt（自動或自訂標題）、複製版本內容或複製剪貼簿項目。請依完整路徑確認本機資料夾或 worktree。若清單未列出目前工作階段的資料夾，可選「選擇其他資料夾」。複製後請自行貼到對話框，確認後再傳送。

側邊欄、選取文字擷取、剪貼簿輪詢、可還原的遮罩及完整版本管理保留在編輯器。Agents Window 只在要求時讀取已啟用的剪貼簿歷史。偵測到敏感資訊時需要確認，在選擇器中套用的遮罩無法還原。受保護的版本請回編輯器檢視。若遇到寫入衝突，請重新整理再重試。

### Agent 工具

若使用的 Agent 支援本機 stdio MCP，請在編輯器用「Quick Prompt: Show MCP Config」取得伺服器路徑，使用 Node.js 18 以上版本，並依照[設定範例](../../README.md#agent-tools)填入 MCP 程式和 worktree 的絕對路徑。

在該 Agent 啟用伺服器，寫入前先執行 `list_prompts` 並確認工作區 URI。可用 `search_prompts_fuzzy`、`create_prompt`、`get_prompt`、`list_versions` 和 `apply_version` 操作 Prompt 與版本。加上 `--pin-workspace` 後，伺服器忽略用戶端的根目錄切換、停用全域剪貼簿工具、限制受保護的版本並檢查內建敏感資訊模式。只讓可信任且有權讀取該資料夾內容的用戶端連線。

未固定路徑時，MCP Roots 可變更工作區。多根目錄新增 Prompt 時須指定目標。沒有 Roots 的用戶端須提供路徑，若需要沿用舊版的路徑快取，可明確加上 `--remember-workspace`。工具和 Skill 是否可用取決於所選的 Agent。

## 🔌 v0.3.0 重大更新：AI Agent 深度整合 (MCP)

**完整的 Model Context Protocol (MCP) 支援已可使用。** 徹底擺脫手動複製貼上——讓您的 AI 助手（Cursor, Copilot, Claude 等）透過原生工具直接管理您的提示詞。

### 🛡️ 標準 Skill 安全邏輯

QuickPrompt Skill 內建防呆與安全邏輯，確保 AI 在執行時穩定可靠：

1. **Layer 0: 連線閘門 (Connection Gate)** — 自動透過 `list_prompts` 測試連線。若 MCP 斷線，Agent 會立即觸發 HALT 煞車並詢問用戶是否降級處理。
2. **Layer 1: 標準 MCP 工具** — 提供 17 個工具，涵蓋 Prompt 的增刪改查、版本歷史與剪貼簿歷史。
3. **Layer 2: 安全驗證** — 在執行敏感操作前進行二次邏輯檢查，確保資料一致性。
4. **Layer 3: CLI 後備 (Fallback CLI)** — 當 MCP server 無法使用時，Agent 可切換呼叫內建的 `qp.bundle.js` 腳本直接操作資料庫。

### ⚙️ 多客戶端一鍵設定

針對主流 AI 工具提供一鍵產出設定。執行指令：`Quick Prompt: Show MCP Config` 即可開啟互動式面板。

| Cursor / Antigravity | GitHub Copilot / Cline | Kiro IDE / Claude Code |
| :------------------- | :--------------------- | :--------------------- |
| 支援 `${workspaceFolder}` 動態變數 | 絕對路徑綁定 | 直接產出 JSON 配置區塊 |

---

## ✨ 核心特色

### 🔌 AI Agent 強大武裝 (New!)

- **🔌 17 個 MCP 工具**：為 AI Agent 提供完整的 Prompt 管理工具箱。
- **🛡️ 行動決策樹**：確保 Agent 只在連線安全且邏輯通順時執行變更。
- **📦 CLI 後備腳本**：斷線時可改用內建腳本，放在 generated skill 資料夾內。
- **⚙️ 互動式設定面板**：輕鬆完成各類 AI 工具的環境配置。
- **🧠 Agent Skill**：執行 **Quick Prompt: Install Agent Skill**，選擇 **Auto Install (Recommended)** 安裝正式 skill。你也可以直接執行同一條安裝命令：

  ```bash
  npx skills add winterdrive/QuickPrompt
  ```

  只有在需要自行寫入指定 agent 的 skill/rule 檔案時，才選 **Generate Skill Files Manually**。

### 📚 提示詞管理 (Prompt Management)

- **自動標題**會擷取 Prompt 首句，也可自行設定 OpenAI 相容端點來調整標題。
- **🎯 極速搜尋**：按 `Alt+P` 搜尋 Prompt，按 Enter 直接複製。
- **🚀 快速新增**：選取文字按 `Alt+Shift+S` 立即新增。
- **✏️ 原生編輯**：像編輯一般檔案一樣編輯 Prompt，完整支援 VSCode 功能。

### 🕒 版本控制 (Version Control)

- **🕒 線性歷史**：每次儲存自動建立新版本。
- **📌 里程碑**：標記穩定版本或重要草稿。
- **⚖️ 差異比對**：視覺化檢視修改內容。

### 🔒 隱私保護 (Privacy Protection)

- **🔒 遮罩 Prompt**：右鍵點擊任一 Prompt → `Mask Prompt`，敏感資料立即替換為 Token（`[EMAIL-1]`、`[API-KEY-1]`…）。
- **🔓 解除遮罩**：右鍵 → `Unmask Prompt` 即時還原原始內容。
- **🔑 OS 加密儲存**：還原對照表存入 VS Code SecretStorage（OS Keychain），以系統加密形式持久保存，不以明文寫入任何檔案。

## 📸 操作截圖 (AI Generated)

### 介面總覽

![介面總覽](../assets/bottom_panel_overview.png)

*真實的底部控制面板視圖：剪貼簿歷史（左）與支援線性歷史紀錄的 Prompt 列表（右）*

### 快速搜尋功能

![快速搜尋](../assets/quick_search_demo.png)

*整合式的 Quick Pick 介面，一鍵搜尋你的暫存區與剪貼簿歷史*

## 🚀 快速開始

### 安裝後首次使用

1. 在 VSCode 中開啟任一專案資料夾
2. 擴充功能會自動在 `.vscode/prompts.json` 建立預設檔案
3. 按 `Alt+P`（Mac 使用 `Opt+P`）開始使用

### 基本操作

#### 方法一：快速搜尋（推薦）⚡

1. 按 `Alt+P` 開啟搜尋框
2. 輸入關鍵字篩選 Prompt
3. 按 `Enter` 複製到剪貼簿（自動增加使用次數）
4. 切換到任何地方（Copilot、Agent、瀏覽器等）按 `Ctrl+V` 貼上

#### 方法二：側邊欄操作 📋

1. 點擊活動列的 Quick Prompt 圖示（對話氣泡）
2. **My Prompts** 區塊：
    - 點擊任一 Prompt 即可複製
    - 右鍵點擊可上下移動
    - 行內按鈕：複製、釘選、編輯、刪除
3. **Clipboard History** 區塊：
    - 點擊即可複製
    - 點擊釘選圖示可轉為永久 Prompt

### 圖示說明

- 🔥：熱門（使用 >= 10 次）
- ⭐：常用（使用 >= 5 次）
- 📝：一般（使用 > 0 次）
- ⚪：未使用
- 📌：已釘選

## 📝 新增與編輯

### 新增 Prompt

#### 方法 1：從選取文字新增（最快）🚀

1. 在編輯器中選取一段文字
2. 右鍵選擇「Quick Add Prompt (Selection)」（或按 `Alt+Shift+S`）
3. 完成！自動生成標題並儲存

#### 方法 2：智慧新增模式 ⚡

1. 點擊側邊欄標題列的 **➕ 新增** 按鈕
2. 在輸入框中：
    - **自動模式**：直接貼上內容，按 Enter（自動生成標題）
    - **手動模式**：使用 `標題::內容` 格式
3. 完成！

#### 方法 3：從剪貼簿歷史

1. 在 Clipboard History 找到該項目
2. 點擊 **📌 釘選** 按鈕
3. 自動轉為永久 Prompt

### 編輯 Prompt

- 點擊 **✏️ 編輯** 按鈕開啟原生編輯器
- 像編輯一般檔案一樣修改內容
- 按 `Ctrl+S` 儲存
- 支援復原/重做 (Undo/Redo)、自動儲存、格式化文件

### 使用版本歷史 (最新功能)

1. **查看歷史**：在側邊欄展開任何 Prompt。
2. **比較**：點擊任何歷史版本開啟 **Diff View**。
3. **還原**：右鍵點擊版本並選擇 **套用版本** 來還原。
4. **里程碑**：將重要版本標記為里程碑（如 "v1.0 正式版"）。

## 🔒 隱私保護 – 使用指南

在內容送往任何 AI 模型前，先遮罩敏感資料。

### 操作流程

1. 新增含敏感資料的 Prompt — 側邊欄顯示**黃色盾牌**警示
2. 右鍵點擊 → **`Mask Prompt`**
3. 敏感值被替換為 `[EMAIL-1]`、`[API-KEY-1]` 等 Token；Prompt 顯示**綠色盾牌**
4. 複製或插入 Prompt — Agent 只會收到 Token，永遠看不到原始值
5. 右鍵 → **`Unmask Prompt`** 即時還原

> **安全模型**：還原對照表（Token → 原始值）存入 VS Code **SecretStorage**（macOS Keychain / Windows Credential Manager），永遠不寫入 `prompts.json` 或任何磁碟檔案。Unmask 僅限本機，切換電腦後無法還原已遮罩的 Prompt。

### 預設偵測規則

- Email 地址 → `[EMAIL-1]`
- 電話號碼 → `[PHONE-1]`
- API 金鑰（AWS、GitHub、OpenAI 等）→ `[API-KEY-1]`
- IP 位址 → `[IP-ADDRESS-1]`
- 私鑰 / 憑證 → `[PRIVATE-KEY-1]`
- 信用卡號 → `[CREDIT-CARD-1]` *(預設關閉)*

### 隱私相關設定

- `quickPrompt.privacy.enabled`：啟用/停用所有隱私功能（預設：`true`）
- `quickPrompt.privacy.patterns.email`：遮罩 Email（預設：`true`）
- `quickPrompt.privacy.patterns.phone`：遮罩電話（預設：`true`）
- `quickPrompt.privacy.patterns.apiKeys`：遮罩 API 金鑰（預設：`true`）
- `quickPrompt.privacy.patterns.ipAddress`：遮罩 IP 位址（預設：`true`）
- `quickPrompt.privacy.patterns.privateKey`：遮罩私鑰（預設：`true`）
- `quickPrompt.privacy.patterns.creditCard`：遮罩信用卡號（預設：`false`）

---

## ⚙️ 設定

### AI 功能設定

Quick Prompt 預設在本機擷取首句作為標題。若要將 Prompt 內容傳給 API 產生標題，請設定 `quickPrompt.ai.openaiCompatible.endpoint` 和 `quickPrompt.ai.openaiCompatible.model`，將 `quickPrompt.ai.provider` 設為 `openai-compatible`，並開啟 `quickPrompt.ai.enabled` 與 `quickPrompt.ai.features.titleGeneration`。兩個開關預設皆為 `false`，來源預設為 `none`。

通用版不含 Transformers.js。`local-qwen` 是獨立診斷版的實驗功能。沿用舊本機設定時，通用版會保留首句標題，不會自動改用 API。

### 剪貼簿設定

- `quickPrompt.clipboardHistory.enabled`: 啟用/停用自動追蹤（預設：`true`）
- `quickPrompt.clipboardHistory.maxItems`: 最大歷史紀錄數量（預設：`20`）
- `quickPrompt.clipboardHistory.minLength`: 最小內容長度（預設：`10`）

### 檔案位置

- **工作區模式**：`.vscode/prompts.json`（每個專案資料夾獨立，支援多工作區 Multi-root 分區管理）
- **備用模式**：如果沒有開啟工作區，會使用擴充功能目錄

### 快捷鍵

| 功能        | Windows/Linux | Mac           |
|-----------|---------------|---------------|
| 搜尋 Prompt | `Alt+P`       | `Opt+P`       |
| 從選取新增     | `Alt+Shift+S` | `Opt+Shift+S` |

## 💡 最佳實踐

1. **等待時排隊**：AI 開始跑長任務時，立刻打開 Quick Prompt，把接下來的想法記下來——別讓靈感溜走
2. **隨手捕捉**：看到值得留存的內容？選取後按 `Alt+Shift+S`，標題自動生成
3. **讓剪貼簿歷史當安全網**：放心複製，最近 20 筆複製記錄隨時可撈回（可透過 `maxItems` 調整上限）
4. **釘選常用片段**：把一次性剪貼簿項目一鍵升格為永久條目
5. **加入 Git**：提交 `.vscode/prompts.json`，讓整個團隊共享同一份可重用片段庫

## 🤝 推薦搭配

### 🗂️ VirtualTabs

**降低 AI 協作的認知負荷。**

**Quick Prompt** 讓你的思緒在 IDE 內保持整齊。搭配 **VirtualTabs** 讓工作區也同樣整齊。

- **Quick Prompt**：*AI 工作時*，捕捉你腦中正在想的事
- **VirtualTabs**：跨任何目錄，整理哪些檔案屬於哪個任務

在 [**VS Code Marketplace**](https://marketplace.visualstudio.com/items?itemName=winterdrive.virtual-tabs) | [**Open VSX Registry**](https://open-vsx.org/extension/winterdrive/virtual-tabs) 取得 VirtualTabs

### 🔁 Edo Tensei

**當需要搬動的不只是你的想法，而是整個 session 本身。**

Quick Prompt 幫你緩衝的是 session *之內*正在想的事。[Edo Tensei](https://github.com/Pain-Labs/Edo-Tensei) 則是在額度用盡或 agent 中途當機時，把 session *跨* IDE 搬過去。

在 [**VS Code Marketplace**](https://marketplace.visualstudio.com/items?itemName=Pain-Labs.edo-tensei) | [**Open VSX Registry**](https://open-vsx.org/extension/Pain-Labs/edo-tensei) 取得 Edo Tensei

---

## ❤️ 支持專案

如果您覺得這個擴充功能對您有幫助，歡迎小額贊助支持開發！

<a href="https://ko-fi.com/Q5Q41SR5WO"><img src="https://storage.ko-fi.com/cdn/kofi2.png?v=3" height="36" alt="ko-fi" /></a>

## 📄 授權

MIT License

---

**別再讓切換視窗吃掉你的靈感。** 🚀

*Made with ❤️ for developers who think faster than their agents run*
