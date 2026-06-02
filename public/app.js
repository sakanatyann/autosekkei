const aiInput = document.querySelector("#aiInput");
const fileInput = document.querySelector("#fileInput");
const formatInput = document.querySelector("#formatInput");
const formatSampleButton = document.querySelector("#formatSampleButton");
const saveFormatButton = document.querySelector("#saveFormatButton");
const enhanceButton = document.querySelector("#enhanceButton");
const sampleButton = document.querySelector("#sampleButton");
const clearButton = document.querySelector("#clearButton");
const engineStatus = document.querySelector("#engineStatus");
const resultTitle = document.querySelector("#resultTitle");
const resultSummary = document.querySelector("#resultSummary");
const emptyState = document.querySelector("#emptyState");
const coverageView = document.querySelector("#coverageView");
const flowsView = document.querySelector("#flowsView");
const scenariosView = document.querySelector("#scenariosView");
const warningsView = document.querySelector("#warningsView");
const coverageTable = document.querySelector("#coverageTable");
const flowsOutput = document.querySelector("#flowsOutput");
const scenariosTable = document.querySelector("#scenariosTable");
const warningsOutput = document.querySelector("#warningsOutput");
const copyButton = document.querySelector("#copyButton");
const downloadTxtButton = document.querySelector("#downloadTxtButton");
const downloadCsvButton = document.querySelector("#downloadCsvButton");
const tabs = [...document.querySelectorAll(".tab")];

let currentResult = null;
let activeTab = "coverage";

const sampleAiResponse = `ECサイト注文管理システム
担保票・シナリオフロー・シナリオテスト設計書

2. 担保表

| ID | 分類 | 担保項目 | 仕様書の根拠 | 担保条件 | リスク | 優先度 | 状態 |
|---|---|---|---|---|---|---|---|
| TB-001 | 商品検索 | 条件未指定時の初期表示 | 条件なしの場合は新着順で直近100件を表示する | 条件なし検索で新着順100件が表示されること | 初期表示不備 | 中 | 未レビュー |
| TB-002 | 商品検索 | 価格帯の上下関係 | 下限金額は上限金額以下でなければならない | 下限 > 上限の場合は検索できないこと | 誤った価格検索 | 高 | 未レビュー |
| TB-003 | カート追加 | 在庫0商品の追加不可 | 在庫が0の商品はカートに追加できない | 在庫0商品は追加できないこと | 在庫切れ販売 | 高 | 未レビュー |

3. シナリオフロー

FLOW-001 商品検索 価格帯異常系
利用者でログインする -> 商品検索画面を開く -> 下限金額と上限金額を入力する -> 検索ボタンをクリックする -> エラーを確認する
関連担保ID: TB-002

FLOW-002 カート追加 在庫制約
利用者でログインする -> 商品詳細画面を開く -> 数量を入力する -> カートに追加ボタンをクリックする -> エラー表示とカート未更新を確認する
関連担保ID: TB-003

4. シナリオテスト設計書

| ID | 紐づく担保ID | フローID | シナリオ名 | 前提条件 | 手順 | 期待結果 | テストデータ | 確認場所 | 優先度 |
|---|---|---|---|---|---|---|---|---|---|
| SCN-001 | TB-002 | FLOW-001 | 価格帯の下限が上限より大きい場合は検索できない | 利用者が商品検索画面を利用できる | 1. 商品検索画面を開く<br>2. 下限金額に「5000」を入力する<br>3. 上限金額に「3000」を入力する<br>4. 検索ボタンをクリックする<br>5. エラーメッセージを確認する | 下限金額は上限金額以下で入力する旨のエラーが表示される | 下限=5000、上限=3000 | 商品検索画面 | 高 |
| SCN-002 | TB-003 | FLOW-002 | 在庫0の商品はカートに追加できない | 商品Bの在庫数が0である | 1. 商品Bの詳細画面を開く<br>2. 数量に「1」を入力する<br>3. カートに追加ボタンをクリックする<br>4. エラーメッセージを確認する<br>5. カート画面を開く | 商品Bがカートに表示されない | 商品B、在庫=0、数量=1 | 商品詳細画面、カート画面 | 高 |`;

