// Notes for research, chosen from a menu. Headings are bilingual on purpose: the buttons (Step, TLC, Photo, Attach) and the
// lock of finished experiments look for the English names. The lock finds them in the original ChemEdit too.
// Amounts, observations and results are left empty: only what was planned or measured belongs there.
import type { ElnData } from "../universal/chem/eln";
import { elnYaml } from "../universal/plugin/eln";
import { isoDate } from "../universal/plugin/dates";

export type NoteKind = "experiment" | "nmr" | "literature" | "batch";
const front = (tags: string, date: string, more = "") => `---\ntags: [${tags}]\ndate: ${date}\n${more}---\n\n`;

const TLC = `| 時間 | 展開劑（v/v） | 樣品與 Rf | 顯色 | 判讀 |
|---|---|---|---|---|
|  |  |  |  |  |`;
const EVIDENCE = `| 結論 | 支持的證據（圖譜編號、訊號） | 限制與尚待確認 |
|---|---|---|
|  |  |  |`;

/** One charge table (theory) on top, the steps below it, then what was really done, and all analyses of the batch in the same note. */
export function experimentBody(code: string, date: string, data: ElnData): string {
  const block = "```eln\n" + elnYaml({ code, date, status: "Planned", ...data }).replace(/\n$/, "") + "\n```";
  return `## 理論投料表（Charge table）
${block}

%% 全筆記只用這一張投料表，數值是計畫量。實際秤取的量寫在「實際紀錄」。 %%

## 實驗步驟（Procedure）
1. 

## 實際紀錄（Actual record）
| 時間 | 實際操作與實際用量 | 觀察到的現象 | 與計畫的差異 |
|---|---|---|---|
|  |  |  |  |

## 後處理與純化（Work-up/Purification）
1. 

## 分析數據（Analytical Data）
### TLC
${TLC}

### NMR
%% 把游標放在這裡，按 Ctrl/Cmd+P，執行「匯入 Bruker 1D NMR」或「插入原始圖譜」。 %%

### 訊號歸屬、證據與限制
${EVIDENCE}

## 結論（Conclusion）
- 產量與產率：
- 是否達成目的：
- 下一步：
`;
}
export const experimentNote = (code: string, date: string, data: ElnData) => `${front("experiment", date, `project: ${data.project ?? ""}\nstatus: Planned\n`)}${experimentBody(code, date, data)}`;

const nmr = (batch: string) => `## NMR 圖譜紀錄（Analytical Data）
- 批次：${batch}
- 樣品來源與狀態：
- 化合物或暫定結構：

### 圖譜清單
| 編號 | 核種 | 溶劑 | 頻率 | 溫度 | EXPNO／PROCNO | 用途 |
|---|---|---|---|---|---|---|
| 圖譜 1 |  |  |  |  |  |  |
| 圖譜 2 |  |  |  |  |  |  |

### 圖譜 1
%% 游標放在這裡，執行「匯入 Bruker 1D NMR」或「插入原始圖譜」。每張圖譜用自己的小標題。 %%

- 觀察：

### 圖譜 2

- 觀察：

### 訊號歸屬、證據與限制
${EVIDENCE}
`;

const literature = () => `## 文獻資料（Reference）
- 標題：
- 作者：
- 期刊、年份、頁碼：
- DOI：
- 查閱日期：${isoDate()}

## 反應與條件（Reaction）
| 項目 | 文獻記載 | 出處（頁碼、SI 編號） |
|---|---|---|
| 起始物與當量 |  |  |
| 溶劑與濃度 |  |  |
| 溫度與時間 |  |  |
| 後處理與純化 |  |  |
| 產率 |  |  |

## 文獻圖譜數據（Reported data）
| 核種 | 頻率與溶劑 | 文獻數據 | 出處 |
|---|---|---|---|
|  |  |  |  |

## 與本研究的差異
- 

## 可信度與限制
- 文獻明確寫出：
- 我的推論：
- 尚未查證：

## 相關實驗
- [[ ]]
`;

const batch = (id: string) => `## 批次資料（Batch）
- 批次編號：${id}
- 目標化合物：
- 目的：

## 批次內的實驗
| 實驗 | 變因 | 實際規模 | 實際產量 | 產率 | 備註 |
|---|---|---|---|---|---|
| [[ ]] |  |  |  |  |  |

## 分析數據（Analytical Data）
### TLC
${TLC}

### NMR
%% 游標放在這裡，執行「匯入 Bruker 1D NMR」。同一批次的圖譜放在一起，每張都會標示 EXPNO。 %%

### 批次比較
| 樣品 | 純度證據 | 主要雜質 | 判斷 |
|---|---|---|---|
|  |  |  |  |

### 證據與限制
${EVIDENCE}

## 結論（Conclusion）
- 
`;

export function noteBody(kind: NoteKind, name: string, data: ElnData = { reactants: [], products: [] }): string {
  return kind === "experiment" ? experimentBody(name, isoDate(), data) : kind === "nmr" ? nmr(name) : kind === "literature" ? literature() : batch(name);
}
export function newNote(kind: NoteKind, name: string): string {
  return kind === "experiment" ? experimentNote(name, isoDate(), { reactants: [], products: [] }) : front(kind === "nmr" ? "nmr" : kind, isoDate(), kind === "literature" ? "doi: \n" : "") + noteBody(kind, kind === "literature" ? "" : name);
}
