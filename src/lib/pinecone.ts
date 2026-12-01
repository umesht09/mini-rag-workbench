import { Pinecone, type RecordMetadata } from "@pinecone-database/pinecone";
import type { ChunkMetadata, ChunkRecord } from "./chunker";
import { getServerEnv } from "./env";
import { embedQuery, embedTexts } from "./gemini";
import { log } from "./logger";

export interface RetrievedChunk {
  id: string;
  vectorScore: number;
  metadata: ChunkMetadata;
}

interface IndexInfo {
  mode: "documents" | "vectors";
  host: string;
}

interface DocumentSearchResponse {
  matches?: Array<{
    _id: string;
    _score: number;
    fields?: Record<string, unknown>;
    [key: string]: unknown;
  }>;
}

const UPSERT_BATCH_SIZE = 50;
const PINECONE_DOC_API_VERSION = "2026-07";

let cachedClient: Pinecone | null = null;
let cachedApiKey: string | null = null;
let cachedIndexInfo: { key: string; info: IndexInfo } | null = null;

function getPineconeClient(apiKey: string): Pinecone {
  if (!cachedClient || cachedApiKey !== apiKey) {
    cachedClient = new Pinecone({ apiKey });
    cachedApiKey = apiKey;
  }
  return cachedClient;
}

async function getIndexInfo(): Promise<IndexInfo> {
  const env = getServerEnv();
  const cacheKey = `${env.pineconeApiKey}:${env.pineconeIndex}`;
  if (cachedIndexInfo && cachedIndexInfo.key === cacheKey) {
    return cachedIndexInfo.info;
  }

  const client = getPineconeClient(env.pineconeApiKey);
  const desc = (await client.describeIndex(env.pineconeIndex)) as unknown as {
    host?: string;
    schema?: { fields?: Record<string, unknown> };
  };

  const host = desc.host
    ? desc.host.startsWith("http")
      ? desc.host
      : `https://${desc.host}`
    : "";
  const mode: "documents" | "vectors" = desc.schema?.fields
    ? "documents"
    : "vectors";

  const info: IndexInfo = { mode, host };
  cachedIndexInfo = { key: cacheKey, info };

  log("info", "pinecone", "Resolved Pinecone index mode", {
    index: env.pineconeIndex,
    mode,
  });

  return info;
}

export async function upsertChunks(
  chunks: ChunkRecord[]
): Promise<{ count: number; embedMs: number; upsertMs: number }> {
  if (chunks.length === 0) return { count: 0, embedMs: 0, upsertMs: 0 };

  const env = getServerEnv();
  const info = await getIndexInfo();

  if (info.mode === "documents") {
    const upsertStart = performance.now();
    let upserted = 0;

    for (let i = 0; i < chunks.length; i += UPSERT_BATCH_SIZE) {
      const batch = chunks.slice(i, i + UPSERT_BATCH_SIZE).map((c) => ({
        _id: c.id,
        title: c.metadata.title,
        chunk_text: c.metadata.text,
        source: c.metadata.source,
        section: c.metadata.section,
        chunk_index: c.metadata.chunk_index,
        total_chunks: c.metadata.total_chunks,
        char_start: c.metadata.char_start,
        char_end: c.metadata.char_end,
        token_estimate: c.metadata.token_estimate,
      }));

      const res = await fetch(
        `${info.host}/namespaces/${encodeURIComponent(env.pineconeNamespace)}/documents/upsert`,
        {
          method: "POST",
          headers: {
            "Api-Key": env.pineconeApiKey,
            "Content-Type": "application/json",
            "X-Pinecone-API-Version": PINECONE_DOC_API_VERSION,
          },
          body: JSON.stringify({ documents: batch }),
        }
      );

      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        throw new Error(
          `Pinecone documents upsert failed (${res.status}): ${errText || res.statusText}`
        );
      }
      upserted += batch.length;
    }

    const upsertMs = Math.round(performance.now() - upsertStart);
    log("info", "pinecone", "Upserted document chunks", {
      index: env.pineconeIndex,
      namespace: env.pineconeNamespace,
      count: upserted,
      upsertMs,
    });
    return { count: upserted, embedMs: 0, upsertMs };
  }

  // Classic vector-only index fallback
  const embedStart = performance.now();
  const embeddings = await embedTexts(chunks.map((c) => c.metadata.text));
  const embedMs = Math.round(performance.now() - embedStart);

  const upsertStart = performance.now();
  const client = getPineconeClient(env.pineconeApiKey);
  const index = client.index(env.pineconeIndex).namespace(env.pineconeNamespace);

  let upserted = 0;
  for (let i = 0; i < chunks.length; i += UPSERT_BATCH_SIZE) {
    const batch = chunks.slice(i, i + UPSERT_BATCH_SIZE).map((chunk, j) => ({
      id: chunk.id,
      values: embeddings[i + j],
      metadata: chunk.metadata as unknown as RecordMetadata,
    }));
    await index.upsert({ records: batch });
    upserted += batch.length;
  }

  const upsertMs = Math.round(performance.now() - upsertStart);
  return { count: upserted, embedMs, upsertMs };
}

