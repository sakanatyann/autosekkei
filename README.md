# 設計自動化アプリ

仕様書テキストから、担保票とシナリオテスト設計書の骨組みを作成するWebアプリです。

標準では、ChatGPT/Codexに貼り付けるためのプロンプトを作成します。OpenAI APIキーは不要です。

## 起動

```bash
python3 app.py
```

ブラウザで `http://localhost:5173` を開きます。

## AI抽出を使う場合

```bash
OPENAI_API_KEY=your_api_key python3 app.py
```

`OPENAI_MODEL` を指定しない場合は `gpt-4.1-mini` を使います。APIキーが未設定の場合は、見出し・キーワード・文構造からルールベースで抽出します。

## 無料でAI生成する流れ

1. アプリに仕様書を貼り付ける
2. `ChatGPT/Codex用プロンプト作成` を押す
3. `コピー` を押す
4. ChatGPTまたはCodexに貼り付けて生成する

## 出力

- 担保票
- シナリオテスト設計書
- JSONダウンロード
- CSVダウンロード
