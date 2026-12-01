# Aurora Cloud RAG Architecture Guide

## 1. Ingestion & Chunking Policy
Aurora Cloud processes uploaded knowledge base documents using a recursive boundary-aware chunker. Each chunk targets 900 tokens (approximately 3,600 characters) with a 110-token overlap (12.2%) so that sentences and definitions spanning chunk boundaries are preserved. Every chunk stores structured metadata: source filename, document title, detected section heading, and zero-based chunk_index.

## 2. Vector Storage & Embeddings
All document chunks and user queries are embedded using Google's gemini-embedding-001 model configured with outputDimensionality 1024. Vectors are upserted into a Pinecone Serverless index named mini-rag-index configured with cosine similarity. Upserts run in batches of 50 vectors to stay within serverless payload limits.

## 3. Retrieval & Reranking Pipeline
At query time, the system embeds the user's question and retrieves the top-10 nearest neighbors from Pinecone. Because bi-encoder cosine similarity can rank keyword-heavy chunks above truly relevant passages, the top-10 candidates are passed to Jina Reranker (jina-reranker-v2-base-multilingual), which scores query-passage pairs with a cross-encoder and selects the top-4 chunks.

## 4. Grounded Generation & Citations
The top-4 reranked chunks are formatted as numbered context blocks [1] through [4] and sent to Gemini Flash (gemini-3.8-flash with gemini-flash-lite-latest fallback) with temperature 0.2. The LLM is instructed to cite every factual claim inline using [1], [2], etc., and to explicitly refuse when the retrieved snippets lack sufficient evidence rather than hallucinating.

## 5. Rate Limits & Cost Controls
Free-tier deployments should cap single-document ingestion at 250,000 characters and keep rerank_top_n at 4 to minimize prompt token usage. Typical queries consume roughly 1,800 to 3,200 input tokens and 120 to 250 output tokens, costing under $0.0007 per query at standard Gemini 2.5 Flash rates.
