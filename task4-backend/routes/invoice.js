"use strict";

/**
 * Morning (Green Invoice) API Integration
 * Generates digitally signed Israeli tax invoices/receipts
 * (חשבונית מס קבלה) automatically on purchase.
 *
 * API Docs: https://www.morning.co.il/api-docs
 * Morning supports: חשבונית מס קבלה, קבלה, חשבונית עסקה
 */

const express = require("express");
const axios = require("axios");
const logger = require("../logger");

const router = express.Router();

const MORNING_BASE = process.env.MORNING_BASE_URL || "https://api.morning.co.il/Api/V1.0/json";

// VAT rate in Israel (as of 2025)
const VAT_RATE = 0.18;

// ─── Helper: Get Morning Auth Token ───────────────────────────────────────────

async function getMorningToken() {
  const response = await axios.post(`${MORNING_BASE}/account/token`, {
    id: process.env.MORNING_API_KEY,
  });

  if (!response.data?.data?.token) {
    throw new Error("Failed to get Morning API token");
  }

  return response.data.data.token;
}

// ─── Helper: Calculate VAT breakdown ─────────────────────────────────────────

function calculateVat(totalAmountILS) {
  const total = parseFloat(totalAmountILS);
  // In Israel, displayed price is VAT-inclusive
  // Reverse-calculate: price_before_vat = total / (1 + VAT_RATE)
  const beforeVat = total / (1 + VAT_RATE);
  const vatAmount = total - beforeVat;

  return {
    total: parseFloat(total.toFixed(2)),
    beforeVat: parseFloat(beforeVat.toFixed(2)),
    vatAmount: parseFloat(vatAmount.toFixed(2)),
    vatRate: VAT_RATE * 100, // 18
  };
}

// ─── Core: Create Tax Invoice/Receipt (חשבונית מס קבלה) ──────────────────────

async function createInvoice(customerData) {
  const { name, email, phone, amount, transactionId, orderRef } = customerData;

  if (!email || !amount) {
    throw new Error("createInvoice requires email and amount");
  }

  const vat = calculateVat(amount);
  const token = await getMorningToken();

  logger.info(`Creating Morning invoice`, { email, amount, orderRef });

  const invoicePayload = {
    description: "מערכת ההפעלה לסולופרנור הישראלי — גישה לקורס",
    type: 320, // 320 = חשבונית מס קבלה (Tax Invoice + Receipt combined)
    lang: "he",
    currency: "ILS",

    // Customer (client) details
    client: {
      name: name || email,
      emails: [email],
      phone: phone || "",
      // If the customer is a business (עוסק), they can provide their VAT number:
      // taxId: customer_vat_number,
    },

    // Income line items
    income: [
      {
        catalog_num: "COURSE-001",
        description: "מערכת ההפעלה לסולופרנור הישראלי",
        quantity: 1,
        unitPrice: vat.beforeVat,    // Price before VAT
        taxType: 1,                   // 1 = VAT included (מע"מ)
        vatType: 1,                   // Standard VAT rate
        price: vat.total,
      },
    ],

    // Payment received
    payment: [
      {
        type: 1,            // 1 = Credit card (אשראי)
        price: vat.total,
        date: new Date().toISOString().split("T")[0],
        bankName: "",
        bankBranch: "",
        bankAccount: "",
        chequeNum: transactionId || orderRef || "",
      },
    ],

    // Invoice metadata
    remarks: `מס׳ עסקה: ${transactionId || orderRef || ""}`,

    // Email settings
    sendByEmail: process.env.MORNING_SEND_EMAIL === "true",
  };

  const response = await axios.post(
    `${MORNING_BASE}/documents`,
    invoicePayload,
    {
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
    }
  );

  const data = response.data;

  if (data.status !== 200 && data.status !== "success") {
    throw new Error(`Morning API error: ${JSON.stringify(data)}`);
  }

  const invoice = data.data;

  logger.info(`Morning invoice created`, {
    invoiceId: invoice.id,
    invoiceNumber: invoice.number,
    email,
  });

  return {
    invoiceId: invoice.id,
    invoiceNumber: invoice.number,
    invoiceUrl: invoice.url,       // Signed PDF URL
    vatAmount: vat.vatAmount,
    totalAmount: vat.total,
  };
}

// ─── Route: Manual Invoice Generation ─────────────────────────────────────────

router.post("/create", async (req, res) => {
  const { name, email, phone, amount, transactionId, orderRef } = req.body;

  if (!email || !amount) {
    return res.status(400).json({ error: "email and amount are required" });
  }

  try {
    const invoice = await createInvoice({ name, email, phone, amount, transactionId, orderRef });
    return res.json({ success: true, invoice });
  } catch (err) {
    logger.error("Invoice creation error", { error: err.message, email });
    return res.status(500).json({ error: err.message });
  }
});

// ─── Route: Fetch Invoice by ID ────────────────────────────────────────────────

router.get("/:invoiceId", async (req, res) => {
  const { invoiceId } = req.params;

  try {
    const token = await getMorningToken();

    const response = await axios.get(
      `${MORNING_BASE}/documents/${invoiceId}`,
      {
        headers: { Authorization: `Bearer ${token}` },
      }
    );

    return res.json(response.data.data);
  } catch (err) {
    logger.error("Invoice fetch error", { error: err.message, invoiceId });
    return res.status(500).json({ error: err.message });
  }
});

module.exports = router;
module.exports.createInvoice = createInvoice;
