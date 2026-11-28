import { createHash } from "crypto";
import { writeFile, readFile, mkdir } from "fs/promises";
import { existsSync } from "fs";
import path from "path";
import { Pool } from "pg";
import {
  siteConfig,
  cabinetsPage,
  countertopsPage,
  flooringPage,
  bathroomVanitiesPage,
  kitchenRemodelPage,
  faqPage,
  termsPage,
} from "@/lib/content";
import type { KnowledgeChunk, KnowledgeIndexStatus } from "./types";
import { getKnowledgeChunksPath } from "@/lib/data-dir";

const FALLBACK_FILE_PATH = getKnowledgeChunksPath();

function computeHash(content: string): string {
  return createHash("sha256").update(content.trim()).digest("hex").slice(0, 16);
}

function getPgPool(): Pool | null {
  const url = process.env.DATABASE_URL;
  if (!url) return null;
  return new Pool({
    connectionString: url,
    ssl: process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: false } : undefined,
  });
}

/**
 * Extracts clean, bounded text chunks from published CMS content.
 * Strictly excludes:
 * - Unapproved/private conversations
 * - Customer estimate enquiries and uploaded photos
 * - Non-public CMS drafts
 */
export async function buildPublishedKnowledgeChunks(): Promise<KnowledgeChunk[]> {
  const chunks: KnowledgeChunk[] = [];
  const revision = `rev_${new Date().toISOString().slice(0, 10)}`;

  // 1. Showroom & Business Facts (site.json)
  const showroomContent = [
    `Kitchen & Flooring Depot operates a premier showroom located at ${siteConfig.contact.fullAddress}.`,
    `Phone: ${siteConfig.contact.phoneDisplay} | Email: ${siteConfig.contact.email}.`,
    `Operating schedule: ${siteConfig.contact.hoursNote} (${siteConfig.contact.hoursDisclaimer || "confirm exact daily hours when scheduling"}).`,
    `Primary service area: Central Connecticut and Greater Hartford (Newington, West Hartford, Farmington, Glastonbury, Berlin, Wethersfield, New Britain, Rocky Hill, and surrounding CT communities).`,
    `Showroom consultations allow customers to review physical stone slabs, cabinet displays, and flooring samples in person. Free in-store estimates are available.`,
  ].join(" ");

  chunks.push({
    id: "site_showroom_facts",
    sourceId: "site_settings",
    sourceType: "site",
    title: "Newington Showroom Location, Hours & Service Area",
    urlPath: "/contact",
    chunkIndex: 0,
    content: showroomContent,
    contentHash: computeHash(showroomContent),
    revision,
    metadata: { address: siteConfig.contact.fullAddress },
  });

  // 2. Services Overview & Material Specifications (services.json & content/pages)
  // Countertops
  const ctContent = [
    countertopsPage.hero?.body || "Premium countertops that combine beauty and performance.",
    "Available materials include Quartz, Granite, and Marble fabricated by expert craftsmen.",
    "Quartz Countertops: Engineered stone combining natural quartz with durable resins. 100% non-porous, stain-resistant, requires no sealing, and offers consistent contemporary veining patterns. Ideal for busy kitchens and bathrooms.",
    "Granite Countertops: 100% natural quarried stone. Excellent high-heat tolerance (can accept hot pans directly with care), unique organic veining where no two slabs are identical. Requires annual protective sealing.",
    "Marble Countertops: Luxurious natural stone with iconic veining. Highly heat-resistant, softer surface that develops a natural patina over time. Best suited for elegant kitchens, bathrooms, and baking stations.",
    "Pricing & Quotes: Flat online prices are not published because every countertop project depends on square footage, slab grade, cutouts, edge detail, and demolition/prep. Free laser measurements and written estimates are provided.",
  ].join(" ");

  chunks.push({
    id: "service_countertops_guide",
    sourceId: "services/countertops",
    sourceType: "service",
    title: "Countertop Materials: Quartz vs. Granite vs. Marble Comparison",
    urlPath: "/countertops",
    chunkIndex: 0,
    content: ctContent,
    contentHash: computeHash(ctContent),
    revision,
    metadata: { materials: ["Quartz", "Granite", "Marble"] },
  });

  // Cabinets
  const cabBrandNames = "Schrock, Cubitac, CNC, JSI, Wolf, Fabuwood";
  const cabContent = [
    cabinetsPage.hero?.body || "High-quality kitchen cabinets designed for beauty, storage, and longevity.",
    `Featured Cabinet Brands: ${cabBrandNames}.`,
    "Cabinet construction grades include all-plywood boxes, soft-close dovetail drawers, solid wood face frames, and heavy-duty concealed hinges.",
    "Fabuwood & Schrock: Premium custom and semi-custom cabinetry with extensive door styles (Shaker, raised panel, slab) and designer finishes (warm white, espresso, charcoal, sage green).",
    "Cubitac, JSI, Wolf, & CNC: Superior value-engineered and quick-ship cabinetry lines assembled and delivered within days.",
    "Pricing & Measurement: Cabinet costs depend on room layout (linear feet), door style, finish, and interior organizers. KFD provides 3D kitchen design consultations and laser measurements to determine exact pricing.",
  ].join(" ");

  chunks.push({
    id: "service_cabinets_guide",
    sourceId: "services/cabinets",
    sourceType: "service",
    title: "Kitchen Cabinet Brands, Construction & Door Styles",
    urlPath: "/cabinets",
    chunkIndex: 0,
    content: cabContent,
    contentHash: computeHash(cabContent),
    revision,
    metadata: { brands: ["Schrock", "Cubitac", "CNC", "JSI", "Wolf", "Fabuwood"] },
  });

  // Flooring
  const flContent = [
    flooringPage.hero?.body || "Premium hardwood, tile, and waterproof vinyl flooring solutions.",
    "Hardwood Flooring: Authentic solid and engineered hardwood. Warm organic feel underfoot, adds long-term real estate resale value. Can be sanded and refinished multiple times. Sensitive to standing moisture; best for living rooms, bedrooms, and dining spaces.",
    "Luxury Vinyl Plank (LVP) & Laminates: 100% waterproof resilient flooring. Exceptionally scratch- and dent-resistant, realistic embossed wood grain visuals. Highly cost-effective; ideal for kitchens, bathrooms, mudrooms, basements, and homes with pets.",
    "Ceramic & Porcelain Tile: Impermeable, durable, and stain-resistant. Works seamlessly with radiant underfloor heating. Available in modern large-format, subway, and geometric patterns for kitchens and bathrooms.",
    "Installation: Turnkey installation by experienced in-house flooring crews is available for all flooring types.",
  ].join(" ");

  chunks.push({
    id: "service_flooring_guide",
    sourceId: "services/flooring",
    sourceType: "service",
    title: "Flooring Materials: Hardwood vs. Luxury Vinyl (LVP) vs. Tile",
    urlPath: "/flooring",
    chunkIndex: 0,
    content: flContent,
    contentHash: computeHash(flContent),
    revision,
    metadata: { flooringTypes: ["Hardwood", "Luxury Vinyl Plank (LVP)", "Tile", "Laminate"] },
  });

  // Bathroom Vanities
  const vanContent = [
    bathroomVanitiesPage.hero?.body || "Stylish bathroom vanities, tops, and storage solutions.",
    "Vanity collections include freestanding and floating wall-mount designs in sizes ranging from 24 inches to 72 inches (single and double sink layouts).",
    "Countertop pairings: Prefitted quartz and marble tops with undermount porcelain sinks.",
    "Finishes: Modern white, natural oak, rich walnut, navy blue, and matte black hardware.",
  ].join(" ");

  chunks.push({
    id: "service_vanities_guide",
    sourceId: "services/bathroom-vanities",
    sourceType: "service",
    title: "Bathroom Vanities: Sizes, Finishes & Countertop Tops",
    urlPath: "/bathroom-vanities",
    chunkIndex: 0,
    content: vanContent,
    contentHash: computeHash(vanContent),
    revision,
    metadata: { category: "bathroom-vanities" },
  });

  // Kitchen Remodeling Process
  const krContent = [
    kitchenRemodelPage.hero?.body || "Complete kitchen remodeling from 3D conceptual design to final turnkey installation.",
    "Remodeling Process Steps: 1. Initial Showroom Consultation (explore materials and layout ideas). 2. Laser Measurement & 3D Renderings (detailed floor plan). 3. Material Selection & Proposal Sign-off. 4. Professional Delivery, Demolition, Cabinet Installation, Countertop Templating, and Finish Carpentry.",
    "Trade Scope: Licensed Connecticut Home Improvement Contractor. Specializes in cabinetry, counters, tile backsplashes, and flooring. Independent exterior framing, roofing, and separate plumbing repairs are outside primary remodeling scope.",
  ].join(" ");

  chunks.push({
    id: "service_kitchen_remodel_process",
    sourceId: "services/kitchen-remodel",
    sourceType: "service",
    title: "Kitchen Remodeling Workflow, Consultation & Contractor Scope",
    urlPath: "/kitchen-remodel",
    chunkIndex: 0,
    content: krContent,
    contentHash: computeHash(krContent),
    revision,
    metadata: { category: "remodeling" },
  });

  // 3. Published FAQs (content/pages/faq.json)
  const faqs = (faqPage as unknown as { items: Array<{ question: string; answer: string }> }).items || [];
  faqs.forEach((faqItem, idx) => {
    const content = `Question: ${faqItem.question} Answer: ${faqItem.answer}`;
    chunks.push({
      id: `faq_cms_${idx + 1}`,
      sourceId: `pages/faq/${idx + 1}`,
      sourceType: "faq",
      title: `FAQ: ${faqItem.question}`,
      urlPath: "/faq",
      chunkIndex: idx,
      content,
      contentHash: computeHash(content),
      revision,
      metadata: { question: faqItem.question },
    });
  });

  // 4. Legal & Policies (Terms & Accessibility)
  const termsContent = termsPage.sections?.map((s: { heading?: string; body?: string }) => `${s.heading || ""}: ${s.body || ""}`).join(" ") || "";
  if (termsContent) {
    chunks.push({
      id: "page_terms_policies",
      sourceId: "pages/terms",
      sourceType: "page",
      title: "Terms of Service, Custom Estimates & In-Home Measurement Policies",
      urlPath: "/terms",
      chunkIndex: 0,
      content: termsContent.slice(0, 900),
      contentHash: computeHash(termsContent),
      revision,
      metadata: { type: "legal" },
    });
  }

  // 5. Approved Staff Reviewed FAQs from PostgreSQL (assistant_reviewed_faqs)
  const pool = getPgPool();
  if (pool) {
    try {
      const res = await pool.query(
        `SELECT id, question, answer, category FROM assistant_reviewed_faqs WHERE status = 'approved'`,
      );
      res.rows.forEach((row, idx) => {
        const content = `Approved FAQ: ${row.question} Answer: ${row.answer}`;
        chunks.push({
          id: `faq_approved_${row.id}`,
          sourceId: `approved_faqs/${row.id}`,
          sourceType: "faq",
          title: `Verified FAQ: ${row.question}`,
          urlPath: "/faq",
          chunkIndex: idx,
          content,
          contentHash: computeHash(content),
          revision,
          metadata: { category: row.category },
        });
      });
    } catch (err) {
      console.warn("[Knowledge Indexer] Could not fetch approved FAQs from PostgreSQL:", err);
    } finally {
      await pool.end().catch(() => {});
    }
  }

  return chunks;
}

