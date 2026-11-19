// Generates deploy secrets into a gitignored file. Never prints secret values.
import { randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";

const outDir = path.join(process.cwd(), "data", "backups");
mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, ".deploy-secrets.env");

if (existsSync(outFile) && !process.argv.includes("--force")) {
  console.log("SECRETS_FILE_EXISTS=true");
  console.log("ACTION=refusing_to_overwrite (pass --force to regenerate)");
  console.log(`PATH_HINT=data/backups/.deploy-secrets.env`);
  process.exit(0);
}

function secret(bytes = 48) {
  return randomBytes(bytes).toString("base64url");
}

const lines = [
  "# Generated for Coolify staging/production. Do not commit. Do not paste into chat.",
  `# generated_at=${new Date().toISOString()}`,
  "",
  `ADMIN_SESSION_SECRET=${secret(48)}`,
  `IP_HASH_SALT=${secret(32)}`,
  "",
  "# Set these in Coolify UI only (entrypoint bootstrap). Generate password offline; do not commit.",
  "# ADMIN_INITIAL_EMAIL=",
  "# ADMIN_INITIAL_PASSWORD=",
  "# ADMIN_INITIAL_NAME=CMS Administrator",
  "",
  "# Budget default (non-secret)",
  "AI_MONTHLY_BUDGET_USD=25",
  "ASSISTANT_POSTGRES_ENABLED=true",
  "ENQUIRY_DATA_DIR=/app/data/enquiries",
];

writeFileSync(outFile, lines.join("\n") + "\n", { encoding: "utf8", mode: 0o600 });
console.log("SECRETS_GENERATED=true");
console.log("SECRETS_PRINTED=false");
console.log("PATH_HINT=data/backups/.deploy-secrets.env");
console.log("NEXT=load_into_Coolify_env_UI_manually");
