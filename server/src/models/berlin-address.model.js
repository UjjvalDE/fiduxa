import mongoose from "mongoose";

// Official Berlin address register (Adressen RBS, Senatsverwaltung für
// Stadtentwicklung; Datenlizenz Deutschland – Zero 2.0). Imported by
// scripts/import-berlin-addresses.js, used for address suggestions and checks.
const berlinAddressSchema = new mongoose.Schema(
  {
    _id: { type: String }, // adr_ident from the register (stable → idempotent import)
    street: { type: String, required: true }, // "Invalidenstraße"
    streetKey: { type: String, required: true }, // normalised: "invalidenstrasse"
    number: { type: Number, required: true }, // 5
    suffix: { type: String, default: "" }, // "A"
    postcode: { type: String, required: true },
    district: { type: String, default: "" }, // Ortsteil, e.g. "Mitte"
    borough: { type: String, default: "" }, // Bezirk, e.g. "Mitte"
  },
  { versionKey: false, timestamps: false }
);

berlinAddressSchema.index({ streetKey: 1, number: 1, suffix: 1 });
berlinAddressSchema.index({ postcode: 1, streetKey: 1 });

export default mongoose.model("BerlinAddress", berlinAddressSchema);
