import { faqPage, siteConfig } from "@/lib/content";

export type KnowledgeCategory =
  | "flooring"
  | "countertops"
  | "cabinets"
  | "vanities"
  | "kitchen-remodel"
  | "showroom"
  | "estimate"
  | "faq"
  | "general";

export interface KnowledgeItem {
  id: string;
  category: KnowledgeCategory;
  keywords: string[];
  title: string;
  summary: string;
  details: string[];
  pageUrl: string;
  serviceKey?: string;
  estimateActionLabel?: string;
}

export function getPublishedKnowledge(): KnowledgeItem[] {
  const items: KnowledgeItem[] = [];

  // 1. Flooring
  items.push({
    id: "flooring-overview",
    category: "flooring",
    keywords: ["floor", "flooring", "hardwood", "tile", "tiles", "vinyl", "laminate", "luxury vinyl"],
    title: "Flooring Solutions",
    summary:
      "Kitchen & Flooring Depot offers premium hardwood, ceramic and porcelain tile, and luxury laminates & vinyl base flooring for any room in your home.",
    details: [
      "Hardwood: exotic and classic hardwood selections with professional installation.",
      "Tile: ceramic & porcelain patterns and styles for elegant spaces.",
      "Laminates & Vinyl: stylish, durable, water-resistant everyday flooring at affordable rates.",
      "Professional installation is provided by our expert crew.",
      "Free in-store estimate available; online pricing is not published because projects depend on square footage and materials.",
    ],
    pageUrl: "/flooring",
    serviceKey: "flooring",
    estimateActionLabel: "Request a Flooring Estimate",
  });

  // 2. Countertops
  items.push({
    id: "countertops-overview",
    category: "countertops",
    keywords: ["countertop", "countertops", "counter", "quartz", "granite", "marble", "quartzite", "stone"],
    title: "Premium Countertops",
    summary:
      "Crafted from high-quality quartz, granite, marble, and quartzite, combining long-lasting durability with timeless beauty.",
    details: [
      "Quartz: non-porous, highly durable, low-maintenance surface with a wide array of patterns.",
      "Granite & Marble: natural stone surfaces with unique veining and high heat resistance.",
      "Meticulously fabricated and installed by master craftsmen.",
      "Pricing is custom-quoted based on template measurements, material grade, and edge details.",
    ],
    pageUrl: "/countertops",
    serviceKey: "countertops",
    estimateActionLabel: "Request a Countertop Estimate",
  });

  // 3. Cabinets
  items.push({
    id: "cabinets-overview",
    category: "cabinets",
    keywords: ["cabinet", "cabinets", "cabinetry", "shaker", "storage", "drawers", "pantry"],
    title: "Custom & Classic Cabinetry",
    summary:
      "Functional, stylish cabinetry with smart organization, soft-close hardware, and dozens of wood finishes.",
    details: [
      "American-made cabinets that are fully assembled and ready to deliver within three working days.",
      "Available woods and finishes: maple, oak, birch, hickory, painted white/dover, stained, and glazed finishes.",
      "Smart storage options including pull-out pantries, utensil organizers, and pots & pans storage.",
      "Free 3D in-store design consultation and estimates.",
    ],
    pageUrl: "/cabinets",
    serviceKey: "cabinets",
    estimateActionLabel: "Request a Cabinet Estimate",
  });

  // 4. Bathroom Vanities
  items.push({
    id: "vanities-overview",
    category: "vanities",
    keywords: ["vanity", "vanities", "bathroom", "sink", "powder room", "floating vanity", "basin"],
    title: "Bathroom Vanities",
    summary:
      "Elegant freestanding and floating vanities that blend form and function to elevate any bathroom or master suite.",
    details: [
      "Styles: freestanding furniture-style vanities and sleek floating wall-mounted vanities.",
      "Options: single sink and double sink configurations with deep drawer storage.",
      "Finishes: natural oak, sage green, deep walnut, soft white.",
      "Basins: undermount porcelain, contemporary vessel sinks, and drop-in designs.",
    ],
    pageUrl: "/bathroom-vanities",
    serviceKey: "bathroom-vanities",
    estimateActionLabel: "Request a Vanity Estimate",
  });

  // 5. Kitchen Remodel
  items.push({
    id: "kitchen-remodel-overview",
    category: "kitchen-remodel",
    keywords: ["kitchen remodel", "remodeling", "renovation", "full kitchen", "turnkey", "contractor"],
    title: "Complete Kitchen Remodeling",
    summary:
      "Full-service kitchen transformations in Newington, CT and surrounding areas, covering design, cabinetry, countertops, flooring, and installation.",
    details: [
      "Turnkey service: we coordinate design, materials, delivery, and full installation.",
      "Locally owned and operated family business keeping overhead low to pass savings to homeowners.",
      "Free in-store design session with 3D layouts and written estimates.",
    ],
    pageUrl: "/kitchen-remodel",
    serviceKey: "kitchen-remodel",
    estimateActionLabel: "Request a Kitchen Remodel Estimate",
  });

  // 6. Showroom, Contact & Hours
  items.push({
    id: "showroom-contact",
    category: "showroom",
    keywords: ["showroom", "visit", "location", "address", "phone", "hours", "contact", "newington", "where"],
    title: "Showroom & Contact Details",
    summary:
      "Kitchen & Flooring Depot is located on the Berlin Turnpike in Newington, CT. Visit our showroom to explore live kitchen displays, stone slabs, and flooring swatches.",
    details: [
      `Address: ${siteConfig.contact.fullAddress || `${siteConfig.contact.addressLine1}, ${siteConfig.contact.city}, ${siteConfig.contact.state} ${siteConfig.contact.postalCode}`}`,
      `Phone: ${siteConfig.contact.phoneDisplay} (${siteConfig.contact.phoneTel})`,
      `Email: ${siteConfig.contact.email}`,
      "Open 7 Days a week. Please call ahead to confirm daily store hours or book a dedicated design consultation.",
    ],
    pageUrl: "/contact",
    serviceKey: "other",
    estimateActionLabel: "Contact Our Showroom",
  });

  // 7. Estimate & Pricing Policies
  items.push({
    id: "estimate-pricing",
    category: "estimate",
    keywords: ["price", "prices", "pricing", "cost", "how much", "quote", "estimate", "free quote"],
    title: "Estimates & Pricing Policy",
    summary:
      "We provide 100% free, no-obligation estimates and in-store design consultations. We do not publish flat online prices because custom home remodeling varies based on layout, square footage, and chosen materials.",
    details: [
      "Every estimate is tailored to your room measurements and material preferences.",
      "Free in-store design consultation with material samples and computer renderings.",
      "Submit an estimate request through this assistant, call (860) 757-3330, or visit our showroom.",
    ],
    pageUrl: "/contact#contact-form",
    serviceKey: "other",
    estimateActionLabel: "Request a Free Estimate",
  });

  // 8. FAQs from CMS
  if (faqPage && Array.isArray(faqPage.items)) {
    faqPage.items.forEach((faq, idx) => {
      items.push({
        id: `faq-${idx}`,
        category: "faq",
        keywords: faq.question.toLowerCase().split(/\s+/),
        title: faq.question,
        summary: faq.answer,
        details: [faq.answer],
        pageUrl: "/faq",
      });
    });
  }

  return items;
}
