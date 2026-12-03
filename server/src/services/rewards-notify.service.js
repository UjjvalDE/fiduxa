// Fiduxa Rewards – customer e-mails (transactional: only about the customer's
// own points / invitations, no advertising). Every e-mail is claimed on the
// document it belongs to (notifiedAt / remindersSent / Referral.notified), so
// repeated webhooks, jobs or events never send it twice.
import Referral from "../models/referral.model.js";
import RewardAccount from "../models/reward-account.model.js";
import RewardTransaction from "../models/reward-transaction.model.js";
import User from "../models/user.model.js";
import { REWARDS } from "../config/pricing.js";
import { escapeHtml } from "../utils/helpers.js";
import { emailButton, emailGreeting, emailLayout, sendRawEmail, trySend } from "./email.service.js";
import { logger } from "../utils/logger.js";

const LOCALES = { de: "de-DE", en: "en-GB", pl: "pl-PL" };
const lang = (l) => (["de", "en", "pl"].includes(l) ? l : "de");
const site = () => (process.env.PUBLIC_SITE_URL || process.env.CLIENT_URL || "https://fiduxa-cleaning.com").replace(/\/$/, "");
const rewardsUrl = () => `${site()}/konto/rewards`;
const euro = (cents, l) => new Intl.NumberFormat(LOCALES[l], { style: "currency", currency: "EUR" }).format(cents / 100);
const num = (n, l) => new Intl.NumberFormat(LOCALES[l]).format(n);
const date = (d, l) => new Date(d).toLocaleDateString(LOCALES[l], { timeZone: "Europe/Berlin" });

