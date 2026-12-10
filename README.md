# 台北大巨蛋 · 五月天現場漫遊

這是以 Three.js 製作的第一人稱瀏覽器 3D 場景。場館幾何、材質、看台座椅、屋頂桁架、演唱會舞台、音效與漫遊控制分在 src/ 各模組中，沒有 Blender 專案或大型本機套件。

## 專案結構

- src/main.js：場景、燈光、渲染與動畫。
- src/world/：場館、座椅、屋頂、舞台、人群和樓梯；src/world/layout.js 集中存放依真實資料換算的尺寸。
- src/controls/walker.js：第一人稱漫遊與樓層快速移動。
- src/audio.js、src/ui.js：合成環境音與操作介面。
- server.mjs、start.bat：免 npm 安裝的本機啟動器。

## 開啟

1. 電腦需安裝 Node.js。
2. 雙擊 start.bat，或在此資料夾執行 node server.mjs --open。
3. 頁面會在 http://127.0.0.1:4173 開啟。Three.js 從 jsDelivr 載入，因此初次使用需要網路；不會下載到 C:。

## 漫遊

- 點「進入演唱會」後，點畫面即可鎖定滑鼠；按 Esc 釋放。若瀏覽器不支援鎖定，可直接拖動畫面環視。
- W A S D 走路、按住 Shift 跑、C / Ctrl 蹲伏、Space 跳躍；滑鼠環視。
- 靠近舞台桁架梯時按住 E，配合 W / S 攀爬；Space 可蹬離。只有帶有梯架的指定牆面能攀，其他牆體會阻擋。
- 標準映射手柄：左搖桿移動、右搖桿環視、A / × 跳、B / ○ 蹲、L3 跑、LB / L1 攀；按 A / × 也能從開場進入。
- 手機使用畫面下方方向鍵和「跑／蹲／跳／攀」按鈕；右上角可開關合成環境音。人群刻意不設碰撞，方便穿行。

## 場館依據

- [遠雄大巨蛋官方樓層與座位圖](https://www.farglorydome.com.tw/park-detail/map/)
- [台北大巨蛋室內照片（台北市政府，Wikimedia Commons）](https://commons.wikimedia.org/wiki/File:Interior_of_Taipei_Dome_20231118_01.jpg)
- [Archasia / Populous 專案介紹與屋頂結構說明](https://www.archasia.asia/en/projects/taipeidome)

## 還原依據與尺寸

- 平面：直接量測官方「臺北大巨蛋體育館座位圖」（按比例繪製，外輪廓 168 × 227 m，與 OpenStreetMap 建物輪廓一致）。每 3° 取一條射線，記下場地牆與下層、中層、VIP、上層看台外緣的距離，寫進 `src/world/layout.js` 的 PROFILE 表，所以場地是棒球場的扇形，各層看台的深度隨方位改變：外野與兩側較淺，本壘後方最深，上層只在本壘一側。
- 看台：場景約 2.89 萬席，座椅在兩條走道之間的區塊裡逐排置中、等距（0.5 m）排列，每張椅子正對本排前方；官方座位圖圖例列出 34,855 席（下層 17,124、中層 14,063、VIP 1,416、上層 L4 2,252）。圖上橘色上層其實分兩圈：內圈 4xx 區是 L4，外圈 5xx 區的席數圖例沒有列，加上去才接近常說的約 4 萬席，所以場景上層比 2,252 多是正常的；座椅為 KOTOBUKI 黑灰白不規則混色。外野的下層只有 2–7 m 深，所以主走道在外野改走到下層後方，讓前排能貼近場地牆。場地在街道層下方 10.5 m（中央社 2023-11-18），下層看台（B1）一路升到街道層的主走道，所以主走道在內野定在 10.5 m。外野高度用 Commons 場內照（2023-11-18）以 30.72 m 主螢幕當比例尺量出：場地牆約 3.4 m、外野走道約 7 m、中層從約 9.6 m 開始，所以主走道從兩側的 10.5 m 平順降到外野的 7 m；上層起點約 25.2 m、每排級高和兩側看台的高度仍是估算。屋頂最高點距場地 74.5 m（WBSC）。
- 屋頂：白色雙向斜交格狀桁架、張力環與沿屋簷的燈具環。屋簷呈馬鞍形，兩端約 60 m（照片量測）、兩側約 54 m。外圈是淺灰色外牆，中外野上方掛 30.72 × 17.28 m 主螢幕，主螢幕底邊約 35 m；左右外野各一面 11 × 6 m 螢幕，掛在外野走道上方的低處。
- 舞台參考五月天《5525 回到那一天》2025 台北大巨蛋場，並對照 Wikimedia Commons 上 2025-06-28 的兩張現場照：主舞台約 125 m，由五面寬幅 LED 螢幕組成（中間是 LOGO，兩側是即時畫面）。螢幕尺寸用官方的 3,322 片 LED 板反推：照片量得單面寬高比約 2.1:1、間隙約 0.135 倍寬，五面加四個間隙共 125 m，所以單面約 22.6 × 10.75 m（共約 1,215 m²，每片約 0.37 m²）。螢幕上方約 0.37 個螢幕高處是一排暖色燈泡，嵌著紅、黃、桃紅、藍、綠五顆彩色 LED 球；內場上空高處吊著另外五顆 3 m LED 球（共 10 球）；屋頂中央吊著大型燈架和延遲音響。另有延伸台與 STAGE B（照片上是邊長約 13 m、高約 1.6 m、四邊有燈條的方台）、內場的 FOH 控台、紅色跑車。整片屋頂桁架被藍紫色燈光打亮；應援棒是統一控制的白藍色粗管。整體亮度與色調是把 100° 視角的場景截圖和 Commons 現場照分成八條水平帶比較平均 RGB 後調整的：外牆被打成淡紫色、空氣帶紫色煙霧，前方桁架另有三盞泛光燈照兩側看台與場地後段。舞台背靠中外野牆，後方留約 11 m 後台。官方未公布的尺寸（舞台深度、桁架高度、延伸台長度）是依場地比例估算。
- 資料來源：[官方座位圖](https://www.farglorydome.com.tw/park-detail/map/)、[Commons 現場照 1](https://commons.wikimedia.org/wiki/File:Mayday_Taipei_Dome_Concert.jpg)、[Commons 現場照 2](https://commons.wikimedia.org/wiki/File:Mayday_5525_Taipei_Dome_-_Party_Animal_20250628.jpg)、[Commons 場內照](https://commons.wikimedia.org/wiki/File:Interior_of_Taipei_Dome_20231118_02.jpg)、[WBSC](https://www.wbsc.org/en/news/taipei-dome-completes-successful-test-event-ready-for-grand-opening-for-asian-baseball-championship)、[中文維基百科](https://zh.wikipedia.org/wiki/臺北大巨蛋)、[相信音樂官方新聞](https://www.bin-music.com.tw/news/2171)、[Vocus 現場心得](https://vocus.cc/article/67769254fd89780001f44e4d)。

本場景是依公開照片和座位圖製作的粉絲向視覺模擬，並非官方數位孿生；演唱會畫面、人物與音效皆為原創模擬，不含五月天官方影片或錄音。
