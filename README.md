# Stock Dojo

100万円の仮想資金で、株を買う前の「理由」を鍛えるペーパートレードWebアプリです。

## Features

- Stooqから日本株/米国株の現在値を取得
- USD/JPYを使って米国株も円建てで仮想売買
- 買う理由、リスク、撤退条件、期間、株数を入力
- 投資仮説を100点満点で採点
- 保有銘柄、評価額、損益、売買履歴をlocalStorageに保存
- 米国株はSEC company factsから主要指標を取得
- OpenAI APIキーがある場合は相談コーチをAPI応答に切り替え
- APIキーがない場合もローカルのルールベースコーチで動作

## Setup

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

Optional:

```bash
OPENAI_API_KEY=sk-...
OPENAI_MODEL=gpt-4.1-mini
SEC_USER_AGENT="stock-dojo your-email@example.com"
```

## Data Sources

- Quotes: Stooq CSV quote endpoint
- US fundamentals: SEC EDGAR APIs
- Coach: OpenAI Responses API when `OPENAI_API_KEY` is set

## Disclaimer

This app is for education and paper trading only. It does not provide financial advice, brokerage execution, or personalized buy/sell recommendations.