const TEXT = {
  de: {
    button: "Zu meinen Punkten",
    balance: (p, v) => `Dein verfügbares Guthaben: ${p} Punkte (${v}) für künftige Reinigungen.`,
    earned: { subject: "Du hast Fiduxa Rewards Punkte gesammelt!", title: "Neue Punkte für dich", body: (p, ref) => `deine Reinigung${ref ? ` (${ref})` : ""} ist erledigt – dafür bekommst du ${p} Punkte.` },
    redeemed: { subject: "Deine Punkte wurden eingelöst", title: "Punkte eingelöst", body: (p, v, ref) => `du hast ${p} Punkte eingelöst und ${v} gespart${ref ? ` (Buchung ${ref})` : ""}.` },
    reversed: { subject: "Änderung an deinen Fiduxa Rewards Punkten", title: "Punkte angepasst", body: (p, why) => `wir haben ${p} Punkte von deinem Konto abgezogen. Grund: ${why}.` },
    reasons: { refund: "die Buchung wurde (teilweise) erstattet", referral: "die Einladung erfüllt die Bedingungen nicht mehr", admin: "Korrektur durch unser Team" },
    referrerReward: { subject: "Danke fürs Weiterempfehlen – deine Punkte sind da!", title: "Deine Einladung hat geklappt", body: (p) => `eine Person, die du eingeladen hast, hat ihre erste Reinigung abgeschlossen. Dafür schreiben wir dir ${p} Punkte gut.` },
    friendBonus: { subject: "Dein Willkommensbonus ist da", title: "Bonuspunkte für dich", body: (p) => `danke, dass du über eine Einladung zu Fiduxa gekommen bist! Für deine erste Reinigung bekommst du zusätzlich ${p} Bonuspunkte.` },
    referralRegistered: { subject: "Deine Einladung wurde angenommen", title: "Jemand hat sich registriert", body: "eine Person hat sich mit deinem Einladungslink registriert. Sobald ihre erste Reinigung abgeschlossen und bezahlt ist, bekommst du deine Punkte." },
    referralBooked: { subject: "Deine Einladung: erste Buchung", title: "Erste Buchung", body: "die Person, die du eingeladen hast, hat ihre erste Reinigung gebucht. Nach der abgeschlossenen und bezahlten Reinigung bekommst du deine Punkte." },
    expiring: { subject: (p, d) => `${p} Punkte verfallen am ${d}`, title: "Punkte verfallen bald", body: (p, d) => `${p} deiner Punkte verfallen am ${d}. Löse sie bei deiner nächsten Buchung ein, damit sie nicht verloren gehen.` },
    expired: { subject: "Einige deiner Punkte sind verfallen", title: "Punkte verfallen", body: (p) => `${p} Punkte haben das Ende ihrer Gültigkeit erreicht und sind verfallen.` },
  },
  en: {
    button: "View my points",
    balance: (p, v) => `Your available balance: ${p} points (${v}) towards future cleanings.`,
    earned: { subject: "You've earned Fiduxa Rewards points!", title: "New points for you", body: (p, ref) => `your cleaning${ref ? ` (${ref})` : ""} is complete – you've earned ${p} points.` },
    redeemed: { subject: "Your points were redeemed", title: "Points redeemed", body: (p, v, ref) => `you redeemed ${p} points and saved ${v}${ref ? ` (booking ${ref})` : ""}.` },
    reversed: { subject: "A change to your Fiduxa Rewards points", title: "Points adjusted", body: (p, why) => `we have removed ${p} points from your account. Reason: ${why}.` },
    reasons: { refund: "the booking was (partly) refunded", referral: "the invitation no longer meets the conditions", admin: "a correction by our team" },
    referrerReward: { subject: "Thanks for recommending us – your points are here!", title: "Your invitation worked", body: (p) => `someone you invited has completed their first cleaning. We've added ${p} points to your account.` },
    friendBonus: { subject: "Your welcome bonus has arrived", title: "Bonus points for you", body: (p) => `thank you for joining Fiduxa through an invitation! For your first cleaning you receive an extra ${p} bonus points.` },
    referralRegistered: { subject: "Your invitation was accepted", title: "Someone signed up", body: "someone signed up with your invitation link. Once their first cleaning is completed and paid, you'll receive your points." },
    referralBooked: { subject: "Your invitation: first booking", title: "First booking", body: "the person you invited has booked their first cleaning. After it is completed and paid, you'll receive your points." },
    expiring: { subject: (p, d) => `${p} points expire on ${d}`, title: "Points expiring soon", body: (p, d) => `${p} of your points expire on ${d}. Use them on your next booking so they don't get lost.` },
    expired: { subject: "Some of your points have expired", title: "Points expired", body: (p) => `${p} points reached the end of their validity and have expired.` },
  },
  pl: {
    button: "Moje punkty",
    balance: (p, v) => `Dostępne saldo: ${p} pkt (${v}) na kolejne sprzątania.`,
    earned: { subject: "Zebrałeś/-aś punkty Fiduxa Rewards!", title: "Nowe punkty dla Ciebie", body: (p, ref) => `Twoje sprzątanie${ref ? ` (${ref})` : ""} zostało zakończone – otrzymujesz ${p} pkt.` },
    redeemed: { subject: "Twoje punkty zostały wykorzystane", title: "Punkty wykorzystane", body: (p, v, ref) => `wykorzystałeś/-aś ${p} pkt i zaoszczędziłeś/-aś ${v}${ref ? ` (rezerwacja ${ref})` : ""}.` },
    reversed: { subject: "Zmiana Twoich punktów Fiduxa Rewards", title: "Punkty skorygowane", body: (p, why) => `odjęliśmy ${p} pkt z Twojego konta. Powód: ${why}.` },
    reasons: { refund: "rezerwacja została (częściowo) zwrócona", referral: "zaproszenie nie spełnia już warunków", admin: "korekta naszego zespołu" },
    referrerReward: { subject: "Dziękujemy za polecenie – Twoje punkty już są!", title: "Twoje zaproszenie zadziałało", body: (p) => `osoba, którą zaprosiłeś/-aś, zakończyła pierwsze sprzątanie. Dopisujemy Ci ${p} pkt.` },
    friendBonus: { subject: "Twój bonus powitalny jest gotowy", title: "Punkty bonusowe dla Ciebie", body: (p) => `dziękujemy, że dołączyłeś/-aś do Fiduxa z zaproszenia! Za pierwsze sprzątanie otrzymujesz dodatkowo ${p} pkt.` },
    referralRegistered: { subject: "Twoje zaproszenie zostało przyjęte", title: "Ktoś się zarejestrował", body: "ktoś zarejestrował się z Twojego linku. Gdy jego pierwsze sprzątanie zostanie zakończone i opłacone, otrzymasz punkty." },
    referralBooked: { subject: "Twoje zaproszenie: pierwsza rezerwacja", title: "Pierwsza rezerwacja", body: "zaproszona osoba zarezerwowała pierwsze sprzątanie. Po zakończeniu i opłaceniu otrzymasz punkty." },
    expiring: { subject: (p, d) => `${p} pkt wygasa ${d}`, title: "Punkty wkrótce wygasną", body: (p, d) => `${p} Twoich punktów wygasa ${d}. Wykorzystaj je przy następnej rezerwacji.` },
    expired: { subject: "Część Twoich punktów wygasła", title: "Punkty wygasły", body: (p) => `${p} pkt osiągnęło koniec ważności i wygasło.` },
  },
};

