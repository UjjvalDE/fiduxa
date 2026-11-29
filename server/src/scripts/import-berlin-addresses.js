// Import / refresh the official Berlin address register (≈ 404 000 addresses)
// from the Senate's open-data WFS (Adressen RBS, Datenlizenz Deutschland –
// Zero 2.0: free use, no conditions).
//   node src/scripts/import-berlin-addresses.js
// Idempotent: upserts by the register id; safe to re-run (e.g. monthly).
import "dotenv/config";
import connectDB from "../config/db.js";
import BerlinAddress from "../models/berlin-address.model.js";
import { streetKeyOf } from "../services/address.service.js";

const WFS = "https://gdi.berlin.de/services/wfs/adressen_rbs";
const PAGE = 10000;

const fetchPage = async (start, attempt = 0) => {
  const url = `${WFS}?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=adressen_rbs:adressen_rbs&OUTPUTFORMAT=application/json&COUNT=${PAGE}&STARTINDEX=${start}&SORTBY=adr_ident`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(120_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()).features ?? [];
  } catch (error) {
    if (attempt >= 4) throw error;
    await new Promise((r) => setTimeout(r, 3000 * (attempt + 1)));
    return fetchPage(start, attempt + 1);
  }
};

await connectDB();
await BerlinAddress.syncIndexes();
let start = 0;
let total = 0;
for (;;) {
  const features = await fetchPage(start);
  if (!features.length) break;
  const ops = [];
  for (const { properties: p } of features) {
    const number = Number.parseInt(p.hausnr, 10);
    if (!p.strnam || !Number.isFinite(number) || !/^\d{5}$/.test(p.postleit ?? "")) continue;
    ops.push({
      replaceOne: {
        filter: { _id: p.adr_ident },
        replacement: {
          _id: p.adr_ident,
          street: p.strnam,
          streetKey: streetKeyOf(p.strnam),
          number,
          suffix: (p.hausnrz || "").toUpperCase().trim(),
          postcode: p.postleit,
          district: p.ot_name || "",
          borough: p.bez_name || "",
        },
        upsert: true,
      },
    });
  }
  if (ops.length) await BerlinAddress.bulkWrite(ops, { ordered: false });
  total += ops.length;
  start += features.length;
  console.log(`imported ${total} addresses …`);
  if (features.length < PAGE) break;
}
console.log(`done: ${total} addresses, ${await BerlinAddress.estimatedDocumentCount()} in the database`);
process.exit(0);