/**
 * Reindexes the entire published CMS catalog into PostgreSQL (and updates local JSON fallback).
 */
export async function reindexPublishedContent(): Promise<KnowledgeIndexStatus> {
  const startTime = new Date();
  const chunks = await buildPublishedKnowledgeChunks();
  const revision = `rev_${startTime.toISOString().slice(0, 10)}_${Date.now().toString(36)}`;

  // Save to PostgreSQL if available
  const pool = getPgPool();
  let pgSuccess = false;

  if (pool) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      // Clear existing chunks and re-populate
      await client.query("DELETE FROM assistant_knowledge_chunks");

      for (const chunk of chunks) {
        await client.query(
          `INSERT INTO assistant_knowledge_chunks 
           (id, source_id, source_type, title, url_path, chunk_index, content, content_hash, revision, metadata, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW())`,
          [
            chunk.id,
            chunk.sourceId,
            chunk.sourceType,
            chunk.title,
            chunk.urlPath,
            chunk.chunkIndex,
            chunk.content,
            chunk.contentHash,
            revision,
            JSON.stringify(chunk.metadata || {}),
          ],
        );
      }

      // Log sync record
      await client.query(
        `INSERT INTO assistant_knowledge_sync_log (revision, total_chunks, status, details)
         VALUES ($1, $2, 'synced', $3)`,
        [revision, chunks.length, JSON.stringify({ sourceCount: chunks.length, timestamp: startTime.toISOString() })],
      );

      await client.query("COMMIT");
      pgSuccess = true;
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      console.error("[Knowledge Indexer] PostgreSQL reindex error:", err);
    } finally {
      client.release();
      await pool.end().catch(() => {});
    }
  }

  // Update local file backup for offline/mock retrieval
  try {
    const dir = path.dirname(FALLBACK_FILE_PATH);
    if (!existsSync(dir)) await mkdir(dir, { recursive: true });
    await writeFile(FALLBACK_FILE_PATH, JSON.stringify(chunks, null, 2), "utf8");
  } catch (err) {
    console.warn("[Knowledge Indexer] Fallback file write error:", err);
  }

  return {
    totalChunks: chunks.length,
    sourceCount: chunks.length,
    lastRevision: revision,
    lastSyncedAt: startTime.toISOString(),
    status: pgSuccess || chunks.length > 0 ? "synced" : "failed",
  };
}

