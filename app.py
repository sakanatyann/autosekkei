import json
import os
import re
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


ROOT = Path(__file__).resolve().parent
PUBLIC = ROOT / "public"
PORT = int(os.environ.get("PORT", "5173"))


def first_non_empty(lines):
    for line in lines:
        if line.strip():
            return line.strip()
    return "仕様書"


def guess_category(text):
    if re.search(r"ログイン|認証|権限|パスワード|セッション", text):
        return "認証・権限"
    if re.search(r"登録|作成|追加|保存", text):
        return "登録"
    if re.search(r"更新|編集|変更", text):
        return "更新"
    if re.search(r"削除|取消|キャンセル", text):
        return "削除"
    if re.search(r"検索|一覧|絞り込み|表示", text):
        return "検索・表示"
    if re.search(r"通知|メール|送信", text):
        return "通知"
    if re.search(r"CSV|PDF|帳票|出力|ダウンロード", text):
        return "出力"
    return "業務機能"


def split_spec(spec):
    cleaned = spec.replace("\r", "").strip()
    blocks = re.split(r"\n(?=\s*(?:#{1,6}\s+|第?\d+[章節項.]|\d+\.\s+|[（(]?\d+[）)]\s+|[-*]\s+))", cleaned)
    blocks = [block.strip() for block in blocks if block.strip()]
    if len(blocks) >= 3:
        return blocks
    return [block.strip() for block in re.split(r"[。\n]+", cleaned) if len(block.strip()) > 12]


def normalize_title(block, index):
    title = re.sub(r"^[#\s\d.（()）-]+", "", block.split("\n")[0]).strip()
    if title and len(title) < 80:
        return title
    return f"要件 {index + 1}"


FIELD_VALUES = {
    "会議室": "会議室A",
    "利用日": "2026/06/01",
    "開始時刻": "10:00",
    "終了時刻": "11:00",
    "利用目的": "定例会議",
    "参加人数": "4",
    "予約状態": "予約中",
    "年月": "2026/06",
    "申請状態": "承認待ち",
    "経費種別": "交通費",
    "金額": "1200",
    "支払先": "JR東京駅",
    "申請理由": "顧客訪問のため",
    "領収書画像": "receipt.png",
    "出発地": "東京",
    "到着地": "品川",
    "交通機関": "JR",
}


def infer_role(source):
    if "管理者" in source:
        return "管理者ID「ADM001」"
    if "上長" in source:
        return "上長ユーザーID「MGR001」"
    if "経理" in source:
        return "経理担当者ID「ACC001」"
    if "社員" in source:
        return "社員ID「EMP001」"
    return "従業員ID「EMP001」"


def infer_feature(source, title):
    text = f"{title} {source}"
    for keyword in ["会議室予約", "予約一覧", "予約変更", "予約キャンセル", "経費申請", "勤怠一覧", "勤怠修正申請", "CSV出力"]:
        if keyword in text:
            return keyword
    if "予約" in text:
        return "予約"
    if "申請" in text:
        return "申請"
    return title


def infer_screen(source, title):
    feature = infer_feature(source, title)
    if "CSV" in source or "出力" in source:
        return f"{feature}画面"
    if "一覧" in feature:
        return f"{feature}画面"
    if "変更" in feature:
        return f"{feature}画面"
    if "キャンセル" in feature:
        return "予約一覧画面"
    return f"{feature}画面"


def infer_button(source, title):
    text = f"{title} {source}"
    if "CSV" in text or "出力" in text:
        return "CSV出力ボタン"
    if "キャンセル" in text:
        return "キャンセルボタン"
    if "変更" in text or "編集" in text:
        return "変更ボタン"
    if "検索" in text or "一覧" in text or "絞り込み" in text:
        return "検索ボタン"
    if "承認" in text:
        return "承認ボタン"
    if "申請" in text:
        return "申請ボタン"
    if "予約" in text:
        return "予約ボタン"
    return "実行ボタン"


