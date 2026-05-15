export type MarketRegion = "JP" | "US" | "FX";

export type Quote = {
  symbol: string;
  displaySymbol: string;
  region: MarketRegion;
  currency: "JPY" | "USD";
  price: number;
  open: number | null;
  high: number | null;
  low: number | null;
  volume: number | null;
  date: string;
  time: string;
  source: "Stooq";
};

export type Fundamentals = {
  symbol: string;
  companyName: string;
  cik: string;
  factsUrl: string;
  secSearchUrl: string;
  metrics: Array<{
    label: string;
    value: number;
    unit: string;
    filed?: string;
    form?: string;
    fiscalYear?: number;
  }>;
};

const STOOQ_URL = "https://stooq.com/q/l/";

export function normalizeSymbol(rawSymbol: string) {
  const cleaned = rawSymbol.trim().toUpperCase().replace(/\s+/g, "");

  if (!cleaned) {
    return "";
  }

  if (cleaned === "USDJPY") {
    return cleaned;
  }

  if (/^\d{4}$/.test(cleaned)) {
    return `${cleaned}.JP`;
  }

  if (cleaned.endsWith(".JP") || cleaned.endsWith(".US")) {
    return cleaned;
  }

  return `${cleaned}.US`;
}

export function displaySymbol(symbol: string) {
  return symbol.replace(".US", "").replace(".JP", "");
}

export function regionForSymbol(symbol: string): MarketRegion {
  if (symbol === "USDJPY") return "FX";
  if (symbol.endsWith(".JP")) return "JP";
  return "US";
}

export function currencyForSymbol(symbol: string): "JPY" | "USD" {
  return symbol.endsWith(".JP") || symbol === "USDJPY" ? "JPY" : "USD";
}

export async function fetchStooqQuotes(symbols: string[]): Promise<Quote[]> {
  const normalizedSymbols = Array.from(
    new Set(symbols.map(normalizeSymbol).filter(Boolean)),
  );

  if (normalizedSymbols.length === 0) {
    return [];
  }

  const quotes = await Promise.all(
    normalizedSymbols.map((symbol) => fetchSingleStooqQuote(symbol)),
  );

  return quotes.filter((quote): quote is Quote => quote !== null);
}

async function fetchSingleStooqQuote(symbol: string): Promise<Quote | null> {
  const query = new URLSearchParams({
    s: symbol.toLowerCase(),
    f: "sd2t2ohlcv",
    h: "",
    e: "csv",
  });

  const response = await fetch(`${STOOQ_URL}?${query.toString()}`, {
    headers: {
      "User-Agent": "stock-dojo educational simulator",
    },
    next: { revalidate: 60 },
  });

  if (!response.ok) {
    throw new Error(`Stooq request failed: ${response.status}`);
  }

  const text = await response.text();
  const rows = parseCsv(text);
  const row = rows[1];

  if (!row) {
    return null;
  }

  const [returnedSymbol, date, time, open, high, low, close, volume] = row;
  const price = toNumber(close);

  if (!returnedSymbol || returnedSymbol === "N/D" || price === null) {
    return null;
  }

  const normalized = normalizeSymbol(returnedSymbol);

  return {
    symbol: normalized,
    displaySymbol: displaySymbol(normalized),
    region: regionForSymbol(normalized),
    currency: currencyForSymbol(normalized),
    price,
    open: toNumber(open),
    high: toNumber(high),
    low: toNumber(low),
    volume: toNumber(volume),
    date,
    time,
    source: "Stooq" as const,
  };
}

export function parseCsv(text: string) {
  return text
    .trim()
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => {
      const cells: string[] = [];
      let current = "";
      let quoted = false;

      for (let index = 0; index < line.length; index += 1) {
        const char = line[index];
        const next = line[index + 1];

        if (char === '"' && next === '"') {
          current += '"';
          index += 1;
          continue;
        }

        if (char === '"') {
          quoted = !quoted;
          continue;
        }

        if (char === "," && !quoted) {
          cells.push(current);
          current = "";
          continue;
        }

        current += char;
      }

      cells.push(current);
      return cells;
    });
}

export function toNumber(value?: string | null) {
  if (!value) return null;
  const parsed = Number(value.replaceAll(",", ""));
  return Number.isFinite(parsed) ? parsed : null;
}

export function formatMoney(value: number, currency: "JPY" | "USD" = "JPY") {
  return new Intl.NumberFormat(currency === "JPY" ? "ja-JP" : "en-US", {
    style: "currency",
    currency,
    maximumFractionDigits: currency === "JPY" ? 0 : 2,
  }).format(value);
}

export function formatCompact(value: number) {
  return new Intl.NumberFormat("ja-JP", {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(value);
}
