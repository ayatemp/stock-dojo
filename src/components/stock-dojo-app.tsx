"use client";

import {
  Activity,
  BookOpen,
  Bot,
  Check,
  ChevronRight,
  CircleDollarSign,
  ClipboardCheck,
  Loader2,
  Minus,
  Plus,
  RefreshCcw,
  Search,
  Send,
  ShieldAlert,
  TrendingDown,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { Fundamentals, Quote } from "@/lib/market";
import {
  displaySymbol,
  formatCompact,
  formatMoney,
  normalizeSymbol,
} from "@/lib/market";
import { scoreThesis, type ThesisScore } from "@/lib/thesis";

const INITIAL_CASH = 1_000_000;
const STORAGE_KEY = "stock-dojo.v1";

const WATCHLIST = [
  { symbol: "7203.JP", name: "Toyota" },
  { symbol: "6758.JP", name: "Sony Group" },
  { symbol: "7974.JP", name: "Nintendo" },
  { symbol: "9984.JP", name: "SoftBank Group" },
  { symbol: "AAPL.US", name: "Apple" },
  { symbol: "MSFT.US", name: "Microsoft" },
  { symbol: "NVDA.US", name: "NVIDIA" },
  { symbol: "TSLA.US", name: "Tesla" },
];

type Position = {
  symbol: string;
  shares: number;
  avgPrice: number;
  currency: "JPY" | "USD";
};

type Trade = {
  id: string;
  side: "buy" | "sell";
  symbol: string;
  shares: number;
  price: number;
  amountJpy: number;
  fxRate: number;
  thesis: string;
  score?: number;
  createdAt: string;
};

type PersistedState = {
  cash: number;
  positions: Position[];
  trades: Trade[];
};

type ChatMessage = {
  role: "user" | "coach";
  text: string;
};

const questionSeeds = [
  "この銘柄を買わない人は、何を見て反対しそう？",
  "直近決算で、仮説を支える数字はどれ？",
  "20%下がった時、仮説が崩れたと判断する条件は？",
  "同業と比べて、今の株価は高い？安い？",
  "1か月後に見返すなら、何を記録しておく？",
];

export function StockDojoApp() {
  const [state, setState] = useState<PersistedState>({
    cash: INITIAL_CASH,
    positions: [],
    trades: [],
  });
  const [storageReady, setStorageReady] = useState(false);
  const [quotes, setQuotes] = useState<Record<string, Quote>>({});
  const [selectedSymbol, setSelectedSymbol] = useState("7203.JP");
  const [symbolInput, setSymbolInput] = useState("7203");
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [shares, setShares] = useState(10);
  const [thesis, setThesis] = useState("");
  const [risk, setRisk] = useState("");
  const [horizon, setHorizon] = useState("3か月");
  const [exitPlan, setExitPlan] = useState("");
  const [review, setReview] = useState<ThesisScore | null>(null);
  const [fundamentals, setFundamentals] = useState<Fundamentals | null>(null);
  const [quoteStatus, setQuoteStatus] = useState("未取得");
  const [error, setError] = useState("");
  const [chatInput, setChatInput] = useState("");
  const [chatMode, setChatMode] = useState<"local" | "openai" | null>(null);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([
    {
      role: "coach",
      text: "買う理由、リスク、枚数の迷いを投げてください。ここでは実売買の判断ではなく、仮説の質を一緒に上げます。",
    },
  ]);
  const [loading, setLoading] = useState({
    quotes: false,
    fundamentals: false,
    coach: false,
  });

  useEffect(() => {
    queueMicrotask(() => {
      const saved = window.localStorage.getItem(STORAGE_KEY);

      if (!saved) {
        setStorageReady(true);
        return;
      }

      try {
        const parsed = JSON.parse(saved) as PersistedState;
        setState({
          cash: Number.isFinite(parsed.cash) ? parsed.cash : INITIAL_CASH,
          positions: Array.isArray(parsed.positions) ? parsed.positions : [],
          trades: Array.isArray(parsed.trades) ? parsed.trades : [],
        });
      } catch {
        window.localStorage.removeItem(STORAGE_KEY);
      } finally {
        setStorageReady(true);
      }
    });
  }, []);

  useEffect(() => {
    if (!storageReady) return;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }, [state, storageReady]);

  const allSymbols = useMemo(
    () =>
      Array.from(
        new Set([
          ...WATCHLIST.map((item) => item.symbol),
          ...state.positions.map((position) => position.symbol),
          selectedSymbol,
          "USDJPY",
        ]),
      ),
    [selectedSymbol, state.positions],
  );

  const usdJpy = quotes.USDJPY?.price ?? 158;
  const selectedQuote = quotes[selectedSymbol];
  const selectedPosition = state.positions.find(
    (position) => position.symbol === selectedSymbol,
  );

  const portfolio = useMemo(() => {
    const positions = state.positions.map((position) => {
      const quote = quotes[position.symbol];
      const fxRate = position.currency === "USD" ? usdJpy : 1;
      const markPrice = quote?.price ?? position.avgPrice;
      const marketValueJpy = markPrice * position.shares * fxRate;
      const costBasisJpy = position.avgPrice * position.shares * fxRate;
      const pnlJpy = marketValueJpy - costBasisJpy;
      const pnlPct = costBasisJpy > 0 ? (pnlJpy / costBasisJpy) * 100 : 0;

      return {
        ...position,
        quote,
        markPrice,
        marketValueJpy,
        costBasisJpy,
        pnlJpy,
        pnlPct,
      };
    });
    const positionsValue = positions.reduce(
      (sum, position) => sum + position.marketValueJpy,
      0,
    );
    const total = state.cash + positionsValue;
    const pnl = total - INITIAL_CASH;

    return {
      positions,
      positionsValue,
      total,
      pnl,
      pnlPct: (pnl / INITIAL_CASH) * 100,
    };
  }, [quotes, state.cash, state.positions, usdJpy]);

  const estimatedAmountJpy = useMemo(() => {
    if (!selectedQuote || !Number.isFinite(shares)) return 0;
    const fxRate = selectedQuote.currency === "USD" ? usdJpy : 1;
    return selectedQuote.price * Math.max(0, shares) * fxRate;
  }, [selectedQuote, shares, usdJpy]);

  const allocationPct =
    portfolio.total > 0 ? (estimatedAmountJpy / portfolio.total) * 100 : 0;

  const refreshQuotes = useCallback(async (symbols = allSymbols) => {
    setLoading((current) => ({ ...current, quotes: true }));
    setError("");

    try {
      const response = await fetch(
        `/api/quote?symbols=${encodeURIComponent(symbols.join(","))}`,
      );
      const data = (await response.json()) as {
        quotes?: Quote[];
        error?: string;
      };

      if (!response.ok || data.error) {
        throw new Error(data.error ?? "quote request failed");
      }

      setQuotes((current) => ({
        ...current,
        ...(data.quotes ?? []).reduce<Record<string, Quote>>((acc, quote) => {
          acc[quote.symbol] = quote;
          return acc;
        }, {}),
      }));
      setQuoteStatus(new Date().toLocaleTimeString("ja-JP"));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "価格取得に失敗しました");
    } finally {
      setLoading((current) => ({ ...current, quotes: false }));
    }
  }, [allSymbols]);

  const loadFundamentals = useCallback(async (symbol: string) => {
    setFundamentals(null);

    if (!symbol.endsWith(".US")) {
      return;
    }

    setLoading((current) => ({ ...current, fundamentals: true }));

    try {
      const response = await fetch(
        `/api/fundamentals?symbol=${encodeURIComponent(symbol)}`,
      );
      const data = (await response.json()) as {
        fundamentals?: Fundamentals | null;
      };
      setFundamentals(data.fundamentals ?? null);
    } finally {
      setLoading((current) => ({ ...current, fundamentals: false }));
    }
  }, []);

  useEffect(() => {
    queueMicrotask(() => {
      void refreshQuotes(allSymbols);
    });
  }, [allSymbols, refreshQuotes]);

  useEffect(() => {
    queueMicrotask(() => {
      void loadFundamentals(selectedSymbol);
    });
  }, [loadFundamentals, selectedSymbol]);

  function selectSymbol(symbol: string) {
    const normalized = normalizeSymbol(symbol);
    setSelectedSymbol(normalized);
    setSymbolInput(displaySymbol(normalized));
    setReview(null);
  }

  function addSymbol() {
    const normalized = normalizeSymbol(symbolInput);

    if (!normalized) return;

    selectSymbol(normalized);
    void refreshQuotes([normalized, "USDJPY"]);
  }

  function runReview() {
    if (!selectedQuote) {
      setError("先に価格を取得してください");
      return;
    }

    const nextReview = scoreThesis({
      symbol: selectedSymbol,
      thesis,
      risk,
      horizon,
      exitPlan,
      shares,
      quote: selectedQuote,
      allocationPct,
    });

    setReview(nextReview);
  }

  function executeTrade() {
    if (!selectedQuote) {
      setError("先に価格を取得してください");
      return;
    }

    const cleanShares = Math.floor(Number(shares));

    if (!Number.isFinite(cleanShares) || cleanShares <= 0) {
      setError("株数を入力してください");
      return;
    }

    if (side === "buy" && !review) {
      setError("買う前に理由を採点してください");
      return;
    }

    const fxRate = selectedQuote.currency === "USD" ? usdJpy : 1;
    const amountJpy = selectedQuote.price * cleanShares * fxRate;

    if (side === "buy" && amountJpy > state.cash) {
      setError("仮想資金が足りません");
      return;
    }

    if (side === "sell") {
      const currentShares = selectedPosition?.shares ?? 0;
      if (cleanShares > currentShares) {
        setError("保有株数を超えています");
        return;
      }
    }

    setError("");
    setState((current) => {
      const nextPositions = [...current.positions];
      const positionIndex = nextPositions.findIndex(
        (position) => position.symbol === selectedSymbol,
      );

      if (side === "buy") {
        if (positionIndex >= 0) {
          const currentPosition = nextPositions[positionIndex];
          const nextShares = currentPosition.shares + cleanShares;
          nextPositions[positionIndex] = {
            ...currentPosition,
            shares: nextShares,
            avgPrice:
              (currentPosition.avgPrice * currentPosition.shares +
                selectedQuote.price * cleanShares) /
              nextShares,
          };
        } else {
          nextPositions.push({
            symbol: selectedSymbol,
            shares: cleanShares,
            avgPrice: selectedQuote.price,
            currency: selectedQuote.currency,
          });
        }
      } else if (positionIndex >= 0) {
        const currentPosition = nextPositions[positionIndex];
        const nextShares = currentPosition.shares - cleanShares;
        if (nextShares <= 0) {
          nextPositions.splice(positionIndex, 1);
        } else {
          nextPositions[positionIndex] = {
            ...currentPosition,
            shares: nextShares,
          };
        }
      }

      return {
        cash:
          side === "buy"
            ? current.cash - amountJpy
            : current.cash + amountJpy,
        positions: nextPositions,
        trades: [
          {
            id: crypto.randomUUID(),
            side,
            symbol: selectedSymbol,
            shares: cleanShares,
            price: selectedQuote.price,
            amountJpy,
            fxRate,
            thesis: thesis.trim(),
            score: review?.total,
            createdAt: new Date().toISOString(),
          },
          ...current.trades,
        ].slice(0, 60),
      };
    });
  }

  async function askCoach(question = chatInput.trim()) {
    if (!question || loading.coach) return;

    setChatInput("");
    setChatMessages((current) => [...current, { role: "user", text: question }]);
    setLoading((current) => ({ ...current, coach: true }));

    try {
      const response = await fetch("/api/coach", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question,
          selectedSymbol,
          portfolioSummary: `${formatMoney(portfolio.total)} total, ${formatMoney(
            state.cash,
          )} cash, ${portfolio.positions.length} positions`,
          thesisSummary: review
            ? `${review.total}点: ${review.verdict}`
            : [thesis, risk, horizon, exitPlan].filter(Boolean).join(" / "),
        }),
      });
      const data = (await response.json()) as {
        answer?: string;
        mode?: "local" | "openai";
      };

      setChatMode(data.mode ?? "local");
      setChatMessages((current) => [
        ...current,
        { role: "coach", text: data.answer ?? "返答を生成できませんでした。" },
      ]);
    } finally {
      setLoading((current) => ({ ...current, coach: false }));
    }
  }

  function resetSimulation() {
    setState({ cash: INITIAL_CASH, positions: [], trades: [] });
    setReview(null);
    setError("");
  }

  return (
    <main className="min-h-screen bg-[#f7f8f4] text-[#161815]">
      <div className="border-b border-[#d9dfd1] bg-[#fbfcf8]">
        <div className="flex w-full flex-col gap-4 px-4 py-5 sm:px-6 lg:px-8">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#4a6f47]">
                Stock Dojo
              </p>
              <h1 className="mt-1 text-3xl font-semibold tracking-normal text-[#11130f] sm:text-4xl">
                投資仮説を鍛えるペーパートレード
              </h1>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:w-[620px]">
              <StatTile
                label="総資産"
                value={formatMoney(portfolio.total)}
                icon={<Wallet size={18} />}
              />
              <StatTile
                label="現金"
                value={formatMoney(state.cash)}
                icon={<CircleDollarSign size={18} />}
              />
              <StatTile
                label="損益"
                value={`${portfolio.pnl >= 0 ? "+" : ""}${formatMoney(
                  portfolio.pnl,
                )}`}
                trend={portfolio.pnl}
                icon={
                  portfolio.pnl >= 0 ? (
                    <TrendingUp size={18} />
                  ) : (
                    <TrendingDown size={18} />
                  )
                }
              />
              <StatTile
                label="USDJPY"
                value={usdJpy.toFixed(2)}
                icon={<Activity size={18} />}
              />
            </div>
          </div>
          <div className="flex flex-col gap-3 text-sm text-[#586052] sm:flex-row sm:items-center sm:justify-between">
            <p>
              教育用シミュレーターです。実売買の助言ではなく、判断メモを鍛えるための道具です。
            </p>
            <button
              type="button"
              onClick={resetSimulation}
              className="inline-flex h-9 items-center justify-center gap-2 rounded-md border border-[#cdd6c6] bg-white px-3 font-medium text-[#2b3127] transition hover:bg-[#eef3e8]"
            >
              <RefreshCcw size={15} />
              初期化
            </button>
          </div>
        </div>
      </div>

      <div className="grid w-full gap-4 px-4 py-4 sm:px-6 lg:grid-cols-[minmax(0,1fr)_minmax(360px,420px)] lg:px-8">
        <section className="grid gap-4">
          <Panel>
            <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
              <div className="min-w-0 flex-1">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#64705e]">
                      Market
                    </p>
                    <h2 className="mt-1 text-xl font-semibold">銘柄を選ぶ</h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => refreshQuotes()}
                    className="inline-flex h-10 items-center justify-center gap-2 rounded-md bg-[#21321f] px-3 text-sm font-semibold text-white transition hover:bg-[#2d472a]"
                  >
                    {loading.quotes ? (
                      <Loader2 className="animate-spin" size={16} />
                    ) : (
                      <RefreshCcw size={16} />
                    )}
                    更新
                  </button>
                </div>

                <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                  {WATCHLIST.map((item) => {
                    const quote = quotes[item.symbol];
                    const isSelected = item.symbol === selectedSymbol;
                    const dayChange =
                      quote?.open && quote.open > 0
                        ? ((quote.price - quote.open) / quote.open) * 100
                        : 0;

                    return (
                      <button
                        key={item.symbol}
                        type="button"
                        onClick={() => selectSymbol(item.symbol)}
                        className={`min-h-[108px] rounded-lg border p-3 text-left transition ${
                          isSelected
                            ? "border-[#2e6d36] bg-[#edf6ea]"
                            : "border-[#d8dfd1] bg-white hover:border-[#a6b99d]"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate text-base font-semibold">
                              {displaySymbol(item.symbol)}
                            </p>
                            <p className="truncate text-xs text-[#66705e]">
                              {item.name}
                            </p>
                          </div>
                          <ChevronRight
                            size={16}
                            className={isSelected ? "text-[#2e6d36]" : "text-[#8a9483]"}
                          />
                        </div>
                        <div className="mt-4 flex items-end justify-between gap-2">
                          <p className="text-lg font-semibold">
                            {quote
                              ? formatMoney(quote.price, quote.currency)
                              : "取得中"}
                          </p>
                          {quote ? (
                            <p
                              className={`text-xs font-semibold ${
                                dayChange >= 0
                                  ? "text-[#287143]"
                                  : "text-[#b23a48]"
                              }`}
                            >
                              {dayChange >= 0 ? "+" : ""}
                              {dayChange.toFixed(2)}%
                            </p>
                          ) : null}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="w-full rounded-lg border border-[#d8dfd1] bg-[#fcfdf9] p-3 xl:w-[300px]">
                <label
                  htmlFor="symbol"
                  className="text-xs font-semibold uppercase tracking-[0.16em] text-[#64705e]"
                >
                  Symbol
                </label>
                <div className="mt-2 flex gap-2">
                  <input
                    id="symbol"
                    value={symbolInput}
                    onChange={(event) => setSymbolInput(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") addSymbol();
                    }}
                    className="h-10 min-w-0 flex-1 rounded-md border border-[#cad4c2] bg-white px-3 text-sm outline-none transition focus:border-[#397544] focus:ring-2 focus:ring-[#cde8cf]"
                    placeholder="AAPL / 7203"
                  />
                  <button
                    type="button"
                    onClick={addSymbol}
                    className="inline-flex h-10 w-10 items-center justify-center rounded-md bg-[#18736c] text-white transition hover:bg-[#0f5e58]"
                    aria-label="銘柄を取得"
                    title="銘柄を取得"
                  >
                    <Search size={17} />
                  </button>
                </div>
                <div className="mt-4 rounded-md border border-[#e0e5db] bg-white p-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-lg font-semibold">
                        {selectedSymbol}
                      </p>
                      <p className="text-xs text-[#64705e]">
                        更新 {quoteStatus} / Stooq
                      </p>
                    </div>
                    {selectedQuote ? (
                      <p className="text-right text-xl font-semibold">
                        {formatMoney(selectedQuote.price, selectedQuote.currency)}
                      </p>
                    ) : null}
                  </div>
                  {selectedQuote ? (
                    <div className="mt-3 grid grid-cols-3 gap-2 text-xs text-[#5d6756]">
                      <span>高値 {displayNullable(selectedQuote.high)}</span>
                      <span>安値 {displayNullable(selectedQuote.low)}</span>
                      <span>出来高 {selectedQuote.volume ? formatCompact(selectedQuote.volume) : "-"}</span>
                    </div>
                  ) : null}
                </div>
              </div>
            </div>
            {error ? (
              <div className="mt-3 flex items-start gap-2 rounded-md border border-[#e3b0ad] bg-[#fff4f2] px-3 py-2 text-sm text-[#9f2f2f]">
                <ShieldAlert className="mt-0.5 shrink-0" size={16} />
                <span>{error}</span>
              </div>
            ) : null}
          </Panel>

          <div className="grid gap-4 xl:grid-cols-[1.05fr_0.95fr]">
            <Panel>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#64705e]">
                    Thesis
                  </p>
                  <h2 className="mt-1 text-xl font-semibold">買う理由を書く</h2>
                </div>
                <div className="inline-flex rounded-md border border-[#ccd5c7] bg-white p-1">
                  <button
                    type="button"
                    onClick={() => setSide("buy")}
                    className={`inline-flex h-8 items-center gap-1 rounded px-3 text-sm font-semibold ${
                      side === "buy"
                        ? "bg-[#2f7a3b] text-white"
                        : "text-[#52604d] hover:bg-[#eef3e8]"
                    }`}
                  >
                    <Plus size={15} />
                    買い
                  </button>
                  <button
                    type="button"
                    onClick={() => setSide("sell")}
                    className={`inline-flex h-8 items-center gap-1 rounded px-3 text-sm font-semibold ${
                      side === "sell"
                        ? "bg-[#b64a5a] text-white"
                        : "text-[#52604d] hover:bg-[#eef3e8]"
                    }`}
                  >
                    <Minus size={15} />
                    売り
                  </button>
                </div>
              </div>

              <div className="mt-4 grid gap-3">
                <TextArea
                  label="買う理由"
                  value={thesis}
                  onChange={setThesis}
                  placeholder="例: EV事業ではなく、ハイブリッド需要と円安耐性が次の決算で効くと考える..."
                  rows={5}
                />
                <div className="grid gap-3 sm:grid-cols-2">
                  <TextArea
                    label="リスク"
                    value={risk}
                    onChange={setRisk}
                    placeholder="例: 為替が円高に振れる、北米販売が落ちる..."
                    rows={4}
                  />
                  <TextArea
                    label="撤退条件"
                    value={exitPlan}
                    onChange={setExitPlan}
                    placeholder="例: 次決算で営業利益率が想定より悪化したら半分売る..."
                    rows={4}
                  />
                </div>
                <div className="grid gap-3 sm:grid-cols-3">
                  <Field label="期間">
                    <input
                      value={horizon}
                      onChange={(event) => setHorizon(event.target.value)}
                      className="h-11 w-full rounded-md border border-[#cad4c2] bg-white px-3 text-sm outline-none transition focus:border-[#397544] focus:ring-2 focus:ring-[#cde8cf]"
                    />
                  </Field>
                  <Field label="株数">
                    <input
                      type="number"
                      min="1"
                      step="1"
                      value={shares}
                      onChange={(event) => setShares(Number(event.target.value))}
                      className="h-11 w-full rounded-md border border-[#cad4c2] bg-white px-3 text-sm outline-none transition focus:border-[#397544] focus:ring-2 focus:ring-[#cde8cf]"
                    />
                  </Field>
                  <Field label="想定額">
                    <div className="flex h-11 items-center rounded-md border border-[#cad4c2] bg-[#f6f8f1] px-3 text-sm font-semibold">
                      {formatMoney(estimatedAmountJpy)}
                    </div>
                  </Field>
                </div>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <button
                    type="button"
                    onClick={runReview}
                    className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-md bg-[#16382f] px-4 text-sm font-semibold text-white transition hover:bg-[#245143]"
                  >
                    <ClipboardCheck size={17} />
                    採点
                  </button>
                  <button
                    type="button"
                    onClick={executeTrade}
                    className={`inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-md px-4 text-sm font-semibold text-white transition ${
                      side === "buy"
                        ? "bg-[#2f7a3b] hover:bg-[#256431]"
                        : "bg-[#b64a5a] hover:bg-[#963747]"
                    }`}
                  >
                    <Check size={17} />
                    仮想で{side === "buy" ? "買う" : "売る"}
                  </button>
                </div>
              </div>
            </Panel>

            <Panel>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#64705e]">
                    Score
                  </p>
                  <h2 className="mt-1 text-xl font-semibold">採点結果</h2>
                </div>
                <ScoreBadge score={review?.total} />
              </div>

              {review ? (
                <div className="mt-4 space-y-4">
                  <div>
                    <p className="text-lg font-semibold">{review.label}</p>
                    <p className="mt-1 text-sm leading-6 text-[#55604f]">
                      {review.verdict}
                    </p>
                  </div>
                  <div className="grid gap-2">
                    {review.dimensions.map((dimension) => (
                      <div key={dimension.key}>
                        <div className="mb-1 flex items-center justify-between gap-2 text-sm">
                          <span className="font-semibold">{dimension.label}</span>
                          <span className="text-[#64705e]">
                            {dimension.score}/{dimension.max}
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-[#e4eadf]">
                          <div
                            className="h-2 rounded-full bg-[#287143]"
                            style={{
                              width: `${(dimension.score / dimension.max) * 100}%`,
                            }}
                          />
                        </div>
                        <p className="mt-1 text-xs leading-5 text-[#64705e]">
                          {dimension.note}
                        </p>
                      </div>
                    ))}
                  </div>
                  <div className="grid gap-2">
                    {review.feedback.map((item) => (
                      <p
                        key={item}
                        className="rounded-md border border-[#dbe2d5] bg-[#fbfcf8] px-3 py-2 text-sm leading-6 text-[#3d4538]"
                      >
                        {item}
                      </p>
                    ))}
                  </div>
                </div>
              ) : (
                <EmptyState
                  title="まだ採点していません"
                  body="買う理由、リスク、撤退条件を書いてから採点します。"
                />
              )}
            </Panel>
          </div>

          <div className="grid gap-4 xl:grid-cols-2">
            <Panel>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#64705e]">
                    Portfolio
                  </p>
                  <h2 className="mt-1 text-xl font-semibold">保有と履歴</h2>
                </div>
                <p className="text-sm font-semibold text-[#64705e]">
                  {portfolio.positions.length} positions
                </p>
              </div>
              <div className="mt-4 grid gap-3">
                {portfolio.positions.length ? (
                  portfolio.positions.map((position) => (
                    <div
                      key={position.symbol}
                      className="rounded-lg border border-[#d8dfd1] bg-white p-3"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <button
                          type="button"
                          onClick={() => selectSymbol(position.symbol)}
                          className="min-w-0 text-left"
                        >
                          <p className="truncate font-semibold">
                            {position.symbol}
                          </p>
                          <p className="text-xs text-[#64705e]">
                            {position.shares}株 / 平均{" "}
                            {formatMoney(position.avgPrice, position.currency)}
                          </p>
                        </button>
                        <div className="text-right">
                          <p className="font-semibold">
                            {formatMoney(position.marketValueJpy)}
                          </p>
                          <p
                            className={`text-xs font-semibold ${
                              position.pnlJpy >= 0
                                ? "text-[#287143]"
                                : "text-[#b23a48]"
                            }`}
                          >
                            {position.pnlJpy >= 0 ? "+" : ""}
                            {formatMoney(position.pnlJpy)} /{" "}
                            {position.pnlPct.toFixed(1)}%
                          </p>
                        </div>
                      </div>
                    </div>
                  ))
                ) : (
                  <EmptyState
                    title="保有なし"
                    body="採点後に仮想買いすると、ここに記録されます。"
                  />
                )}
              </div>

              <div className="mt-5 border-t border-[#dde4d8] pt-4">
                <p className="text-sm font-semibold">最近の売買</p>
                <div className="mt-3 grid max-h-[320px] gap-2 overflow-auto pr-1">
                  {state.trades.length ? (
                    state.trades.map((trade) => (
                      <div
                        key={trade.id}
                        className="flex items-start justify-between gap-3 rounded-md border border-[#e0e5db] bg-[#fcfdf9] px-3 py-2 text-sm"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold">
                            {trade.side === "buy" ? "買い" : "売り"}{" "}
                            {trade.symbol} {trade.shares}株
                          </p>
                          <p className="truncate text-xs text-[#64705e]">
                            {new Date(trade.createdAt).toLocaleString("ja-JP")}
                            {trade.score ? ` / ${trade.score}点` : ""}
                          </p>
                        </div>
                        <p className="shrink-0 font-semibold">
                          {formatMoney(trade.amountJpy)}
                        </p>
                      </div>
                    ))
                  ) : (
                    <p className="text-sm text-[#64705e]">まだ履歴がありません。</p>
                  )}
                </div>
              </div>
            </Panel>

            <Panel>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#64705e]">
                    Research
                  </p>
                  <h2 className="mt-1 text-xl font-semibold">読むもの</h2>
                </div>
                {loading.fundamentals ? (
                  <Loader2 className="animate-spin text-[#64705e]" size={18} />
                ) : (
                  <BookOpen className="text-[#64705e]" size={18} />
                )}
              </div>

              <div className="mt-4 grid gap-3">
                {fundamentals ? (
                  <div className="rounded-lg border border-[#d8dfd1] bg-white p-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate font-semibold">
                          {fundamentals.companyName}
                        </p>
                        <p className="text-xs text-[#64705e]">
                          SEC CIK {fundamentals.cik}
                        </p>
                      </div>
                      <a
                        href={fundamentals.secSearchUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="rounded-md border border-[#cad4c2] px-2 py-1 text-xs font-semibold text-[#305c35] transition hover:bg-[#eef3e8]"
                      >
                        EDGAR
                      </a>
                    </div>
                    <div className="mt-3 grid gap-2 sm:grid-cols-2">
                      {fundamentals.metrics.map((metric) => (
                        <div
                          key={`${metric.label}-${metric.unit}`}
                          className="rounded-md bg-[#f5f8f0] px-3 py-2"
                        >
                          <p className="text-xs text-[#64705e]">
                            {metric.label}
                          </p>
                          <p className="font-semibold">
                            {metric.unit === "USD" || metric.unit === "USD/shares"
                              ? formatCompact(metric.value)
                              : formatCompact(metric.value)}{" "}
                            {metric.unit}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : selectedSymbol.endsWith(".US") ? (
                  <p className="rounded-lg border border-[#d8dfd1] bg-white p-3 text-sm text-[#64705e]">
                    SECデータは取得中、または対象外です。
                  </p>
                ) : (
                  <p className="rounded-lg border border-[#d8dfd1] bg-white p-3 text-sm text-[#64705e]">
                    日本株はIR/決算短信の検索リンクを使います。
                  </p>
                )}

                {(review?.readings ?? fallbackReadings(selectedSymbol)).map(
                  (item) => (
                    <a
                      key={`${item.title}-${item.reason}`}
                      href={item.url ?? "#"}
                      target={item.url ? "_blank" : undefined}
                      rel={item.url ? "noreferrer" : undefined}
                      className="rounded-lg border border-[#d8dfd1] bg-white p-3 transition hover:border-[#a6b99d] hover:bg-[#fbfcf8]"
                    >
                      <p className="font-semibold">{item.title}</p>
                      <p className="mt-1 text-sm leading-6 text-[#64705e]">
                        {item.reason}
                      </p>
                    </a>
                  ),
                )}
              </div>
            </Panel>
          </div>
        </section>

        <aside className="grid gap-4 self-start lg:sticky lg:top-4">
          <Panel>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#64705e]">
                  Question Room
                </p>
                <h2 className="mt-1 text-xl font-semibold">問いを飛ばす</h2>
              </div>
              <Bot className="text-[#64705e]" size={19} />
            </div>
            <div className="mt-4 grid gap-2">
              {(review?.questions ?? questionSeeds).map((question) => (
                <button
                  type="button"
                  key={question}
                  onClick={() => askCoach(question)}
                  className="rounded-lg border border-[#d8dfd1] bg-white p-3 text-left text-sm font-medium leading-6 transition hover:border-[#18736c] hover:bg-[#f4fbf9]"
                >
                  {question}
                </button>
              ))}
            </div>
          </Panel>

          <Panel className="min-h-[540px]">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#64705e]">
                  Codex Coach
                </p>
                <h2 className="mt-1 text-xl font-semibold">相談する</h2>
              </div>
              <span className="rounded-md bg-[#edf6ea] px-2 py-1 text-xs font-semibold text-[#2e6d36]">
                {chatMode === "openai" ? "OpenAI" : "Local"}
              </span>
            </div>

            <div className="mt-4 flex h-[380px] flex-col gap-3 overflow-auto rounded-lg border border-[#d8dfd1] bg-[#fbfcf8] p-3">
              {chatMessages.map((message, index) => (
                <div
                  key={`${message.role}-${index}`}
                  className={`max-w-[92%] rounded-lg px-3 py-2 text-sm leading-6 ${
                    message.role === "user"
                      ? "ml-auto bg-[#16382f] text-white"
                      : "bg-white text-[#2f372b]"
                  }`}
                >
                  {message.text}
                </div>
              ))}
              {loading.coach ? (
                <div className="flex items-center gap-2 text-sm text-[#64705e]">
                  <Loader2 className="animate-spin" size={16} />
                  考え中
                </div>
              ) : null}
            </div>

            <form
              className="mt-3 flex gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                void askCoach();
              }}
            >
              <input
                value={chatInput}
                onChange={(event) => setChatInput(event.target.value)}
                className="h-11 min-w-0 flex-1 rounded-md border border-[#cad4c2] bg-white px-3 text-sm outline-none transition focus:border-[#397544] focus:ring-2 focus:ring-[#cde8cf]"
                placeholder="何株にする？リスクは？"
              />
              <button
                type="submit"
                className="inline-flex h-11 w-11 items-center justify-center rounded-md bg-[#18736c] text-white transition hover:bg-[#0f5e58]"
                aria-label="相談を送信"
                title="相談を送信"
              >
                <Send size={17} />
              </button>
            </form>
          </Panel>
        </aside>
      </div>
    </main>
  );
}

function Panel({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`rounded-lg border border-[#d8dfd1] bg-[#fffffb] p-4 shadow-[0_1px_0_rgba(22,24,21,0.04)] ${className}`}
    >
      {children}
    </div>
  );
}

function StatTile({
  label,
  value,
  icon,
  trend,
}: {
  label: string;
  value: string;
  icon: React.ReactNode;
  trend?: number;
}) {
  const color =
    trend === undefined
      ? "text-[#3d4538]"
      : trend >= 0
        ? "text-[#287143]"
        : "text-[#b23a48]";

  return (
    <div className="min-h-[78px] rounded-lg border border-[#d8dfd1] bg-white p-3">
      <div className="flex items-center justify-between gap-2 text-[#64705e]">
        <p className="text-xs font-semibold uppercase tracking-[0.12em]">
          {label}
        </p>
        {icon}
      </div>
      <p className={`mt-2 truncate text-lg font-semibold ${color}`}>{value}</p>
    </div>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="grid gap-1.5">
      <span className="text-xs font-semibold uppercase tracking-[0.14em] text-[#64705e]">
        {label}
      </span>
      {children}
    </label>
  );
}

function TextArea({
  label,
  value,
  onChange,
  placeholder,
  rows,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  rows: number;
}) {
  return (
    <Field label={label}>
      <textarea
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        rows={rows}
        className="w-full resize-none rounded-md border border-[#cad4c2] bg-white px-3 py-2 text-sm leading-6 outline-none transition placeholder:text-[#9aa494] focus:border-[#397544] focus:ring-2 focus:ring-[#cde8cf]"
      />
    </Field>
  );
}

function ScoreBadge({ score }: { score?: number }) {
  if (score === undefined) {
    return (
      <div className="flex h-16 w-16 items-center justify-center rounded-full border border-[#d8dfd1] bg-[#f6f8f1] text-sm font-semibold text-[#64705e]">
        --点
      </div>
    );
  }

  const color =
    score >= 78
      ? "bg-[#287143] text-white"
      : score >= 60
        ? "bg-[#c7902f] text-white"
        : "bg-[#b64a5a] text-white";

  return (
    <div
      className={`flex h-16 w-16 items-center justify-center rounded-full text-lg font-semibold ${color}`}
    >
      {score}
    </div>
  );
}

function EmptyState({ title, body }: { title: string; body: string }) {
  return (
    <div className="mt-4 rounded-lg border border-dashed border-[#cbd5c4] bg-[#fbfcf8] p-4">
      <p className="font-semibold">{title}</p>
      <p className="mt-1 text-sm leading-6 text-[#64705e]">{body}</p>
    </div>
  );
}

function displayNullable(value: number | null) {
  return value === null ? "-" : new Intl.NumberFormat("ja-JP").format(value);
}

function fallbackReadings(symbol: string) {
  const ticker = displaySymbol(symbol);

  return [
    {
      title: "直近決算",
      reason: "売上、利益率、会社側の見通しを確認する",
      url: symbol.endsWith(".US")
        ? `https://www.sec.gov/edgar/search/#/q=${ticker}`
        : `https://www.google.com/search?q=${encodeURIComponent(`${ticker} 決算短信 IR`)}`,
    },
    {
      title: "競合比較",
      reason: "同じ業界の追い風か、この会社だけの強みかを分ける",
    },
    {
      title: "バリュエーション",
      reason: "良い会社を高すぎる価格で買っていないかを見る",
      url: "https://www.jpx.co.jp/learning/basics/index.html",
    },
  ];
}