/**
 * Extracts fresh knowledge chunks for a single CMS module directly from published content on disk.
 * Strictly reads from published content/ and excludes any drafts in data/drafts/.
 */
export async function extractModuleChunks(
  modulePath: string,
  revision: string,
): Promise<KnowledgeChunk[]> {
  const norm = modulePath.replace(/^\/+|\.json$/g, "");
  const filePath = path.join(process.cwd(), "content", `${norm}.json`);
  if (!existsSync(filePath)) {
    return [];
  }

  const raw = await readFile(filePath, "utf8");
  const data = JSON.parse(raw);
  const chunks: KnowledgeChunk[] = [];

  if (norm === "site") {
    const contact = data.contact || {};
    const text = [
      `Kitchen & Flooring Depot operates a premier showroom located at ${contact.fullAddress || siteConfig.contact.fullAddress}.`,
      `Phone: ${contact.phoneDisplay || siteConfig.contact.phoneDisplay} | Email: ${contact.email || siteConfig.contact.email}.`,
      `Operating schedule: ${contact.hoursNote || siteConfig.contact.hoursNote} (${contact.hoursDisclaimer || "confirm exact daily hours when scheduling"}).`,
      `Primary service area: Central Connecticut and Greater Hartford (Newington, West Hartford, Farmington, Glastonbury, Berlin, Wethersfield, New Britain, Rocky Hill, and surrounding CT communities).`,
      `Showroom consultations allow customers to review physical stone slabs, cabinet displays, and flooring samples in person. Free in-store estimates are available.`,
    ].join(" ");
    chunks.push({
      id: "site_showroom_facts",
      sourceId: "site",
      sourceType: "site",
      title: "Newington Showroom Location, Hours & Service Area",
      urlPath: "/contact",
      chunkIndex: 0,
      content: text,
      contentHash: computeHash(text),
      revision,
      metadata: { address: contact.fullAddress },
    });
  } else if (norm === "pages/countertops" || norm === "services/countertops") {
    const body = data.hero?.body || "Premium countertops that combine beauty and performance.";
    const text = [
      body,
      "Available materials include Quartz, Granite, and Marble fabricated by expert craftsmen.",
      "Quartz Countertops: Engineered stone combining natural quartz with durable resins. 100% non-porous, stain-resistant, requires no sealing, and offers consistent contemporary veining patterns. Ideal for busy kitchens and bathrooms.",
      "Granite Countertops: 100% natural quarried stone. Excellent high-heat tolerance (can accept hot pans directly with care), unique organic veining where no two slabs are identical. Requires annual protective sealing.",
      "Marble Countertops: Luxurious natural stone with iconic veining. Highly heat-resistant, softer surface that develops a natural patina over time. Best suited for elegant kitchens, bathrooms, and baking stations.",
      "Pricing & Quotes: Flat online prices are not published because every countertop project depends on square footage, slab grade, cutouts, edge detail, and demolition/prep. Free laser measurements and written estimates are provided.",
    ].join(" ");
    chunks.push({
      id: "service_countertops_guide",
      sourceId: "pages/countertops",
      sourceType: "service",
      title: "Countertop Materials: Quartz vs. Granite vs. Marble Comparison",
      urlPath: "/countertops",
      chunkIndex: 0,
      content: text,
      contentHash: computeHash(text),
      revision,
      metadata: { materials: ["Quartz", "Granite", "Marble"] },
    });
  } else if (norm === "pages/cabinets" || norm === "services/cabinets") {
    const body = data.hero?.body || "High-quality kitchen cabinets designed for beauty, storage, and longevity.";
    const text = [
      body,
      "Featured Cabinet Brands: Schrock, Cubitac, CNC, JSI, Wolf, Fabuwood.",
      "Cabinet construction grades include all-plywood boxes, soft-close dovetail drawers, solid wood face frames, and heavy-duty concealed hinges.",
      "Fabuwood & Schrock: Premium custom and semi-custom cabinetry with extensive door styles (Shaker, raised panel, slab) and designer finishes (warm white, espresso, charcoal, sage green).",
      "Cubitac, JSI, Wolf, & CNC: Superior value-engineered and quick-ship cabinetry lines assembled and delivered within days.",
      "Pricing & Measurement: Cabinet costs depend on room layout (linear feet), door style, finish, and interior organizers. KFD provides 3D kitchen design consultations and laser measurements to determine exact pricing.",
    ].join(" ");
    chunks.push({
      id: "service_cabinets_guide",
      sourceId: "pages/cabinets",
      sourceType: "service",
      title: "Kitchen Cabinet Brands, Construction & Door Styles",
      urlPath: "/cabinets",
      chunkIndex: 0,
      content: text,
      contentHash: computeHash(text),
      revision,
      metadata: { brands: ["Schrock", "Cubitac", "CNC", "JSI", "Wolf", "Fabuwood"] },
    });
  } else if (norm === "pages/flooring" || norm === "services/flooring") {
    const body = data.hero?.body || "Premium hardwood, tile, and waterproof vinyl flooring solutions.";
    const text = [
      body,
      "Hardwood Flooring: Authentic solid and engineered hardwood. Warm organic feel underfoot, adds long-term real estate resale value. Can be sanded and refinished multiple times. Sensitive to standing moisture; best for living rooms, bedrooms, and dining spaces.",
      "Luxury Vinyl Plank (LVP) & Laminates: 100% waterproof resilient flooring. Exceptionally scratch- and dent-resistant, realistic embossed wood grain visuals. Highly cost-effective; ideal for kitchens, bathrooms, mudrooms, basements, and homes with pets.",
      "Ceramic & Porcelain Tile: Impermeable, durable, and stain-resistant. Works seamlessly with radiant underfloor heating. Available in modern large-format, subway, and geometric patterns for kitchens and bathrooms.",
      "Installation: Turnkey installation by experienced in-house flooring crews is available for all flooring types.",
    ].join(" ");
    chunks.push({
      id: "service_flooring_guide",
      sourceId: "pages/flooring",
      sourceType: "service",
      title: "Flooring Materials: Hardwood vs. Luxury Vinyl (LVP) vs. Tile",
      urlPath: "/flooring",
      chunkIndex: 0,
      content: text,
      contentHash: computeHash(text),
      revision,
      metadata: { flooringTypes: ["Hardwood", "Luxury Vinyl Plank (LVP)", "Tile", "Laminate"] },
    });
  } else if (norm === "pages/bathroom-vanities") {
    const body = data.hero?.body || "Stylish bathroom vanities, tops, and storage solutions.";
    const text = [
      body,
      "Vanity collections include freestanding and floating wall-mount designs in sizes ranging from 24 inches to 72 inches (single and double sink layouts).",
      "Countertop pairings: Prefitted quartz and marble tops with undermount porcelain sinks.",
      "Finishes: Modern white, natural oak, rich walnut, navy blue, and matte black hardware.",
    ].join(" ");
    chunks.push({
      id: "service_vanities_guide",
      sourceId: "pages/bathroom-vanities",
      sourceType: "service",
      title: "Bathroom Vanities: Sizes, Finishes & Countertop Tops",
      urlPath: "/bathroom-vanities",
      chunkIndex: 0,
      content: text,
      contentHash: computeHash(text),
      revision,
      metadata: { category: "bathroom-vanities" },
    });
  } else if (norm === "pages/kitchen-remodel") {
    const body = data.hero?.body || "Complete kitchen remodeling from 3D conceptual design to final turnkey installation.";
    const text = [
      body,
      "Remodeling Process Steps: 1. Initial Showroom Consultation (explore materials and layout ideas). 2. Laser Measurement & 3D Renderings (detailed floor plan). 3. Material Selection & Proposal Sign-off. 4. Professional Delivery, Demolition, Cabinet Installation, Countertop Templating, and Finish Carpentry.",
      "Trade Scope: Licensed Connecticut Home Improvement Contractor. Specializes in cabinetry, counters, tile backsplashes, and flooring. Independent exterior framing, roofing, and separate plumbing repairs are outside primary remodeling scope.",
    ].join(" ");
    chunks.push({
      id: "service_kitchen_remodel_process",
      sourceId: "pages/kitchen-remodel",
      sourceType: "service",
      title: "Kitchen Remodeling Workflow, Consultation & Contractor Scope",
      urlPath: "/kitchen-remodel",
      chunkIndex: 0,
      content: text,
      contentHash: computeHash(text),
      revision,
      metadata: { category: "remodeling" },
    });
  } else if (norm === "pages/faq") {
    const items = data.items || [];
    items.forEach((faqItem: { question: string; answer: string }, idx: number) => {
      const text = `Question: ${faqItem.question} Answer: ${faqItem.answer}`;
      chunks.push({
        id: `faq_cms_${idx + 1}`,
        sourceId: `pages/faq/${idx + 1}`,
        sourceType: "faq",
        title: `FAQ: ${faqItem.question}`,
        urlPath: "/faq",
        chunkIndex: idx,
        content: text,
        contentHash: computeHash(text),
        revision,
        metadata: { question: faqItem.question },
      });
    });
  } else if (norm === "pages/terms") {
    const termsText = (data.sections as Array<{ heading: string; body: string }> || [])
      .map((s) => `${s.heading}: ${s.body}`)
      .join(" ");
    if (termsText) {
      chunks.push({
        id: "page_terms_policies",
        sourceId: "pages/terms",
        sourceType: "page",
        title: "Terms of Service, Custom Estimates & In-Home Measurement Policies",
        urlPath: "/terms",
        chunkIndex: 0,
        content: termsText.slice(0, 900),
        contentHash: computeHash(termsText),
        revision,
        metadata: { type: "legal" },
      });
    }
  } else if (norm === "pages/privacy") {
    const privText = (data.sections as Array<{ heading: string; body: string }> || [])
      .map((s) => `${s.heading}: ${s.body}`)
      .join(" ");
    if (privText) {
      chunks.push({
        id: "page_privacy_policy",
        sourceId: "pages/privacy",
        sourceType: "page",
        title: "Privacy Policy, Data Handling & Cookies",
        urlPath: "/privacy-policy",
        chunkIndex: 0,
        content: privText.slice(0, 900),
        contentHash: computeHash(privText),
        revision,
        metadata: { type: "legal" },
      });
    }
  } else if (norm === "pages/about") {
    const story = data.story?.body || "Kitchen & Flooring Depot is Connecticut's trusted destination for home remodeling.";
    chunks.push({
      id: "page_about_facts",
      sourceId: "pages/about",
      sourceType: "page",
      title: "About Kitchen & Flooring Depot Showroom and Mission",
      urlPath: "/about",
      chunkIndex: 0,
      content: story.slice(0, 900),
      contentHash: computeHash(story),
      revision,
      metadata: { type: "about" },
    });
  } else if (norm === "projects") {
    const projs = Array.isArray(data) ? data : [];
    projs
      .filter((p: { published?: boolean }) => p.published !== false)
      .slice(0, 8)
      .forEach((p: { slug: string; title: string; category: string; description: string }, idx: number) => {
        const text = `Project: ${p.title} (${p.category}). ${p.description}`;
        chunks.push({
          id: `proj_${p.slug}`,
          sourceId: `projects/${p.slug}`,
          sourceType: "project",
          title: `Showroom Portfolio Project: ${p.title}`,
          urlPath: `/our-work/${p.slug}`,
          chunkIndex: idx,
          content: text,
          contentHash: computeHash(text),
          revision,
          metadata: { category: p.category, slug: p.slug },
        });
      });
  } else if (norm === "services") {
    const servs = Array.isArray(data) ? data : [];
    servs.forEach((s: { id: string; title: string; description: string; slug: string }, idx: number) => {
      const text = `Service: ${s.title}. ${s.description}`;
      chunks.push({
        id: `srv_${s.id}`,
        sourceId: `services/${s.id}`,
        sourceType: "service",
        title: `Service: ${s.title}`,
        urlPath: `/${s.slug}`,
        chunkIndex: idx,
        content: text,
        contentHash: computeHash(text),
        revision,
        metadata: { serviceId: s.id },
      });
    });
  } else if (norm.startsWith("pages/") || data?.title || data?.sections || data?.body) {
    const title = data.title || data.hero?.heading || norm.replace("pages/", "").replace(/-/g, " ");
    const sectionsText = Array.isArray(data.sections)
      ? data.sections.map((s: { heading?: string; body?: string }) => `${s.heading || ""}: ${s.body || ""}`).join(" ")
      : "";
    const text = [
      data.body || data.hero?.body || "",
      sectionsText,
    ].filter(Boolean).join(" ");

    if (text.trim()) {
      chunks.push({
        id: `page_${norm.replace(/[^a-zA-Z0-9]/g, "_")}`,
        sourceId: norm,
        sourceType: "page",
        title: String(title),
        urlPath: `/${norm.replace("pages/", "")}`,
        chunkIndex: 0,
        content: text.slice(0, 1200),
        contentHash: computeHash(text),
        revision,
        metadata: { path: norm },
      });
    }
  }

  return chunks;
}