const recipient = async (userId) => {
  const user = await User.findById(userId).select("name email preferredLanguage isActive anonymisedAt role").lean();
  if (!user?.email || user.isActive === false || user.anonymisedAt || user.role !== "consumer") return null;
  return user;
};

const balanceLine = async (user, l) => {
  const acc = await RewardAccount.findOne({ customer: user._id }).lean();
  const pts = acc?.availablePoints ?? 0;
  return TEXT[l].balance(num(pts, l), euro(pts * REWARDS.pointValueCents, l));
};

/** Render + queue one rewards e-mail. Never throws. */
export const sendRewardsMail = async (user, kind, { subject, title, body, withBalance = true }) => {
  const l = lang(user.preferredLanguage);
  const g = emailGreeting(l);
  const firstName = String(user.name || "").split(" ")[0];
  const balance = withBalance ? await balanceLine(user, l) : "";
  return trySend(`Rewards ${kind}`, () =>
    sendRawEmail({
      template: `rewards.${kind}`,
      to: user.email,
      subject,
      text: `${g.hello(firstName)}\n\n${body}${balance ? `\n\n${balance}` : ""}\n\n${rewardsUrl()}\n\n${g.regards}`,
      html: emailLayout(
        title,
        `<p>${escapeHtml(g.hello(firstName))}</p><p>${escapeHtml(body)}</p>${balance ? `<p style="padding:14px 16px;border-radius:12px;background:#E4EFE7;color:#174D3A;font-weight:bold">${escapeHtml(balance)}</p>` : ""}${emailButton(rewardsUrl(), TEXT[l].button)}`,
        g.regardsHtml
      ),
    })
  );
};

/** Claim the e-mail of a ledger entry (true = we may send) */
const claimTx = async (txId) =>
  (await RewardTransaction.updateOne({ _id: txId, notifiedAt: null }, { $set: { notifiedAt: new Date() } })).modifiedCount === 1;

const sendForTx = async (tx, kind, render) => {
  if (!tx?._id || !(await claimTx(tx._id))) return;
  const user = await recipient(tx.customer);
  if (!user) return;
  const l = lang(user.preferredLanguage);
  await sendRewardsMail(user, kind, render(TEXT[l], l));
};

/** Inviter e-mail for a referral step (registered / booked) – once per step */
export const notifyReferralStep = async (referralId, step) => {
  try {
    const claimed = await Referral.findOneAndUpdate({ _id: referralId, notified: { $ne: step } }, { $addToSet: { notified: step } });
    if (!claimed) return;
    const user = await recipient(claimed.referrer);
    if (!user) return;
    const t = TEXT[lang(user.preferredLanguage)][step === "booked" ? "referralBooked" : "referralRegistered"];
    await sendRewardsMail(user, `referral_${step}`, { subject: t.subject, title: t.title, body: t.body, withBalance: false });
  } catch (error) {
    logger.error({ err: error.message }, "Referral e-mail failed");
  }
};

const reasonKey = (rev) => (rev.actor ? "admin" : rev.referral ? "referral" : "refund");

