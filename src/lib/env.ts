import fs from "node:fs";
import path from "node:path";

export class AppConfigError extends Error {
  public readonly missingKeys: string[];

  constructor(missingKeys: string[]) {
    super(
      `Missing required server environment variable(s): ${missingKeys.join(", ")}. Check .env.local and .env.example.`
    );
    this.name = "AppConfigError";
    this.missingKeys = missingKeys;
  }
}

export interface ServerEnv {
  pineconeApiKey: string;
  pineconeIndex: string;
  pineconeNamespace: string;
  geminiApiKey: string;
  jinaApiKey: string;
}

const REQUIRED_KEYS = [
  "PINECONE_API_KEY",
  "GEMINI_API_KEY",
  "JINA_API_KEY",
] as const;

let parentEnvLoaded = false;

function loadParentEnvIfNeeded(): void {
  if (parentEnvLoaded) return;
  parentEnvLoaded = true;

  const hasAllRequired = REQUIRED_KEYS.every((k) => Boolean(process.env[k]?.trim()));
  if (hasAllRequired) return;

  try {
    const parentEnvPath = path.resolve(process.cwd(), "..", ".env.local");
    if (!fs.existsSync(parentEnvPath)) return;

    const lines = fs.readFileSync(parentEnvPath, "utf8").split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eqIdx = trimmed.indexOf("=");
      if (eqIdx === -1) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      const value = trimmed.slice(eqIdx + 1).trim();
      if (key && !process.env[key]) {
        process.env[key] = value;
      }
    }
  } catch {
    // Ignore filesystem errors in serverless/edge environments
  }
}

export function getEnvStatus() {
  loadParentEnvIfNeeded();
  const missing = REQUIRED_KEYS.filter((key) => !process.env[key]?.trim());
  return {
    configured: missing.length === 0,
    missing,
    providers: {
      pinecone: Boolean(process.env.PINECONE_API_KEY?.trim()),
      gemini: Boolean(process.env.GEMINI_API_KEY?.trim()),
      jina: Boolean(process.env.JINA_API_KEY?.trim()),
    },
    indexName: process.env.PINECONE_INDEX?.trim() || "mini-rag-index",
    namespace: process.env.PINECONE_NAMESPACE?.trim() || "default",
  };
}

export function getServerEnv(): ServerEnv {
  const status = getEnvStatus();
  if (!status.configured) {
    throw new AppConfigError(status.missing);
  }

  return {
    pineconeApiKey: process.env.PINECONE_API_KEY!.trim(),
    pineconeIndex: status.indexName,
    pineconeNamespace: status.namespace,
    geminiApiKey: process.env.GEMINI_API_KEY!.trim(),
    jinaApiKey: process.env.JINA_API_KEY!.trim(),
  };
}
