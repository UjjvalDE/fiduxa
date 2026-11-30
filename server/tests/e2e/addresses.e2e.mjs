// E2E: address suggestions + checks against the Berlin address register (fixture)
import { createHash } from "node:crypto";
import { ROOT, prepareEnv, createChecker, apiClient, startPayPalMock, BERLIN_WIDE } from "../helpers/harness.mjs";

prepareEnv("fiduxa_e2e_addresses");
delete process.env.ASSIGNMENT_MODE; // default: auto
const paypal = await startPayPalMock();
process.env.PAYPALAPIKEY = "mock-client";
process.env.PAYPALSECRET_KEY = "mock-secret";
process.env.PAYPAL_API_BASE = paypal.url;

const { createRequire } = await import("node:module");
const require = createRequire(ROOT + "/package.json");
const bcrypt = require("bcryptjs");

const { default: connectDB } = await import(ROOT + "/src/config/db.js");
const { default: app } = await import(ROOT + "/src/app.js");
const { default: User } = await import(ROOT + "/src/models/user.model.js");
const { default: Booking } = await import(ROOT + "/src/models/booking.model.js");
const { default: Promotion } = await import(ROOT + "/src/models/promotion.model.js");
const { loadSettings } = await import(ROOT + "/src/services/settings.service.js");
const { confirmBooking } = await import(ROOT + "/src/services/booking-lifecycle.service.js");
const { default: BerlinAddress } = await import(ROOT + "/src/models/berlin-address.model.js");
const { resetStreetCache, streetKeyOf } = await import(ROOT + "/src/services/address.service.js");
const { recordWorkerEarning } = await import(ROOT + "/src/services/payout.service.js");
const { todayInBerlin, DAY_MS } = await import(ROOT + "/src/utils/helpers.js");

await connectDB();
await User.db.dropDatabase();
for (const M of Object.values(User.db.models)) await M.syncIndexes();
await loadSettings();
const server = app.listen(0);
const call = apiClient(`http://127.0.0.1:${server.address().port}/api/v1`);
const { check, summary } = createChecker();
const sha = (v) => createHash("sha256").update(v).digest("hex");
const day = (n) => new Date(todayInBerlin().getTime() + n * DAY_MS).toISOString().slice(0, 10);
const login = async (email) => (await call("POST", "/auth/login", { email, password: "Password12345" })).body.token;

const pw = await bcrypt.hash("Password12345", 12);
await User.create({ name: "Admin", email: "admin@t.local", password: pw, role: "admin" });
const adminT = await login("admin@t.local");
await call("POST", "/admin/slots", { from: day(1), to: day(20), weekdays: [1, 2, 3, 4, 5, 6, 7], times: [{ startTime: "08:00", endTime: "18:00" }], capacity: 5 }, adminT);

const mkWorker = (name, email, start, end) =>
  User.create({
    name, email, password: pw, role: "worker", workerStatus: "approved", emailVerified: true,
    availability: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, start, end })),
    workerProfile: { address: "Str 1, 10115 Berlin", serviceAreas: ["Berlin"], petsOk: true, ...BERLIN_WIDE },
    bankAccountLast4: "1234", bankAccountHolder: name,
  });
const anna = await mkWorker("Anna Nowak", "anna@t.local", "08:00", "18:00"); // free all day
const ben = await mkWorker("Ben Weber", "ben@t.local", "08:00", "12:00"); // mornings only
const benT = await login("ben@t.local");

const register = async (name, email) => {
  const r = await call("POST", "/auth/register", { name, email, password: "Password12345", phone: "030 1111111" });
  const token = `verify-${email}`;
  await User.updateOne({ email }, { emailVerificationTokenHash: sha(token), emailVerificationExpires: new Date(Date.now() + 3600e3) });
  await call("POST", "/auth/verify-email", { token });
  return r.body.token;
};
const carlT = await register("Carl Kunde", "carl@t.local");
const doraT = await register("Dora Kundin", "dora@t.local");

const base = { serviceId: "home-cleaning", areaM2: 60, durationMinutes: 180 }; // 3 h × €25 = €75
const contact = (email) => ({ name: "Kunde", email, phone: "030 1111111", postcode: "10115", address: "Invalidenstr. 5" });
const slotsOf = async (d, extra = "") => (await call("GET", `/bookings/availability?date=${d}&duration=180${extra}`)).body.data ?? [];
const book = async (token, d, start, extra = {}) => {
  const all = await slotsOf(d);
  const t = all.find((s) => s.startTime === start);
  return call("POST", "/bookings", { ...base, ...contact("x@t.local"), preferredDate: d, slotId: t.windowId, startTime: start, earlyStartConsent: true, paymentMethod: "paypal", ...extra }, token);
};