export async function queryChunks(
  query: string,
  topK = 10
): Promise<{ chunks: RetrievedChunk[]; embedMs: number; retrieveMs: number }> {
  const env = getServerEnv();
  const info = await getIndexInfo();

  if (info.mode === "documents") {
    const retrieveStart = performance.now();
    const res = await fetch(
      `${info.host}/namespaces/${encodeURIComponent(env.pineconeNamespace)}/documents/search`,
      {
        method: "POST",
        headers: {
          "Api-Key": env.pineconeApiKey,
          "Content-Type": "application/json",
          "X-Pinecone-API-Version": PINECONE_DOC_API_VERSION,
        },
        body: JSON.stringify({
          score_by: [{ type: "embed", field: "chunk_text", query }],
          top_k: topK,
          include_fields: [
            "title",
            "chunk_text",
            "source",
            "section",
            "chunk_index",
            "total_chunks",
            "char_start",
            "char_end",
            "token_estimate",
          ],
        }),
      }
    );

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(
        `Pinecone documents search failed (${res.status}): ${errText || res.statusText}`
      );
    }

    const data = (await res.json()) as DocumentSearchResponse;
    const matches = data.matches ?? [];
    const chunks: RetrievedChunk[] = [];

    for (const match of matches) {
      const src = (match.fields ?? match) as Record<string, unknown>;
      const text = typeof src.chunk_text === "string" ? src.chunk_text : "";
      if (!text) continue;

      chunks.push({
        id: match._id,
        vectorScore: typeof match._score === "number" ? match._score : 0,
        metadata: {
          source: String(src.source ?? "unknown"),
          title: String(src.title ?? "Untitled"),
          section: String(src.section ?? "General"),
          chunk_index: Number(src.chunk_index ?? 0),
          total_chunks: Number(src.total_chunks ?? 1),
          char_start: Number(src.char_start ?? 0),
          char_end: Number(src.char_end ?? 0),
          token_estimate: Number(src.token_estimate ?? 0),
          text,
        },
      });
    }

    const retrieveMs = Math.round(performance.now() - retrieveStart);
    log("info", "pinecone", "Searched document chunks", {
      index: env.pineconeIndex,
      namespace: env.pineconeNamespace,
      topK,
      returned: chunks.length,
      retrieveMs,
    });

    return { chunks, embedMs: 0, retrieveMs };
  }

  // Classic vector-only index fallback
  const embedStart = performance.now();
  const queryEmbedding = await embedQuery(query);
  const embedMs = Math.round(performance.now() - embedStart);

  const retrieveStart = performance.now();
  const client = getPineconeClient(env.pineconeApiKey);
  const index = client.index(env.pineconeIndex).namespace(env.pineconeNamespace);

  const response = await index.query({
    vector: queryEmbedding,
    topK,
    includeMetadata: true,
  });

  const matches = response.matches ?? [];
  const chunks: RetrievedChunk[] = [];

  for (const match of matches) {
    const meta = match.metadata as unknown as Partial<ChunkMetadata> | undefined;
    if (!meta || typeof meta.text !== "string") continue;

    chunks.push({
      id: match.id,
      vectorScore: typeof match.score === "number" ? match.score : 0,
      metadata: {
        source: String(meta.source ?? "unknown"),
        title: String(meta.title ?? "Untitled"),
        section: String(meta.section ?? "General"),
        chunk_index: Number(meta.chunk_index ?? 0),
        total_chunks: Number(meta.total_chunks ?? 1),
        char_start: Number(meta.char_start ?? 0),
        char_end: Number(meta.char_end ?? 0),
        token_estimate: Number(meta.token_estimate ?? 0),
        text: meta.text,
      },
    });
  }

  const retrieveMs = Math.round(performance.now() - retrieveStart);
  return { chunks, embedMs, retrieveMs };
}
