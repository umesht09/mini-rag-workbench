export interface ChunkMetadata {
  source: string;
  title: string;
  section: string;
  chunk_index: number;
  total_chunks: number;
  char_start: number;
  char_end: number;
  token_estimate: number;
  text: string;
}

export interface ChunkRecord {
  id: string;
  metadata: ChunkMetadata;
}

export interface ChunkOptions {
  text: string;
  title?: string;
  source?: string;
  chunkSizeTokens?: number;
  overlapTokens?: number;
}

const CHARS_PER_TOKEN = 4;
export const DEFAULT_CHUNK_TOKENS = 900; // ~3,600 chars
export const DEFAULT_OVERLAP_TOKENS = 110; // ~12.2% overlap (~440 chars)

export function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / CHARS_PER_TOKEN));
}

function slugify(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 32) || "doc"
  );
}

function shortHash(input: string): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function detectSectionAt(text: string, offset: number): string {
  const prefix = text.slice(0, offset + 1);
  const lines = prefix.split("\n");
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const line = lines[i].trim();
    const mdHeading = line.match(/^#{1,4}\s+(.+)$/);
    if (mdHeading) {
      return mdHeading[1].trim().slice(0, 100);
    }
    if (
      line.length >= 4 &&
      line.length <= 72 &&
      /^[A-Z0-9][A-Za-z0-9\s,&:/()-]+:$/.test(line)
    ) {
      return line.replace(/:$/, "").trim();
    }
  }
  return "General";
}

function findSplitPoint(text: string, start: number, maxEnd: number): number {
  if (maxEnd >= text.length) {
    return text.length;
  }

  const minEnd = Math.min(
    maxEnd,
    start + Math.floor((maxEnd - start) * 0.6)
  );
  const window = text.slice(minEnd, maxEnd);

  const paraBreak = window.lastIndexOf("\n\n");
  if (paraBreak !== -1) {
    return minEnd + paraBreak + 2;
  }

  const sentenceMatches = [...window.matchAll(/[.!?]\s+/g)];
  if (sentenceMatches.length > 0) {
    const last = sentenceMatches[sentenceMatches.length - 1];
    if (last.index !== undefined) {
      return minEnd + last.index + last[0].length;
    }
  }

  const lineBreak = window.lastIndexOf("\n");
  if (lineBreak !== -1) {
    return minEnd + lineBreak + 1;
  }

  const spaceBreak = window.lastIndexOf(" ");
  if (spaceBreak !== -1) {
    return minEnd + spaceBreak + 1;
  }

  return maxEnd;
}

export function chunkDocument(options: ChunkOptions): ChunkRecord[] {
  const normalized = options.text
    .replace(/\r\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  if (!normalized) {
    return [];
  }

  const title = options.title?.trim() || "Untitled Document";
  const source = options.source?.trim() || "pasted-text";

  const chunkTokens = Math.min(
    2000,
    Math.max(200, Math.floor(options.chunkSizeTokens ?? DEFAULT_CHUNK_TOKENS))
  );
  const overlapTokens = Math.min(
    Math.floor(chunkTokens / 2),
    Math.max(0, Math.floor(options.overlapTokens ?? DEFAULT_OVERLAP_TOKENS))
  );

  const chunkChars = chunkTokens * CHARS_PER_TOKEN;
  const overlapChars = overlapTokens * CHARS_PER_TOKEN;

  const rawChunks: Array<{
    text: string;
    charStart: number;
    charEnd: number;
    section: string;
  }> = [];

  let cursor = 0;
  while (cursor < normalized.length) {
    const targetEnd = Math.min(normalized.length, cursor + chunkChars);
    const splitEnd = findSplitPoint(normalized, cursor, targetEnd);
    const slice = normalized.slice(cursor, splitEnd).trim();

    if (slice.length > 0) {
      rawChunks.push({
        text: slice,
        charStart: cursor,
        charEnd: splitEnd,
        section: detectSectionAt(normalized, cursor),
      });
    }

    if (splitEnd >= normalized.length) {
      break;
    }

    const nextCursor = Math.max(cursor + 1, splitEnd - overlapChars);
    cursor = nextCursor;
  }

  const docHash = shortHash(`${title}:${source}:${normalized.slice(0, 200)}`);
  const docSlug = slugify(title);
  const total = rawChunks.length;

  return rawChunks.map((chunk, idx) => ({
    id: `${docSlug}-${docHash}-${idx}`,
    metadata: {
      source,
      title,
      section: chunk.section,
      chunk_index: idx,
      total_chunks: total,
      char_start: chunk.charStart,
      char_end: chunk.charEnd,
      token_estimate: estimateTokens(chunk.text),
      text: chunk.text,
    },
  }));
}