def extract_fields(source):
    fields = []
    patterns = [
        r"(?:予約時|申請時|変更できる項目|出力項目|一覧には|CSVの出力項目)は?([^。]+?)(?:を入力|を表示|とする)",
        r"([^。]+?)は必須",
    ]
    for pattern in patterns:
        for match in re.finditer(pattern, source):
            raw = match.group(1)
            raw = re.sub(r"(?:とする|のみ閲覧.*|できる.*)$", "", raw)
            for field in re.split(r"[、,]", raw):
                field = field.strip()
                if 1 < len(field) <= 12 and field not in fields:
                    fields.append(field)
    for known in FIELD_VALUES:
        if known in source and known not in fields:
            fields.append(known)
    return fields[:10]


def build_generic_normal_steps(req):
    source = req["source"]
    title = req["title"]
    screen = infer_screen(source, title)
    button = infer_button(source, title)
    role = infer_role(source)
    fields = extract_fields(source)
    steps = [f"{role}でログインする", f"{screen}を開く"]

    if "一覧" in source or "絞り込み" in source:
        if "会議室" in source:
            steps.extend(["会議室で「会議室A」を選択する", "利用日に「2026/06/01」を入力する", "予約状態で「予約中」を選択する"])
        elif "年月" in source:
            steps.append("年月欄に「2026/06」を入力する")
        steps.append(f"{button}をクリックする")
        visible_fields = fields or ["一覧の対象データ"]
        steps.append(f"{'、'.join(visible_fields)}が一覧に表示されることを確認する")
        return steps

    for field in fields:
        value = FIELD_VALUES.get(field, "テスト値")
        if field.endswith("画像"):
            steps.append(f"{field}に「{value}」をアップロードする")
        elif field in ["会議室", "経費種別", "予約状態", "申請状態"]:
            steps.append(f"{field}で「{value}」を選択する")
        else:
            steps.append(f"{field}に「{value}」を入力する")

    if len(steps) == 2:
        steps.append("必要な入力項目にテストデータを入力する")
    steps.append(f"{button}をクリックする")
    steps.append("エラーが表示されないことを確認する")
    steps.append(f"{infer_feature(source, title)}の一覧画面または詳細画面に入力内容が表示されることを確認する")
    return steps


