import { connection, NextResponse } from "next/server";
import { getEnvStatus } from "@/lib/env";
import { EMBEDDING_DIMENSION, EMBEDDING_MODEL, LLM_MODEL } from "@/lib/gemini";
import { RERANKER_MODEL } from "@/lib/reranker";

export async function GET() {
  await connection();
  const envStatus = getEnvStatus();

  return NextResponse.json({
    ok: envStatus.configured,
    ...envStatus,
    models: {
      embedding: EMBEDDING_MODEL,
      embeddingDimension: EMBEDDING_DIMENSION,
      reranker: RERANKER_MODEL,
      llm: LLM_MODEL,
    },
  });
}
