// Inventories approved CMS/media/RAG for staging. Excludes customer runtime data.
import { readdirSync, statSync, existsSync, writeFileSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";

function walkFiles(dir, pred, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, pred, out);
    else if (entry.isFile() && pred(full, entry.name)) out.push(full.replace(/\\/g, "/"));
  }
  return out;
}

const root = process.cwd();
const contentJson = walkFiles(path.join(root, "content"), (p) => p.endsWith(".json")).map((p) =>
  path.relative(root, p).replace(/\\/g, "/")
);

const mediaExt = /\.(webp|jpg|jpeg|png|gif|svg|avif|mp4)$/i;
const media = walkFiles(path.join(root, "public", "media"), (p, name) => mediaExt.test(name)).map((p) =>
  path.relative(root, p).replace(/\\/g, "/")
);

let knowledgeCount = 0;
const knowledgePath = path.join(root, "data", "knowledge-chunks.json");
if (existsSync(knowledgePath)) {
  const chunks = JSON.parse(readFileSync(knowledgePath, "utf8"));
  knowledgeCount = Array.isArray(chunks) ? chunks.length : 0;
}

const excludedRuntime = {
  assistantChats: "excluded — do not import",
  appointments: "excluded — do not import",
  enquiries: "excluded — do not import",
  usersJson: "excluded — bootstrap via Coolify ADMIN_INITIAL_* only",
  privateUploads: "excluded — empty on staging",
};

const manifest = {
  generatedAt: new Date().toISOString(),
  purpose: "staging_deploy_pack",
  coolifyAccess: "not_verified",
  wordpressDns: "unchanged",
  database: {
    strategy: "migrations_only_then_optional_knowledge_seed",
    migrations: [
      "migrations/001_assistant_tables.sql",
      "migrations/002_knowledge_and_settings.sql",
      "migrations/003_action_records_and_sync.sql",
      "migrations/004_usage_and_budget_tracking.sql",
    ],
    importLocalChats: false,
    importLocalAppointments: false,
    importLocalEnquiries: false,
    importLocalUsers: false,
  },
  approvedPacks: {
    cmsContentJson: { count: contentJson.length, files: contentJson },
    publicMedia: { count: media.length, sample: media.slice(0, 20) },
    ragKnowledge: {
      source: "data/knowledge-chunks.json",
      chunkCount: knowledgeCount,
      seedScript: "scripts/seed-knowledge-only.mjs",
    },
    adminInit: {
      method: "Coolify env ADMIN_INITIAL_EMAIL / ADMIN_INITIAL_PASSWORD / ADMIN_INITIAL_NAME",
      script: "scripts/bootstrap-admin.mjs (entrypoint)",
      note: "Do not copy local data/users.json",
    },
  },
  excludedRuntime,
  secrets: {
    generator: "scripts/generate-deploy-secrets.mjs",
    outputHint: "data/backups/.deploy-secrets.env (gitignored)",
    printSecrets: false,
  },
};

const outDir = path.join(root, "docs");
mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, "staging-manifest.json");
writeFileSync(outFile, JSON.stringify(manifest, null, 2) + "\n", "utf8");

console.log(`MANIFEST_WRITTEN=docs/staging-manifest.json`);
console.log(`CMS_JSON=${contentJson.length}`);
console.log(`MEDIA_FILES=${media.length}`);
console.log(`KNOWLEDGE_CHUNKS=${knowledgeCount}`);
console.log(`LOCAL_RUNTIME_IMPORT=false`);
