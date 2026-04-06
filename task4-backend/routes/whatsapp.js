"use strict";

/**
 * WhatsApp Business API Integration
 * Sends automated welcome messages and onboarding flow to new students.
 * Supports: Twilio WhatsApp API or 99Digital (Israeli provider)
 *
 * Onboarding flow:
 *   Message 1 (immediate):  Welcome + login link
 *   Message 2 (+5 min):     Module 1 teaser + quick tip
 *   Message 3 (+Day 1):     Check-in — did you start?
 *   Message 4 (+Day 3):     Community invite
 *   Message 5 (+Day 7):     "How's it going?" + FAQ link
 */

const express = require("express");
const axios = require("axios");
const logger = require("../logger");

const router = express.Router();

const PROVIDER = process.env.WHATSAPP_PROVIDER || "twilio";

// ─── Twilio WhatsApp Sender ────────────────────────────────────────────────────

async function sendViaTwilio(toPhone, message) {
  const normalizedPhone = normalizeIsraeliPhone(toPhone);
  const from = process.env.TWILIO_WHATSAPP_FROM;

  const response = await axios.post(
    `https://api.twilio.com/2010-04-01/Accounts/${process.env.TWILIO_ACCOUNT_SID}/Messages.json`,
    new URLSearchParams({
      From: from,
      To: `whatsapp:${normalizedPhone}`,
      Body: message,
    }),
    {
      auth: {
        username: process.env.TWILIO_ACCOUNT_SID,
        password: process.env.TWILIO_AUTH_TOKEN,
      },
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
    }
  );

  return { sid: response.data.sid, status: response.data.status };
}

// ─── 99Digital WhatsApp Sender ────────────────────────────────────────────────

async function sendVia99Digital(toPhone, message) {
  const normalizedPhone = normalizeIsraeliPhone(toPhone);

  const response = await axios.post(
    "https://api.99digital.co.il/whatsapp/send",
    {
      phone: normalizedPhone,
      message,
      apiKey: process.env.NINETY9_DIGITAL_API_KEY,
    },
    { headers: { "Content-Type": "application/json" } }
  );

  return { messageId: response.data?.messageId, status: response.data?.status };
}

// ─── Phone Normalization (Israeli numbers) ────────────────────────────────────

function normalizeIsraeliPhone(phone) {
  if (!phone) throw new Error("Phone number is required for WhatsApp");

  // Remove spaces, dashes, parentheses
  let cleaned = phone.replace(/[\s\-\(\)]/g, "");

  // Israeli mobile: 05X-XXXXXXX → +9725XXXXXXXX
  if (cleaned.startsWith("05")) {
    return `+972${cleaned.slice(1)}`;
  }

  // Already has country code
  if (cleaned.startsWith("+972") || cleaned.startsWith("972")) {
    return cleaned.startsWith("+") ? cleaned : `+${cleaned}`;
  }

  // Assume Israeli number without prefix
  return `+972${cleaned}`;
}

// ─── Send WhatsApp Message (dispatches to configured provider) ─────────────────

async function sendWhatsApp(phone, message) {
  if (!phone) {
    logger.warn("sendWhatsApp called without phone number — skipping");
    return { skipped: true };
  }

  switch (PROVIDER) {
    case "twilio":
      return sendViaTwilio(phone, message);
    case "99digital":
      return sendVia99Digital(phone, message);
    default:
      throw new Error(`Unknown WhatsApp provider: ${PROVIDER}`);
  }
}

// ─── Message Templates (Hebrew) ───────────────────────────────────────────────

function buildWelcomeMessage(name, loginUrl) {
  const firstName = (name || "").split(" ")[0] || "חבר";
  return `שלום ${firstName}! 🎉

ברוך הבא למערכת ההפעלה לסולופרנור הישראלי.

הרישום שלך אושר בהצלחה ✅

🔗 לכניסה לקורס:
${loginUrl || "https://yourdomain.co.il/login"}

📌 המלצה: התחל ישר ממודול 1 — שיעור 1.1. זה ישנה לך את הדרך שאתה חושב על העסק שלך.

שאלות? פשוט שלח הודעה לכאן.
יאללה — מתחילים! 💪`;
}

