// Unit tests: issuer identity printed on invoices (sole proprietorship). Run: npm test
import test from "node:test";
import assert from "node:assert/strict";

import { INVOICING } from "../../src/config/pricing.js";
import { invoiceFooterLines, invoiceIssuerLines } from "../../src/services/invoice.service.js";

test("defaults describe the sole proprietorship – no GmbH, no managing director", () => {
  assert.equal(INVOICING.companyName, "Fiduxa");
  assert.ok(INVOICING.owner, "owner name configured");
  assert.equal("managingDirector" in INVOICING, false);
  assert.equal(INVOICING.taxId, "", "no tax number / VAT ID is invented");
});

test("issuer block and footer show the owner in the invoice language", () => {
  const de = invoiceIssuerLines("de");
  assert.equal(de[0], "Fiduxa");
  assert.equal(de[1], `Inhaber: ${INVOICING.owner}`);
  assert.ok(de.includes("Putlitzstraße 4"));
  assert.equal(invoiceIssuerLines("en")[1], `Owner: ${INVOICING.owner}`);
  assert.equal(invoiceIssuerLines("pl")[1], `Właściciel: ${INVOICING.owner}`);

  const footer = invoiceFooterLines("de").join("\n");
  assert.match(footer, new RegExp(`Fiduxa · Inhaber: ${INVOICING.owner} · Putlitzstraße 4`));
  assert.doesNotMatch(footer, /GmbH|Geschäftsführer|HRB|Steuernummer/);
  assert.match(footer, /billing@fiduxa-cleaning\.com/);
});

test("owner line is not repeated when the company name already contains it", () => {
  const before = INVOICING.companyName;
  try {
    INVOICING.companyName = `Fiduxa – Inhaber ${INVOICING.owner}`;
    const lines = invoiceIssuerLines("de");
    assert.equal(lines.filter((l) => l.includes(INVOICING.owner)).length, 1);
  } finally {
    INVOICING.companyName = before;
  }
});

test("a configured tax id appears in the footer", () => {
  const before = INVOICING.taxId;
  try {
    INVOICING.taxId = "12/345/67890";
    assert.match(invoiceFooterLines("de")[1], /Steuernummer \/ USt-IdNr\.: 12\/345\/67890/);
  } finally {
    INVOICING.taxId = before;
  }
});
