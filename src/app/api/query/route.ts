import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-error";
import { generateGroundedAnswer } from "@/lib/gemini";
import { log } from "@/lib/logger";
import { queryChunks } from "@/lib/pinecone";
import { rerankChunks } from "@/lib/reranker";

interface QueryRequestBody {
  query?: string;
  topK?: number;
  rerankTopN?: number;
}

export async function POST(request: Request) {
  const startedAt = performance.now();

  try {
    const body = (await request.json()) as QueryRequestBody;
    const query = typeof body.query === "string" ? body.query.trim() : "";

    if (!query) {
      return NextResponse.json(
        { error: "Please enter a question to query the knowledge base." },
        { status: 400 }
      );
    }

    const topK = Math.min(20, Math.max(2, Math.floor(body.topK ?? 10)));
    const rerankTopN = Math.min(topK, Math.max(1, Math.floor(body.rerankTopN ?? 4)));

    const { chunks: retrieved, embedMs, retrieveMs } = await queryChunks(query, topK);

    const rerankStart = performance.now();
    const reranked = await rerankChunks(query, retrieved, rerankTopN);
    const rerankMs = Math.round(performance.now() - rerankStart);

    const llmStart = performance.now();
    const grounded = await generateGroundedAnswer(query, reranked);
    const llmMs = Math.round(performance.now() - llmStart);

    const totalMs = Math.round(performance.now() - startedAt);

    log("info", "api/query", "Completed RAG query", {
      retrievedCount: retrieved.length,
      rerankedCount: reranked.length,
      hasAnswer: grounded.hasAnswer,
      modelUsed: grounded.modelUsed,
      totalMs,
    });

    return NextResponse.json({
      query,
      answer: grounded.answer,
      hasAnswer: grounded.hasAnswer,
      modelUsed: grounded.modelUsed,
      citedIndices: grounded.citedIndices,
      sources: reranked.map((chunk, idx) => ({
        index: idx + 1,
        id: chunk.id,
        title: chunk.metadata.title,
        section: chunk.metadata.section,
        source: chunk.metadata.source,
        chunkIndex: chunk.metadata.chunk_index,
        totalChunks: chunk.metadata.total_chunks,
        vectorScore: Number(chunk.vectorScore.toFixed(4)),
        rerankScore: Number(chunk.rerankScore.toFixed(4)),
        text: chunk.metadata.text,
      })),
      usage: grounded.usage,
      timingMs: {
        embed: embedMs,
        retrieve: retrieveMs,
        rerank: rerankMs,
        llm: llmMs,
        total: totalMs,
      },
    });
  } catch (error) {
    return handleApiError("api/query", error);
  }
}
