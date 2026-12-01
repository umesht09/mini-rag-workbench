"use client";

import { useState, type ChangeEvent, type FormEvent } from "react";
import {
  CheckCircle2,
  FileText,
  Loader2,
  SlidersHorizontal,
  Sparkles,
  Upload,
  AlertCircle,
} from "lucide-react";

interface IngestResult {
  success: boolean;
  title: string;
  source: string;
  chunksCreated: number;
  sections: string[];
  timingMs: {
    chunk: number;
    embed: number;
    upsert: number;
    total: number;
  };
}

const SAMPLE_DOC_TITLE = "Aurora Cloud RAG Architecture Guide";
const SAMPLE_DOC_SOURCE = "aurora-rag-guide.md";
const SAMPLE_DOC_TEXT = `# Aurora Cloud RAG Architecture Guide

## 1. Ingestion & Chunking Policy
Aurora Cloud processes uploaded knowledge base documents using a recursive boundary-aware chunker. Each chunk targets 900 tokens (approximately 3,600 characters) with a 110-token overlap (12.2%) so that sentences and definitions spanning chunk boundaries are preserved. Every chunk stores structured metadata: source filename, document title, detected section heading, and zero-based chunk_index.

## 2. Vector Storage & Embeddings
All document chunks and user queries are embedded using Google's gemini-embedding-001 model configured with outputDimensionality 1024. Vectors are upserted into a Pinecone Serverless index named mini-rag-index configured with cosine similarity. Upserts run in batches of 50 vectors to stay within serverless payload limits.

## 3. Retrieval & Reranking Pipeline
At query time, the system embeds the user's question and retrieves the top-10 nearest neighbors from Pinecone. Because bi-encoder cosine similarity can rank keyword-heavy chunks above truly relevant passages, the top-10 candidates are passed to Jina Reranker (jina-reranker-v2-base-multilingual), which scores query-passage pairs with a cross-encoder and selects the top-4 chunks.

## 4. Grounded Generation & Citations
The top-4 reranked chunks are formatted as numbered context blocks [1] through [4] and sent to Gemini Flash (gemini-3.8-flash with gemini-flash-lite-latest fallback) with temperature 0.2. The LLM is instructed to cite every factual claim inline using [1], [2], etc., and to explicitly refuse when the retrieved snippets lack sufficient evidence rather than hallucinating.

## 5. Rate Limits & Cost Controls
Free-tier deployments should cap single-document ingestion at 250,000 characters and keep rerank_top_n at 4 to minimize prompt token usage. Typical queries consume roughly 1,800 to 3,200 input tokens and 120 to 250 output tokens, costing under $0.0007 per query at standard Gemini 2.5 Flash rates.`;