def build_normal_steps(req):
    source = req["source"]
    title = req["title"]
    if "CSV" in source or "出力" in source:
        if "経費" in source:
            return [
                "経理担当者ID「ACC001」でログインする",
                "経費申請CSV出力画面を開く",
                "年月欄に「2026/06」を入力する",
                "CSV出力ボタンをクリックする",
                "CSVファイルがダウンロードされることを確認する",
                "CSVを開き、申請ID、従業員ID、従業員名、利用日、経費種別、金額、申請状態、承認者、支払日の列があることを確認する",
                "CSVに利用日「2026/06/01」の経費申請データが出力されていることを確認する",
            ]
        return [
            "管理者ID「ADM001」でログインする",
            "勤怠CSV出力画面を開く",
            "年月欄に「2026/06」を入力する",
            "CSV出力ボタンをクリックする",
            "CSVファイルがダウンロードされることを確認する",
            "CSVを開き、従業員ID、従業員名、日付、出勤時刻、退勤時刻、休憩時間、勤務時間、申請状態の列があることを確認する",
            "CSVに対象日「2026/06/01」の勤怠データが出力されていることを確認する",
        ]
    if "経費申請" in source and "承認" not in source:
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
            "申請一覧画面で申請状態が「承認待ち」と表示されることを確認する",
        ]
    if "交通費" in source:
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
            "申請完了メッセージが表示されることを確認する",
        ]
    if "申請一覧" in source:
        return [
            "従業員ID「EMP001」でログインする",
            "経費申請一覧画面を開く",
            "申請状態の絞り込みで「承認待ち」を選択する",
            "検索ボタンをクリックする",
            "申請日、利用日、経費種別、金額、申請状態、承認者の列が表示されることを確認する",
            "申請日の降順で申請が表示されることを確認する",
        ]
    if "申請取消" in source or "取り消し" in source:
        return [
            "従業員ID「EMP001」でログインする",
            "経費申請一覧画面を開く",
            "申請状態が「承認待ち」の申請行を開く",
            "取消ボタンをクリックする",
            "確認ダイアログでOKボタンをクリックする",
            "取消完了メッセージが表示されることを確認する",
            "申請一覧画面で申請状態が「取消済み」と表示されることを確認する",
        ]
    if "支払処理" in source or "支払済み" in source:
        return [
            "経理担当者ID「ACC001」でログインする",
            "承認済み経費申請一覧画面を開く",
            "申請状態が「承認済み」の申請行を開く",
            "支払日に「2026/06/30」を入力する",
            "支払済みに変更ボタンをクリックする",
            "支払処理完了メッセージが表示されることを確認する",
            "申請状態が「支払済み」と表示されることを確認する",
            "支払日欄に「2026/06/30」が表示されることを確認する",
        ]
    if "承認" in source and ("差し戻し" in source or "経費" in source):
        return [
            "上長ユーザーID「MGR001」でログインする",
            "経費申請承認一覧画面を開く",
            "従業員ID「EMP001」、利用日「2026/06/01」の申請行を開く",
            "経費種別、金額、支払先、申請理由、領収書画像を確認する",
            "承認ボタンをクリックする",
            "承認完了メッセージが表示されることを確認する",
            "申請状態が「承認済み」と表示されることを確認する",
        ]
    if "承認" in source and "差し戻し" in source:
        return [
            "上長ユーザーID「MGR001」でログインする",
            "勤怠修正申請一覧画面を開く",
            "従業員ID「EMP001」、対象日「2026/06/01」の申請行を開く",
            "申請内容の出勤時刻「09:00」、退勤時刻「18:00」、休憩時間「60」を確認する",
            "承認ボタンをクリックする",
            "承認完了メッセージが表示されることを確認する",
            "申請状態が「承認済み」と表示されることを確認する",
            "勤怠一覧画面で対象日「2026/06/01」の勤怠情報に修正内容が反映されていることを確認する",
        ]
    if "勤怠修正申請" in source or "修正申請" in source:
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
            "勤怠一覧画面で対象日「2026/06/01」の申請状態が「承認待ち」と表示されることを確認する",
        ]
    if "権限" in source:
        return [
            "従業員ID「EMP001」でログインする",
            "自分の勤怠一覧画面を開く",
            "対象日「2026/06/01」の勤怠情報が表示されることを確認する",
            "別従業員ID「EMP002」の勤怠詳細URLを開く",
            "403エラー画面またはアクセス権限なしのメッセージが表示されることを確認する",
            "管理者ID「ADM001」でログインする",
            "従業員ID「EMP002」の勤怠一覧画面を開く",
            "従業員ID「EMP002」の勤怠情報が表示されることを確認する",
        ]
    if "勤怠一覧" in source:
        return [
            "従業員ID「EMP001」でログインする",
            "勤怠一覧画面を開く",
            "年月欄に「2026/06」を入力する",
            "表示ボタンをクリックする",
            "対象日「2026/06/01」の行が表示されることを確認する",
            "対象日「2026/06/01」の出勤時刻、退勤時刻、休憩時間、勤務時間、申請状態が表示されることを確認する",
        ]
    return build_generic_normal_steps(req)


