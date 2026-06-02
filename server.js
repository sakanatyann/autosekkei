import http from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL(".", import.meta.url));
const publicDir = join(root, "public");
const port = Number(process.env.PORT || 5173);

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8"
};

function sendJson(res, status, payload) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(payload));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > 1_500_000) {
        reject(new Error("アップロードできる仕様書は約1.5MBまでです。"));
        req.destroy();
      }
    });
    req.on("end", () => resolve(body));
    req.on("error", reject);
  });
}

function firstNonEmpty(lines) {
  return lines.find((line) => line.trim().length > 0)?.trim() || "仕様書";
}

function guessCategory(text) {
  if (/ログイン|認証|権限|パスワード|セッション/.test(text)) return "認証・権限";
  if (/登録|作成|追加|保存/.test(text)) return "登録";
  if (/更新|編集|変更/.test(text)) return "更新";
  if (/削除|取消|キャンセル/.test(text)) return "削除";
  if (/検索|一覧|絞り込み|表示/.test(text)) return "検索・表示";
  if (/通知|メール|送信/.test(text)) return "通知";
  if (/CSV|PDF|帳票|出力|ダウンロード/.test(text)) return "出力";
  return "業務機能";
}

function splitSpec(spec) {
  const cleaned = spec.replace(/\r/g, "").trim();
  const blocks = cleaned
    .split(/\n(?=\s*(?:#{1,6}\s+|第?\d+[章節項.]|\d+\.\s+|[（(]?\d+[）)]\s+|[-*]\s+))/)
    .map((block) => block.trim())
    .filter(Boolean);

  if (blocks.length >= 3) return blocks;

  return cleaned
    .split(/[。\n]+/)
    .map((block) => block.trim())
    .filter((block) => block.length > 12);
}

function normalizeTitle(block, index) {
  const title = block.split("\n")[0].replace(/^[#\s\d.（()）-]+/, "").trim();
  return title.length > 0 && title.length < 80 ? title : `要件 ${index + 1}`;
}

function buildNormalSteps(req) {
  const source = req.source;
  if (source.includes("CSV") || source.includes("出力")) {
    if (source.includes("経費")) {
      return [
        "経理担当者ID「ACC001」でログインする",
        "経費申請CSV出力画面を開く",
        "年月欄に「2026/06」を入力する",
        "CSV出力ボタンをクリックする",
        "CSVファイルがダウンロードされることを確認する",
        "CSVを開き、申請ID、従業員ID、従業員名、利用日、経費種別、金額、申請状態、承認者、支払日の列があることを確認する",
        "CSVに利用日「2026/06/01」の経費申請データが出力されていることを確認する"
      ];
    }
    return [
      "管理者ID「ADM001」でログインする",
      "勤怠CSV出力画面を開く",
      "年月欄に「2026/06」を入力する",
      "CSV出力ボタンをクリックする",
      "CSVファイルがダウンロードされることを確認する",
      "CSVを開き、従業員ID、従業員名、日付、出勤時刻、退勤時刻、休憩時間、勤務時間、申請状態の列があることを確認する",
      "CSVに対象日「2026/06/01」の勤怠データが出力されていることを確認する"
    ];
  }
  if (source.includes("経費申請") && !source.includes("承認")) {
    return [
      "従業員ID「EMP001」でログインする",
      "経費申請画面を開く",
      "利用日に「2026/06/01」を入力する",
      "経費種別で「交通費」を選択する",
      "金額に「1200」を入力する",
      "支払先に「JR東京駅」を入力する",
      "申請理由に「顧客訪問のため」を入力する",
      "領収書画像に「receipt.png」をアップロードする",
      "申請ボタンをクリックする",
      "申請完了メッセージが表示されることを確認する",
      "申請一覧画面で申請状態が「承認待ち」と表示されることを確認する"
    ];
  }
  if (source.includes("交通費")) {
    return [
      "従業員ID「EMP001」でログインする",
      "経費申請画面を開く",
      "経費種別で「交通費」を選択する",
      "出発地に「東京」を入力する",
      "到着地に「品川」を入力する",
      "交通機関に「JR」を入力する",
      "利用日に「2026/06/01」を入力する",
      "金額に「180」を入力する",
      "申請理由に「顧客訪問のため」を入力する",
      "申請ボタンをクリックする",
      "申請完了メッセージが表示されることを確認する"
    ];
  }
  if (source.includes("申請一覧")) {
    return [
      "従業員ID「EMP001」でログインする",
      "経費申請一覧画面を開く",
      "申請状態の絞り込みで「承認待ち」を選択する",
      "検索ボタンをクリックする",
      "申請日、利用日、経費種別、金額、申請状態、承認者の列が表示されることを確認する",
      "申請日の降順で申請が表示されることを確認する"
    ];
  }
  if (source.includes("申請取消") || source.includes("取り消し")) {
    return [
      "従業員ID「EMP001」でログインする",
      "経費申請一覧画面を開く",
      "申請状態が「承認待ち」の申請行を開く",
      "取消ボタンをクリックする",
      "確認ダイアログでOKボタンをクリックする",
      "取消完了メッセージが表示されることを確認する",
      "申請一覧画面で申請状態が「取消済み」と表示されることを確認する"
    ];
  }
  if (source.includes("支払処理") || source.includes("支払済み")) {
    return [
      "経理担当者ID「ACC001」でログインする",
      "承認済み経費申請一覧画面を開く",
      "申請状態が「承認済み」の申請行を開く",
      "支払日に「2026/06/30」を入力する",
      "支払済みに変更ボタンをクリックする",
      "支払処理完了メッセージが表示されることを確認する",
      "申請状態が「支払済み」と表示されることを確認する",
      "支払日欄に「2026/06/30」が表示されることを確認する"
    ];
  }
  if (source.includes("承認") && (source.includes("差し戻し") || source.includes("経費"))) {
    return [
      "上長ユーザーID「MGR001」でログインする",
      "経費申請承認一覧画面を開く",
      "従業員ID「EMP001」、利用日「2026/06/01」の申請行を開く",
      "経費種別、金額、支払先、申請理由、領収書画像を確認する",
      "承認ボタンをクリックする",
      "承認完了メッセージが表示されることを確認する",
      "申請状態が「承認済み」と表示されることを確認する"
    ];
  }
  if (source.includes("承認") && source.includes("差し戻し")) {
    return [
      "上長ユーザーID「MGR001」でログインする",
      "勤怠修正申請一覧画面を開く",
      "従業員ID「EMP001」、対象日「2026/06/01」の申請行を開く",
      "申請内容の出勤時刻「09:00」、退勤時刻「18:00」、休憩時間「60」を確認する",
      "承認ボタンをクリックする",
      "承認完了メッセージが表示されることを確認する",
      "申請状態が「承認済み」と表示されることを確認する",
      "勤怠一覧画面で対象日「2026/06/01」の勤怠情報に修正内容が反映されていることを確認する"
    ];
  }
  if (source.includes("勤怠修正申請") || source.includes("修正申請")) {
    return [
      "従業員ID「EMP001」でログインする",
      "勤怠一覧画面を開く",
      "対象日「2026/06/01」の修正申請ボタンをクリックする",
      "勤怠修正申請画面で出勤時刻に「09:00」を入力する",
      "退勤時刻に「18:00」を入力する",
      "休憩時間に「60」を入力する",
      "申請理由に「打刻漏れのため」を入力する",
      "申請ボタンをクリックする",
      "申請完了メッセージが表示されることを確認する",
      "勤怠一覧画面で対象日「2026/06/01」の申請状態が「承認待ち」と表示されることを確認する"
    ];
  }
  if (source.includes("権限")) {
    return [
      "従業員ID「EMP001」でログインする",
      "自分の勤怠一覧画面を開く",
      "対象日「2026/06/01」の勤怠情報が表示されることを確認する",
      "別従業員ID「EMP002」の勤怠詳細URLを開く",
      "403エラー画面またはアクセス権限なしのメッセージが表示されることを確認する",
      "管理者ID「ADM001」でログインする",
      "従業員ID「EMP002」の勤怠一覧画面を開く",
      "従業員ID「EMP002」の勤怠情報が表示されることを確認する"
    ];
  }
  if (source.includes("勤怠一覧")) {
    return [
      "従業員ID「EMP001」でログインする",
      "勤怠一覧画面を開く",
      "年月欄に「2026/06」を入力する",
      "表示ボタンをクリックする",
      "対象日「2026/06/01」の行が表示されることを確認する",
      "対象日「2026/06/01」の出勤時刻、退勤時刻、休憩時間、勤務時間、申請状態が表示されることを確認する"
    ];
  }
  return [
    `${req.title}に関連する画面またはメニューを開く`,
    "必要な入力項目に、問題なく登録できるテストデータを入力する",
    "画面上の登録、検索、保存、出力などの実行ボタンをクリックする",
    "エラーが表示されず、完了メッセージや次の画面が表示されることを確認する",
    "一覧、詳細画面、CSVなどに操作した内容が反映されていることを確認する"
  ];
}

function buildBlockedCases(req) {
  const source = req.source;
  const cases = [];

  if (source.includes("出発地") && source.includes("到着地") && source.includes("同じ")) {
    cases.push({
      title: "出発地・到着地同一の制約確認",
      steps: [
        "従業員ID「EMP001」でログインする",
        "経費申請画面を開く",
        "経費種別で「交通費」を選択する",
        "利用日に「2026/06/01」を入力する",
        "出発地に「東京」を入力する",
        "到着地に「東京」を入力する",
        "金額に「180」を入力する",
        "申請理由に「顧客訪問のため」を入力する",
        "申請ボタンをクリックする",
        "出発地と到着地が同じため申請できない旨のエラーメッセージが表示されることを確認する",
        "申請一覧画面に利用日「2026/06/01」、出発地「東京」、到着地「東京」の申請が追加されていないことを確認する"
      ]
    });
  }

  if (source.includes("重複申請")) {
    cases.push({
      title: "重複申請の制約確認",
      steps: [
        "従業員ID「EMP001」でログインする",
        "経費申請画面を開く",
        "利用日「2026/06/01」、出発地「東京」、到着地「品川」の交通費申請を登録済みにする",
        "同じ利用日「2026/06/01」、出発地「東京」、到着地「品川」で交通費申請を入力する",
        "申請ボタンをクリックする",
        "重複申請のため申請できない旨のエラーメッセージが表示されることを確認する",
        "申請一覧画面で同じ交通費申請が1件のみ表示されることを確認する"
      ]
    });
  }

  if (cases.length === 0) {
    cases.push({
      title: "制約確認",
      steps: [
        `${req.title}に関連する画面またはメニューを開く`,
        "できない条件に該当する状態を用意する",
        "制限されるボタンまたは操作が押下できないことを確認する",
        "対象の処理が登録または反映されていないことを一覧や詳細画面で確認する"
      ]
    });
  }

  return cases;
}

function buildFallback(spec) {
  const lines = spec.replace(/\r/g, "").split("\n");
  const documentTitle = firstNonEmpty(lines);
  const blocks = splitSpec(spec)
    .filter((block) => block.trim() !== documentTitle)
    .slice(0, 18);
  const requirements = blocks.map((block, index) => {
    const id = `REQ-${String(index + 1).padStart(3, "0")}`;
    const title = normalizeTitle(block, index);
    const category = guessCategory(block);
    const priority = /必須|必ず|不可|エラー|認証|権限/.test(block) ? "高" : /任意|できる/.test(block) ? "中" : "中";
    const acceptance = /エラー|不可|必須/.test(block)
      ? "正常系と異常系の両方で期待結果が確認できること"
      : "仕様に記載された操作後、期待する状態・表示・保存結果になること";
    return {
      id,
      category,
      title,
      source: block.slice(0, 220),
      risk: priority === "高" ? "業務停止・権限制御・データ不整合につながる可能性" : "画面操作または業務フローの品質低下につながる可能性",
      priority,
      coverage: "未レビュー",
      acceptance
    };
  });

  const scenarios = requirements.flatMap((req, index) => {
    const baseNo = String(index + 1).padStart(3, "0");
    const isBlockedRule = /できない|不可|未実施|未打刻/.test(req.source);
    const normal = {
      id: `SCN-${baseNo}-01`,
      requirementIds: [req.id],
      flowIds: [`FLOW-${baseNo}`],
      title: `${req.title}の正常系`,
      precondition: "テスト対象機能を利用できるユーザーでログインしている",
      steps: buildNormalSteps(req),
      expected: req.acceptance,
      testData: "有効な業務データ",
      priority: req.priority
    };

    if (!/エラー|必須|不可|できない|未実施|未打刻|権限|認証|削除|更新|登録|以上|以下|整数|形式|JPEG|PNG|アップロード/.test(req.source)) return [normal];

    if ((req.source.includes("出発地") && req.source.includes("到着地") && req.source.includes("同じ")) || req.source.includes("重複申請")) {
      const blockedCases = buildBlockedCases(req).map((blockedCase, caseIndex) => ({
        id: isBlockedRule ? `SCN-${baseNo}-${String(caseIndex + 1).padStart(2, "0")}` : `SCN-${baseNo}-${String(caseIndex + 2).padStart(2, "0")}`,
        requirementIds: [req.id],
        flowIds: [`FLOW-${baseNo}`],
        title: `${req.title}の${blockedCase.title}`,
        precondition: "テスト対象機能を利用できるユーザーでログインしている",
        steps: blockedCase.steps,
        expected: "処理が不正に完了せず、適切なエラー表示・状態維持・データ未更新が確認できること",
        testData: "無効値、境界値、権限不足ユーザー",
        priority: req.priority
      }));
      return [...(isBlockedRule ? [] : [normal]), ...blockedCases];
    }

    let blockedSteps = [
      `${req.title}に関連する画面またはメニューを開く`,
      "できない条件に該当する状態を用意する",
      "制限されるボタンまたは操作が押下できないことを確認する",
      "対象の処理が登録または反映されていないことを一覧や詳細画面で確認する"
    ];
    if (req.source.includes("出勤") && req.source.includes("退勤") && /未実施|未打刻|できない|不可/.test(req.source)) {
      blockedSteps = [
        "勤怠打刻画面を開く",
        "対象日「2026/06/01」の打刻欄を表示する",
        "出勤時刻欄が空欄であることを確認する",
        "退勤打刻ボタンが押下できないことを確認する",
        "勤怠一覧画面を開く",
        "対象日「2026/06/01」の退勤時刻欄が空欄であることを確認する"
      ];
    }
    if (req.source.includes("退勤後") && req.source.includes("追加できない")) {
      blockedSteps = [
        "従業員ID「EMP001」でログインする",
        "勤怠打刻画面を開く",
        "対象日「2026/06/01」の打刻欄を表示する",
        "出勤打刻ボタンをクリックする",
        "出勤時刻欄に「09:00」が表示されることを確認する",
        "退勤打刻ボタンをクリックする",
        "退勤時刻欄に「18:00」が表示されることを確認する",
        "休憩開始ボタンが押下できないことを確認する",
        "休憩終了ボタンが押下できないことを確認する",
        "出勤打刻ボタンが押下できないことを確認する",
        "退勤打刻ボタンが押下できないことを確認する",
        "勤怠一覧画面を開く",
        "対象日「2026/06/01」の打刻が出勤「09:00」、退勤「18:00」のみであることを確認する"
      ];
    }
    if (req.source.includes("出発地") && req.source.includes("到着地") && req.source.includes("同じ")) {
      blockedSteps = [
        "従業員ID「EMP001」でログインする",
        "経費申請画面を開く",
        "経費種別で「交通費」を選択する",
        "出発地に「東京」を入力する",
        "到着地に「東京」を入力する",
        "金額に「180」を入力する",
        "申請理由に「顧客訪問のため」を入力する",
        "申請ボタンをクリックする",
        "出発地と到着地が同じため申請できない旨のエラーメッセージが表示されることを確認する",
        "申請一覧画面に該当申請が追加されていないことを確認する"
      ];
    }
    if (req.source.includes("重複申請")) {
      blockedSteps = [
        "従業員ID「EMP001」でログインする",
        "経費申請画面を開く",
        "利用日「2026/06/01」、出発地「東京」、到着地「品川」の交通費申請を登録済みにする",
        "同じ利用日「2026/06/01」、出発地「東京」、到着地「品川」で交通費申請を入力する",
        "申請ボタンをクリックする",
        "重複申請のため申請できない旨のエラーメッセージが表示されることを確認する",
        "申請一覧画面で同じ交通費申請が1件のみ表示されることを確認する"
      ];
    }
    if (req.source.includes("承認済み") && (req.source.includes("取り消し") || req.source.includes("取消"))) {
      blockedSteps = [
        "従業員ID「EMP001」でログインする",
        "経費申請一覧画面を開く",
        "申請状態が「承認済み」の申請行を開く",
        "取消ボタンが押下できないことを確認する",
        "申請状態が「承認済み」のまま変わっていないことを確認する"
      ];
    }
    if (req.source.includes("支払済み") && req.source.includes("再度")) {
      blockedSteps = [
        "経理担当者ID「ACC001」でログインする",
        "経費申請一覧画面を開く",
        "申請状態が「支払済み」の申請行を開く",
        "支払済みに変更ボタンが押下できないことを確認する",
        "申請状態と支払日が変更されていないことを確認する"
      ];
    }
    if (req.source.includes("金額") && /以上|以下|整数/.test(req.source)) {
      blockedSteps = [
        "従業員ID「EMP001」でログインする",
        "経費申請画面を開く",
        "利用日に「2026/06/01」を入力する",
        "経費種別で「交通費」を選択する",
        "申請理由に「顧客訪問のため」を入力する",
        "金額に「0」を入力して申請ボタンをクリックする",
        "金額は1円以上で入力する旨のエラーメッセージが表示されることを確認する",
        "金額に「1」を入力して申請ボタンをクリックする",
        "金額「1」でエラーが表示されないことを確認する",
        "金額に「999999」を入力して申請ボタンをクリックする",
        "金額「999999」でエラーが表示されないことを確認する",
        "金額に「1000000」を入力して申請ボタンをクリックする",
        "金額は999,999円以下で入力する旨のエラーメッセージが表示されることを確認する",
        "金額に「100.5」を入力して申請ボタンをクリックする",
        "金額は整数で入力する旨のエラーメッセージが表示されることを確認する",
        "金額に「abc」を入力して申請ボタンをクリックする",
        "金額は整数で入力する旨のエラーメッセージが表示されることを確認する",
        "申請一覧画面にエラーになった申請が追加されていないことを確認する"
      ];
    }
    if (req.source.includes("領収書") && (req.source.includes("JPEG") || req.source.includes("PNG"))) {
      blockedSteps = [
        "従業員ID「EMP001」でログインする",
        "経費申請画面を開く",
        "利用日に「2026/06/01」を入力する",
        "経費種別で「交通費」を選択する",
        "金額に「1200」を入力する",
        "支払先に「JR東京駅」を入力する",
        "申請理由に「顧客訪問のため」を入力する",
        "領収書画像欄に「receipt.jpg」をアップロードする",
        "JPEGファイルが添付済みとして表示されることを確認する",
        "領収書画像欄のファイルを「receipt.png」に差し替える",
        "PNGファイルが添付済みとして表示されることを確認する",
        "領収書画像欄のファイルを「receipt.xlsx」に差し替える",
        "JPEGまたはPNG形式の画像をアップロードする旨のエラーメッセージが表示されることを確認する",
        "領収書画像欄に「receipt.xlsx」が添付されていないことを確認する",
        "領収書画像欄のファイルを「receipt.pdf」に差し替える",
        "JPEGまたはPNG形式の画像をアップロードする旨のエラーメッセージが表示されることを確認する",
        "領収書画像欄のファイルを「receipt.gif」に差し替える",
        "JPEGまたはPNG形式の画像をアップロードする旨のエラーメッセージが表示されることを確認する",
        "領収書画像欄のファイルを「receipt.txt」に差し替える",
        "JPEGまたはPNG形式の画像をアップロードする旨のエラーメッセージが表示されることを確認する",
        "申請ボタンをクリックする",
        "許可されていないファイル形式では申請が登録されないことを確認する"
      ];
    }

    return [
      ...(isBlockedRule ? [] : [normal]),
      {
        id: isBlockedRule ? `SCN-${baseNo}-01` : `SCN-${baseNo}-02`,
        requirementIds: [req.id],
        flowIds: [`FLOW-${baseNo}`],
        title: `${req.title}の制約確認`,
        precondition: "テスト対象機能を利用できるユーザーでログインしている",
        steps: blockedSteps,
        expected: "処理が不正に完了せず、適切なエラー表示・状態維持・データ未更新が確認できること",
        testData: "無効値、境界値、権限不足ユーザー",
        priority: req.priority
      }
    ];
  });

  const flows = requirements.map((req, index) => ({
    id: `FLOW-${String(index + 1).padStart(3, "0")}`,
    title: `${req.title}の基本フロー`,
    role: "仕様書に記載された利用者",
    start: "対象機能を利用できる状態",
    flow: [
      `${req.title}に関連する画面またはメニューを開く`,
      "仕様書に記載された内容を入力または選択する",
      "画面上の実行ボタンをクリックする",
      "完了メッセージまたはエラーメッセージを確認する",
      "一覧、詳細画面、CSVなどで結果を確認する"
    ],
    requirementIds: [req.id]
  }));

  return {
    mode: "fallback",
    documentTitle,
    summary: "AI APIキーが未設定のため、見出し・キーワード・文構造から担保項目とシナリオ骨子を自動生成しました。",
    flows,
    requirements,
    scenarios
  };
}

function buildPrompt(spec) {
  return [
    {
      role: "system",
      content:
        "あなたは日本語仕様書からテスト担保票とシナリオテスト設計書を作るQA設計者です。JSONのみを返してください。"
    },
    {
      role: "user",
      content: `以下の仕様書から担保票とシナリオテスト設計書を作成してください。

必ず次のJSON形式で返してください。
{
  "documentTitle": "string",
  "summary": "string",
  "requirements": [
    {
      "id": "REQ-001",
      "category": "string",
      "title": "string",
      "source": "仕様書の根拠要約",
      "risk": "string",
      "priority": "高|中|低",
      "coverage": "担保済|要確認|未レビュー",
      "acceptance": "担保条件"
    }
  ],
  "flows": [
    {
      "id": "FLOW-001",
      "title": "string",
      "role": "string",
      "start": "string",
      "flow": ["string"],
      "requirementIds": ["REQ-001"]
    }
  ],
  "scenarios": [
    {
      "id": "SCN-001",
      "requirementIds": ["REQ-001"],
      "flowIds": ["FLOW-001"],
      "title": "string",
      "precondition": "string",
      "steps": ["string"],
      "expected": "string",
      "testData": "string",
      "priority": "高|中|低"
    }
  ]
}

抽出方針:
- 仕様書に書かれた機能、業務ルール、入力制約、権限、例外、外部連携、帳票、状態遷移を担保項目にする。
- シナリオは正常系、異常系、境界値、権限差分、状態遷移を優先する。
- シナリオフローを先に作り、シナリオテスト設計書のstepsは対応するflowIdsのflow順に沿って具体化する。
- 根拠が薄い項目はcoverageを要確認にする。

仕様書:
${spec}`
    }
  ];
}

async function callAi(spec) {
  if (!process.env.OPENAI_API_KEY) return null;

  const response = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      model: process.env.OPENAI_MODEL || "gpt-4.1-mini",
      input: buildPrompt(spec),
      text: {
        format: {
          type: "json_object"
        }
      }
    })
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`AI抽出に失敗しました: ${response.status} ${errorText}`);
  }

  const data = await response.json();
  const text = data.output_text || data.output?.flatMap((item) => item.content || []).find((item) => item.type === "output_text")?.text;
  if (!text) throw new Error("AI応答からJSONを取得できませんでした。");

  return { mode: "ai", ...JSON.parse(text) };
}

async function handleAnalyze(req, res) {
  try {
    const body = JSON.parse(await readBody(req));
    const spec = String(body.spec || "").trim();
    if (spec.length < 20) {
      sendJson(res, 400, { error: "仕様書テキストを20文字以上入力してください。" });
      return;
    }

    const result = (await callAi(spec)) || buildFallback(spec);
    sendJson(res, 200, result);
  } catch (error) {
    sendJson(res, 500, { error: error.message || "分析中にエラーが発生しました。" });
  }
}

async function handleStatic(req, res) {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const requested = url.pathname === "/" ? "/index.html" : url.pathname;
  const filePath = normalize(join(publicDir, requested));

  if (!filePath.startsWith(publicDir)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  try {
    const file = await readFile(filePath);
    res.writeHead(200, { "Content-Type": mimeTypes[extname(filePath)] || "application/octet-stream" });
    res.end(file);
  } catch {
    res.writeHead(404);
    res.end("Not found");
  }
}

const server = http.createServer((req, res) => {
  if (req.method === "POST" && req.url === "/api/analyze") {
    handleAnalyze(req, res);
    return;
  }
  handleStatic(req, res);
});

server.listen(port, () => {
  console.log(`設計自動化アプリ: http://localhost:${port}`);
});