const A = (id, street, number, suffix, postcode, district) => ({ _id: id, street, streetKey: streetKeyOf(street), number, suffix, postcode, district, borough: "Mitte" });
await BerlinAddress.insertMany([
  A("1", "Invalidenstraße", 5, "", "10115", "Mitte"), A("2", "Invalidenstraße", 5, "A", "10115", "Mitte"),
  A("3", "Invalidenstraße", 90, "", "10557", "Moabit"), A("4", "Putlitzstraße", 4, "", "10551", "Moabit"),
  A("5", "Karl-Marx-Allee", 90, "", "10243", "Friedrichshain"), A("6", "Kurfürstendamm", 50, "", "10707", "Charlottenburg"),
  A("7", "Torstraße", 1, "", "10119", "Mitte"),
  A("8", "Hauptstraße", 1, "A", "10317", "Rummelsburg"), A("9", "Am Zwiebusch", 50, "", "15537", "Schmöckwitz"),
]);
resetStreetCache();
const sug = async (q, pc = "") => (await call("GET", `/addresses/suggest?q=${encodeURIComponent(q)}${pc ? `&postcode=${pc}` : ""}`)).body;

let r = await sug("Invalidenstr 5", "10115");
check("abbreviation 'str' + number → exact addresses incl. 5A", r.suggestions?.[0]?.label === "Invalidenstraße 5, 10115 Berlin" && r.suggestions.some((s) => s.houseNumber === "5A"), r);
r = await sug("invalidenstrase 5");
check("spelling mistake corrected", r.corrected === true && r.suggestions?.[0]?.street === "Invalidenstraße", r);
r = await sug("Invalidenstraße");
check("no house number → street with its postcodes, asks for the number", r.needsNumber === true && r.suggestions?.[0]?.type === "street" && r.suggestions[0].postcodes.join() === "10115,10557", r);
r = await sug("Kurfürstendam 50");
check("'Kurfürstendam' → Kurfürstendamm 50, 10707", r.suggestions?.[0]?.label === "Kurfürstendamm 50, 10707 Berlin", r.suggestions?.[0]);
r = await sug("karl marx allee 90");
check("hyphens optional ('karl marx allee')", r.suggestions?.[0]?.address === "Karl-Marx-Allee 90", r.suggestions?.[0]);
r = await sug("Torstraße 999");
check("unknown house number → numberNotFound + street", r.numberNotFound === true && r.suggestions?.[0]?.street === "Torstraße", r);
r = await sug("Invalidenstraße 5b");
check("'5b' unknown → offers 5 and 5A", r.suggestions?.length === 2 && r.suggestions.every((s) => s.houseNumber.startsWith("5")), r.suggestions);
r = await sug("ab");
check("too short → nothing", r.suggestions?.length === 0, r);

// ---------- Booking: postcode mismatch refused, unknown flagged ----------
const bookingBase = { serviceId: "home-cleaning", areaM2: 60, durationMinutes: 180, name: "Carl", email: "carl@t.local", phone: "030 1111111", paymentMethod: "paypal", earlyStartConsent: true };
const bookAt = async (address, postcode, d) => {
  const slots = (await call("GET", `/bookings/availability?date=${day(d)}&duration=180`)).body.data;
  return call("POST", "/bookings", { ...bookingBase, address, postcode, preferredDate: day(d), slotId: slots[0].windowId, startTime: slots[0].startTime }, carlT);
};
r = await bookAt("Putlitzstraße 4", "10115", 2);
check("existing address in another postcode → 422 with the right postcode", r.status === 422 && r.body.code === "ADDRESS_POSTCODE_MISMATCH" && r.body.postcode === "10551", [r.status, r.body]);
r = await bookAt("putlitzstr. 4", "10551", 2);
let b = await Booking.findById(r.body.booking?.id ?? r.body.booking?._id).lean();
check("matching address → booked, verified, written the official way", r.status === 201 && b?.customerDetails?.addressVerified === true && b.customerDetails.address === "Putlitzstraße 4" && b.customerDetails.district === "Moabit", [r.status, r.body.message, b?.customerDetails]);
r = await bookAt("Invalidenstraße 77", "10115", 3);
b = await Booking.findById(r.body.booking?.id ?? r.body.booking?._id).lean();
check("unknown house number on a street of that postcode (new building) → booked but flagged unverified", r.status === 201 && b?.customerDetails?.addressVerified === false && b.customerDetails.address === "Invalidenstraße 77", [r.status, r.body.message, b?.customerDetails]);