def build_blocked_cases(req):
    source = req["source"]
    cases = []

    if "カート" in source and "追加" in source:
        cases.append(
            (
                "カート追加と数量反映確認",
                [
                    "利用者ID「USER001」でログインする",
                    "商品詳細画面で商品Aを開く",
                    "商品Aの在庫数が「10」であることを確認する",
                    "数量に「2」を入力する",
                    "カートに追加ボタンをクリックする",
                    "カート画面を開く",
                    "商品Aの数量が「2」と表示されることを確認する",
                    "商品詳細画面で商品Aを再度開く",
                    "数量に「3」を入力する",
                    "カートに追加ボタンをクリックする",
                    "カート画面で商品Aの数量が「5」に加算されていることを確認する",
                ],
            )
        )
        if "在庫" in source:
            cases.append(
                (
                    "在庫超過時のカート追加不可確認",
                    [
                        "利用者ID「USER001」でログインする",
                        "商品詳細画面で商品Aを開く",
                        "商品Aの在庫数が「10」であることを確認する",
                        "数量に「11」を入力する",
                        "カートに追加ボタンをクリックする",
                        "在庫数を超えるため追加できない旨のエラーメッセージが表示されることを確認する",
                        "カート画面を開く",
                        "商品Aが追加されていないことを確認する",
                    ],
                )
            )

    if "注文確定" in source or "在庫数を注文数量分減算" in source:
        cases.append(
            (
                "注文確定後の在庫減算確認",
                [
                    "利用者ID「USER001」でログインする",
                    "商品詳細画面で商品Aを開く",
                    "商品Aの在庫数が「10」であることを確認する",
                    "数量に「2」を入力する",
                    "カートに追加ボタンをクリックする",
                    "注文確認画面を開く",
                    "配送先住所に「東京都千代田区1-1-1」を入力する",
                    "氏名に「山田太郎」を入力する",
                    "電話番号に「09012345678」を入力する",
                    "支払方法で「クレジットカード」を選択する",
                    "注文確定ボタンをクリックする",
                    "注文完了画面に注文番号、合計金額、配送先住所が表示されることを確認する",
                    "商品詳細画面で商品Aを再度開く",
                    "商品Aの在庫数が「8」になっていることを確認する",
                ],
            )
        )

    if "キャンセル後" in source and "在庫数" in source:
        cases.append(
            (
                "注文キャンセル後の在庫戻し確認",
                [
                    "利用者ID「USER001」でログインする",
                    "商品Aを数量「2」で注文済みにする",
                    "商品詳細画面で商品Aの在庫数が「8」であることを確認する",
                    "注文履歴画面を開く",
                    "注文状態が「受付中」の注文を開く",
                    "キャンセルボタンをクリックする",
                    "確認ダイアログでOKボタンをクリックする",
                    "注文状態が「キャンセル済み」と表示されることを確認する",
                    "商品詳細画面で商品Aを再度開く",
                    "商品Aの在庫数が「10」に戻っていることを確認する",
                ],
            )
        )

    if "合計金額" in source and ("再計算" in source or "割引" in source or "差し引く" in source):
        cases.append(
            (
                "合計金額の再計算確認",
                [
                    "利用者ID「USER001」でログインする",
                    "カート画面を開く",
                    "商品Aの単価が「1000」、数量が「2」、小計が「2000」と表示されることを確認する",
                    "商品Aの数量を「3」に変更する",
                    "更新ボタンをクリックする",
                    "商品Aの小計が「3000」と表示されることを確認する",
                    "合計金額が「3000」と表示されることを確認する",
                ],
            )
        )

    if "クーポン" in source:
        cases.append(
            (
                "クーポン適用による割引確認",
                [
                    "利用者ID「USER001」でログインする",
                    "注文確認画面を開く",
                    "合計金額が「3000」と表示されていることを確認する",
                    "クーポンコードに「ABC12345」を入力する",
                    "適用ボタンをクリックする",
                    "割引額が表示されることを確認する",
                    "割引後の合計金額が表示されることを確認する",
                ],
            )
        )

    if "参加人数" in source and ("1人以上" in source or "定員以下" in source or "整数" in source):
        cases.append(
            (
                "参加人数の境界値確認",
                [
                    "社員ID「EMP001」でログインする",
                    "会議室予約画面を開く",
                    "会議室で「会議室A」を選択する",
                    "利用日に「2026/06/01」を入力する",
                    "開始時刻に「10:00」を入力する",
                    "終了時刻に「11:00」を入力する",
                    "利用目的に「定例会議」を入力する",
                    "参加人数に「0」を入力して予約ボタンをクリックする",
                    "参加人数は1人以上で入力する旨のエラーメッセージが表示されることを確認する",
                    "参加人数に「1」を入力して予約ボタンをクリックする",
                    "参加人数「1」でエラーが表示されないことを確認する",
                    "参加人数に会議室Aの定員を入力して予約ボタンをクリックする",
                    "会議室Aの定員人数でエラーが表示されないことを確認する",
                    "参加人数に会議室Aの定員を超える人数を入力して予約ボタンをクリックする",
                    "参加人数は会議室の定員以下で入力する旨のエラーメッセージが表示されることを確認する",
                    "参加人数に「1.5」を入力して予約ボタンをクリックする",
                    "参加人数は整数で入力する旨のエラーメッセージが表示されることを確認する",
                ],
            )
        )

    if "開始時刻" in source and "終了時刻" in source and ("より前" in source or "前でなければ" in source):
        cases.append(
            (
                "開始時刻・終了時刻の前後関係確認",
                [
                    "社員ID「EMP001」でログインする",
                    "会議室予約画面を開く",
                    "会議室で「会議室A」を選択する",
                    "利用日に「2026/06/01」を入力する",
                    "開始時刻に「11:00」を入力する",
                    "終了時刻に「11:00」を入力する",
                    "利用目的に「定例会議」を入力する",
                    "参加人数に「4」を入力する",
                    "予約ボタンをクリックする",
                    "開始時刻は終了時刻より前にする旨のエラーメッセージが表示されることを確認する",
                    "開始時刻に「12:00」を入力する",
                    "終了時刻に「11:00」を入力する",
                    "予約ボタンをクリックする",
                    "開始時刻は終了時刻より前にする旨のエラーメッセージが表示されることを確認する",
                ],
            )
        )

    if "予約" in source and ("重なる" in source or "重複" in source or "同じ時間帯" in source):
        cases.append(
            (
                "予約時間重複の制約確認",
                [
                    "社員ID「EMP001」でログインする",
                    "会議室予約画面を開く",
                    "会議室A、利用日「2026/06/01」、開始時刻「10:00」、終了時刻「11:00」の予約を登録済みにする",
                    "会議室で「会議室A」を選択する",
                    "利用日に「2026/06/01」を入力する",
                    "開始時刻に「10:30」を入力する",
                    "終了時刻に「11:30」を入力する",
                    "利用目的に「重複確認」を入力する",
                    "参加人数に「4」を入力する",
                    "予約ボタンをクリックする",
                    "既存予約と時間帯が重なるため予約できない旨のエラーメッセージが表示されることを確認する",
                    "開始時刻に「11:00」を入力する",
                    "終了時刻に「12:00」を入力する",
                    "予約ボタンをクリックする",
                    "既存予約の直後のため予約できることを確認する",
                ],
            )
        )

    if "利用開始後" in source and ("変更できない" in source or "キャンセルできない" in source):
        action = "変更" if "変更" in source else "キャンセル"
        cases.append(
            (
                f"利用開始後の{action}不可確認",
                [
                    "社員ID「EMP001」でログインする",
                    "予約一覧画面を開く",
                    "利用開始済みの会議室A、利用日「2026/06/01」、開始時刻「10:00」の予約行を開く",
                    f"{action}ボタンが押下できないことを確認する",
                    f"予約状態と予約内容が変更されていないことを確認する",
                ],
            )
        )

    if "キャンセル済み" in source and "変更できない" in source:
        cases.append(
            (
                "キャンセル済み予約の変更不可確認",
                [
                    "社員ID「EMP001」でログインする",
                    "予約一覧画面を開く",
                    "予約状態が「キャンセル済み」の予約行を開く",
                    "変更ボタンが押下できないことを確認する",
                    "予約内容が変更されていないことを確認する",
                ],
            )
        )

    if "出発地" in source and "到着地" in source and "同じ" in source:
        cases.append(
            (
                "出発地・到着地同一の制約確認",
                [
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
                    "申請一覧画面に利用日「2026/06/01」、出発地「東京」、到着地「東京」の申請が追加されていないことを確認する",
                ],
            )
        )

    if "重複申請" in source:
        cases.append(
            (
                "重複申請の制約確認",
                [
                    "従業員ID「EMP001」でログインする",
                    "経費申請画面を開く",
                    "利用日「2026/06/01」、出発地「東京」、到着地「品川」の交通費申請を登録済みにする",
                    "同じ利用日「2026/06/01」、出発地「東京」、到着地「品川」で交通費申請を入力する",
                    "申請ボタンをクリックする",
                    "重複申請のため申請できない旨のエラーメッセージが表示されることを確認する",
                    "申請一覧画面で同じ交通費申請が1件のみ表示されることを確認する",
                ],
            )
        )

    if not cases:
        cases.append(
            (
                "制約確認",
                [
                    f"{req['title']}に関連する画面またはメニューを開く",
                    "できない条件に該当する状態を用意する",
                    "制限されるボタンまたは操作が押下できないことを確認する",
                    "対象の処理が登録または反映されていないことを一覧や詳細画面で確認する",
                ],
            )
        )

    return cases


