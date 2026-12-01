import { GoogleGenerativeAI } from "@google/generative-ai";
import { estimateTokens } from "./chunker";
import { getServerEnv } from "./env";
import { log } from "./logger";
import type { RerankedChunk } from "./reranker";

export const EMBEDDING_MODEL = "gemini-embedding-001";
export const EMBEDDING_DIMENSION = 1024;
export const LLM_MODEL = "gemini-3.8-flash";
export const LLM_FALLBACK_MODEL = "gemini-flash-lite-latest";

// Approximate Gemini Flash pricing (USD per 1M tokens) for rough cost display
const INPUT_COST_PER_M = 0.15;
const OUTPUT_COST_PER_M = 0.6;
const EMBED_BATCH_CONCURRENCY = 5;

export interface TokenUsageEstimate {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
}

export interface GroundedAnswerResult {
  answer: string;
  citedIndices: number[];
  hasAnswer: boolean;
  modelUsed: string;
  usage: TokenUsageEstimate;
}

function getGenAI(): GoogleGenerativeAI {
  const env = getServerEnv();
  return new GoogleGenerativeAI(env.geminiApiKey);
}

async function embedSingle(
  genAI: GoogleGenerativeAI,
  text: string
): Promise<number[]> {
  const model = genAI.getGenerativeModel({ model: EMBEDDING_MODEL });
  const request = {
    content: { role: "user", parts: [{ text }] },
    outputDimensionality: EMBEDDING_DIMENSION,
  } as Parameters<typeof model.embedContent>[0];

  const res = await model.embedContent(request);
  return res.embedding.values;
}

export async function embedTexts(texts: string[]): Promise<number[][]> {
  if (texts.length === 0) return [];

  const genAI = getGenAI();
  const vectors: number[][] = new Array(texts.length);

  for (let i = 0; i < texts.length; i += EMBED_BATCH_CONCURRENCY) {
    const slice = texts.slice(i, i + EMBED_BATCH_CONCURRENCY);
    const results = await Promise.all(
      slice.map((text) => embedSingle(genAI, text))
    );
    for (let j = 0; j < results.length; j += 1) {
      vectors[i + j] = results[j];
    }
  }

  log("info", "gemini", "Generated document embeddings", {
    model: EMBEDDING_MODEL,
    count: vectors.length,
    dimension: vectors[0]?.length ?? EMBEDDING_DIMENSION,
  });

  return vectors;
}

export async function embedQuery(query: string): Promise<number[]> {
  const genAI = getGenAI();
  return embedSingle(genAI, query);
}

function extractCitedIndices(answer: string, maxSource: number): number[] {
  const matches = answer.matchAll(/\[(\d+)\]/g);
  const unique = new Set<number>();
  for (const m of matches) {
    const idx = Number(m[1]);
    if (idx >= 1 && idx <= maxSource) {
      unique.add(idx);
    }
  }
  return Array.from(unique).sort((a, b) => a - b);
}

export async function generateGroundedAnswer(
  query: string,
  contexts: RerankedChunk[]
): Promise<GroundedAnswerResult> {
  if (contexts.length === 0) {
    return {
      answer:
        "I could not find any relevant information in the knowledge base to answer your question.",
      citedIndices: [],
      hasAnswer: false,
      modelUsed: LLM_MODEL,
      usage: {
        inputTokens: estimateTokens(query),
        outputTokens: 16,
        totalTokens: estimateTokens(query) + 16,
        estimatedCostUsd: 0,
      },
    };
  }

  const formattedContext = contexts
    .map((chunk, idx) => {
      const n = idx + 1;
      const { title, section, source, chunk_index } = chunk.metadata;
      return `[${n}] Title: ${title} | Section: ${section} | Source: ${source} (Chunk #${chunk_index + 1})\n${chunk.metadata.text}`;
    })
    .join("\n\n---\n\n");

  const systemInstruction = [
    "You are a strict, grounded Retrieval-Augmented Generation assistant.",
    "Answer the user's question using ONLY the numbered context snippets provided below.",
    "Rules:",
    "1. Every factual claim MUST include an inline citation like [1] or [1][2] referencing the exact snippet number(s).",
    "2. Do NOT use outside knowledge, assumptions, or extrapolate beyond what is explicitly stated in the snippets.",
    "3. If the snippets do not contain enough information to answer the question, respond clearly with: \"I don't have enough information in the provided documents to answer that question.\" and do NOT invent citations.",
    "4. Keep the answer concise, accurate, and well-structured.",
  ].join("\n");

  const userPrompt = `Context Snippets:\n${formattedContext}\n\nQuestion: ${query}\n\nGrounded Answer:`;

  const genAI = getGenAI();
  const candidates = [LLM_MODEL, LLM_FALLBACK_MODEL];
  let result: Awaited<
    ReturnType<ReturnType<GoogleGenerativeAI["getGenerativeModel"]>["generateContent"]>
  > | null = null;
  let modelUsed = LLM_MODEL;
  let lastError: unknown = null;

  for (const candidate of candidates) {
    try {
      const model = genAI.getGenerativeModel({
        model: candidate,
        systemInstruction,
      });
      result = await model.generateContent({
        contents: [{ role: "user", parts: [{ text: userPrompt }] }],
        generationConfig: {
          temperature: 0.2,
          maxOutputTokens: 1024,
        },
      });
      modelUsed = candidate;
      break;
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes("503") || msg.includes("404") || msg.includes("429")) {
        log("warn", "gemini", `Model ${candidate} unavailable, trying fallback`, {
          reason: msg.slice(0, 140),
        });
        continue;
      }
      throw err;
    }
  }

  if (!result) {
    throw lastError instanceof Error
      ? lastError
      : new Error("All Gemini LLM candidates failed.");
  }

  const answer = result.response.text().trim();
  const citedIndices = extractCitedIndices(answer, contexts.length);
  const lower = answer.toLowerCase();
  const isRefusal =
    citedIndices.length === 0 &&
    (lower.includes("don't have enough information") ||
      lower.includes("do not have enough information") ||
      lower.includes("cannot find") ||
      lower.includes("not mentioned in the provided"));

  const meta = result.response.usageMetadata;
  const inputTokens =
    meta?.promptTokenCount ?? estimateTokens(systemInstruction + userPrompt);
  const outputTokens = meta?.candidatesTokenCount ?? estimateTokens(answer);
  const totalTokens = inputTokens + outputTokens;
  const estimatedCostUsd =
    (inputTokens / 1_000_000) * INPUT_COST_PER_M +
    (outputTokens / 1_000_000) * OUTPUT_COST_PER_M;

  log("info", "gemini", "Generated grounded answer", {
    model: modelUsed,
    inputTokens,
    outputTokens,
    citedCount: citedIndices.length,
    hasAnswer: !isRefusal,
  });

  return {
    answer,
    citedIndices,
    hasAnswer: !isRefusal,
    modelUsed,
    usage: {
      inputTokens,
      outputTokens,
      totalTokens,
      estimatedCostUsd,
    },
  };
}
