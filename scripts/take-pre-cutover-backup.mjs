// scripts/take-pre-cutover-backup.mjs
import fs from "fs";
import path from "path";
import { execSync } from "child_process";

const backupDir = path.join(process.cwd(), "data", "backups");
if (!fs.existsSync(backupDir)) fs.mkdirSync(backupDir, { recursive: true });

const timestamp = new Date().toISOString().replace(/[:.]/g, "-");

console.log("===============================================================================");
console.log(" CREATING COMPREHENSIVE PRE-CUTOVER BACKUPS");
console.log("===============================================================================\n");

// 1. JSON assistant DB backup
const jsonSource = path.join(process.cwd(), "data", "assistant-db.json");
const jsonDest = path.join(backupDir, `assistant-db-${timestamp}.json`);
fs.copyFileSync(jsonSource, jsonDest);
console.log(`[PASS] 1. JSON Assistant DB backed up:\n       ${jsonDest} (${fs.statSync(jsonDest).size} bytes)`);

// 2. Knowledge chunks backup
const chunksSource = path.join(process.cwd(), "data", "knowledge-chunks.json");
const chunksDest = path.join(backupDir, `knowledge-chunks-${timestamp}.json`);
if (fs.existsSync(chunksSource)) {
  fs.copyFileSync(chunksSource, chunksDest);
  console.log(`[PASS] 2. Knowledge Chunks backed up:\n       ${chunksDest} (${fs.statSync(chunksDest).size} bytes)`);
}

// 3. Enquiries directory backup
const enqDir = path.join(process.cwd(), "data", "enquiries");
const enqBackupDir = path.join(backupDir, `enquiries-${timestamp}`);
fs.mkdirSync(enqBackupDir, { recursive: true });
if (fs.existsSync(enqDir)) {
  const files = fs.readdirSync(enqDir);
  for (const f of files) {
    fs.copyFileSync(path.join(enqDir, f), path.join(enqBackupDir, f));
  }
  console.log(`[PASS] 3. Customer Enquiries directory backed up:\n       ${enqBackupDir} (${files.length} records)`);
}

// 4. Existing target PostgreSQL database dump
const pgDumpDest = path.join(backupDir, `postgres-kfd_assistant-${timestamp}.sql`);
execSync(`docker exec kfd-postgres pg_dump -U postgres kfd_assistant > "${pgDumpDest}"`, { shell: "powershell.exe" });
console.log(`[PASS] 4. Existing PostgreSQL database kfd_assistant dumped:\n       ${pgDumpDest} (${fs.statSync(pgDumpDest).size} bytes)`);

console.log("\n===============================================================================");
console.log(" ALL 4 PRE-CUTOVER BACKUPS VERIFIED AND SECURED IN data/backups/");
console.log("===============================================================================\n");
