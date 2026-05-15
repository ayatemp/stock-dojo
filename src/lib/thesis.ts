import type { Quote } from "./market";

export type ThesisInput = {
  symbol: string;
  thesis: string;
  risk: string;
  horizon: string;
  exitPlan: string;
  shares: number;
  quote?: Quote;
  allocationPct: number;
};

export type ThesisScore = {
  total: number;
  label: string;
  verdict: string;
  dimensions: Array<{
    key: "logic" | "evidence" | "valuation" | "risk" | "sizing";
    label: string;
    score: number;
    max: number;
    note: string;
  }>;
  feedback: string[];
  questions: string[];
  readings: Array<{
    title: string;
    reason: string;
    url?: string;
  }>;
};

const evidenceWords = [
  "売上",
  "利益",
  "営業利益",
  "eps",
  "roe",
  "roic",
  "margin",
  "market share",
  "シェア",
  "決算",
  "guidance",
  "ガイダンス",
  "cash flow",
  "fcf",
  "per",
  "pbr",
  "psr",
  "前年比",
  "yoy",
  "qoq",
];

const riskWords = [
  "リスク",
  "下落",
  "競合",
  "金利",
  "為替",
  "規制",
  "景気",
  "過大評価",
  "失敗",
  "損切り",
  "撤退",
  "弱点",
  "bear",
  "downside",
];

const valuationWords = [
  "per",
  "pbr",
  "psr",
  "dcf",
  "fcf",
  "eps",
  "倍率",
  "割安",
  "割高",
  "時価総額",
  "営業利益",
  "利益率",
  "成長率",
];

export function scoreThesis(input: ThesisInput): ThesisScore {
  const allText = [
    input.thesis,
    input.risk,
    input.horizon,
    input.exitPlan,
  ]
    .join("\n")
    .toLowerCase();

  const logic = clampScore(
    8 +
      Math.min(input.thesis.length / 22, 12) +
      (hasAny(allText, ["なぜ", "because", "理由", "仮説"]) ? 4 : 0) +
      (hasAny(allText, ["一方", "ただし", "反対", "逆に"]) ? 3 : 0),
    25,
  );

  const evidence = clampScore(
    4 +
      Math.min(countMatches(allText, evidenceWords) * 3.5, 13) +
      (/\d/.test(allText) ? 5 : 0) +
      (hasAny(allText, ["ir", "10-k", "有価証券報告書", "決算短信"]) ? 3 : 0),
    25,
  );

  const valuation = clampScore(
    3 +
      Math.min(countMatches(allText, valuationWords) * 4, 16) +
      (hasAny(allText, ["比較", "同業", "peer", "過去平均"]) ? 4 : 0),
    20,
  );

  const risk = clampScore(
    3 +
      Math.min(countMatches(allText, riskWords) * 3.5, 15) +
      (input.risk.length > 40 ? 4 : 0) +
      (input.exitPlan.length > 20 ? 3 : 0),
    20,
  );

  const allocationPenalty =
    input.allocationPct > 35 ? -7 : input.allocationPct > 20 ? -3 : 0;
  const sizing = clampScore(
    4 +
      (input.shares > 0 ? 2 : 0) +
      (input.allocationPct > 0 && input.allocationPct <= 15 ? 4 : 0) +
      (input.allocationPct > 15 && input.allocationPct <= 25 ? 2 : 0) +
      allocationPenalty,
    10,
  );

  const dimensions = [
    {
      key: "logic" as const,
      label: "仮説",
      score: logic,
      max: 25,
      note:
        logic >= 19
          ? "買う理由に因果が見えています"
          : "なぜ今この銘柄なのかを一段だけ具体化したいです",
    },
    {
      key: "evidence" as const,
      label: "根拠",
      score: evidence,
      max: 25,
      note:
        evidence >= 18
          ? "数字や一次情報に触れています"
          : "決算・IR・市場規模などの一次情報を足すと強くなります",
    },
    {
      key: "valuation" as const,
      label: "価格感",
      score: valuation,
      max: 20,
      note:
        valuation >= 14
          ? "株価と業績の関係に言及できています"
          : "PER/PBR/FCF/同業比較のどれかを入れたいです",
    },
    {
      key: "risk" as const,
      label: "リスク",
      score: risk,
      max: 20,
      note:
        risk >= 14
          ? "負け筋と撤退条件が見えています"
          : "外れた時の条件と損切り基準を先に書くと練習効果が上がります",
    },
    {
      key: "sizing" as const,
      label: "枚数",
      score: sizing,
      max: 10,
      note:
        input.allocationPct <= 15
          ? "初回練習として抑えめの配分です"
          : "1銘柄の比率が高めです。少額で検証する案もあります",
    },
  ];

  const total = Math.round(
    dimensions.reduce((sum, dimension) => sum + dimension.score, 0),
  );
  const weak = dimensions
    .filter((dimension) => dimension.score / dimension.max < 0.62)
    .map((dimension) => dimension.key);

  return {
    total,
    label:
      total >= 78
        ? "実験してよい仮説"
        : total >= 60
          ? "小さく試せる仮説"
          : "保留したい仮説",
    verdict:
      total >= 78
        ? "買う前のメモとしてかなり形になっています。次は決算後に仮説が崩れたかを確認しましょう。"
        : total >= 60
          ? "買うなら少額で、足りない根拠を読みながら検証する段階です。"
          : "今は勢いで買わず、問いを潰してから再採点するのがよさそうです。",
    dimensions,
    feedback: buildFeedback(weak, input),
    questions: buildQuestions(weak, input.symbol),
    readings: buildReadings(weak, input.symbol),
  };
}