// ---------- Service area: Berlin postcode + outside-Berlin address (address audit 2026-11-30) ----------
const bookingsBefore = await Booking.countDocuments();
r = await bookAt("Neubaustraße 7", "10115", 3);
check("street that does not exist in Berlin, Berlin postcode → 422 ADDRESS_NOT_FOUND", r.status === 422 && r.body.code === "ADDRESS_NOT_FOUND" && r.body.postcodes?.length === 0, [r.status, r.body]);
r = await bookAt("Brandenburger Straße 1", "10115", 3);
check("Potsdam street with a Berlin postcode → 422 ADDRESS_NOT_FOUND", r.status === 422 && r.body.code === "ADDRESS_NOT_FOUND", [r.status, r.body]);
r = await bookAt("Torstraße 999", "10115", 3);
check("Berlin street from ANOTHER postcode (unknown number) → 422 with that street's postcodes", r.status === 422 && r.body.code === "ADDRESS_NOT_FOUND" && r.body.postcodes?.join() === "10119", [r.status, r.body]);
r = await bookAt("Torstraße 1, 14467 Potsdam", "10119", 3);
check("another postcode inside the address text → 422 ADDRESS_POSTCODE_CONFLICT", r.status === 422 && r.body.code === "ADDRESS_POSTCODE_CONFLICT" && r.body.mentioned === "14467", [r.status, r.body]);
r = await bookAt("Torstraße", "10119", 3);
check("no house number → 422 ADDRESS_NUMBER_MISSING", r.status === 422 && r.body.code === "ADDRESS_NUMBER_MISSING", [r.status, r.body]);
r = await bookAt("Brandenburger Straße 1", "14467", 3);
check("Potsdam postcode 14467 → 422 outside the service area", r.status === 422 && /outside our current service area/.test(JSON.stringify(r.body)), [r.status, r.body]);
const fakeFlag = await call("POST", "/bookings", { ...bookingBase, address: "Neubaustraße 7", postcode: "10115", addressVerified: true, preferredDate: day(3), slotId: (await slotsOf(day(3)))[0].windowId, startTime: (await slotsOf(day(3)))[0].startTime }, carlT);
check("client-sent addressVerified:true does not help → 422", fakeFlag.status === 422 && fakeFlag.body.code === "ADDRESS_NOT_FOUND", [fakeFlag.status, fakeFlag.body]);
check("no booking was created by any refused address", (await Booking.countDocuments()) === bookingsBefore, await Booking.countDocuments());
r = await call("POST", "/service-area/check", { postcode: "14467" });
check("service-area check: Potsdam 14467 not serviceable", r.status === 200 && r.body.serviceable === false, r.body);
r = await call("POST", "/service-area/check", { postcode: "12529" });
check("service-area check: Schönefeld 12529 not serviceable", r.status === 200 && r.body.serviceable === false, r.body);
r = await call("POST", "/service-area/check", { postcode: "10000" });
check("service-area check: non-existent 10000 not serviceable", r.status === 200 && r.body.serviceable === false, r.body);
r = await call("POST", "/service-area/check", { postcode: "15537" });
check("service-area check: 15537 (Berlin-Schmöckwitz) serviceable", r.status === 200 && r.body.serviceable === true, r.body);

r = await bookAt("Invalidenstrase 5", "10115", 4);
b = await Booking.findById(r.body.booking?.id ?? r.body.booking?._id).lean();
check("misspelt street of that postcode → booked, flagged, kept as typed", r.status === 201 && b?.customerDetails?.addressVerified === false && b.customerDetails.address === "Invalidenstrase 5", [r.status, r.body.message, b?.customerDetails]);
r = await bookAt("Hauptstraße 1", "10317", 5);
b = await Booking.findById(r.body.booking?.id ?? r.body.booking?._id).lean();
check("'Hauptstraße 1' where only 1A is registered → booked unverified, NOT rewritten to 1A", r.status === 201 && b?.customerDetails?.addressVerified === false && b.customerDetails.address === "Hauptstraße 1", [r.status, r.body.message, b?.customerDetails]);
r = await bookAt("Inva​lidenstraße ５, 10115 Berlin", "10115", 6);
b = await Booking.findById(r.body.booking?.id ?? r.body.booking?._id).lean();
check("zero-width char, full-width digit, ', 10115 Berlin' → verified, official spelling", r.status === 201 && b?.customerDetails?.addressVerified === true && b.customerDetails.address === "Invalidenstraße 5", [r.status, r.body.message, b?.customerDetails]);
r = await bookAt("Am Zwiebusch 51", "15537", 7);
check("postcode shared with Brandenburg (15537): unknown number → refused", r.status === 422 && r.body.code === "ADDRESS_NOT_FOUND", [r.status, r.body]);
r = await bookAt("Am Zwiebusch 50", "15537", 7);
b = await Booking.findById(r.body.booking?.id ?? r.body.booking?._id).lean();
check("postcode shared with Brandenburg (15537): exact register address → booked, verified", r.status === 201 && b?.customerDetails?.addressVerified === true, [r.status, r.body.message, b?.customerDetails]);

const { failures, passes } = summary();
console.log(`\n${passes} passed, ${failures} failed`);
server.close();
await paypal.close?.();
await User.db.dropDatabase();
await User.db.close();
process.exit(failures ? 1 : 0);
