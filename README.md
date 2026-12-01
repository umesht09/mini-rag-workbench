# Mini RAG Workbench

A production-minded Retrieval-Augmented Generation (RAG) web application built with **Next.js (App Router, TypeScript, Tailwind CSS)**, **Pinecone Serverless**, **Google Gemini (`text-embedding-004` + `gemini-2.5-flash`)**, and **Jina Reranker (`jina-reranker-v2-base-multilingual`)**.

Users can paste text or upload `.txt`/`.md` files, ingest them into a cloud vector database with rich metadata, query the knowledge base using a two-stage **Retrieve + Rerank** pipeline, and receive grounded answers with clickable inline citations (`[1]`, `[2]`), latency breakdowns, and token/cost estimates.

---

## Architecture Diagram

```mermaid
flowchart LR
    U[User Browser] -->|POST /api/ingest| ING[Ingest API Route]
    ING --> CHK[Boundary-Aware Chunker\n900 tok / 110 overlap + Metadata]
    CHK --> EMB1[Gemini text-embedding-004\n768-dim vectors]
    EMB1 -->|Batch Upsert 50| PC[(Pinecone Serverless\nmini-rag-index / cosine)]

    U -->|POST /api/query| QRY[Query API Route]
    QRY --> EMB2[Gemini text-embedding-004]
    EMB2 -->|Top-10 Cosine| PC
    PC -->|10 Candidates| JINA[Jina Reranker v2\nTop-4 Cross-Encoder]
    JINA -->|Top-4 Snippets| LLM[Gemini 2.5 Flash\nTemp 0.2 + Strict Grounding]
    LLM -->|Answer + Inline Citations\nSources + Latency + Cost| U
```

---

## Tech Stack & Configuration

### 1. Hosted Vector Database (Pinecone Serverless)
- **Provider:** Pinecone (Free Starter Serverless Tier)
- **Index Name:** `mini-rag-index` (configurable via `PINECONE_INDEX`)
- **Namespace:** `default` (configurable via `PINECONE_NAMESPACE`)
- **Index Mode & Dimensionality:** Auto-detects Pinecone Document-Schema indexes (`2026-07` `/documents/upsert` + `/documents/search` with integrated `llama-text-embed-v2`, `1024` dims, `cosine`) as well as classic vector-only indexes (`gemini-embedding-001` at `1024` dims).
- **Distance Metric:** `cosine`
- **Upsert Strategy:** Batched upserts of `50` records per request with deterministic chunk IDs (`<slug>-<hash>-<chunk_index>`).

### 2. Embeddings & Chunking
- **Embedding Model:** Pinecone integrated `llama-text-embed-v2` (1024-dim, for document-schema indexes) or Google `gemini-embedding-001` (`outputDimensionality: 1024`, for vector-only indexes)
- **Chunking Strategy:** Recursive boundary-aware splitter (`src/lib/chunker.ts`) preferring paragraph (`\n\n`), sentence, line, and word boundaries.
- **Default Chunk Size:** `900` approx. tokens (~3,600 chars)
- **Default Overlap:** `110` approx. tokens (~12.2% / ~440 chars)
- **Metadata Stored per Vector:**
  - `source`: Document filename or identifier
  - `title`: Document title
  - `section`: Most recent detected Markdown/colon heading
  - `chunk_index`: Zero-based chunk position
  - `total_chunks`: Total chunks in the document
  - `char_start`, `char_end`, `token_estimate`, `text` (`chunk_text` in document-schema mode)

### 3. Retriever + Reranker
- **Stage 1 (Retriever):** Pinecone top-$k$ cosine similarity search with `topK = 10`.
- **Stage 2 (Reranker):** Jina Reranker API (`jina-reranker-v2-base-multilingual`) re-scores the candidates and selects `top_n = 4`.

### 4. Grounded LLM
- **Model:** Google `gemini-3.8-flash` with automatic fallback to `gemini-flash-lite-latest` on `503`/`404`/`429` (`temperature: 0.2`, `maxOutputTokens: 1024`)
- **Grounding & Citations:** System prompt enforces inline `[1]`, `[2]` citations mapped to the reranked snippets and explicit refusal when context is insufficient (no-answer handling).

---

