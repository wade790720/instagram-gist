# 開發

[回到 README](../README.md)

## 從原始碼安裝

需要 Node.js 22 以上。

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

## 技術與指令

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

## 已知限制與處理計畫

| 限制 | 何時處理 |
|---|---|
| 摘要只讀文字說明和 IG 自動圖片描述，不讀 Reels 語音 | 接上 Brand Digest 的轉錄 |
| 每次同步最多讀約 1000 則收藏，更舊的抓不到，也不會偵測取消收藏 | 有需要再存下次的分頁位置 |
| 頭像和收藏圖片下載後不會更新（圖片約 20 到 30 MB，存在擴充功能的快取） | 有需要再加「重新下載圖片」 |
| 把「好友」分類改名後，下次重抓追蹤名單時，非手動歸類的好友會回到「好友」 | 有人需要再支援改名 |
| 提到信貸、質押、貸款的貼文不會寫進筆記，理財分類也一樣 | 有人需要再改成依分類設定 |
| 只能在電腦用 | 加 Cloudflare 同步後做手機網頁版 |
| IG 改內部 API 就會壞 | 壞了再修 `src/lib/ig.ts` 的 `igPage` |

## 送 pull request

歡迎送 pull request，送之前先跑 `npm test` 和 `npm run build`。
