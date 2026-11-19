// scripts/check-active-diagnostics.mjs
import path from "path";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, {
  alias: {
    "@": path.resolve(process.cwd(), "src"),
  },
});

const { assistantDb } = jiti("../src/lib/assistant/db/index.ts");

async function check() {
  const diag = await assistantDb.getStorageDiagnostics();
  console.log("===============================================================================");
  console.log(" ACTIVE STORAGE DIAGNOSTICS REPORT");
  console.log("===============================================================================");
  console.log(JSON.stringify(diag, null, 2));
  console.log("===============================================================================");
}

check().catch((err) => {
  console.error(err);
  process.exit(1);
});