def build_fallback(spec):
    lines = spec.replace("\r", "").split("\n")
    document_title = first_non_empty(lines)
    blocks = [block for block in split_spec(spec) if block.strip() != document_title][:18]
    requirements = []

    for index, block in enumerate(blocks):
        req_id = f"REQ-{index + 1:03d}"
        priority = "高" if re.search(r"必須|必ず|不可|エラー|認証|権限", block) else "中"
        acceptance = (
            "正常系と異常系の両方で期待結果が確認できること"
            if re.search(r"エラー|不可|必須", block)
            else "仕様に記載された操作後、期待する状態・表示・保存結果になること"
        )
        requirements.append(
            {
                "id": req_id,
                "category": guess_category(block),
                "title": normalize_title(block, index),
                "source": block[:220],
                "risk": "業務停止・権限制御・データ不整合につながる可能性"
                if priority == "高"
                else "画面操作または業務フローの品質低下につながる可能性",
                "priority": priority,
                "coverage": "未レビュー",
                "acceptance": acceptance,
            }
        )

    scenarios = []
    for index, req in enumerate(requirements):
        base_no = f"{index + 1:03d}"
        is_blocked_rule = bool(re.search(r"できない|不可|未実施|未打刻", req["source"]))
        has_state_cases = bool(re.search(r"カート|在庫|減算|加算|再計算|合計金額|クーポン|割引", req["source"]))
        if not is_blocked_rule and not has_state_cases:
            scenarios.append(
                {
                    "id": f"SCN-{base_no}-01",
                    "requirementIds": [req["id"]],
                    "flowIds": [f"FLOW-{base_no}"],
                    "title": f"{req['title']}の正常系",
                    "precondition": "テスト対象機能を利用できるユーザーでログインしている",
                    "steps": build_normal_steps(req),
                    "expected": req["acceptance"],
                    "testData": "有効な業務データ",
                    "priority": req["priority"],
                }
            )
        if re.search(r"エラー|必須|不可|できない|未実施|未打刻|権限|認証|削除|更新|登録|以上|以下|整数|形式|JPEG|PNG|アップロード|参加人数|開始時刻|終了時刻|重なる|重複|同じ時間帯|利用開始後|キャンセル済み|カート|在庫|減算|加算|再計算|合計金額|クーポン|割引", req["source"]):
            multi_case_rule = (
                ("出発地" in req["source"] and "到着地" in req["source"] and "同じ" in req["source"])
                or "重複申請" in req["source"]
                or "参加人数" in req["source"]
                or ("開始時刻" in req["source"] and "終了時刻" in req["source"] and ("より前" in req["source"] or "前でなければ" in req["source"]))
                or ("予約" in req["source"] and ("重なる" in req["source"] or "重複" in req["source"] or "同じ時間帯" in req["source"]))
                or "利用開始後" in req["source"]
                or "キャンセル済み" in req["source"]
                or "カート" in req["source"]
                or "在庫" in req["source"]
                or "減算" in req["source"]
                or "加算" in req["source"]
                or "再計算" in req["source"]
                or "合計金額" in req["source"]
                or "クーポン" in req["source"]
                or "割引" in req["source"]
            )
            if multi_case_rule:
                for case_index, (case_title, case_steps) in enumerate(build_blocked_cases(req), start=1):
                    scenarios.append(
                        {
                            "id": f"SCN-{base_no}-{case_index:02d}" if is_blocked_rule else f"SCN-{base_no}-{case_index + 1:02d}",
                            "requirementIds": [req["id"]],
                            "flowIds": [f"FLOW-{base_no}"],
                            "title": f"{req['title']}の{case_title}",
                            "precondition": "テスト対象機能を利用できるユーザーでログインしている",
                            "steps": case_steps,
                            "expected": "処理が不正に完了せず、適切なエラー表示・状態維持・データ未更新が確認できること",
                            "testData": "無効値、境界値、権限不足ユーザー",
                            "priority": req["priority"],
                        }
                    )
                continue
            blocked_steps = [
                f"{req['title']}に関連する画面またはメニューを開く",
                "できない条件に該当する状態を用意する",
                "制限されるボタンまたは操作が押下できないことを確認する",
                "対象の処理が登録または反映されていないことを一覧や詳細画面で確認する",
            ]
            if "出勤" in req["source"] and "退勤" in req["source"] and re.search(r"未実施|未打刻|できない|不可", req["source"]):
                blocked_steps = [
                    "勤怠打刻画面を開く",
                    "対象日「2026/06/01」の打刻欄を表示する",
                    "出勤時刻欄が空欄であることを確認する",
                    "退勤打刻ボタンが押下できないことを確認する",
                    "勤怠一覧画面を開く",
                    "対象日「2026/06/01」の退勤時刻欄が空欄であることを確認する",
                ]
            if "退勤後" in req["source"] and "追加できない" in req["source"]:
                blocked_steps = [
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
                    "対象日「2026/06/01」の打刻が出勤「09:00」、退勤「18:00」のみであることを確認する",
                ]
            if "出発地" in req["source"] and "到着地" in req["source"] and "同じ" in req["source"]:
                blocked_steps = [
                    "従業員ID「EMP001」でログインする",
                    "経費申請画面を開く",
                    "経費種別で「交通費」を選択する",
                    "出発地に「東京」を入力する",
                    "到着地に「東京」を入力する",
                    "金額に「180」を入力する",
                    "申請理由に「顧客訪問のため」を入力する",
                    "申請ボタンをクリックする",
                    "出発地と到着地が同じため申請できない旨のエラーメッセージが表示されることを確認する",
                    "申請一覧画面に該当申請が追加されていないことを確認する",
                ]
            if "重複申請" in req["source"]:
                blocked_steps = [
                    "従業員ID「EMP001」でログインする",
                    "経費申請画面を開く",
                    "利用日「2026/06/01」、出発地「東京」、到着地「品川」の交通費申請を登録済みにする",
                    "同じ利用日「2026/06/01」、出発地「東京」、到着地「品川」で交通費申請を入力する",
                    "申請ボタンをクリックする",
                    "重複申請のため申請できない旨のエラーメッセージが表示されることを確認する",
                    "申請一覧画面で同じ交通費申請が1件のみ表示されることを確認する",
                ]
            if "承認済み" in req["source"] and ("取り消し" in req["source"] or "取消" in req["source"]):
                blocked_steps = [
                    "従業員ID「EMP001」でログインする",
                    "経費申請一覧画面を開く",
                    "申請状態が「承認済み」の申請行を開く",
                    "取消ボタンが押下できないことを確認する",
                    "申請状態が「承認済み」のまま変わっていないことを確認する",
                ]
            if "支払済み" in req["source"] and "再度" in req["source"]:
                blocked_steps = [
                    "経理担当者ID「ACC001」でログインする",
                    "経費申請一覧画面を開く",
                    "申請状態が「支払済み」の申請行を開く",
                    "支払済みに変更ボタンが押下できないことを確認する",
                    "申請状態と支払日が変更されていないことを確認する",
                ]
            if "金額" in req["source"] and re.search(r"以上|以下|整数", req["source"]):
                blocked_steps = [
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
                    "申請一覧画面にエラーになった申請が追加されていないことを確認する",
                ]
            if "領収書" in req["source"] and ("JPEG" in req["source"] or "PNG" in req["source"]):
                blocked_steps = [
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
                    "許可されていないファイル形式では申請が登録されないことを確認する",
                ]
            scenarios.append(
                {
                    "id": f"SCN-{base_no}-01" if is_blocked_rule else f"SCN-{base_no}-02",
                    "requirementIds": [req["id"]],
                    "flowIds": [f"FLOW-{base_no}"],
                    "title": f"{req['title']}の制約確認",
                    "precondition": "テスト対象機能を利用できるユーザーでログインしている",
                    "steps": blocked_steps,
                    "expected": "処理が不正に完了せず、適切なエラー表示・状態維持・データ未更新が確認できること",
                    "testData": "無効値、境界値、権限不足ユーザー",
                    "priority": req["priority"],
                }
            )

    flows = []
    for index, req in enumerate(requirements):
        flow_id = f"FLOW-{index + 1:03d}"
        flows.append(
            {
                "id": flow_id,
                "title": f"{req['title']}の基本フロー",
                "role": "仕様書に記載された利用者",
                "start": "対象機能を利用できる状態",
                "flow": [
                    f"{req['title']}に関連する画面またはメニューを開く",
                    "仕様書に記載された内容を入力または選択する",
                    "画面上の実行ボタンをクリックする",
                    "完了メッセージまたはエラーメッセージを確認する",
                    "一覧、詳細画面、CSVなどで結果を確認する",
                ],
                "requirementIds": [req["id"]],
            }
        )

    return {
        "mode": "fallback",
        "documentTitle": document_title,
        "summary": "AI APIキーが未設定のため、見出し・キーワード・文構造から担保項目とシナリオ骨子を自動生成しました。",
        "flows": flows,
        "requirements": requirements,
        "scenarios": scenarios,
    }