export function IngestPanel({
  onIngestSuccess,
}: {
  onIngestSuccess?: (result: IngestResult) => void;
}) {
  const [title, setTitle] = useState("");
  const [source, setSource] = useState("");
  const [text, setText] = useState("");
  const [chunkSizeTokens, setChunkSizeTokens] = useState(900);
  const [overlapTokens, setOverlapTokens] = useState(110);
  const [showAdvanced, setShowAdvanced] = useState(false);

  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<IngestResult | null>(null);

  const handleFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const content = await file.text();
      setText(content);
      if (!title.trim()) {
        setTitle(file.name.replace(/\.[^.]+$/, ""));
      }
      if (!source.trim()) {
        setSource(file.name);
      }
      setError(null);
    } catch {
      setError("Failed to read the selected file.");
    }
  };

  const handleLoadSample = () => {
    setTitle(SAMPLE_DOC_TITLE);
    setSource(SAMPLE_DOC_SOURCE);
    setText(SAMPLE_DOC_TEXT);
    setError(null);
    setResult(null);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setResult(null);

    if (!text.trim()) {
      setError("Please paste text or upload a .txt/.md file first.");
      return;
    }

    setIsLoading(true);
    try {
      const res = await fetch("/api/ingest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim() || "Untitled Document",
          source: source.trim() || "pasted-text",
          text,
          chunkSizeTokens,
          overlapTokens,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to ingest document.");
      }

      setResult(data as IngestResult);
      onIngestSuccess?.(data as IngestResult);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Ingestion failed.");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6 shadow-xl">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold text-slate-100">
            <FileText className="h-5 w-5 text-indigo-400" />
            Knowledge Base Ingestion
          </h2>
          <p className="mt-1 text-sm text-slate-400">
            Paste text or upload a Markdown/text file to chunk, embed, and upsert into Pinecone.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleLoadSample}
            className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/30 bg-indigo-500/10 px-3 py-1.5 text-xs font-medium text-indigo-300 transition hover:bg-indigo-500/20"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Load Sample Doc
          </button>

          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-slate-700">
            <Upload className="h-3.5 w-3.5" />
            Upload .txt/.md
            <input
              type="file"
              accept=".txt,.md,.markdown"
              onChange={handleFileUpload}
              className="hidden"
            />
          </label>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">
              Document Title
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Aurora Cloud RAG Guide"
              className="w-full rounded-xl border border-slate-700 bg-slate-950/70 px-3.5 py-2 text-sm text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">
              Source Identifier
            </label>
            <input
              type="text"
              value={source}
              onChange={(e) => setSource(e.target.value)}
              placeholder="e.g., aurora-rag-guide.md"
              className="w-full rounded-xl border border-slate-700 bg-slate-950/70 px-3.5 py-2 text-sm text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
            />
          </div>
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <label className="text-xs font-medium text-slate-300">
              Document Content
            </label>
            <span className="text-xs text-slate-500">
              {text.length.toLocaleString()} chars (~
              {Math.max(0, Math.ceil(text.length / 4)).toLocaleString()} tokens)
            </span>
          </div>
          <textarea
            rows={10}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Paste your documentation, notes, or article here..."
            className="w-full rounded-xl border border-slate-700 bg-slate-950/70 p-3.5 font-mono text-xs leading-relaxed text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
          />
        </div>

        <div>
          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 transition hover:text-slate-200"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            {showAdvanced ? "Hide" : "Show"} Chunking Settings ({chunkSizeTokens} tokens /{" "}
            {overlapTokens} overlap)
          </button>

          {showAdvanced && (
            <div className="mt-3 grid grid-cols-1 gap-4 rounded-xl border border-slate-800 bg-slate-950/60 p-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs text-slate-300">
                  Chunk Size (approx. tokens)
                </label>
                <input
                  type="number"
                  min={200}
                  max={2000}
                  step={50}
                  value={chunkSizeTokens}
                  onChange={(e) => setChunkSizeTokens(Number(e.target.value) || 900)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-slate-300">
                  Overlap (approx. tokens)
                </label>
                <input
                  type="number"
                  min={0}
                  max={500}
                  step={10}
                  value={overlapTokens}
                  onChange={(e) => setOverlapTokens(Number(e.target.value) || 0)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
                />
              </div>
            </div>
          )}
        </div>

        {error && (
          <div className="flex items-start gap-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3.5 text-sm text-rose-200">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            <span>{error}</span>
          </div>
        )}

        {result && (
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm text-emerald-200">
            <div className="flex items-center gap-2 font-medium text-emerald-300">
              <CheckCircle2 className="h-4 w-4" />
              Ingested &ldquo;{result.title}&rdquo; ({result.chunksCreated} chunks)
            </div>
            <div className="mt-2 flex flex-wrap gap-3 text-xs text-emerald-200/80">
              <span>Chunking: {result.timingMs.chunk} ms</span>
              <span>Embedding: {result.timingMs.embed} ms</span>
              <span>Pinecone Upsert: {result.timingMs.upsert} ms</span>
              <span className="font-semibold">Total: {result.timingMs.total} ms</span>
            </div>
          </div>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={isLoading || !text.trim()}
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-indigo-600/20 transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isLoading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Embedding &amp; Upserting...
              </>
            ) : (
              "Ingest into Vector DB"
            )}
          </button>
        </div>
      </form>
    </div>
  );
}