const sampleFormat = `会社別フォーマット名: A社_結合テスト設計標準

担保票の列:
- No
- 大分類
- 中分類
- 機能名
- 担保観点
- 仕様書根拠
- 確認内容
- 正常/異常/境界/権限
- 優先度
- レビュー状態
- 備考

シナリオテスト設計書の列:
- シナリオID
- 関連担保No
- 業務フロー
- テスト観点
- 前提条件
- 操作手順
- 入力データ
- 期待結果
- 確認画面/確認DB
- 優先度
- 備考

補強ルール:
- 担保票に存在するIDがシナリオ設計書に出ていない場合は警告する
- 手順が「画面を開く」「入力する」「確認する」だけの場合は抽象的として警告する
- 仕様書に根拠がない推測は「要確認」にする`;

function normalizeNewlines(text) {
  return text.replace(/\r/g, "").trim();
}

function extractSection(text, keywords, stopKeywords) {
  const sectionKeywords = ["担保票", "担保表", "シナリオフロー", "シナリオテスト", "シナリオ設計", "要確認"];
  const lines = normalizeNewlines(text).split("\n");
  const start = lines.findIndex((line) => {
    const hitCount = sectionKeywords.filter((keyword) => line.includes(keyword)).length;
    return hitCount <= 1 && keywords.some((keyword) => line.includes(keyword));
  });
  if (start === -1) return "";

  const rest = lines.slice(start);
  const stop = rest.slice(1).findIndex((line) => {
    const looksLikeHeading = /^\s*(?:#{1,6}\s*)?(?:\d+[.)．]\s*)?\S+/.test(line);
    const hitCount = sectionKeywords.filter((keyword) => line.includes(keyword)).length;
    return looksLikeHeading && hitCount <= 1 && stopKeywords.some((keyword) => line.includes(keyword));
  });

  return (stop === -1 ? rest : rest.slice(0, stop + 1)).join("\n").trim();
}

function extractIds(text, prefixPattern) {
  return [...new Set((text.match(prefixPattern) || []).map((id) => id.toUpperCase()))];
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function normalizeCell(value) {
  return value
    .replaceAll("<br>", "\n")
    .replaceAll("<br/>", "\n")
    .replaceAll("<br />", "\n")
    .trim();
}

function parseMarkdownTable(sectionText) {
  const rows = sectionText
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.startsWith("|") && line.endsWith("|"))
    .filter((line) => !/^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?$/.test(line));

  if (rows.length === 0) return null;

  const cells = rows.map((line) =>
    line
      .slice(1, -1)
      .split("|")
      .map((cell) => normalizeCell(cell))
  );

  return {
    headers: cells[0],
    body: cells.slice(1)
  };
}

function renderMarkdownTable(tableElement, sectionText, fallbackLabel) {
  const parsed = parseMarkdownTable(sectionText);
  if (!parsed) {
    tableElement.innerHTML = `<tbody><tr><td>${escapeHtml(fallbackLabel)}</td></tr><tr><td><pre>${escapeHtml(sectionText)}</pre></td></tr></tbody>`;
    return;
  }

  tableElement.innerHTML = `
    <thead>
      <tr>${parsed.headers.map((header) => `<th>${escapeHtml(header)}</th>`).join("")}</tr>
    </thead>
    <tbody>
      ${parsed.body
        .map(
          (row) => `<tr>${parsed.headers
            .map((_, index) => `<td>${escapeHtml(row[index] || "").replaceAll("\n", "<br>")}</td>`)
            .join("")}</tr>`
        )
        .join("")}
    </tbody>
  `;
}

function sectionOrFallback(text, section, label) {
  if (section) return section;
  return `${label}がAI返答から見つかりませんでした。`;
}

function buildWarnings(aiText, coverage, flows, scenarios, companyFormat) {
  const warnings = [];
  const coverageIds = extractIds(coverage, /\b(?:TB|VP)-\d{3,}\b/gi);
  const scenarioCoverageIds = extractIds(scenarios, /\b(?:TB|VP)-\d{3,}\b/gi);
  const scenarioIds = extractIds(scenarios, /\b(?:SCN|ST)-\d{3,}(?:-\d{2,})?\b/gi);
  const flowIds = extractIds(flows, /\bFLOW-\d{3,}\b/gi);
  const scenarioFlowIds = extractIds(scenarios, /\bFLOW-\d{3,}\b/gi);
  const missingScenarioIds = coverageIds.filter((id) => !scenarioCoverageIds.includes(id));
  const missingFlowIds = flowIds.filter((id) => !scenarioFlowIds.includes(id));
  const abstractPatterns = [
    "対象画面を開く",
    "必要な入力項目",
    "有効な値",
    "任意の値",
    "テストデータを入力",
    "実行する"
  ];
  const abstractLines = scenarios
    .split("\n")
    .filter((line) => abstractPatterns.some((pattern) => line.includes(pattern)))
    .slice(0, 12);

  if (!coverage.trim()) warnings.push("担保票セクションが見つかりません。AI返答に「担保票」または「担保表」の見出しを入れてください。");
  if (!flows.trim()) warnings.push("シナリオフローセクションが見つかりません。AI返答に「シナリオフロー」の見出しを入れてください。");
  if (!scenarios.trim()) warnings.push("シナリオテスト設計書セクションが見つかりません。AI返答に「シナリオテスト設計書」の見出しを入れてください。");
  if (coverageIds.length === 0) warnings.push("担保IDが見つかりません。TB-001 または VP-001 のようなIDで採番してください。");
  if (scenarioIds.length === 0) warnings.push("シナリオIDが見つかりません。SCN-001 または ST-001 のようなIDで採番してください。");
  if (missingScenarioIds.length > 0) {
    warnings.push(`担保票にあるがシナリオ設計書に紐づいていないID: ${missingScenarioIds.join(", ")}`);
  }
  if (missingFlowIds.length > 0) {
    warnings.push(`シナリオフローにあるがシナリオ設計書に紐づいていないフローID: ${missingFlowIds.join(", ")}`);
  }
  if (abstractLines.length > 0) {
    warnings.push("手順が抽象的な可能性があります。以下の行は、画面名、入力値、ボタン名、期待結果まで具体化してください。");
    abstractLines.forEach((line) => warnings.push(`- ${line.trim()}`));
  }
  if (companyFormat && !aiText.includes("優先度")) {
    warnings.push("会社別フォーマットでは優先度列が必要ですが、AI返答内に優先度が見つかりません。");
  }
  if (warnings.length === 0) warnings.push("大きな不足は見つかりませんでした。担保ID、フローID、手順粒度は目視レビューしてください。");

  return [
    "不足・警告",
    "",
    `担保ID数: ${coverageIds.length}`,
    `シナリオID数: ${scenarioIds.length}`,
    `フローID数: ${flowIds.length}`,
    "",
    ...warnings
  ].join("\n");
}

function enhanceAiResult() {
  const aiText = normalizeNewlines(aiInput.value);
  if (aiText.length < 20) {
    resultSummary.textContent = "AIの返答を20文字以上貼り付けてください。";
    return;
  }

  const coverage = extractSection(aiText, ["担保票", "担保表"], ["シナリオフロー", "シナリオテスト", "シナリオ設計", "要確認"]);
  const flows = extractSection(aiText, ["シナリオフロー"], ["担保票", "担保表", "シナリオテスト", "シナリオ設計", "要確認"]);
  const scenarios = extractSection(aiText, ["シナリオテスト", "シナリオ設計書"], ["担保票", "担保表", "シナリオフロー", "要確認"]);
  const warnings = buildWarnings(aiText, coverage, flows, scenarios, formatInput.value.trim());

  currentResult = {
    coverage: sectionOrFallback(aiText, coverage, "担保票"),
    flows: sectionOrFallback(aiText, flows, "シナリオフロー"),
    scenarios: sectionOrFallback(aiText, scenarios, "シナリオ設計書"),
    warnings
  };

  renderMarkdownTable(coverageTable, currentResult.coverage, "担保票");
  flowsOutput.textContent = currentResult.flows;
  renderMarkdownTable(scenariosTable, currentResult.scenarios, "シナリオ設計書");
  warningsOutput.textContent = currentResult.warnings;
  resultTitle.textContent = "AI結果の補強";
  resultSummary.textContent = "担保票、シナリオフロー、シナリオ設計書を分離し、不足と抽象手順を確認しました。";
  engineStatus.textContent = "補強完了";
  copyButton.disabled = false;
  downloadTxtButton.disabled = false;
  downloadCsvButton.disabled = false;
  showTab("coverage");
}

function showTab(name) {
  activeTab = name;
  tabs.forEach((tab) => tab.classList.toggle("active", tab.dataset.tab === name));
  const hasResult = Boolean(currentResult);
  emptyState.classList.toggle("hidden", hasResult);
  coverageView.classList.toggle("hidden", !hasResult || name !== "coverage");
  flowsView.classList.toggle("hidden", !hasResult || name !== "flows");
  scenariosView.classList.toggle("hidden", !hasResult || name !== "scenarios");
  warningsView.classList.toggle("hidden", !hasResult || name !== "warnings");
}

function getActiveText() {
  if (!currentResult) return "";
  if (activeTab === "flows") return currentResult.flows;
  if (activeTab === "scenarios") return currentResult.scenarios;
  if (activeTab === "warnings") return currentResult.warnings;
  return currentResult.coverage;
}

function buildTxt() {
  if (!currentResult) return "";
  return [
    "担保票",
    currentResult.coverage,
    "",
    "シナリオフロー",
    currentResult.flows,
    "",
    "シナリオ設計書",
    currentResult.scenarios,
    "",
    currentResult.warnings
  ].join("\n");
}

function buildCsv() {
  if (!currentResult) return "";
  const rows = [
    ["種別", "内容"],
    ["担保票", currentResult.coverage],
    ["シナリオフロー", currentResult.flows],
    ["シナリオ設計書", currentResult.scenarios],
    ["不足・警告", currentResult.warnings]
  ];
  return rows.map((row) => row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(",")).join("\n");
}

function download(filename, content, type) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

fileInput.addEventListener("change", async () => {
  const file = fileInput.files?.[0];
  if (!file) return;
  aiInput.value = await file.text();
});

formatSampleButton.addEventListener("click", () => {
  formatInput.value = sampleFormat;
});

saveFormatButton.addEventListener("click", () => {
  localStorage.setItem("companyFormat", formatInput.value);
  saveFormatButton.textContent = "保存済み";
  window.setTimeout(() => {
    saveFormatButton.textContent = "保存";
  }, 1400);
});

enhanceButton.addEventListener("click", enhanceAiResult);
sampleButton.addEventListener("click", () => {
  aiInput.value = sampleAiResponse;
});
clearButton.addEventListener("click", () => {
  aiInput.value = "";
  coverageTable.innerHTML = "";
  flowsOutput.textContent = "";
  scenariosTable.innerHTML = "";
  warningsOutput.textContent = "";
  currentResult = null;
  resultTitle.textContent = "補強結果";
  resultSummary.textContent = "AIの返答を貼り付けると、担保票とシナリオ設計書を分離して不足を確認します。";
  engineStatus.textContent = "無料: AI返答貼り付け方式";
  copyButton.disabled = true;
  downloadTxtButton.disabled = true;
  downloadCsvButton.disabled = true;
  showTab("coverage");
});
copyButton.addEventListener("click", async () => {
  const text = getActiveText();
  if (!text) return;
  if (navigator.clipboard) {
    await navigator.clipboard.writeText(text);
  } else {
    const temporary = document.createElement("textarea");
    temporary.value = text;
    document.body.appendChild(temporary);
    temporary.select();
    document.execCommand("copy");
    temporary.remove();
  }
  copyButton.textContent = "コピー済み";
  window.setTimeout(() => {
    copyButton.textContent = "コピー";
  }, 1400);
});
downloadTxtButton.addEventListener("click", () => {
  if (!currentResult) return;
  download("ai-test-design-enhanced.txt", buildTxt(), "text/plain;charset=utf-8");
});
downloadCsvButton.addEventListener("click", () => {
  if (!currentResult) return;
  download("ai-test-design-enhanced.csv", "\ufeff" + buildCsv(), "text/csv;charset=utf-8");
});
tabs.forEach((tab) => {
  tab.addEventListener("click", () => showTab(tab.dataset.tab));
});

formatInput.value = localStorage.getItem("companyFormat") || "";
showTab("coverage");
