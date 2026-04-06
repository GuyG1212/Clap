"use strict";

/**
 * LMS Enrollment Route
 * Triggers course access after successful Cardcom payment.
 * Supports: Kajabi API or custom Next.js LMS
 *
 * Also exports triggerPostPurchaseFlow() used by the payment webhook
 * to chain: enrollment → invoice → WhatsApp
 */

const express = require("express");
const axios = require("axios");
const logger = require("../logger");
const { createInvoice } = require("./invoice");
const { sendWelcomeWhatsApp } = require("./whatsapp");

const router = express.Router();

// ─── Kajabi Enrollment ─────────────────────────────────────────────────────────

async function enrollInKajabi(customerData) {
  const { name, email, phone } = customerData;

  const [firstName, ...lastNameParts] = (name || "").split(" ");
  const lastName = lastNameParts.join(" ") || "";

  logger.info(`Enrolling in Kajabi: ${email}`);

  // Step 1: Create or fetch Kajabi member
  const memberResponse = await axios.post(
    `https://kajabi.com/api/v1/sites/${process.env.KAJABI_SITE_ID}/members`,
    {
      member: {
        email,
        first_name: firstName,
        last_name: lastName,
        phone,
      },
    },
    {
      headers: {
        Authorization: `Bearer ${process.env.KAJABI_API_KEY}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
    }
  );

  const memberId = memberResponse.data?.member?.id;

  if (!memberId) {
    throw new Error(`Kajabi member creation failed for ${email}`);
  }

  // Step 2: Grant access to the course offer
  await axios.post(
    `https://kajabi.com/api/v1/sites/${process.env.KAJABI_SITE_ID}/members/${memberId}/purchases`,
    {
      purchase: {
        offer_id: process.env.KAJABI_OFFER_ID,
      },
    },
    {
      headers: {
        Authorization: `Bearer ${process.env.KAJABI_API_KEY}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
    }
  );

  logger.info(`Kajabi enrollment complete`, { email, memberId });
  return { memberId, loginUrl: `https://yourdomain.mykajabi.com/login` };
}

// ─── Custom LMS Enrollment ─────────────────────────────────────────────────────

async function enrollInCustomLMS(customerData) {
  const { name, email, phone, orderRef } = customerData;

  logger.info(`Enrolling in Custom LMS: ${email}`);

  const response = await axios.post(
    `${process.env.CUSTOM_LMS_API_URL}/enroll`,
    {
      name,
      email,
      phone,
      courseId: "solopreneur-os-v1",
      orderRef,
    },
    {
      headers: {
        "x-api-secret": process.env.CUSTOM_LMS_API_SECRET,
        "Content-Type": "application/json",
      },
    }
  );

  const { loginUrl, tempPassword } = response.data;
  logger.info(`Custom LMS enrollment complete`, { email, loginUrl });

  return { loginUrl, tempPassword };
}

// ─── Main Enrollment Dispatcher ────────────────────────────────────────────────

async function enrollStudent(customerData) {
  const provider = process.env.LMS_PROVIDER || "kajabi";

  switch (provider) {
    case "kajabi":
      return enrollInKajabi(customerData);
    case "custom":
      return enrollInCustomLMS(customerData);
    default:
      throw new Error(`Unknown LMS provider: ${provider}`);
  }
}

// ─── Post-Purchase Flow (called by payment webhook) ────────────────────────────
// Chains: Enrollment → Invoice → WhatsApp Welcome

async function triggerPostPurchaseFlow(customerData) {
  logger.info("Starting post-purchase flow", { email: customerData.email });

  const results = { enrollment: null, invoice: null, whatsapp: null };
  const errors = [];

  // 1. Enroll in LMS (critical — attempt first)
  try {
    results.enrollment = await enrollStudent(customerData);
    logger.info("Enrollment complete", { email: customerData.email });
  } catch (err) {
    errors.push(`Enrollment failed: ${err.message}`);
    logger.error("Enrollment failed", { error: err.message, email: customerData.email });
  }

  // 2. Generate invoice (non-blocking — continue even if fails)
  try {
    results.invoice = await createInvoice(customerData);
    logger.info("Invoice created", { email: customerData.email });
  } catch (err) {
    errors.push(`Invoice failed: ${err.message}`);
    logger.error("Invoice creation failed", { error: err.message, email: customerData.email });
  }

  // 3. Send WhatsApp welcome (non-blocking)
  try {
    results.whatsapp = await sendWelcomeWhatsApp(
      customerData.phone,
      customerData.name,
      results.enrollment?.loginUrl
    );
    logger.info("WhatsApp welcome sent", { phone: customerData.phone });
  } catch (err) {
    errors.push(`WhatsApp failed: ${err.message}`);
    logger.error("WhatsApp welcome failed", { error: err.message, phone: customerData.phone });
  }

  if (errors.length > 0) {
    logger.warn("Post-purchase flow completed with errors", { errors });
  } else {
    logger.info("Post-purchase flow completed successfully", { email: customerData.email });
  }

  return { results, errors };
}

// ─── Route: Manual Enrollment Trigger (admin use) ──────────────────────────────

router.post("/enroll", async (req, res) => {
  const { name, email, phone, orderRef } = req.body;

  if (!email) {
    return res.status(400).json({ error: "email is required" });
  }

  try {
    const result = await enrollStudent({ name, email, phone, orderRef });
    return res.json({ success: true, ...result });
  } catch (err) {
    logger.error("Manual enrollment error", { error: err.message, email });
    return res.status(500).json({ error: err.message });
  }
});

module.exports = router;
module.exports.triggerPostPurchaseFlow = triggerPostPurchaseFlow;
module.exports.enrollStudent = enrollStudent;