/**
 * Synchronizes an individual CMS module to the RAG knowledge index on publish, update, unpublish, or delete.
 * Enforces transactional database updates, updates module sync status, and keeps fallback files in sync.
 */
export async function syncModuleToKnowledgeIndex(
  modulePath: string,
  action: "publish" | "unpublish" | "delete",
): Promise<{ ok: boolean; status: string; chunkCount: number; error?: string }> {
  const norm = modulePath.replace(/^\/+|\.json$/g, "");
  const revision = `rev_${norm.replace(/[^a-zA-Z0-9]/g, "_")}_${Date.now().toString(36)}`;
  const pool = getPgPool();

  if (action === "unpublish" || action === "delete") {
    if (pool) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query(
          `DELETE FROM assistant_knowledge_chunks WHERE source_id = $1 OR (source_id LIKE $2 AND $1 NOT IN ('services', 'projects'))`,
          [norm, `${norm}/%`],
        );
        await client.query(
          `INSERT INTO assistant_module_sync_status (module_path, status, chunk_count, error_message, last_attempt_at, last_synced_at)
           VALUES ($1, $2, 0, NULL, NOW(), NOW())
           ON CONFLICT (module_path) DO UPDATE SET
             status = EXCLUDED.status,
             chunk_count = 0,
             error_message = NULL,
             last_attempt_at = NOW(),
             last_synced_at = NOW()`,
          [norm, action === "unpublish" ? "unpublished" : "deleted"],
        );
        await client.query("COMMIT");
      } catch (err) {
        await client.query("ROLLBACK").catch(() => {});
        console.error(`[Knowledge Indexer] Error unpublishing module ${norm}:`, err);
        return { ok: false, status: "failed", chunkCount: 0, error: String(err) };
      } finally {
        client.release();
        await pool.end().catch(() => {});
      }
    }

    // Update fallback file
    await updateFallbackFileChunks(norm, []);
    return { ok: true, status: action, chunkCount: 0 };
  }

  // Publish / update action
  try {
    const chunks = await extractModuleChunks(norm, revision);

    if (pool) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");

        // Clear existing chunks for this module
        await client.query(
          `DELETE FROM assistant_knowledge_chunks WHERE source_id = $1 OR (source_id LIKE $2 AND $1 NOT IN ('services', 'projects'))`,
          [norm, `${norm}/%`],
        );

        for (const chunk of chunks) {
          await client.query(
            `INSERT INTO assistant_knowledge_chunks 
             (id, source_id, source_type, title, url_path, chunk_index, content, content_hash, revision, metadata, updated_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW())`,
            [
              chunk.id,
              chunk.sourceId,
              chunk.sourceType,
              chunk.title,
              chunk.urlPath,
              chunk.chunkIndex,
              chunk.content,
              chunk.contentHash,
              chunk.revision,
              JSON.stringify(chunk.metadata || {}),
            ],
          );
        }

        await client.query(
          `INSERT INTO assistant_module_sync_status (module_path, status, chunk_count, error_message, last_attempt_at, last_synced_at)
           VALUES ($1, 'synced', $2, NULL, NOW(), NOW())
           ON CONFLICT (module_path) DO UPDATE SET
             status = 'synced',
             chunk_count = EXCLUDED.chunk_count,
             error_message = NULL,
             last_attempt_at = NOW(),
             last_synced_at = NOW()`,
          [norm, chunks.length],
        );

        await client.query(
          `INSERT INTO assistant_knowledge_sync_log (revision, total_chunks, status, details)
           VALUES ($1, $2, 'synced', $3)`,
          [
            revision,
            chunks.length,
            JSON.stringify({ modulePath: norm, chunkCount: chunks.length, timestamp: new Date().toISOString() }),
          ],
        );

        await client.query("COMMIT");
      } catch (err) {
        await client.query("ROLLBACK").catch(() => {});
        throw err;
      } finally {
        client.release();
        await pool.end().catch(() => {});
      }
    }

    // Update fallback file
    await updateFallbackFileChunks(norm, chunks);

    return { ok: true, status: "synced", chunkCount: chunks.length };
  } catch (err: unknown) {
    const errorMsg = (err as Error).message || String(err);
    console.error(`[Knowledge Indexer] Failed to sync module ${norm}:`, err);

    if (pool) {
      try {
        await pool.query(
          `INSERT INTO assistant_module_sync_status (module_path, status, chunk_count, error_message, last_attempt_at)
           VALUES ($1, 'failed', 0, $2, NOW())
           ON CONFLICT (module_path) DO UPDATE SET
             status = 'failed',
             error_message = EXCLUDED.error_message,
             last_attempt_at = NOW()`,
          [norm, errorMsg],
        );

        // Exclude stale chunks from retrieval on failure to prevent serving inaccurate information
        await pool.query(
          `DELETE FROM assistant_knowledge_chunks WHERE source_id = $1 OR source_id LIKE $2`,
          [norm, `${norm}/%`],
        );
      } catch (logErr) {
        console.warn("[Knowledge Indexer] Failed to log module sync error:", logErr);
      } finally {
        await pool.end().catch(() => {});
      }
    }

    // Exclude stale chunks from fallback file as well
    await updateFallbackFileChunks(norm, []).catch(() => {});

    return { ok: false, status: "failed", chunkCount: 0, error: errorMsg };
  }
}

