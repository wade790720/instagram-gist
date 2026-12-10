# Instagram 整理師（instagram-gist）

[![version](https://img.shields.io/github/manifest-json/v/wade790720/instagram-gist?filename=public%2Fmanifest.json&label=version)](public/manifest.json)
[![Chrome 116+](https://img.shields.io/badge/Chrome-116%2B-4285F4?logo=googlechrome&logoColor=white)](#安裝)
[![license](https://img.shields.io/github/license/wade790720/instagram-gist)](LICENSE)

![Instagram 整理師：收藏的貼文自動分好類](docs/images/screenshot.png)

Chrome 擴充功能：把你的 IG 追蹤名單和收藏自動分類，再為每個收藏分類產生重點摘要。

名稱對照：repo 名稱是 `instagram-gist`，Chrome 線上應用程式商店的名稱是 Saved Organizer for Instagram，繁體中文是 Instagram 整理師。舊名稱是 IG Sorter（IG 分類器），程式內部代號 `ig-sorter` 沿用舊名，不要改。

## 目錄

- [背景](#背景)
- [安裝](#安裝)
- [使用方式](#使用方式)
- [已知限制](#已知限制)
- [開發](#開發)
- [問題回報](#問題回報)
- [授權](#授權)

## 背景

IG 收藏一多就找不到，追蹤名單也混在一起，IG 自己的收藏分類又要一則一則手動放。

這個擴充功能做三件事：

1. 用 Gemini 把追蹤和收藏分成主題（美髮、行銷、滑雪……）。
2. 用互追關係和 AI 判斷，把個人好友從追蹤名單拆出來，放進「好友」分類。
3. 為每個收藏分類寫重點摘要，每一點都連回原始貼文，不用再一則一則打開。

這個擴充功能免費提供給所有人使用，資料存在你這台電腦。分類和寫摘要時，貼文文字和帳號名稱會送到 Google Gemini，詳細內容見[隱私權政策](PRIVACY.md)。

## 安裝

需要：

| 項目 | 版本 / 說明 |
|---|---|
| Chrome（或其他 Chromium 瀏覽器） | 116 以上 |
| Instagram 帳號 | 在同一個瀏覽器登入 instagram.com |
| Gemini API key | 免費申請：<https://aistudio.google.com/apikey> |
| Node.js | 22 以上（建置用） |

步驟（約 5 分鐘）：

1. 下載這個專案並建置：
   ```bash
   git clone https://github.com/wade790720/instagram-gist.git
   cd instagram-gist
   npm install
   npm run build
   ```
2. Chrome 網址列輸入 `chrome://extensions`。
3. 打開右上角「開發人員模式」。
4. 按「載入未封裝項目」，選專案裡的 `dist` 資料夾。
5. 安裝後會自動打開擴充功能頁面，之後按工具列的圖示就能打開。第一次使用會出現三步引導，依序是填入 Gemini API key（會先驗證能不能用）、登入 Instagram 並同步、看第一批分類結果。分好後會有 4 步功能導覽，第一次打開「設定」也有 3 步，兩個都可以跳過，之後在「設定」按「重看導覽」再看一次。

## 使用方式

1. 按右上角的同步圖示，擴充功能會抓收藏、追蹤名單和粉絲名單，再用 Gemini 自動分類。
2. 用列表上方的分類按鈕篩選。分錯了就用每一列右邊的選單改，手動改過的之後不會被蓋掉。
3. 在「收藏」分頁點一個分類，按「產生摘要」。摘要每一點後面的 `[2][5]` 可以點，會打開原始貼文。

編輯與合併分類、改寫摘要、設定欄位、好友判斷和同步頻率等細節，見[使用說明](docs/usage.md)。

## 已知限制

| 限制 | 何時處理 |
|---|---|
| 摘要只讀文字說明和 IG 自動圖片描述，不讀 Reels 語音 | 接上 Brand Digest 的轉錄 |
| 每次同步最多讀約 1000 則收藏，更舊的抓不到，也不會偵測取消收藏 | 有需要再存下次的分頁位置 |
| 頭像和收藏圖片下載後不會更新（圖片約 20 到 30 MB，存在擴充功能的快取） | 有需要再加「重新下載圖片」 |
| 把「好友」分類改名後，下次重抓追蹤名單時，非手動歸類的好友會回到「好友」 | 有人需要再支援改名 |
| 提到信貸、質押、貸款的貼文不會寫進筆記，理財分類也一樣 | 有人需要再改成依分類設定 |
| 只能在電腦用 | 加 Cloudflare 同步後做手機網頁版 |
| IG 改內部 API 就會壞 | 壞了再修 `src/lib/ig.ts` 的 `igPage` |

## 開發

React + TypeScript + Vite，介面用 [shadcn/ui](https://ui.shadcn.com/)（Radix + Tailwind），視覺參考 Linear。

| 指令 | 用途 |
|---|---|
| `npm run dev` | 在一般瀏覽器開 `http://localhost:5173/app.html`，用假資料看介面，不用載入擴充功能 |
| `npm test` | 跑全部測試：分類邏輯、同步、Gemini、存檔 |
| `node scripts/stress.mjs all` | 先 build，再用假的 IG 和 Gemini 測 7,500 個追蹤的同步 |
| `npm run shots` | 用假資料產生商店截圖，存到 `../store-assets/instagram-gist/` 的新版本資料夾，不會覆蓋舊圖 |
| `npm run build` | 型別檢查（含測試檔）並輸出到 `dist/` |

| 檔案 | 用途 |
|---|---|
| `src/core.ts` | 純邏輯，不用 Chrome API，`src/core.test.ts` 測的就是它 |
| `src/lib/actions.ts` | 同步、分類、摘要、改分類等動作 |
| `src/lib/ig.ts` / `gemini.ts` | 抓 IG、呼叫 Gemini |
| `src/lib/store.ts` | 資料、畫面狀態、存檔 |
| `src/components/` | 頂端列、列表、摘要、設定，其中 `ui/` 是 shadcn 元件。`Sidebar.tsx` 的 `Sidebar` 目前沒有使用，保留給之後可能改回的側邊欄 |
| `src/background.ts` | 點工具列圖示時，打開或切到唯一的 app 分頁 |
| `public/` | `manifest.json` 和介面文字（`_locales/`），原樣複製到 `dist/` |

改完程式後，跑 `npm run build`，在 `chrome://extensions` 按擴充功能的重新整理鈕，再重新打開頁面。

## 問題回報

分錯類、同步失敗或有功能建議，請到 [GitHub Issues](https://github.com/wade790720/instagram-gist/issues) 開一則。歡迎送 pull request，送之前先跑 `npm test` 和 `npm run build`。

## 授權

[MIT](LICENSE)