/** Called from rewards-events after every points change. Never throws. */
export const notifyRewardEvent = async (event) => {
  try {
    const { earnTx, reversal, redeemed, referralResult } = event;
    if (earnTx?.status === "available") {
      const tx = await RewardTransaction.findById(earnTx._id).lean();
      await sendForTx(tx, "earned", (t, l) => ({ subject: t.earned.subject, title: t.earned.title, body: t.earned.body(num(tx.points, l), tx.bookingRef) }));
    }
    if (referralResult?.referrer) {
      const tx = referralResult.referrer;
      await sendForTx(tx, "referral_rewarded", (t, l) => ({ subject: t.referrerReward.subject, title: t.referrerReward.title, body: t.referrerReward.body(num(tx.points, l)) }));
    }
    if (referralResult?.friend) {
      const tx = referralResult.friend;
      await sendForTx(tx, "friend_bonus", (t, l) => ({ subject: t.friendBonus.subject, title: t.friendBonus.title, body: t.friendBonus.body(num(tx.points, l)) }));
    }
    if (reversal && reversal.points < 0) {
      await sendForTx(reversal, "reversed", (t, l) => ({ subject: t.reversed.subject, title: t.reversed.title, body: t.reversed.body(num(-reversal.points, l), t.reasons[reasonKey(reversal)]) }));
    }
    if (redeemed) {
      const tx = await RewardTransaction.findOne({ booking: redeemed.booking, type: "redeem" }).sort({ createdAt: -1 }).lean();
      await sendForTx(tx, "redeemed", (t, l) => ({ subject: t.redeemed.subject, title: t.redeemed.title, body: t.redeemed.body(num(redeemed.points, l), euro(redeemed.discountCents, l), tx?.bookingRef) }));
    }
  } catch (error) {
    logger.error({ err: error.message }, "Rewards e-mail failed");
  }
};

/**
 * Expiry reminders (e.g. 30 / 7 / 0 days before): one e-mail per customer and
 * reminder day, listing the points of every lot in that window. Idempotent
 * per lot and day (remindersSent).
 */
export const sendExpiryReminders = async (now = new Date(), days = REWARDS.expiryReminderDays) => {
  let sent = 0;
  for (const d of [...days].sort((a, b) => b - a)) {
    const until = new Date(now.getTime() + d * 86400000 + 86399999);
    const lots = await RewardTransaction.find({
      status: "available",
      remainingPoints: { $gt: 0 },
      expiresAt: { $gt: now, $lte: until },
      remindersSent: { $ne: d },
    })
      .limit(2000)
      .lean();
    const byCustomer = new Map();
    for (const lot of lots) {
      const claimed = await RewardTransaction.updateOne({ _id: lot._id, remindersSent: { $ne: d } }, { $addToSet: { remindersSent: d } });
      if (!claimed.modifiedCount) continue;
      const entry = byCustomer.get(String(lot.customer)) ?? { customer: lot.customer, points: 0, first: lot.expiresAt };
      entry.points += lot.remainingPoints;
      if (lot.expiresAt < entry.first) entry.first = lot.expiresAt;
      byCustomer.set(String(lot.customer), entry);
    }
    for (const entry of byCustomer.values()) {
      const user = await recipient(entry.customer);
      if (!user) continue;
      const l = lang(user.preferredLanguage);
      const t = TEXT[l].expiring;
      await sendRewardsMail(user, `expiring_${d}`, { subject: t.subject(num(entry.points, l), date(entry.first, l)), title: t.title, body: t.body(num(entry.points, l), date(entry.first, l)) });
      sent++;
    }
  }
  return sent;
};

/** "Points expired" – one e-mail per customer for the expire entries just created */
export const notifyExpired = async (expireEntries) => {
  const byCustomer = new Map();
  for (const tx of expireEntries) {
    if (!(await claimTx(tx._id))) continue;
    byCustomer.set(String(tx.customer), (byCustomer.get(String(tx.customer)) ?? 0) + -tx.points);
  }
  for (const [customer, points] of byCustomer) {
    const user = await recipient(customer);
    if (!user) continue;
    const l = lang(user.preferredLanguage);
    await sendRewardsMail(user, "expired", { subject: TEXT[l].expired.subject, title: TEXT[l].expired.title, body: TEXT[l].expired.body(num(points, l)) });
  }
  return byCustomer.size;
};