/**
 * Updates local JSON fallback file with latest chunks for a module.
 */
async function updateFallbackFileChunks(norm: string, newChunks: KnowledgeChunk[]): Promise<void> {
  try {
    let existingChunks: KnowledgeChunk[] = [];
    if (existsSync(FALLBACK_FILE_PATH)) {
      const raw = await readFile(FALLBACK_FILE_PATH, "utf8");
      existingChunks = JSON.parse(raw);
    }
    // Remove existing chunks for this module
    const filtered = existingChunks.filter((c) => c.sourceId !== norm && !c.sourceId.startsWith(`${norm}/`));
    const updated = [...filtered, ...newChunks];
    const dir = path.dirname(FALLBACK_FILE_PATH);
    if (!existsSync(dir)) await mkdir(dir, { recursive: true });
    await writeFile(FALLBACK_FILE_PATH, JSON.stringify(updated, null, 2), "utf8");
  } catch (err) {
    console.warn("[Knowledge Indexer] Fallback file update error:", err);
  }
}

export async function getModuleSyncStatuses(): Promise<Array<{
  modulePath: string;
  status: string;
  chunkCount: number;
  errorMessage?: string;
  lastAttemptAt: string;
  lastSyncedAt?: string;
}>> {
  const pool = getPgPool();
  if (!pool) return [];
  try {
    const res = await pool.query(
      `SELECT module_path as "modulePath", status, chunk_count as "chunkCount",
              error_message as "errorMessage", last_attempt_at as "lastAttemptAt",
              last_synced_at as "lastSyncedAt"
       FROM assistant_module_sync_status
       ORDER BY last_attempt_at DESC;`,
    );
    return res.rows;
  } catch (err) {
    console.warn("[Knowledge Indexer] getModuleSyncStatuses warning:", err);
    return [];
  } finally {
    await pool.end().catch(() => {});
  }
}

