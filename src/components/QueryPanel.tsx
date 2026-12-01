"use client";

import { Fragment, useState, type FormEvent } from "react";
import {
  AlertCircle,
  BookOpen,
  Clock,
  Coins,
  Loader2,
  MessageSquareText,
  Search,
  ShieldAlert,
} from "lucide-react";

interface SourceItem {
  index: number;
  id: string;
  title: string;
  section: string;
  source: string;
  chunkIndex: number;
  totalChunks: number;
  vectorScore: number;
  rerankScore: number;
  text: string;
}

interface QueryResponse {
  query: string;
  answer: string;
  hasAnswer: boolean;
  citedIndices: number[];
  sources: SourceItem[];
  usage: {
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
    estimatedCostUsd: number;
  };
  timingMs: {
    embed: number;
    retrieve: number;
    rerank: number;
    llm: number;
    total: number;
  };
}

const SAMPLE_QUESTIONS = [
  "What chunk size and overlap does Aurora Cloud use?",
  "Why does the pipeline use Jina Reranker after Pinecone?",
  "What is the Pinecone index name and vector dimensionality?",
  "What is the CEO's favorite programming language?",
];

export function QueryPanel() {
  const [query, setQuery] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [response, setResponse] = useState<QueryResponse | null>(null);
  const [activeSource, setActiveSource] = useState<number | null>(null);

  const runQuery = async (questionText: string) => {
    const trimmed = questionText.trim();
    if (!trimmed) {
      setError("Please enter a question.");
      return;
    }

    setIsLoading(true);
    setError(null);
    setActiveSource(null);

    try {
      const res = await fetch("/api/query", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: trimmed, topK: 10, rerankTopN: 4 }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Query failed.");
      }

      setResponse(data as QueryResponse);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Query failed.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void runQuery(query);
  };

  const handleCitationClick = (index: number) => {
    setActiveSource(index);
    const el = document.getElementById(`source-card-${index}`);
    el?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  };

  const renderAnswerWithCitations = (text: string) => {
    const parts = text.split(/(\[\d+\])/g);
    return parts.map((part, idx) => {
      const match = part.match(/^\[(\d+)\]$/);
      if (!match) {
        return <Fragment key={idx}>{part}</Fragment>;
      }
      const sourceNum = Number(match[1]);
      return (
        <button
          key={idx}
          type="button"
          onClick={() => handleCitationClick(sourceNum)}
          className="mx-0.5 inline-flex items-center rounded-md bg-indigo-500/20 px-1.5 py-0.5 text-xs font-semibold text-indigo-300 ring-1 ring-indigo-500/40 transition hover:bg-indigo-500/35"
          title={`Jump to source [${sourceNum}]`}
        >
          [{sourceNum}]
        </button>
      );
    });
  };

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6 shadow-xl">
        <div className="mb-4">
          <h2 className="flex items-center gap-2 text-lg font-semibold text-slate-100">
            <MessageSquareText className="h-5 w-5 text-indigo-400" />
            Ask Questions (Retrieve &rarr; Rerank &rarr; Grounded Answer)
          </h2>
          <p className="mt-1 text-sm text-slate-400">
            Fetches top-10 from Pinecone, reranks to top-4 with Jina Reranker, and answers with inline citations.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Ask a question about your ingested documents..."
              className="w-full rounded-xl border border-slate-700 bg-slate-950/70 py-2.5 pr-4 pl-10 text-sm text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={isLoading || !query.trim()}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-indigo-600/20 transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isLoading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Searching...
              </>
            ) : (
              "Ask"
            )}
          </button>
        </form>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="text-xs text-slate-500">Try:</span>
          {SAMPLE_QUESTIONS.map((sample) => (
            <button
              key={sample}
              type="button"
              onClick={() => {
                setQuery(sample);
                void runQuery(sample);
              }}
              className="rounded-lg border border-slate-800 bg-slate-950/70 px-2.5 py-1 text-xs text-slate-300 transition hover:border-indigo-500/40 hover:text-indigo-300"
            >
              {sample}
            </button>
          ))}
        </div>

        {error && (
          <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3.5 text-sm text-rose-200">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            <span>{error}</span>
          </div>
        )}
      </div>

      {response && (
        <div className="space-y-5">
          {/* Answer Card */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6 shadow-xl">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold text-slate-100">
                  Generated Answer
                </span>
                {!response.hasAnswer && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-xs font-medium text-amber-300">
                    <ShieldAlert className="h-3.5 w-3.5" />
                    No-Answer / Insufficient Context
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400">
                <span className="inline-flex items-center gap-1">
                  <Clock className="h-3.5 w-3.5 text-indigo-400" />
                  {response.timingMs.total} ms
                </span>
                <span className="inline-flex items-center gap-1">
                  <Coins className="h-3.5 w-3.5 text-emerald-400" />
                  {response.usage.totalTokens.toLocaleString()} tokens (~$
                  {response.usage.estimatedCostUsd.toFixed(6)})
                </span>
              </div>
            </div>

            <div className="whitespace-pre-wrap text-sm leading-7 text-slate-200">
              {renderAnswerWithCitations(response.answer)}
            </div>

            {/* Pipeline Timing Breakdown */}
            <div className="mt-5 flex flex-wrap gap-2 border-t border-slate-800 pt-4 text-xs text-slate-400">
              <span className="rounded-md bg-slate-950/70 px-2.5 py-1">
                Embed: <strong className="text-slate-200">{response.timingMs.embed} ms</strong>
              </span>
              <span className="rounded-md bg-slate-950/70 px-2.5 py-1">
                Pinecone Top-10:{" "}
                <strong className="text-slate-200">{response.timingMs.retrieve} ms</strong>
              </span>
              <span className="rounded-md bg-slate-950/70 px-2.5 py-1">
                Jina Rerank:{" "}
                <strong className="text-slate-200">{response.timingMs.rerank} ms</strong>
              </span>
              <span className="rounded-md bg-slate-950/70 px-2.5 py-1">
                Gemini LLM: <strong className="text-slate-200">{response.timingMs.llm} ms</strong>
              </span>
              <span className="rounded-md bg-slate-950/70 px-2.5 py-1">
                Tokens (in/out):{" "}
                <strong className="text-slate-200">
                  {response.usage.inputTokens} / {response.usage.outputTokens}
                </strong>
              </span>
            </div>
          </div>

          {/* Sources List */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6 shadow-xl">
            <h3 className="mb-4 flex items-center gap-2 text-sm font-semibold text-slate-100">
              <BookOpen className="h-4 w-4 text-indigo-400" />
              Reranked Source Snippets ({response.sources.length})
            </h3>

            {response.sources.length === 0 ? (
              <p className="text-sm text-slate-400">
                No matching chunks were found in Pinecone. Try ingesting a document first.
              </p>
            ) : (
              <div className="space-y-3">
                {response.sources.map((src) => {
                  const isCited = response.citedIndices.includes(src.index);
                  const isActive = activeSource === src.index;
                  return (
                    <div
                      key={src.id}
                      id={`source-card-${src.index}`}
                      className={`rounded-xl border p-4 transition ${
                        isActive
                          ? "border-indigo-500 bg-indigo-500/10"
                          : isCited
                          ? "border-slate-700 bg-slate-950/80"
                          : "border-slate-800/80 bg-slate-950/40"
                      }`}
                    >
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-indigo-500/20 text-xs font-bold text-indigo-300">
                            [{src.index}]
                          </span>
                          <span className="text-sm font-medium text-slate-100">
                            {src.title}
                          </span>
                          <span className="rounded-md bg-slate-800 px-2 py-0.5 text-xs text-slate-300">
                            {src.section}
                          </span>
                          {isCited && (
                            <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 text-xs font-medium text-emerald-300">
                              Cited
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-3 text-xs text-slate-400">
                          <span>
                            Rerank:{" "}
                            <strong className="text-slate-200">
                              {src.rerankScore.toFixed(3)}
                            </strong>
                          </span>
                          <span>
                            Cosine:{" "}
                            <strong className="text-slate-200">
                              {src.vectorScore.toFixed(3)}
                            </strong>
                          </span>
                          <span>
                            Chunk {src.chunkIndex + 1}/{src.totalChunks}
                          </span>
                        </div>
                      </div>

                      <p className="whitespace-pre-wrap text-xs leading-relaxed text-slate-300">
                        {src.text}
                      </p>
                      <div className="mt-2 text-[11px] text-slate-500">
                        Source: {src.source} &middot; ID: {src.id}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