def build_prompt(spec):
    return [
        {
            "role": "system",
            "content": "あなたは日本語仕様書からテスト担保票とシナリオテスト設計書を作るQA設計者です。JSONのみを返してください。",
        },
        {
            "role": "user",
            "content": f"""以下の仕様書から担保票とシナリオテスト設計書を作成してください。

必ず次のJSON形式で返してください。
{{
  "documentTitle": "string",
  "summary": "string",
  "requirements": [
    {{
      "id": "REQ-001",
      "category": "string",
      "title": "string",
      "source": "仕様書の根拠要約",
      "risk": "string",
      "priority": "高|中|低",
      "coverage": "担保済|要確認|未レビュー",
      "acceptance": "担保条件"
    }}
  ],
  "flows": [
    {{
      "id": "FLOW-001",
      "title": "string",
      "role": "string",
      "start": "string",
      "flow": ["string"],
      "requirementIds": ["REQ-001"]
    }}
  ],
  "scenarios": [
    {{
      "id": "SCN-001",
      "requirementIds": ["REQ-001"],
      "flowIds": ["FLOW-001"],
      "title": "string",
      "precondition": "string",
      "steps": ["string"],
      "expected": "string",
      "testData": "string",
      "priority": "高|中|低"
    }}
  ]
}}

抽出方針:
- 仕様書に書かれた機能、業務ルール、入力制約、権限、例外、外部連携、帳票、状態遷移を担保項目にする。
- シナリオは正常系、異常系、境界値、権限差分、状態遷移を優先する。
- シナリオフローを先に作り、シナリオテスト設計書のstepsは対応するflowIdsのflow順に沿って具体化する。
- 根拠が薄い項目はcoverageを要確認にする。

仕様書:
{spec}""",
        },
    ]


