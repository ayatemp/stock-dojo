import { NextResponse } from "next/server";
import type { Fundamentals } from "@/lib/market";
import { normalizeSymbol } from "@/lib/market";

type SecTickerRow = {
  cik_str: number;
  ticker: string;
  title: string;
};

type SecFactUnit = {
  val: number;
  form?: string;
  filed?: string;
  fy?: number;
  fp?: string;
};

type SecFactsResponse = {
  facts?: Record<
    string,
    Record<
      string,
      {
        units?: Record<string, SecFactUnit[]>;
      }
    >
  >;
};

const SEC_TICKERS_URL = "https://www.sec.gov/files/company_tickers.json";

const metricCandidates = [
  { key: "Revenues", label: "売上高" },
  { key: "RevenueFromContractWithCustomerExcludingAssessedTax", label: "売上高" },
  { key: "NetIncomeLoss", label: "純利益" },
  { key: "OperatingIncomeLoss", label: "営業利益" },
  { key: "Assets", label: "総資産" },
  { key: "StockholdersEquity", label: "自己資本" },
  { key: "EarningsPerShareDiluted", label: "希薄化後EPS" },
];

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const rawSymbol = searchParams.get("symbol") ?? "";
  const symbol = normalizeSymbol(rawSymbol);
  const ticker = symbol.replace(".US", "");

  if (!symbol.endsWith(".US")) {
    return NextResponse.json({
      fundamentals: null,
      note: "SEC filings are available for US-listed symbols only.",
    });
  }

  try {
    const tickers = await fetchSecTickers();
    const company = tickers.find((row) => row.ticker.toUpperCase() === ticker);

    if (!company) {
      return NextResponse.json({ fundamentals: null });
    }

    const cik = company.cik_str.toString().padStart(10, "0");
    const factsUrl = `https://data.sec.gov/api/xbrl/companyfacts/CIK${cik}.json`;
    const response = await fetch(factsUrl, {
      headers: secHeaders(),
      next: { revalidate: 60 * 60 * 6 },
    });

    if (!response.ok) {
      throw new Error(`SEC companyfacts failed: ${response.status}`);
    }

    const facts = (await response.json()) as SecFactsResponse;
    const metrics = extractMetrics(facts);
    const fundamentals: Fundamentals = {
      symbol,
      companyName: company.title,
      cik,
      factsUrl,
      secSearchUrl: `https://www.sec.gov/edgar/search/#/q=${ticker}`,
      metrics,
    };

    return NextResponse.json({ fundamentals });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Fundamentals request failed unexpectedly",
      },
      { status: 502 },
    );
  }
}

async function fetchSecTickers() {
  const response = await fetch(SEC_TICKERS_URL, {
    headers: secHeaders(),
    next: { revalidate: 60 * 60 * 24 },
  });

  if (!response.ok) {
    throw new Error(`SEC ticker list failed: ${response.status}`);
  }

  const data = (await response.json()) as Record<string, SecTickerRow>;
  return Object.values(data);
}

function extractMetrics(facts: SecFactsResponse) {
  const usGaap = facts.facts?.["us-gaap"] ?? {};
  const seen = new Set<string>();

  return metricCandidates
    .flatMap((candidate) => {
      if (seen.has(candidate.label)) {
        return [];
      }

      const fact = usGaap[candidate.key];
      const units = fact?.units;
      const unitKey = units
        ? Object.keys(units).find((key) => units[key]?.length)
        : undefined;

      if (!unitKey || !units?.[unitKey]) {
        return [];
      }

      const latest = [...units[unitKey]]
        .filter((unit) => typeof unit.val === "number")
        .sort((a, b) => (b.filed ?? "").localeCompare(a.filed ?? ""))[0];

      if (!latest) {
        return [];
      }

      seen.add(candidate.label);
      return [
        {
          label: candidate.label,
          value: latest.val,
          unit: unitKey,
          filed: latest.filed,
          form: latest.form,
          fiscalYear: latest.fy,
        },
      ];
    })
    .slice(0, 5);
}

function secHeaders() {
  return {
    "User-Agent":
      process.env.SEC_USER_AGENT ??
      "stock-dojo educational simulator contact@example.com",
    Accept: "application/json",
  };
}