function buildFeedback(
  weak: ThesisScore["dimensions"][number]["key"][],
  input: ThesisInput,
) {
  const feedback = [];

  if (weak.includes("logic")) {
    feedback.push("買う理由を「何が変化するから、株価がどう反応するか」の形にすると採点が伸びます。");
  }

  if (weak.includes("evidence")) {
    feedback.push("売上、利益率、受注、ユーザー数など、1つでいいので数字を添えると仮説が検証可能になります。");
  }

  if (weak.includes("valuation")) {
    feedback.push("PERや利益成長率など、今の価格が高いのか安いのかを判断する材料を足しましょう。");
  }

  if (weak.includes("risk")) {
    feedback.push("下がる条件を先に書くと、買った後に都合よく解釈しにくくなります。");
  }

  if (input.allocationPct > 20) {
    feedback.push("初回練習では1銘柄20%超は強めです。半分の枚数でも同じ仮説を試せます。");
  }

  if (feedback.length === 0) {
    feedback.push("良い練習メモです。次は買った後に、想定と違ったニュースを1つ探して反証してみましょう。");
  }

  return feedback;
}

function buildQuestions(
  weak: ThesisScore["dimensions"][number]["key"][],
  symbol: string,
) {
  const questions = [
    `${symbol}を買わない人は、どの数字を見て反対しそうですか？`,
    "20%下がった時に、仮説が崩れたのか一時的なノイズなのかをどう判定しますか？",
  ];

  if (weak.includes("valuation")) {
    questions.unshift("同業と比べて、今の株価倍率は高いですか、安いですか？");
  }

  if (weak.includes("evidence")) {
    questions.unshift("直近決算で、あなたの仮説を一番支える数字は何ですか？");
  }

  return questions.slice(0, 4);
}

function buildReadings(
  weak: ThesisScore["dimensions"][number]["key"][],
  symbol: string,
) {
  const ticker = symbol.replace(".US", "").replace(".JP", "");
  const readings: ThesisScore["readings"] = [
    {
      title: "直近の決算資料",
      reason: "買う理由を数字で検証するため",
      url: symbol.endsWith(".US")
        ? `https://www.sec.gov/edgar/search/#/q=${ticker}`
        : `https://www.google.com/search?q=${encodeURIComponent(`${ticker} 決算短信 IR`)}`,
    },
    {
      title: "競合2社の決算メモ",
      reason: "その会社だけでなく、業界全体の追い風かを切り分けるため",
    },
  ];

  if (weak.includes("valuation")) {
    readings.push({
      title: "PER/PBR/FCFの基礎",
      reason: "良い会社でも高すぎる価格ならリターンが出にくいため",
      url: "https://www.jpx.co.jp/learning/basics/index.html",
    });
  }

  if (weak.includes("risk")) {
    readings.push({
      title: "ポジションサイズと損切りの記録",
      reason: "練習で一番伸びるのは、買う前に負け方を決める習慣です",
    });
  }

  return readings.slice(0, 4);
}

function hasAny(text: string, words: string[]) {
  return words.some((word) => text.includes(word.toLowerCase()));
}

function countMatches(text: string, words: string[]) {
  return words.reduce(
    (sum, word) => sum + (text.includes(word.toLowerCase()) ? 1 : 0),
    0,
  );
}

function clampScore(score: number, max: number) {
  return Math.max(0, Math.min(max, Math.round(score)));
}
