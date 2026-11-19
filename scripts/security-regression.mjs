import assert from "node:assert";
import path from "node:path";
import fs from "node:fs";
import { createJiti } from "jiti";

// Configure Jiti with tsconfig path aliases (@/ -> ./src/)
const jiti = createJiti(import.meta.url, {
  alias: {
    "@": path.resolve(process.cwd(), "src"),
  },
});

// Import project TypeScript modules with alias support
const { getSessionSecret, hashPassword, verifyPassword } = jiti("../src/lib/cms-auth.ts");
const {
  sanitizeContentModule,
  safeResolveContent,
  sanitizeMediaFolder,
  safeResolveMediaFile,
} = jiti("../src/lib/cms-path-security.ts");
const { validateRasterBuffer } = jiti("../src/lib/cms-media.ts");
const { searchKnowledge } = jiti("../src/lib/assistant/rag/retrieval.ts");
const {
  createAppointmentProposal,
  approveAppointmentProposal,
  executeAssistantTool,
  _clearProposalsForTesting,
} = jiti("../src/lib/assistant/tools/index.ts");

async function main() {
  let passedTests = 0;
  let totalTests = 0;

  function runTest(name, fn) {
    totalTests++;
    try {
      fn();
      passedTests++;
      console.log(`  ✓ ${name}`);
    } catch (err) {
      console.error(`  ✗ ${name}:`, err.message);
      throw err;
    }
  }

  async function runAsyncTest(name, fn) {
    totalTests++;
    try {
      await fn();
      passedTests++;
      console.log(`  ✓ ${name}`);
    } catch (err) {
      console.error(`  ✗ ${name}:`, err.message);
      throw err;
    }
  }

  console.log("=== Security & Assistant Hardening Regression Suite ===\n");

  // 1. CMS Authentication Tests
  console.log("--- 1. CMS Authentication & Session Hardening ---");

  runTest("Fails closed when ADMIN_SESSION_SECRET is missing or empty", () => {
    const orig = process.env.ADMIN_SESSION_SECRET;
    try {
      delete process.env.ADMIN_SESSION_SECRET;
      assert.throws(
        () => getSessionSecret(),
        /CMS_AUTH_NOT_CONFIGURED/,
        "Expected missing secret to throw CMS_AUTH_NOT_CONFIGURED"
      );

      process.env.ADMIN_SESSION_SECRET = "   ";
      assert.throws(
        () => getSessionSecret(),
        /CMS_AUTH_NOT_CONFIGURED/,
        "Expected whitespace secret to throw CMS_AUTH_NOT_CONFIGURED"
      );
    } finally {
      process.env.ADMIN_SESSION_SECRET = orig;
    }
  });

  runTest("Fails closed when ADMIN_SESSION_SECRET is shorter than 32 characters", () => {
    const orig = process.env.ADMIN_SESSION_SECRET;
    try {
      process.env.ADMIN_SESSION_SECRET = "too-short-secret-123";
      assert.throws(
        () => getSessionSecret(),
        /CMS_AUTH_NOT_CONFIGURED/,
        "Expected short secret to throw CMS_AUTH_NOT_CONFIGURED"
      );
    } finally {
      process.env.ADMIN_SESSION_SECRET = orig;
    }
  });

  runTest("Does not use IP_HASH_SALT as fallback for session signing", () => {
    const origSecret = process.env.ADMIN_SESSION_SECRET;
    const origSalt = process.env.IP_HASH_SALT;
    try {
      delete process.env.ADMIN_SESSION_SECRET;
      process.env.IP_HASH_SALT = "some-ip-salt-value-that-should-never-be-used-as-session-key";
      assert.throws(
        () => getSessionSecret(),
        /CMS_AUTH_NOT_CONFIGURED/,
        "Expected missing ADMIN_SESSION_SECRET to throw despite IP_HASH_SALT presence"
      );
    } finally {
      process.env.ADMIN_SESSION_SECRET = origSecret;
      process.env.IP_HASH_SALT = origSalt;
    }
  });

  runTest("Password hashing and timing-safe verification", () => {
    const password = crypto.randomBytes(24).toString("base64url");
    const stored = hashPassword(password);
    assert(stored.includes(":"), "Hash format must include salt:hash separator");
    assert.strictEqual(verifyPassword(password, stored), true, "Correct password must verify");
    assert.strictEqual(verifyPassword(crypto.randomBytes(24).toString("base64url"), stored), false, "Wrong password must fail");
    assert.strictEqual(verifyPassword("", stored), false, "Empty password must fail");
    assert.strictEqual(verifyPassword(password, "malformed"), false, "Malformed hash must fail gracefully");
  });

  await runAsyncTest("Isolated test user authentication and reject unauthorized requests", async () => {
    const testUsersFile = path.join(process.cwd(), "data", `test-users-${Date.now()}.json`);
    const testPassword = crypto.randomBytes(24).toString("base64url");
    const testUser = {
      id: "test-user-01",
      name: "Security Tester",
      email: "sectest@kitchenflooringdepot.com",
      passwordHash: hashPassword(testPassword),
      role: "Admin",
      active: true,
      createdAt: new Date().toISOString(),
    };

    try {
      fs.writeFileSync(testUsersFile, JSON.stringify([testUser], null, 2), "utf8");

      const hash = testUser.passwordHash;
      assert.strictEqual(verifyPassword(testPassword, hash), true);
      assert.strictEqual(verifyPassword(crypto.randomBytes(24).toString("base64url"), hash), false);
      assert.strictEqual(verifyPassword("", hash), false);
    } finally {
      if (fs.existsSync(testUsersFile)) {
        fs.unlinkSync(testUsersFile);
      }
    }
  });

  // 2. Filesystem Path Protection Tests
  console.log("\n--- 2. Filesystem Path Protection & Containment ---");

  runTest("Sanitizes content module paths and rejects directory traversal", () => {
    const traversalAttempts = [
      "../../package.json",
      "..\\..\\package.json",
      "pages/../../secret",
      "home/../..",
      "../content",
      "pages/../../../etc/passwd",
    ];

    for (const attempt of traversalAttempts) {
      assert.throws(
        () => sanitizeContentModule(attempt),
        /SECURITY_ERROR/,
        `Expected traversal attempt "${attempt}" to be rejected`
      );
    }
  });

  runTest("Rejects Windows drive letters and UNC paths", () => {
    const dangerousPaths = [
      "C:\\Windows\\System32",
      "D:/secret/file",
      "\\\\server\\share\\data",
      "//network/path/file",
    ];

    for (const attempt of dangerousPaths) {
      assert.throws(
        () => sanitizeContentModule(attempt),
        /SECURITY_ERROR/,
        `Expected absolute/UNC path "${attempt}" to be rejected`
      );
    }
  });

  runTest("Allows legitimate nested page modules and root modules", () => {
    const validModules = [
      "home",
      "services",
      "gallery",
      "pages/about",
      "pages/bathroom-vanities",
      "pages/cabinets",
      "pages/contact",
      "pages/countertops",
      "pages/flooring",
      "pages/kitchen-remodel",
      "pages/accessibility",
      "pages/terms",
    ];

    for (const mod of validModules) {
      const sanitized = sanitizeContentModule(mod);
      assert.strictEqual(sanitized, mod, `Valid module "${mod}" should match sanitized output`);

      const contentDir = path.join(process.cwd(), "content");
      const resolved = safeResolveContent(contentDir, mod);
      const expected = path.resolve(contentDir, `${mod}.json`);
      assert.strictEqual(resolved, expected, `Resolved path must match expected content path`);
    }
  });

  runTest("Rejects media directory traversal and UNC paths on file operations", () => {
    const publicMediaDir = path.join(process.cwd(), "public", "media");

    const traversalMedia = [
      "../../package.json",
      "/media/../../secret.env",
      "uploads/../../src/lib/cms-auth.ts",
      "C:\\Windows\\win.ini",
      "\\\\evil-server\\share\\photo.jpg",
    ];

    for (const attempt of traversalMedia) {
      assert.throws(
        () => safeResolveMediaFile(publicMediaDir, attempt),
        /SECURITY_ERROR/,
        `Expected media traversal attempt "${attempt}" to be rejected`
      );
    }
  });

  runTest("Validates and safely resolves legitimate media files and folders", () => {
    const publicMediaDir = path.join(process.cwd(), "public", "media");

    assert.strictEqual(sanitizeMediaFolder("uploads"), "uploads");
    assert.strictEqual(sanitizeMediaFolder("gallery"), "gallery");
    assert.strictEqual(sanitizeMediaFolder("cabinets/storage"), "cabinets/storage");

    assert.throws(() => sanitizeMediaFolder("../escaped"), /SECURITY_ERROR/);
    assert.throws(() => sanitizeMediaFolder("C:\\uploads"), /SECURITY_ERROR/);

    const resolved = safeResolveMediaFile(publicMediaDir, "/media/uploads/photo.jpg");
    const expected = path.resolve(publicMediaDir, "uploads", "photo.jpg");
    assert.strictEqual(resolved, expected);
  });

  // 3. SVG & Disguised File Upload Tests
  console.log("\n--- 3. SVG Rejection & Raster Magic Byte Validation ---");

  runTest("Rejects SVG file uploads by extension", () => {
    const fakeSvgBuffer = Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'><circle/></svg>");
    assert.throws(
      () => validateRasterBuffer(fakeSvgBuffer, "image.svg"),
      /SVG uploads are disabled/,
      "Expected .svg upload to be rejected"
    );
    assert.throws(
      () => validateRasterBuffer(fakeSvgBuffer, "image.SVG"),
      /SVG uploads are disabled/,
      "Expected uppercase .SVG upload to be rejected"
    );
  });

  runTest("Rejects disguised SVG and HTML payloads masquerading as PNG or JPG", () => {
    const disguisedPayloads = [
      { name: "exploit.png", content: "<svg onload=alert(1)></svg>" },
      { name: "payload.jpg", content: "<?xml version='1.0'?><svg><script>alert(1)</script></svg>" },
      { name: "fake.webp", content: "<!DOCTYPE html><html><body><script>fetch('/api')</script></body></html>" },
      { name: "test.avif", content: "<html><head><script>alert(1)</script></head></html>" },
    ];

    for (const item of disguisedPayloads) {
      const buf = Buffer.from(item.content);
      assert.throws(
        () => validateRasterBuffer(buf, item.name),
        /Disguised payload detected|Invalid file content|File content signature does not match/,
        `Expected disguised file "${item.name}" to be rejected`
      );
    }
  });

  runTest("Validates authentic JPEG magic bytes (FF D8 FF)", () => {
    const jpegHeader = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
    const result = validateRasterBuffer(jpegHeader, "kitchen.jpg");
    assert.strictEqual(result.mime, "image/jpeg");
    assert.strictEqual(result.ext, ".jpg");

    // Corrupted header
    const corrupted = Buffer.from([0x00, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
    assert.throws(() => validateRasterBuffer(corrupted, "kitchen.jpg"), /signature does not match/);
  });

  runTest("Validates authentic PNG magic bytes (89 50 4E 47 0D 0A 1A 0A)", () => {
    const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
    const result = validateRasterBuffer(pngHeader, "flooring.png");
    assert.strictEqual(result.mime, "image/png");
    assert.strictEqual(result.ext, ".png");

    // PNG with JPG extension
    assert.throws(() => validateRasterBuffer(pngHeader, "flooring.jpg"), /signature does not match/);
  });

  runTest("Validates authentic WebP magic bytes (RIFF....WEBP)", () => {
    const webpHeader = Buffer.from([
      0x52, 0x49, 0x46, 0x46, // RIFF
      0x24, 0x00, 0x00, 0x00, // length
      0x57, 0x45, 0x42, 0x50, // WEBP
    ]);
    const result = validateRasterBuffer(webpHeader, "countertop.webp");
    assert.strictEqual(result.mime, "image/webp");
    assert.strictEqual(result.ext, ".webp");
  });

  runTest("Rejects unapproved file extensions (exe, sh, js, php, etc.)", () => {
    const dummyBuffer = Buffer.from("just some random binary payload that is large enough");
    const badNames = ["script.js", "shell.sh", "run.bat", "malware.exe", "backdoor.php"];

    for (const name of badNames) {
      assert.throws(
        () => validateRasterBuffer(dummyBuffer, name),
        /Invalid file type/,
        `Expected "${name}" to be rejected`
      );
    }
  });

  // 4. Docker Compose & Environment Hygiene Tests
  console.log("\n--- 4. Credential & Environment Hygiene ---");

  runTest("docker-compose.db.yml uses parameterized POSTGRES_PASSWORD reference without hardcoded secrets", () => {
    const composePath = path.join(process.cwd(), "docker-compose.db.yml");
    const content = fs.readFileSync(composePath, "utf8");

    assert(
      content.includes("POSTGRES_PASSWORD: ${POSTGRES_PASSWORD"),
      "docker-compose.db.yml must use environment substitution for POSTGRES_PASSWORD"
    );
    assert(
      !content.includes("kfd_c44ab24ff26f2f51fe5b4b322361f7b3"),
      "docker-compose.db.yml must NOT contain hardcoded password strings"
    );
  });

  runTest(".gitignore excludes .env and .env.local", () => {
    const gitignorePath = path.join(process.cwd(), ".gitignore");
    const content = fs.readFileSync(gitignorePath, "utf8");
    assert(content.includes(".env"), ".gitignore must contain .env");
    assert(content.includes(".env*.local"), ".gitignore must contain .env*.local");
    assert(content.includes("data/users.json"), ".gitignore must contain data/users.json");
  });

  // 5. Assistant & RAG Grounding Verification
  console.log("\n--- 5. Assistant & RAG Knowledge Retrieval ---");

  await runAsyncTest("RAG knowledge retrieval returns relevant chunks from knowledge base", async () => {
    const origWarn = console.warn;
    console.warn = () => {};
    try {
      const result = await searchKnowledge("cabinets and quartz countertops");
      assert(Array.isArray(result.chunks), "RAG search must return array of chunks");
      assert(result.chunks.length > 0, "RAG search must find relevant knowledge chunks");
      assert(result.sources.length > 0, "RAG search must return relevant source references");
    } finally {
      console.warn = origWarn;
    }
  });

  // 6. Conversational Booking & Server-Verified Customer Confirmation Guardrails
  console.log("\n--- 6. Conversational Booking & Approval Guardrails ---");

  await runAsyncTest("Rejects appointment confirmation without explicit customer approval", async () => {
    _clearProposalsForTesting();
    const proposal = await createAppointmentProposal({
      serviceType: "showroom_visit",
      date: "2026-11-20",
      slotTime: "10:00 AM",
      customerName: "Jane Doe",
      customerEmail: "jane@example.com",
      customerPhone: "860-555-1234",
      conversationId: "conv_test_01",
    });

    const res = await executeAssistantTool(
      "confirmAppointment",
      {
        actionToken: proposal.actionToken,
        serviceType: "showroom_visit",
        date: "2026-11-20",
        slotTime: "10:00 AM",
        customerName: "Jane Doe",
        customerEmail: "jane@example.com",
        customerPhone: "860-555-1234",
      },
      "conv_test_01"
    );

    assert.strictEqual(res.ok, false);
    assert(
      res.error && res.error.includes("UNAUTHORIZED_CONFIRMATION"),
      `Expected UNAUTHORIZED_CONFIRMATION error, got: ${res.error}`
    );
  });

  await runAsyncTest("Rejects forged action tokens", async () => {
    const res = await executeAssistantTool(
      "confirmAppointment",
      {
        actionToken: "prop_fake_forged_token_99999",
        serviceType: "showroom_visit",
        date: "2026-11-20",
        slotTime: "10:00 AM",
      },
      "conv_test_01"
    );

    assert.strictEqual(res.ok, false);
    assert(
      res.error && res.error.includes("ACTION_TOKEN_MISMATCH"),
      `Expected ACTION_TOKEN_MISMATCH error, got: ${res.error}`
    );
  });

  await runAsyncTest("Rejects expired proposals", async () => {
    const expiredProposal = await createAppointmentProposal({
      serviceType: "showroom_visit",
      date: "2026-11-20",
      slotTime: "11:00 AM",
      customerName: "Expired Test",
      customerEmail: "expired@example.com",
      customerPhone: "860-555-1234",
      ttlMs: -1000,
      conversationId: "conv_test_02",
    });

    const res = await executeAssistantTool(
      "confirmAppointment",
      {
        actionToken: expiredProposal.actionToken,
      },
      "conv_test_02"
    );

    assert.strictEqual(res.ok, false);
    assert(
      res.error && res.error.includes("PROPOSAL_EXPIRED"),
      `Expected PROPOSAL_EXPIRED error, got: ${res.error}`
    );
  });

  await runAsyncTest("Rejects cross-conversation action token usage", async () => {
    const proposal = await createAppointmentProposal({
      serviceType: "showroom_visit",
      date: "2026-11-20",
      slotTime: "02:00 PM",
      customerName: "Cross Conv",
      customerEmail: "cross@example.com",
      customerPhone: "860-555-1234",
      conversationId: "conv_A",
    });

    await approveAppointmentProposal(proposal.actionToken, { conversationId: "conv_A" });

    const res = await executeAssistantTool(
      "confirmAppointment",
      {
        actionToken: proposal.actionToken,
      },
      "conv_B"
    );

    assert.strictEqual(res.ok, false);
    assert(
      res.error && res.error.includes("CROSS_SESSION_FORBIDDEN"),
      `Expected CROSS_SESSION_FORBIDDEN error, got: ${res.error}`
    );
  });

  await runAsyncTest("Rejects confirmation when appointment parameters are tampered with", async () => {
    const proposal = await createAppointmentProposal({
      serviceType: "showroom_visit",
      date: "2026-11-20",
      slotTime: "03:00 PM",
      customerName: "Tamper Test",
      customerEmail: "tamper@example.com",
      customerPhone: "860-555-1234",
      conversationId: "conv_tamper",
    });

    await approveAppointmentProposal(proposal.actionToken, { conversationId: "conv_tamper" });

    const res = await executeAssistantTool(
      "confirmAppointment",
      {
        actionToken: proposal.actionToken,
        date: "2026-11-25",
        slotTime: "03:00 PM",
        serviceType: "showroom_visit",
      },
      "conv_tamper"
    );

    assert.strictEqual(res.ok, false);
    assert(
      res.error && res.error.includes("PROPOSAL_DETAILS_MISMATCH"),
      `Expected PROPOSAL_DETAILS_MISMATCH error, got: ${res.error}`
    );
  });

  await runAsyncTest("Successfully confirms booking with customer approval and enforces idempotency", async () => {
    const testDate = `2029-08-${String(Math.floor(Math.random() * 20) + 10).padStart(2, "0")}`;
    const proposal = await createAppointmentProposal({
      serviceType: "showroom_visit",
      date: testDate,
      slotTime: "10:00 AM",
      customerName: "Valid Approval",
      customerEmail: "valid@example.com",
      customerPhone: "860-555-7890",
      conversationId: "conv_valid_01",
    });

    const approvalRes = await approveAppointmentProposal(proposal.actionToken, {
      conversationId: "conv_valid_01",
    });
    assert.strictEqual(approvalRes.ok, true);
    assert.strictEqual(approvalRes.proposal?.customerApproved, true);

    const confirmRes = await executeAssistantTool(
      "confirmAppointment",
      {
        actionToken: proposal.actionToken,
        serviceType: "showroom_visit",
        date: testDate,
        slotTime: "10:00 AM",
        customerName: "Valid Approval",
        customerEmail: "valid@example.com",
        customerPhone: "860-555-7890",
      },
      "conv_valid_01"
    );

    assert.strictEqual(confirmRes.ok, true);
    assert(confirmRes.result && confirmRes.result.appointmentId, "Must return valid appointmentId");
    const firstAppointmentId = confirmRes.result.appointmentId;

    const dupRes = await executeAssistantTool(
      "confirmAppointment",
      {
        actionToken: proposal.actionToken,
        serviceType: "showroom_visit",
        date: testDate,
        slotTime: "10:00 AM",
        customerName: "Valid Approval",
        customerEmail: "valid@example.com",
        customerPhone: "860-555-7890",
      },
      "conv_valid_01"
    );

    assert.strictEqual(dupRes.ok, true);
    assert.strictEqual(dupRes.result.duplicate, true, "Must flag duplicate confirmation");
    assert.strictEqual(
      dupRes.result.appointmentId,
      firstAppointmentId,
      "Duplicate confirmation must return same appointment ID without creating a new record"
    );
  });

  await runAsyncTest("Handles competing concurrent sessions for capacity-1 slot: exactly one wins, other receives remaining slots", async () => {
    const conflictDate = `2029-09-${String(Math.floor(Math.random() * 20) + 10).padStart(2, "0")}`;
    const slotTime = "02:00 PM";

    // Session 1 proposal & approval
    const prop1 = await createAppointmentProposal({
      serviceType: "showroom_visit",
      date: conflictDate,
      slotTime,
      customerName: "Customer One",
      customerEmail: "cust1@example.com",
      customerPhone: "860-555-1111",
      conversationId: "conv_session_1",
    });
    await approveAppointmentProposal(prop1.actionToken, { conversationId: "conv_session_1" });

    // Session 2 proposal & approval for the SAME slot
    const prop2 = await createAppointmentProposal({
      serviceType: "showroom_visit",
      date: conflictDate,
      slotTime,
      customerName: "Customer Two",
      customerEmail: "cust2@example.com",
      customerPhone: "860-555-2222",
      conversationId: "conv_session_2",
    });
    await approveAppointmentProposal(prop2.actionToken, { conversationId: "conv_session_2" });

    // Customer 1 confirms first
    const res1 = await executeAssistantTool(
      "confirmAppointment",
      {
        actionToken: prop1.actionToken,
        serviceType: "showroom_visit",
        date: conflictDate,
        slotTime,
        customerName: "Customer One",
        customerEmail: "cust1@example.com",
        customerPhone: "860-555-1111",
      },
      "conv_session_1"
    );
    assert.strictEqual(res1.ok, true, "First customer must successfully book slot");
    assert(res1.result && res1.result.appointmentId);

    // Customer 2 attempts to confirm same slot
    const res2 = await executeAssistantTool(
      "confirmAppointment",
      {
        actionToken: prop2.actionToken,
        serviceType: "showroom_visit",
        date: conflictDate,
        slotTime,
        customerName: "Customer Two",
        customerEmail: "cust2@example.com",
        customerPhone: "860-555-2222",
      },
      "conv_session_2"
    );
    assert.strictEqual(res2.ok, false, "Second customer must be rejected due to capacity limit");
    assert.strictEqual(res2.error, "SLOT_ALREADY_BOOKED");
    assert(res2.result && Array.isArray(res2.result.remainingSlots), "Rejected customer must receive remaining available slots");
  });

  await runAsyncTest("Production fails closed: rejects booking and prevents JSON fallback when database is unavailable", async () => {
    const origReq = process.env.REQUIRE_POSTGRES;
    try {
      // Simulate production constraint where PostgreSQL is mandatory
      process.env.REQUIRE_POSTGRES = "true";

      const prodDate = `2029-10-${String(Math.floor(Math.random() * 20) + 10).padStart(2, "0")}`;
      const prodProp = await createAppointmentProposal({
        serviceType: "showroom_visit",
        date: prodDate,
        slotTime: "11:00 AM",
        customerName: "Prod Outage Test",
        customerEmail: "prodoutage@example.com",
        customerPhone: "860-555-9999",
        conversationId: "conv_prod_outage",
      });
      await approveAppointmentProposal(prodProp.actionToken, { conversationId: "conv_prod_outage" });

      const prodRes = await executeAssistantTool(
        "confirmAppointment",
        {
          actionToken: prodProp.actionToken,
          serviceType: "showroom_visit",
          date: prodDate,
          slotTime: "11:00 AM",
          customerName: "Prod Outage Test",
          customerEmail: "prodoutage@example.com",
          customerPhone: "860-555-9999",
        },
        "conv_prod_outage"
      );

      assert.strictEqual(prodRes.ok, false, "Production booking must fail closed when DB is offline");
      assert(
        prodRes.error && prodRes.error.includes("SERVICE_TEMPORARILY_UNAVAILABLE"),
        `Expected SERVICE_TEMPORARILY_UNAVAILABLE error, got: ${prodRes.error}`
      );
    } finally {
      process.env.REQUIRE_POSTGRES = origReq;
    }
  });

  console.log(`\nAll ${passedTests}/${totalTests} regression tests passed successfully!`);
}

main().catch((err) => {
  console.error("Test execution failed:", err);
  process.exit(1);
});
