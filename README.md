# ChemEdit 繁體中文版（非官方）

在 Obsidian 裡畫化學結構、寫實驗紀錄、讀 Bruker NMR 圖譜的外掛，介面為台灣繁體中文。

> **這是非官方的衍生版本。** 原作是 **Ruzal Sitdikov** 的 [ChemEdit](https://github.com/ruzx/obsidian-chemedit)（GPL-3.0-or-later）。本版由 1.8.0（commit `9cc27b0`）修改而來，與原作者沒有合作關係，也未經原作者審閱。本版的問題請回報到[這裡](https://github.com/ttiipp123/chemedit-zh-tw/issues)，不要打擾原作者。想用官方版，請在 Obsidian 社群外掛搜尋 **ChemEdit**。
>
> *Unofficial Traditional Chinese (Taiwan) derivative of [ChemEdit](https://github.com/ruzx/obsidian-chemedit) by Ruzal Sitdikov, GPL-3.0-or-later. What was changed: [CHANGELOG.md](CHANGELOG.md).*

[安裝](#安裝) · [功能](#功能) · [NMR](#nmr) · [隱私](#隱私) · [已知限制](#已知限制) · [變更說明](CHANGELOG.md) · [授權](#來源與授權)

![在筆記裡檢視 ¹H 圖譜（合成測試資料）](docs/zh-tw/nmr-light.png)

## 安裝

只支援**電腦版** Obsidian 1.7.2 以上。外掛 ID 是 `chemedit-zh-tw`。

如果已安裝 ChemEdit 或 ChemEdit Universal，請先停用。它們使用相同的程式碼區塊，不能同時執行；本版偵測到時會停止載入並提醒你，不會改動筆記。

### 用 BRAT 安裝（可自動更新）

1. 在「設定 → 社群外掛」安裝並啟用 **BRAT**。
2. 執行命令「BRAT: Add a beta plugin for testing」。
3. 貼上 `ttiipp123/chemedit-zh-tw`，版本選 `0.1.0` 或 Latest，按「Add plugin」。
4. 到「設定 → 社群外掛」啟用「ChemEdit 繁中版（非官方）」。

### 手動安裝

1. 到 [Releases](https://github.com/ttiipp123/chemedit-zh-tw/releases/latest) 下載 `main.js`、`manifest.json`、`styles.css`。
2. 放進 `<你的儲存庫>/.obsidian/plugins/chemedit-zh-tw/`（資料夾要自己建立）。
3. 重新啟動 Obsidian，到「設定 → 社群外掛」啟用。

第一次使用建議先開一個測試儲存庫試用，並備份重要筆記。

## 功能

### 本版新增

- **台灣繁體中文介面**，預設啟用；設定裡可換回英文或其他語言。
- **Bruker 1D 圖譜**：匯入、檢視、標峰、積分與歸屬，見[下一節](#nmr)。
- **研究模板**：用選單插入實驗、NMR、文獻、批次四種模板。實驗模板只有一張理論投料表，下面依序是步驟、實際紀錄、TLC、NMR、歸屬證據與結論；實際用量和觀察留白給你填。
- **正式紀錄（PDF）** 改為中文，並印出 NMR 圖譜、數值表與檔案的 SHA-256。

### 沿用原作

- Ketcher 結構與反應編輯器；可開啟 ChemDraw（`.cdx`、`.cdxml`）、Molfile、SDF 等檔案。
- 實驗紀錄簿：投料表自動計算質量、當量與產率，列出每個數值的算式；可鎖定實驗，並匯出 `.eln`。
- 化合物、庫存、訂單、設備、狀態看板、合成地圖、計算器與 NMR 預測。

操作教學請看原作者的[使用指南](https://ruzx.github.io/chemedit-guide/ketcher/)（有英文與簡體中文等版本）。

## NMR

![四種研究模板](docs/zh-tw/templates.png)

**匯入**：打開筆記，執行「匯入 Bruker 1D NMR（唯讀）」，選 TopSpin 的資料集資料夾或 `.zip`。能用的是**已在 TopSpin 處理過的一維圖譜**（`pdata/<PROCNO>/1r` 與 `procs`）。原始資料夾只讀不寫；外掛把所需檔案原封不動打包成一個 `.bruker.zip` 放進儲存庫，圖譜從這個檔案讀取。

**檢視與標註**

- ppm 軸由大到小；拖曳放大、按兩下顯示全圖、`Ctrl/Cmd + 滾輪` 縮放，也能用鍵盤操作。
- 手動標峰、拖曳積分、選一個訊號當積分基準。工具會提出多重性與 *J*（Hz），請自行確認。
- 訊號可對應結構上的原子，也可寫備註和 `[[筆記連結]]`。
- 溶劑、頻率、溫度、EXPNO、PROCNO 由檔案帶入；檔案沒有的欄位顯示「未確認」，手動輸入的會加註。

**不會替你做的事**：不猜結構；不自動填 H 數；¹³C 積分不換算成 H 數，也不歸一化。「自動找出候選訊號」的結果標為「自動」，由你確認。

**TopSpin 原圖**：「插入原始圖譜」可放入 TopSpin 匯出的 PDF、PNG、SVG。檔案不經修改，筆記會記下 SHA-256。

**匯出**：訊號表 CSV、全圖數據點 CSV、向量 SVG。SVG 註明是重繪圖，並非 TopSpin 原圖。本外掛**不產生** TopSpin 原生格式。

## 隱私

沒有帳號，也沒有遙測；NMR 資料與計算都在你的電腦上處理。

只有查詢會連網：開啟「線上查詢」時，你查的名稱、CAS 或結構會送到 PubChem、NCI/CACTUS 或 OPSIN。這項沿用原作，**預設開啟**，可在設定關閉；設定裡的「送出到網路的內容」會列出每次請求。「分享連結」會打開原作者的網頁檢視器，實驗內容放在網址 `#` 之後，不會送到伺服器，但拿到連結的人都看得到。

## 已知限制

- **NMR 只用合成資料驗證過**（¹H、¹³C、³¹P），還沒用真實儀器檔案測試，也沒有把 `.bruker.zip` 放回 TopSpin 開啟驗證。請先拿幾張熟悉的圖譜比對化學位移與積分。
- 不支援 2D 圖譜，也不能處理只有 FID 的資料；沒有相位、基線校正或重新定標，請先在 TopSpin 完成。虛部 `1i` 會一併保存，但不顯示。
- 積分是範圍內的直接加總，不做基線校正，重疊峰無法分開。
- Ketcher 視窗中環狀模板與元素按鈕的滑鼠提示仍是英文（寫死在 Ketcher 內）。
- 投料表自動產生的實驗段落是英文，方便用於論文；`.eln` 檔內的欄位也保留英文。
- 研究模板只有中文。日文、西班牙文、印地文、簡體中文介面仍可用，但本版新增的文字會顯示英文。
- 不支援手機與平板。`main.js` 約 44 MB，啟動會稍慢。
- 鎖定與正式紀錄用來防止誤改和追查變更，並非經認證的 GLP 或 21 CFR Part 11 紀錄。
- ChemDraw 與 Mnova 檔案不保證完整讀寫，請保留原檔。

## 自行建置

需要 Node.js 22。

```bash
npm ci
npm test            # NMR、筆記相容性與繁中字串稽核
npm run typecheck   # 上游程式原有 22 個型別錯誤，本版沒有增加
npm run build       # 產生 main.js、styles.css
npm run release     # 產生 dist/ 內的發行檔、SHA256SUMS.txt 與 zip
```

NMR 與模板的程式在 `nmrlab/`，翻譯在 `universal/i18n/zh-TW.json` 與 `ketcher-lang/zh-TW.json`。發現用語不自然，歡迎回報。

## 來源與授權

- 原作：[ChemEdit](https://github.com/ruzx/obsidian-chemedit)，© 2026 Ruzal Sitdikov，GPL-3.0-or-later。
- 本版：同樣以 [GPL-3.0-or-later](LICENSE) 發布，完整原始碼就在這個儲存庫；修改內容見 [CHANGELOG.md](CHANGELOG.md)。
- 打包的元件（Ketcher、React、OpenChemLib 等）各有授權，見 [THIRD-PARTY.md](THIRD-PARTY.md)。
- 原作者感謝的專案：[Chem](https://github.com/Acylation/obsidian-chem)、[Ketcher 外掛](https://github.com/yuleicul/obsidian-ketcher)、[Ketcher](https://github.com/epam/ketcher)、[SmilesDrawer](https://github.com/reymond-group/smilesDrawer)、[OpenChemLib](https://github.com/Actelion/openchemlib)，以及提出詳細建議的 Alexei195。
- 若用於研究，請引用原作，見 [CITATION.cff](CITATION.cff)。
- 本版翻譯與新增程式由 AI（Claude）協助撰寫。

本外掛不在 Obsidian 官方社群目錄。Obsidian 要求衍生版上架須有原作者的書面同意，本版尚未取得。

TopSpin 與 Bruker、ChemDraw、Mnova 是各公司的商標，僅用來說明可開啟的檔案；本專案與這些公司無關。本軟體不提供任何擔保。