def call_ai(spec):
    api_key = os.environ.get("OPENAI_API_KEY")
    if not api_key:
        return None

    payload = {
        "model": os.environ.get("OPENAI_MODEL", "gpt-4.1-mini"),
        "input": build_prompt(spec),
        "text": {"format": {"type": "json_object"}},
    }
    request = urllib.request.Request(
        "https://api.openai.com/v1/responses",
        data=json.dumps(payload).encode("utf-8"),
        headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=60) as response:
            data = json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as error:
        detail = error.read().decode("utf-8")
        raise RuntimeError(f"AI抽出に失敗しました: {error.code} {detail}")

    text = data.get("output_text")
    if not text:
        for item in data.get("output", []):
            for content in item.get("content", []):
                if content.get("type") == "output_text":
                    text = content.get("text")
                    break
    if not text:
        raise RuntimeError("AI応答からJSONを取得できませんでした。")

    result = json.loads(text)
    result["mode"] = "ai"
    return result


MIME_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        return

    def send_json(self, status, payload):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        if self.path != "/api/analyze":
            self.send_json(404, {"error": "Not found"})
            return

        try:
            length = int(self.headers.get("Content-Length", "0"))
            if length > 1_500_000:
                self.send_json(413, {"error": "アップロードできる仕様書は約1.5MBまでです。"})
                return
            body = self.rfile.read(length).decode("utf-8")
            spec = str(json.loads(body).get("spec", "")).strip()
            if len(spec) < 20:
                self.send_json(400, {"error": "仕様書テキストを20文字以上入力してください。"})
                return
            self.send_json(200, call_ai(spec) or build_fallback(spec))
        except Exception as error:
            self.send_json(500, {"error": str(error) or "分析中にエラーが発生しました。"})

    def do_GET(self):
        requested = self.path.split("?", 1)[0]
        if requested == "/":
            requested = "/index.html"

        target = (PUBLIC / requested.lstrip("/")).resolve()
        if not str(target).startswith(str(PUBLIC.resolve())):
            self.send_response(403)
            self.end_headers()
            return

        if not target.exists() or not target.is_file():
            self.send_response(404)
            self.end_headers()
            self.wfile.write(b"Not found")
            return

        body = target.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", MIME_TYPES.get(target.suffix, "application/octet-stream"))
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


if __name__ == "__main__":
    server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    print(f"設計自動化アプリ: http://127.0.0.1:{PORT}", flush=True)
    server.serve_forever()
