import fs from "node:fs";
import { prisma } from "../db/prisma.js";

// Bulk-imports a batch of pre-generated addresses into the pool for a pool-based chain
// (solana, monero). Accepts either one bare address per line (solana — address alone is
// enough to watch it), or "minorIndex,address" per line (monero's index-map.csv — the
// watcher must look up transfers by subaddress index, so the index has to travel with
// the address into the DB, not just the bare address list). Blank lines ignored.
// Usage: npm run import-pool -- monero path/to/index-map.csv
async function main() {
  const [chain, filePath] = process.argv.slice(2);
  if (!chain || !filePath) {
    throw new Error("Usage: npm run import-pool -- <chain> <path-to-addresses-or-index-map-file>");
  }

  const lines = fs
    .readFileSync(filePath, "utf8")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) throw new Error("No addresses found in that file");

  let inserted = 0;
  let skipped = 0;
  for (const line of lines) {
    const commaAt = line.indexOf(",");
    const address = commaAt === -1 ? line : line.slice(commaAt + 1);
    const addressIndex = commaAt === -1 ? null : Number(line.slice(0, commaAt));
    if (addressIndex !== null && !Number.isInteger(addressIndex)) {
      throw new Error(`Bad "index,address" line (index isn't an integer): ${line}`);
    }

    try {
      await prisma.addressPool.create({ data: { chain, address, addressIndex } });
      inserted++;
    } catch (err) {
      // Unique constraint on address — already in the pool, safe to skip.
      skipped++;
    }
  }

  console.log(`Imported ${inserted} ${chain} addresses into the pool (${skipped} already present).`);
}

main()
  .catch((err) => {
    console.error(err.message);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
