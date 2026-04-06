# מערכת ההפעלה לסולופרנור הישראלי
## The Israeli Solopreneur Operating System

> An automated, evergreen digital course platform built for the Israeli freelancer market.

---

## Project Roadmap

### Phase 1 — Foundation (Week 1-2)
- [x] Project architecture and README
- [ ] Visual instructor persona (AI Avatar via D-ID)
- [ ] Course folder structure and Module 1 Hebrew script
- [ ] Legal compliance documents (Privacy Policy, VAT strategy)

### Phase 2 — Content Production (Week 2-4)
- [ ] Record/generate all module videos using AI avatar
- [ ] Upload assets to CDN (Cloudinary / AWS S3)
- [ ] Build Next.js LMS frontend
- [ ] Integrate payment gateway (Cardcom)

### Phase 3 — Marketing & Funnel (Week 4-5)
- [ ] Facebook/Instagram ad creatives (Reels scripts)
- [ ] Landing page copywriting (Hebrew)
- [ ] Email autoresponder sequences
- [ ] WhatsApp onboarding flow

### Phase 4 — Automation & Infrastructure (Week 5-6)
- [ ] Node.js/Express backend API
- [ ] Cardcom payment integration (ILS, Bit, Apple Pay)
- [ ] Morning (Green Invoice) automated invoicing
- [ ] LMS enrollment automation
- [ ] WhatsApp Business API onboarding

### Phase 5 — Launch (Week 7)
- [ ] QA testing all automations end-to-end
- [ ] Soft launch to beta group (50 students)
- [ ] Full market launch with paid ads

---

## Project Structure

```
/
├── README.md
├── task1-avatar/
│   ├── midjourney-prompt.md          # AI image generation prompt
│   └── did-avatar-script.py          # D-ID API lip-sync automation
├── task2-course-content/
│   ├── course-structure.md           # Full course module outline
│   └── module-01-script-hebrew.md    # Full 10-min Hebrew video script
├── task3-ads/
│   └── facebook-instagram-ads.md     # 3 Hebrew ad scripts for Meta
├── task4-backend/
│   ├── server.js                     # Express API entry point
│   ├── routes/
│   │   ├── payment.js                # Cardcom payment integration
│   │   ├── enrollment.js             # LMS enrollment trigger
│   │   ├── invoice.js                # Morning (Green Invoice) API
│   │   └── whatsapp.js               # WhatsApp onboarding flow
│   ├── package.json
│   └── .env.example
└── task5-legal/
    ├── privacy-policy-hebrew.md      # Amendment 13 compliant privacy policy
    └── vat-digital-products-strategy.md  # VAT/taxation strategy document
```

---

## Tech Stack

| Layer | Technology |
|---|---|
| Backend | Node.js + Express |
| Frontend LMS | Next.js 14 (App Router) |
| Database | PostgreSQL (via Supabase) |
| Payments | Cardcom API (ILS, Bit, Apple Pay) |
| Invoicing | Morning (Green Invoice) API |
| AI Avatar | D-ID API + ElevenLabs TTS |
| WhatsApp | Twilio / 99Digital API |
| Hosting | Vercel (frontend) + Railway (backend) |
| CDN | Cloudinary |

---

## Environment Variables Required

See `task4-backend/.env.example` for all required environment variables.

---

## Legal Compliance

- Privacy Policy complies with **Amendment 13** to the Israeli Protection of Privacy Law (effective August 2025)
- VAT/digital tax strategy compliant with Israeli Tax Authority (רשות המסים) regulations
- All payments processed in ILS (₪)

---

## Contact & Support

Built for the Israeli solopreneur ecosystem. Questions? Open an issue.