export async function retryModuleSync(modulePath: string) {
  return syncModuleToKnowledgeIndex(modulePath, "publish");
}

/**
 * Returns current indexing diagnostics from PostgreSQL or local file.
 */
export async function getKnowledgeIndexStatus(): Promise<KnowledgeIndexStatus> {
  const pool = getPgPool();
  if (pool) {
    try {
      const res = await pool.query(
        `SELECT COUNT(*) as total_count, MAX(revision) as latest_rev, MAX(updated_at) as last_updated
         FROM assistant_knowledge_chunks`,
      );
      const total = parseInt(res.rows[0]?.total_count || "0", 10);
      if (total > 0) {
        return {
          totalChunks: total,
          sourceCount: total,
          lastRevision: res.rows[0]?.latest_rev || "rev_initial",
          lastSyncedAt: res.rows[0]?.last_updated || new Date().toISOString(),
          status: "synced",
        };
      }
    } catch {
      // Fall through to fallback file
    } finally {
      await pool.end().catch(() => {});
    }
  }

  if (existsSync(FALLBACK_FILE_PATH)) {
    try {
      const data = JSON.parse(await readFile(FALLBACK_FILE_PATH, "utf8")) as KnowledgeChunk[];
      return {
        totalChunks: data.length,
        sourceCount: data.length,
        lastRevision: data[0]?.revision || "rev_local",
        lastSyncedAt: new Date().toISOString(),
        status: "synced",
      };
    } catch {
      // Ignored
    }
  }

  return {
    totalChunks: 0,
    sourceCount: 0,
    lastRevision: "none",
    lastSyncedAt: "never",
    status: "unindexed",
  };
}
