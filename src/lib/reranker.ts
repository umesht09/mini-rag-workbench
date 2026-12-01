import { getServerEnv } from "./env";
import { log } from "./logger";
import type { RetrievedChunk } from "./pinecone";

export const RERANKER_MODEL = "jina-reranker-v2-base-multilingual";
const JINA_RERANK_URL = "https://api.jina.ai/v1/rerank";

export interface RerankedChunk extends RetrievedChunk {
  rerankScore: number;
}

interface JinaRerankResponse {
  results?: Array<{
    index: number;
    relevance_score: number;
  }>;
  detail?: string;
}

export async function rerankChunks(
  query: string,
  chunks: RetrievedChunk[],
  topN = 4
): Promise<RerankedChunk[]> {
  if (chunks.length === 0) return [];

  const env = getServerEnv();
  const boundedTopN = Math.min(topN, chunks.length);

  const response = await fetch(JINA_RERANK_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${env.jinaApiKey}`,
    },
    body: JSON.stringify({
      model: RERANKER_MODEL,
      query,
      top_n: boundedTopN,
      documents: chunks.map((c) => c.metadata.text),
      return_documents: false,
    }),
  });

  if (!response.ok) {
    const errorText = await response.text().catch(() => "");
    throw new Error(
      `Jina Reranker API failed (${response.status}): ${errorText || response.statusText}`
    );
  }

  const data = (await response.json()) as JinaRerankResponse;
  const results = data.results ?? [];

  const reranked: RerankedChunk[] = [];
  for (const item of results) {
    const original = chunks[item.index];
    if (!original) continue;
    reranked.push({
      ...original,
      rerankScore: item.relevance_score,
    });
  }

  log("info", "reranker", "Reranked retrieved chunks", {
    model: RERANKER_MODEL,
    inputCount: chunks.length,
    outputCount: reranked.length,
    topScore: reranked[0]?.rerankScore ?? null,
  });

  return reranked;
}
