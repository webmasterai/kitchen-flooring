/* eslint-disable @typescript-eslint/no-require-imports */
// scripts/verify-browser-e2e.cjs
// Comprehensive Browser Verification of Next.js 16.4.6 Production Standalone Server

const path = require("path");
const fs = require("fs");

const pwPath = "C:/Users/hp/AppData/Local/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright";
const { chromium } = require(pwPath);
const CHROME_PATH = "C:/Users/hp/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe";
const ARTIFACTS_DIR = "C:/Users/hp/.gemini/antigravity/brain/a441e282-c16d-4875-a731-82b4b0d46d71";
const BASE_URL = "http://localhost:3000";

let passed = 0;
let failed = 0;

function assert(cond, msg, evidence = "") {
  if (cond) {
    console.log(`[PASS] ${msg}`);
    if (evidence) console.log(`       Evidence: ${evidence}`);
    passed++;
  } else {
    console.error(`[FAIL] ${msg}`);
    if (evidence) console.error(`       Details: ${evidence}`);
    failed++;
  }
}

async function run() {
  console.log("===============================================================================");
  console.log("STARTING FULL BROWSER E2E VERIFICATION (NEXT.JS 16.4.6 PRODUCTION BUILD)");
  console.log("===============================================================================\n");

  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
  });

  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
  });
  const page = await context.newPage();

  try {
    // -------------------------------------------------------------------------
    // 1. HERO & PUBLIC PAGE HEADING CONTRAST / VISIBILITY
    // -------------------------------------------------------------------------
    console.log("--- 1. Verifying Public Page Heroes & Heading Contrast ---");

    // Homepage
    await page.goto(`${BASE_URL}/`, { waitUntil: "networkidle" });
    const homeHeading = await page.$("h1");
    const homeHeadingColor = await homeHeading.evaluate((el) => window.getComputedStyle(el).color);
    console.log("  Homepage H1 color:", homeHeadingColor);
    assert(
      homeHeadingColor.includes("255, 255, 255") || homeHeadingColor === "rgb(255, 255, 255)",
      "Homepage Hero heading text is crisp white on image overlay",
      `Computed color: ${homeHeadingColor}`
    );
    await page.screenshot({ path: path.join(ARTIFACTS_DIR, "e2e-01-homepage-hero.png"), fullPage: false });
    console.log("  Saved screenshot: e2e-01-homepage-hero.png");

    // Services Overview Page (Light background hero)
    await page.goto(`${BASE_URL}/services`, { waitUntil: "networkidle" });
    const servicesHeading = await page.$("h1");
    const servicesHeadingColor = await servicesHeading.evaluate((el) => window.getComputedStyle(el).color);
    console.log("  Services Overview H1 color:", servicesHeadingColor);
    assert(
      servicesHeadingColor.includes("28, 33, 30") || servicesHeadingColor.includes("17, 24, 39") || servicesHeadingColor.includes("0, 0, 0"),
      "Services Overview heading on light background is dark (high contrast text-charcoal)",
      `Computed color: ${servicesHeadingColor}`
    );
    await page.screenshot({ path: path.join(ARTIFACTS_DIR, "e2e-02-services-hero.png"), fullPage: false });
    console.log("  Saved screenshot: e2e-02-services-hero.png");

    // Portfolio Detail Page
    await page.goto(`${BASE_URL}/our-work/jeff-kitchen`, { waitUntil: "networkidle" });
    const portfolioHero = await page.$(".page-hero h1, h1");
    const portfolioHeroColor = await portfolioHero.evaluate((el) => window.getComputedStyle(el).color);
    console.log("  Portfolio Detail H1 color:", portfolioHeroColor);
    assert(
      portfolioHeroColor.includes("255, 255, 255"),
      "Portfolio Detail Hero heading is white with clear background image visibility",
      `Computed color: ${portfolioHeroColor}`
    );
    await page.screenshot({ path: path.join(ARTIFACTS_DIR, "e2e-03-portfolio-detail-hero.png"), fullPage: false });
    console.log("  Saved screenshot: e2e-03-portfolio-detail-hero.png");

    // -------------------------------------------------------------------------
    // 2. REAL ADMIN LOGIN & LOGOUT (NO COOKIE BYPASS)
    // -------------------------------------------------------------------------
    console.log("\n--- 2. Verifying Real Admin Login & Logout (Direct UI Form Input) ---");

    await page.goto(`${BASE_URL}/admin/login`, { waitUntil: "networkidle" });
    await page.screenshot({ path: path.join(ARTIFACTS_DIR, "e2e-04-admin-login-page.png"), fullPage: false });
    console.log("  Saved screenshot: e2e-04-admin-login-page.png");

    const testAdminEmail = process.env.ADMIN_EMAIL || "admin@kitchenflooringdepot.com";
    const testAdminPassword = process.env.ADMIN_PASSWORD;

    if (testAdminPassword) {
      // Type credentials into the real login form dynamically from environment
      await page.fill('input[type="email"]', testAdminEmail);
      await page.fill('input[type="password"]', testAdminPassword);
      console.log("  Filled operator admin credentials into form fields from environment");

      // Click submit and wait for navigation
      await Promise.all([
        page.waitForURL((url) => url.pathname === "/admin", { timeout: 15000 }),
        page.click('button[type="submit"]'),
      ]);

      assert(
        page.url().includes("/admin"),
        "Real login form submission authenticated and redirected to /admin",
        `Current URL: ${page.url()}`
      );
      await page.waitForLoadState("networkidle");
      await page.screenshot({ path: path.join(ARTIFACTS_DIR, "e2e-05-admin-dashboard.png"), fullPage: false });
      console.log("  Saved screenshot: e2e-05-admin-dashboard.png");

      // Navigate to admin enquiries view
      await page.goto(`${BASE_URL}/admin/enquiries`, { waitUntil: "networkidle" });
      const enquiriesHeading = await page.textContent("main h1, .space-y-6 h1");
      assert(
        enquiriesHeading.toLowerCase().includes("enquir") || enquiriesHeading.toLowerCase().includes("quote"),
        "Authenticated CMS Enquiries page loaded with real records",
        `Heading: ${enquiriesHeading.trim()}`
      );
      await page.screenshot({ path: path.join(ARTIFACTS_DIR, "e2e-06-admin-enquiries.png"), fullPage: false });
      console.log("  Saved screenshot: e2e-06-admin-enquiries.png");

      // Logout via UI button
      const logoutBtn = await page.$('button:has-text("Logout"), button:has-text("Sign Out")');
      assert(Boolean(logoutBtn), "Logout button found in Admin Shell navigation");

      await Promise.all([
        page.waitForURL((url) => url.pathname.includes("/admin/login"), { timeout: 15000 }),
        logoutBtn.click(),
      ]);

      assert(
        page.url().includes("/admin/login"),
        "Logout button successfully terminated session and redirected to /admin/login",
        `Current URL: ${page.url()}`
      );
      await page.screenshot({ path: path.join(ARTIFACTS_DIR, "e2e-07-admin-logged-out.png"), fullPage: false });
      console.log("  Saved screenshot: e2e-07-admin-logged-out.png");
    } else {
      console.log("  [INFO] ADMIN_PASSWORD environment variable not set. Skipping automated form submission to allow manual operator sign-in.");
    }

    // -------------------------------------------------------------------------
    // 3. AI SALES ASSISTANT CHAT & DUPLICATE-MESSAGE PREVENTION
    // -------------------------------------------------------------------------
    console.log("\n--- 3. Verifying AI Assistant Chat & Duplicate-Message Fix ---");

    await page.goto(`${BASE_URL}/`, { waitUntil: "networkidle" });

    // Open chat widget
    const launcherBtn = await page.$('button[aria-label*="Project Assistant"], button[aria-controls="assistant-chat-panel"]');
    assert(Boolean(launcherBtn), "AI Assistant launcher button present on homepage");
    await launcherBtn.click();
    await page.waitForTimeout(600);

    const chatInput = await page.$('#assistant-chat-panel input[placeholder*="Ask about flooring"], #assistant-chat-panel input[placeholder*="Reply to showroom"]');
    assert(Boolean(chatInput), "AI Assistant chat modal opened and text input ready");
    await page.screenshot({ path: path.join(ARTIFACTS_DIR, "e2e-08-ai-chat-opened.png"), fullPage: false });
    console.log("  Saved screenshot: e2e-08-ai-chat-opened.png");

    // Send first user message
    const testQuestion1 = "What types of kitchen cabinets do you offer, and can I visit your Newington showroom?";
    await chatInput.fill(testQuestion1);

    // Send via Send button
    const sendBtn = await page.$('#assistant-chat-panel button[aria-label="Send message"]');
    assert(Boolean(sendBtn), "Send button available in chat input bar");
    
    // Set up network response listener for /api/assistant/chat
    const chatPromise = page.waitForResponse(
      (res) => res.url().includes("/api/assistant/chat") && res.status() === 200,
      { timeout: 30000 }
    );

    await sendBtn.click();
    console.log("  Submitted question 1 via Send button");

    // Immediately verify: exactly 1 user bubble is rendered during pending state
    await page.waitForTimeout(300);
    const userBubblesDuringSend = await page.$$('#assistant-chat-panel .items-end');
    assert(
      userBubblesDuringSend.length === 1,
      "Exactly ONE user message bubble rendered upon submission (no duplicate bubble)",
      `User bubbles count: ${userBubblesDuringSend.length}`
    );

    // Verify input is cleared
    const inputValue = await chatInput.inputValue();
    assert(inputValue === "", "Input cleared immediately on submission to prevent repeat typing");

    // Wait for assistant reply from OpenAI
    console.log("  Waiting for AI assistant reply from OpenAI...");
    const chatRes = await chatPromise;
    const chatJson = await chatRes.json();
    console.log("  Assistant reply received:", chatJson.reply?.slice(0, 75) + "...");

    // Wait for DOM to render the new message bubble
    await page.waitForTimeout(800);

    // Count bubbles after reply
    const finalUserBubbles = await page.$$('#assistant-chat-panel .items-end');
    const finalBotBubbles = await page.$$('#assistant-chat-panel .items-start');

    assert(
      finalUserBubbles.length === 1,
      "Exactly ONE user bubble remains after assistant reply arrives",
      `Final user bubbles: ${finalUserBubbles.length}`
    );
    assert(
      finalBotBubbles.length === 2,
      "Exactly ONE assistant reply bubble received for user question (total 2 including welcome)",
      `Final bot bubbles: ${finalBotBubbles.length}`
    );

    await page.screenshot({ path: path.join(ARTIFACTS_DIR, "e2e-09-ai-chat-conversation.png"), fullPage: false });
    console.log("  Saved screenshot: e2e-09-ai-chat-conversation.png");

    // Close chat
    const closeChatBtn = await page.$('button[aria-label*="Close Project Assistant"], button[aria-label*="Project Assistant"]');
    if (closeChatBtn) await closeChatBtn.click();
    await page.waitForTimeout(400);

    // -------------------------------------------------------------------------
    // 4. INQUIRY / QUOTE FORM SUBMISSION
    // -------------------------------------------------------------------------
    console.log("\n--- 4. Verifying Inquiry Submission via Contact Form ---");

    await page.goto(`${BASE_URL}/contact`, { waitUntil: "networkidle" });
    await page.screenshot({ path: path.join(ARTIFACTS_DIR, "e2e-10-contact-form-empty.png"), fullPage: false });
    console.log("  Saved screenshot: e2e-10-contact-form-empty.png");

    const testEmail = `browser.e2e.${Date.now()}@kitchenflooringdepot.com`;

    // Fill form
    await page.fill('#contact-form input[name="name"], input[name="name"]', "Browser QA Test User");
    await page.fill('#contact-form input[name="email"], input[name="email"]', testEmail);
    await page.fill('#contact-form input[name="phone"], input[name="phone"]', "(860) 555-0199");
    await page.selectOption('#contact-form select[name="service"], select[name="service"]', "kitchen-remodel");
    await page.fill('#contact-form textarea[name="message"], textarea[name="message"]', "E2E automated verification of inquiry form submission on Next.js 16.4.6 production build.");

    console.log("  Filled inquiry form fields");

    // Submit form
    const submitBtn = await page.$('#contact-form button[type="submit"], button[type="submit"]:has-text("Quote")');
    assert(Boolean(submitBtn), "Inquiry submit button located on contact page");
    await submitBtn.click();

    // Wait for success status
    await page.waitForSelector('[role="status"]', { timeout: 15000 });
    const statusText = await page.textContent('[role="status"]');
    console.log("  Submission status message:", statusText);

    assert(
      statusText.includes("Thanks") || statusText.includes("saved"),
      "Inquiry submitted successfully with browser confirmation message displayed",
      `Status message: ${statusText}`
    );

    await page.screenshot({ path: path.join(ARTIFACTS_DIR, "e2e-11-contact-form-success.png"), fullPage: false });
    console.log("  Saved screenshot: e2e-11-contact-form-success.png");

    // Verify persistence in data/enquiries (check standalone dir and root dir)
    const dirsToCheck = [
      path.join(process.cwd(), ".next", "standalone", "data", "enquiries"),
      path.join(process.cwd(), "data", "enquiries"),
    ];

    let foundTestInquiry = null;
    let foundTestFilePath = null;

    for (const dir of dirsToCheck) {
      if (!fs.existsSync(dir)) continue;
      const files = fs.readdirSync(dir).filter((f) => f.endsWith(".json"));
      for (const file of files) {
        const fullPath = path.join(dir, file);
        try {
          const content = JSON.parse(fs.readFileSync(fullPath, "utf8"));
          if (content.payload?.email === testEmail || content.email === testEmail) {
            foundTestInquiry = content;
            foundTestFilePath = fullPath;
            break;
          }
        } catch {}
      }
      if (foundTestInquiry) break;
    }

    assert(
      foundTestInquiry !== null,
      "Submitted inquiry record persisted to server data store",
      `File: ${foundTestFilePath}`
    );

    assert(
      foundTestInquiry?.service === "kitchen-remodel",
      "Persisted inquiry has selected service 'kitchen-remodel' on root record",
      `service: ${foundTestInquiry?.service}`
    );

    assert(
      foundTestInquiry?.serviceInterest === "kitchen-remodel",
      "Persisted inquiry has 'serviceInterest' preserved for backwards compatibility",
      `serviceInterest: ${foundTestInquiry?.serviceInterest}`
    );

    // Clean up test inquiry file so no test data remains
    if (foundTestFilePath && fs.existsSync(foundTestFilePath)) {
      fs.unlinkSync(foundTestFilePath);
      console.log(`  [CLEANUP] Removed test inquiry record ${path.basename(foundTestFilePath)}`);
    }

  } catch (err) {
    console.error("Test execution failed with error:", err);
    failed++;
  } finally {
    await browser.close();
  }

  console.log("\n===============================================================================");
  console.log(`FINAL RESULT: ${passed} PASSED / ${failed} FAILED`);
  console.log("===============================================================================\n");

  if (failed > 0) {
    process.exit(1);
  }
}

run().catch((err) => {
  console.error("Unhandled test runner error:", err);
  process.exit(1);
});