function buildDay1Message(name) {
  const firstName = (name || "").split(" ")[0] || "חבר";
  return `${firstName}, יום ראשון לקורס!

האם הספקת לראות את שיעור 1.1?

📝 המשימה של היום: בנה את הלוח השבועי שלך ב-Notion (20 דקות בלבד).

תזכיר — לחברי הקורס יש גישה לתבנית מוכנה בלינק בשיעור.

שיהיה לך יום פרודוקטיבי! 🙌`;
}

function buildDay3Message() {
  return `שלוש יום בקורס — המשוב שלי?

הסטודנטים שמתקדמים הכי מהר הם אלה שמיישמים בזמן אמת, לא רק צופים.

👥 בנוסף — הצטרף לקהילה הסגורה של בוגרי הקורס (לינק בסיום מודול 1).

שם תמצא:
• מענה לשאלות
• ביקורת על החבילה שלך
• שותפים לדרך

נתראה שם!`;
}

function buildDay7Message() {
  return `שבוע ראשון מאחוריך 🏁

מה למדת? מה יישמת?

אשמח לשמוע. פשוט ענה כאן.

📚 שאלות נפוצות ומענה: https://yourdomain.co.il/faq

אם תקעת — אני כאן. תמיד עדיף לשאול מאשר לעצור.`;
}

// ─── Onboarding Flow: Schedule Delayed Messages ───────────────────────────────

function scheduleDelayedMessage(phone, name, messageBuilder, delayMs) {
  setTimeout(async () => {
    try {
      const message = messageBuilder(name);
      await sendWhatsApp(phone, message);
      logger.info(`Scheduled WhatsApp sent`, { phone, delay: delayMs });
    } catch (err) {
      logger.error(`Scheduled WhatsApp failed`, { error: err.message, phone, delay: delayMs });
    }
  }, delayMs);
}

// ─── Main: Send Welcome + Schedule Onboarding Sequence ────────────────────────

async function sendWelcomeWhatsApp(phone, name, loginUrl) {
  if (!phone) {
    logger.warn("sendWelcomeWhatsApp: no phone provided, skipping");
    return { skipped: true };
  }

  // Message 1: Immediate welcome
  const welcomeMsg = buildWelcomeMessage(name, loginUrl);
  const result = await sendWhatsApp(phone, welcomeMsg);
  logger.info("WhatsApp welcome sent", { phone, result });

  // Message 2: Day 1 check-in (24 hours)
  scheduleDelayedMessage(phone, name, buildDay1Message, 24 * 60 * 60 * 1000);

  // Message 3: Day 3 (72 hours)
  scheduleDelayedMessage(phone, name, buildDay3Message, 72 * 60 * 60 * 1000);

  // Message 4: Day 7 (7 days)
  scheduleDelayedMessage(phone, name, buildDay7Message, 7 * 24 * 60 * 60 * 1000);

  return result;
}

// ─── Route: Manual Send ────────────────────────────────────────────────────────

router.post("/send", async (req, res) => {
  const { phone, message } = req.body;

  if (!phone || !message) {
    return res.status(400).json({ error: "phone and message are required" });
  }

  try {
    const result = await sendWhatsApp(phone, message);
    return res.json({ success: true, result });
  } catch (err) {
    logger.error("WhatsApp send error", { error: err.message, phone });
    return res.status(500).json({ error: err.message });
  }
});

// ─── Route: Trigger Onboarding Flow ───────────────────────────────────────────

router.post("/onboard", async (req, res) => {
  const { phone, name, loginUrl } = req.body;

  if (!phone) {
    return res.status(400).json({ error: "phone is required" });
  }

  try {
    const result = await sendWelcomeWhatsApp(phone, name, loginUrl);
    return res.json({ success: true, result });
  } catch (err) {
    logger.error("Onboarding flow error", { error: err.message, phone });
    return res.status(500).json({ error: err.message });
  }
});

module.exports = router;
module.exports.sendWelcomeWhatsApp = sendWelcomeWhatsApp;
module.exports.sendWhatsApp = sendWhatsApp;