## Local Quick-Start

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Create `.env.local` from `.env.example`:**
   ```bash
   cp .env.example .env.local
   ```
   Fill in your API keys for Pinecone, Google AI Studio (Gemini), and Jina AI.

3. **Create the Pinecone Index:**
   In the Pinecone console, create a Serverless index named `mini-rag-index` with **Dimensions = `768`** and **Metric = `cosine`**.

4. **Run the development server:**
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000), click **Load Sample Doc** in the **Knowledge Base (Ingest)** tab, ingest it, and switch to **Ask Questions**.

---

## Free-Tier Deployment (Vercel)

1. Push this repository to GitHub (`.env.local` is gitignored; `.env.example` is included).
2. Import the repository in [Vercel](https://vercel.com/new).
3. Add the environment variables from `.env.example` (`PINECONE_API_KEY`, `PINECONE_INDEX`, `PINECONE_NAMESPACE`, `GEMINI_API_KEY`, `JINA_API_KEY`) in **Project Settings → Environment Variables**.
4. Deploy. All API keys remain strictly server-side inside `/api/*` Route Handlers.

---

## Gold-Set Evaluation (5 Q&As)

The gold set lives in [`eval/gold-set.json`](eval/gold-set.json) against [`eval/sample-doc.md`](eval/sample-doc.md):

| ID | Question | Expected Grounding / Behavior | Live Eval Result |
| :--- | :--- | :--- | :--- |
| `q1` | What chunk size and overlap does Aurora Cloud use? | 900 tokens (~3,600 chars), 110-token overlap (12.2%) | **Pass** (`hasAnswer: true`, `12,449 ms`, `rerank: 0.7931`) |
| `q2` | What is the Pinecone index name, metric, and vector dimensionality? | `mini-rag-index`, `cosine`, 1024 dimensions | **Pass** (`hasAnswer: true`, `8,334 ms`, `rerank: 0.3657`) |
| `q3` | Why does the pipeline use Jina Reranker after Pinecone? | Cross-encoder re-scores top-10 bi-encoder results to pick top-4 | **Pass** (`hasAnswer: true`, `8,051 ms`, `rerank: 0.4865`) |
| `q4` | What temperature and citation rules are used for Gemini Flash? | Temp `0.2`, inline `[1]`/`[2]` citations, explicit refusal on missing evidence | **Pass** (`hasAnswer: true`, `11,995 ms`, `rerank: 0.5484`) |
| `q5` | What is the CEO's favorite programming language? | Graceful no-answer refusal without hallucinating citations | **Pass** (`hasAnswer: false`, `5,631 ms`, `rerank: 0.0402`) |

**Evaluation Notes:**
- **Overall Success Rate:** `5/5` (`100%`) against [`eval/sample-doc.md`](eval/sample-doc.md) on `mini-rag-index` (`1024`-dim Pinecone Document-Schema index + Jina Reranker + `gemini-flash-lite-latest` fallback when `gemini-3.8-flash` returned transient 503s).
- **Average Query Latency & Cost:** ~`9,292 ms` end-to-end (including Pinecone search, Jina Rerank, and Gemini fallback), consuming `704–752` tokens (`~$0.00011–$0.00014` per query).

---

## Remarks & Trade-Offs

- **Rate Limits:** Free tiers on Gemini AI Studio (RPM/TPM limits) and Jina Reranker (free token quota) can return HTTP `429` under bursty ingestion. The ingest pipeline caps single requests at 250,000 characters and batches embeddings at concurrency `5` to stay within free-tier limits.
- **Token Estimation vs. Tokenizer:** Chunking uses a fast `~4 chars/token` heuristic instead of bundling a heavy WASM tokenizer, keeping serverless cold starts fast on Vercel.
- **Next Improvements:**
  1. Add document-level deletion/listing via Pinecone `list` + `deleteMany` by `source` metadata.
  2. Support PDF/DOCX parsing server-side and streaming LLM responses via Server-Sent Events (SSE).
  3. Add automated CI evaluation script hitting `/api/query` against `eval/gold-set.json` to track precision@4 and citation faithfulness over time.

---

## Resume

- **Resume Link:** [view resume](https://drive.google.com/file/d/1vGENgbxhnVWQBa0Ntits0eLQdGfLBIg0/view?usp=drivesdk)
