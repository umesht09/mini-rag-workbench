import { NextResponse } from "next/server";
import { AppConfigError } from "./env";
import { log } from "./logger";

export function handleApiError(scope: string, error: unknown): NextResponse {
  if (error instanceof AppConfigError) {
    log("warn", scope, error.message, { missingKeys: error.missingKeys });
    return NextResponse.json(
      {
        error: error.message,
        code: "MISSING_CONFIG",
        missingKeys: error.missingKeys,
      },
      { status: 503 }
    );
  }

  const message =
    error instanceof Error ? error.message : "An unexpected error occurred.";
  const status = message.includes("429") || message.toLowerCase().includes("rate limit")
    ? 429
    : 500;

  log("error", scope, message, { status });

  return NextResponse.json(
    {
      error: message,
      code: status === 429 ? "RATE_LIMITED" : "INTERNAL_ERROR",
    },
    { status }
  );
}
