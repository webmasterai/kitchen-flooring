import sharp from "sharp";
import fs from "fs";
import path from "path";

const mappings = [
  {
    original: "Warm Oak Kitchen with Marble Island-1.png",
    targetRel: "media/hero/warm-oak-kitchen-marble-island.webp",
    maxWidth: 1920,
    quality: 85,
  },
  {
    original: "Sunlit White Kitchen with Marble Island-8.png",
    targetRel: "media/services/sunlit-white-kitchen-marble-island.webp",
    maxWidth: 1920,
    quality: 85,
  },
  {
    original: "Warm Oak Kitchen with Ribbed Island-7.png",
    targetRel: "media/showroom/warm-oak-kitchen-ribbed-island.webp",
    maxWidth: 1920,
    quality: 85,
  },
  {
    original: "Sunlit charcoal kitchen with oak island-6.png",
    targetRel: "media/cabinets/sunlit-charcoal-kitchen-oak-island.webp",
    maxWidth: 1920,
    quality: 85,
  },
  {
    original: "White Oak Kitchen with Brass Accents-2.png",
    targetRel: "media/cabinets/storage/white-oak-drawers-brass-pulls.webp",
    maxWidth: 1400,
    quality: 85,
  },
  {
    original: "Sunlit contemporary walnut kitchen-9.png",
    targetRel: "media/cabinets/contemporary-walnut-slab-kitchen.webp",
    maxWidth: 1920,
    quality: 85,
  },
  {
    original: "Ivory Marble Waterfall Island-3.png",
    targetRel: "media/countertops/ivory-marble-waterfall-island.webp",
    maxWidth: 1400,
    quality: 85,
  },
  {
    original: "Sunlit oak floors, elegant living room-4.png",
    targetRel: "media/flooring/sunlit-oak-flooring-living-room.webp",
    maxWidth: 1400,
    quality: 85,
  },
  {
    original: "Contemporary Bathroom with Warm Walnut Vanity-5.png",
    targetRel: "media/vanities/contemporary-walnut-floating-vanity.webp",
    maxWidth: 1400,
    quality: 85,
  },
  {
    original: "Warm Ivory Wall with Olive Branches-10.png",
    targetRel: "media/cta/warm-ivory-wall-olive-branches.webp",
    maxWidth: 1920,
    quality: 85,
  },
];

async function run() {
  console.log("Starting image optimization...");
  const publicDir = path.join(process.cwd(), "public");

  for (const m of mappings) {
    const origPath = path.join(publicDir, m.original);
    const targetPath = path.join(publicDir, m.targetRel);

    if (!fs.existsSync(origPath)) {
      console.error(`Original missing: ${origPath}`);
      continue;
    }

    fs.mkdirSync(path.dirname(targetPath), { recursive: true });

    const origStat = fs.statSync(origPath);
    let pipeline = sharp(origPath);
    const meta = await pipeline.metadata();

    if (m.maxWidth && meta.width && meta.width > m.maxWidth) {
      pipeline = pipeline.resize({ width: m.maxWidth, withoutEnlargement: true });
    }

    await pipeline.webp({ quality: m.quality, effort: 6 }).toFile(targetPath);
    const outStat = fs.statSync(targetPath);

    console.log(
      `✓ ${m.original} -> ${m.targetRel}\n    ${(origStat.size / 1024).toFixed(0)} KB -> ${(outStat.size / 1024).toFixed(0)} KB (-${((1 - outStat.size / origStat.size) * 100).toFixed(1)}%)`,
    );
  }
  console.log("Optimization complete.");
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});

