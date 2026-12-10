# Instagram 整理師

[![version](https://img.shields.io/github/manifest-json/v/wade790720/instagram-gist?filename=public%2Fmanifest.json&label=version)](public/manifest.json)
[![Chrome 116+](https://img.shields.io/badge/Chrome-116%2B-4285F4?logo=googlechrome&logoColor=white)](#安裝)
[![license](https://img.shields.io/github/license/wade790720/instagram-gist)](LICENSE)

Chrome 擴充功能：把你的 IG 追蹤名單和收藏自動分類，再為每個收藏分類產生重點摘要。

## 目錄

- [背景](#背景)
- [安裝](#安裝)
- [使用方式](#使用方式)
- [已知限制](#已知限制)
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

| 項目 | 說明 |
|---|---|
| Chrome（或其他 Chromium 瀏覽器） | 116 以上 |
| Instagram 帳號 | 在同一個瀏覽器登入 instagram.com |
| Gemini API key | 免費申請：<https://aistudio.google.com/apikey> |

1. 到 [Chrome 線上應用程式商店](https://chromewebstore.google.com/detail/saved-organizer-for-insta/fnaobepdfimhnbikpjfllkdkdfjpocbh)按「加到 Chrome」。
2. 安裝後會自動打開擴充功能頁面，之後按工具列的圖示就能打開。第一次使用會出現三步引導，依序是填入 Gemini API key（會先驗證能不能用）、登入 Instagram 並同步、看第一批分類結果。分好後會有 4 步功能導覽，第一次打開「設定」也有 3 步，兩個都可以跳過，之後在「設定」按「重看導覽」再看一次。

## 使用方式

1. 按右上角的同步圖示，擴充功能會抓收藏、追蹤名單和粉絲名單，再用 Gemini 自動分類。
2. 用列表上方的分類按鈕篩選。分錯了就用每一列右邊的選單改，手動改過的之後不會被蓋掉。
3. 在「收藏」分頁點一個分類，按「產生摘要」。摘要每一點後面的 `[2][5]` 可以點，會打開原始貼文。

編輯與合併分類、改寫摘要、設定欄位、好友判斷和同步頻率等細節，見[使用說明](docs/usage.md)。

## 已知限制

- 摘要只讀文字說明和 IG 自動產生的圖片描述，不讀 Reels 的語音。
- 每次同步最多讀約 1000 則收藏，更舊的抓不到，也不會偵測這些貼文是否已取消收藏。
- 頭像和收藏圖片下載後不會更新，圖片約占 20 到 30 MB。
- 把「好友」分類改名後，下次重抓追蹤名單時，不是你手動歸類的好友會回到「好友」。
- 提到信貸、質押、貸款的貼文不會寫進摘要，理財分類也一樣。
- 只能在電腦上用。
- Instagram 改版後，同步可能暫時失效，要等擴充功能更新。

## 問題回報

分錯類、同步失敗或有功能建議，請到 [GitHub Issues](https://github.com/wade790720/instagram-gist/issues) 開一則。想從原始碼安裝或參與開發，見[開發說明](docs/development.md)。

## 授權

[MIT](LICENSE)
