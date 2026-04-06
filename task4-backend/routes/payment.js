"use strict";

/**
 * Cardcom Payment Integration
 * Israeli payment gateway supporting: Credit Cards, Bit, Apple Pay
 * Docs: https://kb.cardcom.solutions/article/AA-02438
 */

const express = require("express");
const axios = require("axios");
const { v4: uuidv4 } = require("uuid");
const logger = require("../logger");
const { triggerPostPurchaseFlow } = require("./enrollment");

const router = express.Router();

const CARDCOM_BASE_URL = process.env.CARDCOM_BASE_URL || "https://secure.cardcom.solutions/api/v11";

// ─── Helper: Build Cardcom Auth Header ────────────────────────────────────────

function cardcomHeaders() {
  return {
    "Content-Type": "application/json",
    "Authorization": `Basic ${Buffer.from(
      `${process.env.CARDCOM_API_NAME}:${process.env.CARDCOM_API_PASSWORD}`
    ).toString("base64")}`,
  };
}

// ─── POST /api/payment/create-charge-page ────────────────────────────────────
// Creates a Cardcom hosted payment page URL (Low Profile / iFrame)
// Returns a URL the client redirects to for secure checkout

router.post("/create-charge-page", async (req, res) => {
  const { customerName, customerEmail, customerPhone, amount, description } = req.body;

  if (!customerName || !customerEmail || !amount) {
    return res.status(400).json({ error: "Missing required fields: customerName, customerEmail, amount" });
  }

  const orderRef = uuidv4();

  const payload = {
    TerminalNumber: process.env.CARDCOM_TERMINAL_NUMBER,
    UserName: process.env.CARDCOM_API_NAME,

    // Payment details
    SumToBill: parseFloat(amount).toFixed(2),
    CoinID: 1, // 1 = ILS (₪)
    ProductName: description || "מערכת ההפעלה לסולופרנור הישראלי",

    // Customer details
    InvoiceHead: {
      CustName: customerName,
      SendByEmail: true,
      Language: "he",
      Email: customerEmail,
      Mobile: customerPhone || "",
    },

    // Order tracking
    ReturnValue: orderRef,

    // Redirect URLs
    SuccessRedirectUrl: `${process.env.CARDCOM_SUCCESS_URL}?ref=${orderRef}`,
    ErrorRedirectUrl: process.env.CARDCOM_FAILURE_URL,
    WebHookUrl: process.env.CARDCOM_NOTIFICATION_URL,

    // Payment methods: enable Bit and Apple Pay
    PaymentMethods: {
      Bit: true,
      ApplePay: true,
      CreditCard: true,
    },

    // Installments (תשלומים)
    MaxNumOfPayments: 3,
    MinNumOfPayments: 1,

    // Invoice (חשבונית) — will be generated via Morning API separately
    CreateInvoice: false,
  };

  try {
    const response = await axios.post(
      `${CARDCOM_BASE_URL}/LowProfile/Create`,
      payload,
      { headers: cardcomHeaders() }
    );

    const data = response.data;

    if (data.ReturnCode !== 0) {
      logger.error("Cardcom create page error", { code: data.ReturnCode, message: data.Description });
      return res.status(502).json({ error: "Payment gateway error", details: data.Description });
    }

    logger.info(`Cardcom charge page created`, { orderRef, url: data.LowProfileCode });

    return res.json({
      success: true,
      orderRef,
      paymentUrl: `https://secure.cardcom.solutions/External/LowProfile.aspx?LowProfileCode=${data.LowProfileCode}`,
    });
  } catch (err) {
    logger.error("Cardcom API request failed", { error: err.message });
    return res.status(500).json({ error: "Failed to create payment page" });
  }
});

// ─── POST /api/payment/webhook ────────────────────────────────────────────────
// Cardcom server-to-server notification after successful payment
// This is the main trigger for the post-purchase automation flow

router.post("/webhook", async (req, res) => {
  // Cardcom sends URL-encoded or JSON POST to this endpoint
  const body = req.body;

  logger.info("Cardcom webhook received", { body });

  // Cardcom ReturnCode 0 = success
  const isSuccess = body.ReturnCode === "0" || body.ReturnCode === 0;

  if (!isSuccess) {
    logger.warn("Cardcom webhook: non-success payment", { returnCode: body.ReturnCode });
    return res.status(200).send("OK"); // Always return 200 to Cardcom
  }

  const customerData = {
    name: body.InvoiceHead?.CustName || body.CustName,
    email: body.InvoiceHead?.Email || body.Email,
    phone: body.InvoiceHead?.Mobile || body.Mobile,
    amount: body.TotalPayment || body.SumToBill,
    orderRef: body.ReturnValue,
    transactionId: body.TranzactionId || body.InternalDealNumber,
    last4: body.Last4CardDigits,
    paymentMethod: body.PaymentMethod || "credit_card", // credit_card | bit | apple_pay
  };

  // Validate we have minimum required data
  if (!customerData.email) {
    logger.error("Cardcom webhook: missing customer email", { body });
    return res.status(200).send("OK");
  }

  try {
    // Trigger async post-purchase flow (don't await — respond to Cardcom immediately)
    triggerPostPurchaseFlow(customerData).catch((err) => {
      logger.error("Post-purchase flow error", { error: err.message, customerData });
    });

    return res.status(200).send("OK");
  } catch (err) {
    logger.error("Webhook handler error", { error: err.message });
    return res.status(200).send("OK"); // Always 200 to Cardcom
  }
});

// ─── GET /api/payment/verify/:orderRef ───────────────────────────────────────
// Verify payment status by order reference (for success page polling)

router.get("/verify/:orderRef", async (req, res) => {
  const { orderRef } = req.params;

  if (!orderRef) {
    return res.status(400).json({ error: "Missing orderRef" });
  }

  try {
    const response = await axios.post(
      `${CARDCOM_BASE_URL}/Transactions/GetTransactionsByReturnValue`,
      {
        TerminalNumber: process.env.CARDCOM_TERMINAL_NUMBER,
        UserName: process.env.CARDCOM_API_NAME,
        ReturnValue: orderRef,
      },
      { headers: cardcomHeaders() }
    );

    const data = response.data;

    if (!data.Transactions || data.Transactions.length === 0) {
      return res.json({ status: "pending" });
    }

    const tx = data.Transactions[0];
    return res.json({
      status: tx.ReturnCode === 0 ? "success" : "failed",
      transactionId: tx.TranzactionId,
      amount: tx.SumToBill,
    });
  } catch (err) {
    logger.error("Payment verify error", { error: err.message, orderRef });
    return res.status(500).json({ error: "Could not verify payment" });
  }
});

module.exports = router;
