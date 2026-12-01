import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-error";
import {
  chunkDocument,
  DEFAULT_CHUNK_TOKENS,
  DEFAULT_OVERLAP_TOKENS,
} from "@/lib/chunker";
import { log } from "@/lib/logger";
import { upsertChunks } from "@/lib/pinecone";

interface IngestRequestBody {
  text?: string;
  title?: string;
  source?: string;
  chunkSizeTokens?: number;
  overlapTokens?: number;
}

const MAX_TEXT_LENGTH = 250_000;

export async function POST(request: Request) {
  const startedAt = performance.now();

  try {
    const body = (await request.json()) as IngestRequestBody;
    const text = typeof body.text === "string" ? body.text.trim() : "";

    if (!text) {
      return NextResponse.json(
        { error: "Please provide non-empty document text to ingest." },
        { status: 400 }
      );
    }

    if (text.length > MAX_TEXT_LENGTH) {
      return NextResponse.json(
        {
          error: `Document exceeds the ${MAX_TEXT_LENGTH.toLocaleString()} character limit for a single ingest request.`,
        },
        { status: 400 }
      );
    }

    const chunkSizeTokens =
      typeof body.chunkSizeTokens === "number"
        ? body.chunkSizeTokens
        : DEFAULT_CHUNK_TOKENS;
    const overlapTokens =
      typeof body.overlapTokens === "number"
        ? body.overlapTokens
        : DEFAULT_OVERLAP_TOKENS;

    const chunkStart = performance.now();
    const chunks = chunkDocument({
      text,
      title: body.title,
      source: body.source,
      chunkSizeTokens,
      overlapTokens,
    });
    const chunkMs = Math.round(performance.now() - chunkStart);

    if (chunks.length === 0) {
      return NextResponse.json(
        { error: "No valid chunks could be extracted from the input text." },
        { status: 400 }
      );
    }

    const { count: upsertedCount, embedMs, upsertMs } = await upsertChunks(chunks);
    const totalMs = Math.round(performance.now() - startedAt);

    log("info", "api/ingest", "Document ingested successfully", {
      title: chunks[0].metadata.title,
      chunks: upsertedCount,
      totalMs,
    });

    return NextResponse.json({
      success: true,
      title: chunks[0].metadata.title,
      source: chunks[0].metadata.source,
      chunksCreated: upsertedCount,
      sections: Array.from(new Set(chunks.map((c) => c.metadata.section))),
      timingMs: {
        chunk: chunkMs,
        embed: embedMs,
        upsert: upsertMs,
        total: totalMs,
      },
    });
  } catch (error) {
    return handleApiError("api/ingest", error);
  }
}
