import { NextResponse } from "next/server";

type CoachPayload = {
  question: string;
  selectedSymbol?: string;
  portfolioSummary?: string;
  thesisSummary?: string;
};

export async function POST(request: Request) {
  const payload = (await request.json()) as CoachPayload;
  const question = payload.question?.trim();

  if (!question) {
    return NextResponse.json(
      { error: "question is required" },
      { status: 400 },
    );
  }

  if (!process.env.OPENAI_API_KEY) {
    return NextResponse.json({
      answer: localCoach(payload),
      mode: "local",
    });
  }

  try {
    const response = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: process.env.OPENAI_MODEL ?? "gpt-4.1-mini",
        input: [
          {
            role: "system",
            content:
              "You are an educational investing practice coach for a paper-trading app. Do not give personalized financial advice or tell the user to buy/sell. Help the user improve their investment thesis, risk plan, position sizing, and reading checklist. Reply in concise Japanese.",
          },
          {
            role: "user",
            content: [
              payload.selectedSymbol
                ? `Selected symbol: ${payload.selectedSymbol}`
                : "",
              payload.portfolioSummary
                ? `Portfolio: ${payload.portfolioSummary}`
                : "",
              payload.thesisSummary ? `Thesis: ${payload.thesisSummary}` : "",
              `Question: ${question}`,
            ]
              .filter(Boolean)
              .join("\n"),
          },
        ],
      }),
    });

    if (!response.ok) {
      throw new Error(`OpenAI request failed: ${response.status}`);
    }

    const data = (await response.json()) as {
      output_text?: string;
      output?: Array<{
        content?: Array<{ text?: string }>;
      }>;
    };
    const answer =
      data.output_text ??
      data.output
        ?.flatMap((item) => item.content ?? [])
        .map((content) => content.text)
        .filter(Boolean)
        .join("\n")
        .trim();

    return NextResponse.json({
      answer: answer || localCoach(payload),
      mode: "openai",
    });
  } catch (error) {
    return NextResponse.json({
      answer: `${localCoach(payload)}\n\nOpenAI APIの呼び出しは失敗しました: ${
        error instanceof Error ? error.message : "unknown error"
      }`,
      mode: "local",
    });
  }
}

function localCoach(payload: CoachPayload) {
  const symbol = payload.selectedSymbol ?? "この銘柄";
  const question = payload.question.toLowerCase();

  if (question.includes("何株") || question.includes("枚数")) {
    return `${symbol}の枚数は、まず1回の練習で資金の5〜15%に収める前提で考えると落ち着きます。買う理由がまだ60点台なら5%寄り、リスクと撤退条件まで書けているなら10%寄り。大事なのは「当たるか」より、外れた時に学びが残るサイズにすることです。`;
  }

  if (question.includes("読む") || question.includes("資料")) {
    return `${symbol}なら、最初は直近決算、会社のIR資料、競合2社の決算メモを読みましょう。読む時は「売上の伸び」「利益率」「次の四半期で確認する数字」「下がる条件」の4つだけメモすると、買う理由がかなり締まります。`;
  }

  if (question.includes("リスク") || question.includes("怖")) {
    return `リスクは「株価が下がる理由」ではなく「自分の仮説が外れる条件」として書くと扱いやすいです。競合、需要鈍化、利益率悪化、為替、金利、規制のどれが一番効くかを1つ選んで、決算で確認する数字まで落とすのがおすすめです。`;
  }

  return `${symbol}については、買う前に「なぜ今か」「どの数字が伸びるはずか」「反対意見は何か」「何%の資金で試すか」を短く書くと練習になります。ここでは実売買の助言ではなく、仮説の質を上げる方向で一緒に詰めていきましょう。`;
}
