import { NextResponse } from "next/server";
import { fetchStooqQuotes } from "@/lib/market";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const symbols = searchParams
    .get("symbols")
    ?.split(",")
    .map((symbol) => symbol.trim())
    .filter(Boolean);

  if (!symbols?.length) {
    return NextResponse.json(
      { error: "symbols query is required" },
      { status: 400 },
    );
  }

  try {
    const quotes = await fetchStooqQuotes(symbols);
    return NextResponse.json({ quotes, updatedAt: new Date().toISOString() });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Quote request failed unexpectedly",
      },
      { status: 502 },
    );
  }
}
