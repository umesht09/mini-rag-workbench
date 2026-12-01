"use client";

import { useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Layers,
  MessageSquareText,
} from "lucide-react";
import { IngestPanel } from "@/components/IngestPanel";
import { QueryPanel } from "@/components/QueryPanel";

interface HealthStatus {
  ok: boolean;
  configured: boolean;
  missing: string[];
  indexName: string;
  namespace: string;
  models: {
    embedding: string;
    embeddingDimension: number;
    reranker: string;
    llm: string;
  };
}

export default function Home() {
  const [activeTab, setActiveTab] = useState<"ingest" | "query">("ingest");
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [ingestedCount, setIngestedCount] = useState(0);

  useEffect(() => {
    fetch("/api/health")
      .then((res) => res.json())
      .then((data: HealthStatus) => setHealth(data))
      .catch(() => setHealth(null));
  }, []);

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-950 via-slate-950 to-slate-900">
      <header className="border-b border-slate-800/80 bg-slate-950/80 backdrop-blur">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600/20 ring-1 ring-indigo-500/40">
              <Layers className="h-5 w-5 text-indigo-400" />
            </div>
            <div>
              <h1 className="text-lg font-bold tracking-tight text-slate-100">
                Mini RAG Workbench
              </h1>
              <p className="text-xs text-slate-400">
                Pinecone &middot; Gemini Embedding (1024-dim) &amp; Flash &middot; Jina Reranker
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {health && (
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium ${
                  health.configured
                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                    : "border-amber-500/30 bg-amber-500/10 text-amber-300"
                }`}
              >
                {health.configured ? (
                  <>
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    APIs Ready ({health.indexName})
                  </>
                ) : (
                  <>
                    <AlertTriangle className="h-3.5 w-3.5" />
                    Missing Keys: {health.missing.join(", ")}
                  </>
                )}
              </span>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
        {health && !health.configured && (
          <div className="mb-6 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-200">
            <p className="font-semibold text-amber-300">
              Environment Setup Required
            </p>
            <p className="mt-1 text-xs leading-relaxed text-amber-200/90">
              Add <code className="rounded bg-slate-900 px-1.5 py-0.5">{health.missing.join(", ")}</code>{" "}
              to <code className="rounded bg-slate-900 px-1.5 py-0.5">.env.local</code> (see{" "}
              <code className="rounded bg-slate-900 px-1.5 py-0.5">.env.example</code>) and restart the server before ingesting or querying.
            </p>
          </div>
        )}

        {/* Navigation Tabs */}
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-xl border border-slate-800 bg-slate-900/90 p-1">
            <button
              type="button"
              onClick={() => setActiveTab("ingest")}
              className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition ${
                activeTab === "ingest"
                  ? "bg-indigo-600 text-white shadow"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <Database className="h-4 w-4" />
              1. Knowledge Base (Ingest)
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("query")}
              className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition ${
                activeTab === "query"
                  ? "bg-indigo-600 text-white shadow"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <MessageSquareText className="h-4 w-4" />
              2. Ask Questions
            </button>
          </div>

          {ingestedCount > 0 && (
            <span className="text-xs text-slate-400">
              Session vectors upserted:{" "}
              <strong className="text-indigo-300">{ingestedCount}</strong> chunks
            </span>
          )}
        </div>

        {activeTab === "ingest" ? (
          <IngestPanel
            onIngestSuccess={(res) => {
              setIngestedCount((prev) => prev + res.chunksCreated);
            }}
          />
        ) : (
          <QueryPanel />
        )}
      </main>
    </div>
  );
}
