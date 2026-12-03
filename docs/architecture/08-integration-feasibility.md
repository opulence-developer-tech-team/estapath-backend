**File: `docs/architecture/08-integration-feasibility.md`**

# 08 — Integration feasibility report

**What I checked (spec §0.8).** Official pages from Meta for Developers (WhatsApp Business Platform pricing, Embedded Signup and solution-provider pages, Messenger Platform policy, Send API and Human Agent feature pages, Instagram Messaging overview and app review pages, Lead Ads webhooks and retrieval guides), the WhatsApp Help Center click-to-chat FAQ, TikTok for Developers (webhooks overview) and TikTok Ads Manager help (lead download, lead data retention), Snap's Marketing API lead generation guide, Africa's Talking help centre (DND, voice), Twilio's Nigeria SMS guidelines and voice pricing, and provider guidance on Nigerian sender IDs. I read search excerpts of these pages on 2 December 2026, not every full page. Items marked **unconfirmed** must be checked against the live documentation and with real test accounts before the phase that needs them. Prices change; every rate goes into the editable `MessageRate` table, never into code.

## Summary

| Platform | Role in product | Feasible with official API? | Main blockers | When |
| --- | --- | --- | --- | --- |
| WhatsApp (click-to-chat) | Stage 1 sending | Yes, no approval | Prefilled text is editable by the buyer | P3/P6 |
| WhatsApp Business Platform (Cloud API) | Stage 2 channel | Yes | Tech Provider onboarding, business verification, app review, per-message cost, template approval | P9 |
| Facebook Lead Ads / Instagram Lead Ads | Lead source | Yes | `leads_retrieval` + page permissions with app review; Leads Access Manager; ~90-day retention | P9 |
| Messenger | Channel | Yes | 24 h window; Human Agent tag needs separate review; app review | P11 |
| Instagram DMs | Channel | Yes | Professional account linked; 24 h window; human escalation path required | P11 |
| TikTok lead forms | Lead source | Partly | Business API access approval; a documented lead webhook is **unconfirmed** | P12 |
| Snapchat lead forms | Lead source | Partly | Marketing API access; lead retrieval/push mechanism **unconfirmed** | P12 |
| X (Twitter) | Tracked links only | Yes (no API) | None | P3 |
| SMS (Nigeria first) | Channel | Yes, via providers | Sender ID registration, DND rules, promotional hours | P11 (Stage 1 `sms:` links in P6) |
| Phone calls | Telephony | Yes, via providers | Number availability, recording consent, cost | P12 (manual logs in P3) |

---

## 1. WhatsApp

### 1a. Click-to-chat (Stage 1)

- Official format: `https://wa.me/<number>?text=<url-encoded text>` (number in international format without `+`). The text appears in the composer, and the person can edit or delete it before sending.
- Meta's WhatsApp QR codes and short links allow a prefilled message of up to **140 characters** and can be edited after printing; plain `wa.me` links cannot be changed once published.
- No approval, cost or API access needed.
- **Limits:** we cannot know whether the rep actually sent the message (we log it as `logged_by_rep`); the buyer may delete the reference code, so ref-code matching falls back to "a new chat from this number shortly after a click on this campaign" as a suggestion only.

### 1b. WhatsApp Business Platform — Cloud API (Stage 2)

| Requirement | Detail |
| --- | --- |
| Our status | To connect many developers' numbers we must become a **Tech Provider** (or work through a Solution Partner) and use **Embedded Signup**; business customers onboarded this way use business tokens obtained by exchanging Embedded Signup's code server-to-server |
| Per developer | Own Meta Business portfolio, own WhatsApp Business Account, a phone number registered within 14 days of Embedded Signup, a payment method added before sending |
| Business verification | Needed by each developer for higher messaging limits, more phone numbers and Official Business Account status. Starting limits are low and increase with use and quality |
| App review | Our app needs advanced access to the WhatsApp business messaging and management permissions; Meta's eligibility rules changed in November 2026 (Meta Blueprint training, new message-quality limits) — **check the current list when applying** |
| Templates | Messages outside the 24 h customer-service window must be approved templates. Reminders use the **utility** category; Meta can recategorise templates it judges promotional |
| Pricing | Per delivered message since 1 July 2025, by market and category (marketing, utility, authentication, service). Utility templates delivered inside an open customer-service window are free. Meta's page states that from **1 October 2026 service messages are also charged**; one third-party guide says there is a monthly free allowance — conflicting, so **check Meta's rate card**. Meta announces rate changes on a published calendar |
| Webhooks | Verification challenge, `X-Hub-Signature-256` HMAC check on the raw body, at-least-once delivery (idempotency on message ids), status updates (sent, delivered, read, failed) |
| Rate limits | Per-number throughput and per-portfolio messaging limits; send through a queue with backoff |
| Regional | Available in Nigeria; pricing differs by recipient country (buyers abroad cost differently) |
| Using the same number in the WhatsApp Business app | A "coexistence" onboarding exists for numbers already on the WhatsApp Business app; availability by country and feature limits are **unconfirmed** for Nigeria. Otherwise a number moved to the Cloud API can no longer be used in the phone app, which matters for developers who want to keep their existing number |

**Features at risk and alternatives:** AI replies (Mode B) outside 24 h are impossible without templates → follow-ups outside the window become template messages (marketing category, paid) or rep tasks. Template rejection → keep a library of reviewed reminder templates per market; fall back to SMS (if consented) or a rep task, never silently.

## 2. Meta Lead Ads (Facebook and Instagram)

- Flow: subscribe the developer's Page to the `leadgen` webhook → receive the lead id → read the lead with the Graph API.
- Permissions: `leads_retrieval`, `pages_manage_metadata`, `pages_show_list`, `pages_read_engagement` (plus ads permissions to read campaign/ad names), with app review and the access level Meta requires for other businesses' data (community reports say advanced access is needed for production — **confirm in the dashboard**).
- The developer must allow our app in the Page's **Leads Access Manager** if they have restricted access; otherwise reads fail even though the webhook fires.
- Retention: lead responses are widely reported to be available for **90 days** (Meta's retrieval guide ties rate limits to leads created in the last 90 days). We fetch on webhook and keep our own copy as a `lead_submission`.
- Instagram Lead Ads use the same Page-based flow.
- Cost: free API; developers pay for ads.

## 3. Messenger (Stage 4)

- Standard messaging window: replies allowed for 24 h after a user action; longer windows (up to 7 days) after Click-to-Messenger ad entry.
- **Human Agent tag**: a human may reply up to 7 days after the user's message, only for issues that cannot be resolved within the window; requires approval through app review with a demonstration; not available in standard access. **Message tags for confirmed events, account and post-purchase updates were removed on 10 February 2026**, so instalment reminders cannot go out on Messenger outside the window.
- Permissions: `pages_messaging` (+ page management permissions), app review, business verification.
- Feasible for conversations; **not** for scheduled reminders. Reminders stay on WhatsApp/SMS.

## 4. Instagram DMs (Stage 4)

- Requires an Instagram professional account; two API paths (Instagram Login with `instagram_business_manage_messages`, or Facebook Login with `instagram_manage_messages`). We choose one at Phase 11.
- 24 h window; Human Agent tag (7 days, human replies only) optional and gated; apps must offer an escalation path to a human agent.
- Same conclusion as Messenger: conversations yes, reminders no.

## 5. TikTok lead forms (Stage 5)

- TikTok's API for Business requires a developer application reviewed by TikTok; webhooks are generally available for registered apps.
- TikTok Ads Manager keeps lead data for **90 days**; admins can download leads.
- A lead-specific webhook or lead-download endpoint was **not confirmed** in official pages I could read. Automation platforms (Zapier, Make) offer real-time TikTok lead triggers, which suggests an integration path exists for approved partners.
- **Plan:** apply for API access early; build the TikTok adapter against the official endpoint once confirmed. Fallbacks that fit the lead-source adapter without core changes: (1) a relay from an automation platform into our signed generic lead webhook, (2) CSV upload of downloaded leads.

## 6. Snapchat lead forms (Stage 5)

- Snap's Marketing API documents creating lead generation forms; leads can be downloaded from Ads Manager or sent to CRMs through partner integrations (HubSpot, Zapier, LeadsBridge).
- Native lead retrieval or webhook push was **not confirmed** in Snap's public docs.
- **Plan and fallbacks:** same as TikTok.

## 7. X (Twitter)

- Covered only by trackable links and QR codes (our redirect). No API, cost or approval. If X ever needs ads data, that is a separate, paid API and out of scope.

## 8. SMS (Stage 1 links, Stage 4 provider)

- Stage 1: `sms:<number>?body=<text>` opens the rep's own SMS app (iOS and Android treat the separator slightly differently; we generate per platform).
- Nigeria: alphanumeric sender IDs must be registered (documents such as company registration; transactional IDs require stricter approval and network whitelisting). Transactional routes reach DND numbers but accept only OTP, financial or solicited transactional traffic — instalment reminders plausibly qualify, sales follow-ups do not. Promotional messages: consent and daytime hours only (8 am–8 pm WAT reported). Generic sender IDs are prohibited.
- Providers with Nigerian coverage: Termii, Africa's Talking, Twilio and others; chosen behind the SMS adapter (Q45). Per-message prices vary by network → `MessageRate`.
- Other markets: each has its own sender-ID and consent rules; added in the market file and adapter config.

## 9. Telephony (Stage 5)

- Africa's Talking voice offers virtual numbers (on request), call callbacks to our server and call recording built through our routing app. Telnyx and others sell Nigerian numbers; whether Twilio sells Nigerian numbers today is **unconfirmed** (its Nigeria voice pricing page lists recording at USD 0.0025/min).
- Recording requires a consent announcement at the start of every recorded call (market config text), and NDPA-compliant retention.
- Transcription: through the LLM provider's audio capability or a speech-to-text provider behind the telephony adapter; cost per minute.
- **Plan:** one-week spike before Phase 12 (Q46).

## 10. LLM provider (not a platform, listed for completeness)

- Anthropic Claude through the official TypeScript SDK behind our `llm` interface; default model `claude-opus-5-5` (USD 4 / 20 per million input/output tokens at the time of writing). Structured outputs are validated again with Zod on our side; images (receipts, ledger photos) are sent as image content.
- Requires a data processing agreement and a no-training setting (Q47). Inference region options exist on some platforms if a market requires data residency.

## What this means for the build order

1. Nothing in Stages 1 (Phases 1–8) depends on external approval except email and the LLM.
2. Start the Meta applications (business verification, Tech Provider, app review) during Phases 4–5 (Q44).
3. Messenger and Instagram cannot carry reminders outside the 24 h window; reminders stay on WhatsApp and SMS.
4. TikTok and Snapchat need confirmed access before Phase 12 starts; the adapter design already allows the fallbacks.

## Sources

- [WhatsApp Business Platform pricing](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing)
- [Pricing updates for service and utility messages](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing/non-template-messages/)
- [WhatsApp Embedded Signup overview](https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/overview/)
- [WhatsApp solution providers: get started](https://developers.facebook.com/documentation/business-messaging/whatsapp/solution-providers/get-started-for-solution-partners/)
- [WhatsApp Business Platform changelog](https://developers.facebook.com/documentation/business-messaging/whatsapp/changelog/)
- [WhatsApp QR codes and short links](https://developers.facebook.com/documentation/business-messaging/whatsapp/qr-codes)
- [WhatsApp Help Center: How to use click to chat](https://whatsapp.com/faq/en/general/26000030)
- [Messenger Platform and IG Messaging API policy](https://developers.facebook.com/documentation/business-messaging/messenger-platform/policy)
- [Messenger Send API reference](https://developers.facebook.com/docs/messenger-platform/reference/send-api)
- [Human Agent feature](https://developers.facebook.com/docs/features-reference/human-agent)
- [Instagram Messaging overview](https://developers.facebook.com/documentation/business-messaging/instagram-messaging/overview)
- [Instagram Messaging app review for other businesses](https://developers.facebook.com/documentation/business-messaging/instagram-messaging/app-review/apps-for-other-businesses)
- [Lead Ads webhooks integration](https://developers.facebook.com/documentation/ads-commerce/marketing-api/guides/lead-ads/quickstart/webhooks-integration)
- [Retrieving leads](https://developers.facebook.com/documentation/ads-commerce/marketing-api/guides/lead-ads/retrieving)
- [TikTok for Developers: webhooks overview](https://developers.tiktok.com/docs/en/webhooks-overview)
- [TikTok Ads: manage and download leads](https://ads.tiktok.com/help/article/manage-and-download-collected-leads-from-lead-generation?lang=en)
- [TikTok Ads: about API for Business](https://ads.tiktok.com/help/article/marketing-api?lang=en)
- [Snap Marketing API: Lead Generation Ads guide](https://developers.snap.com/marketing-api/Ads-API/lead-generation-ads)
- [Africa's Talking: SMS to DND numbers in Nigeria](https://help.africastalking.com/en/articles/2241664-does-africa-s-talking-support-sending-of-sms-to-dnd-numbers-in-nigeria)
- [Africa's Talking: what you need to build a call center](https://help.africastalking.com/en/articles/2900658-what-you-need-to-build-a-call-center)
- [Twilio: Nigeria SMS guidelines](https://www.twilio.com/en-us/guidelines/ng/sms)
- [Twilio: Nigeria alphanumeric sender ID registration](https://support.twilio.com/hc/en-us/articles/360039841954-Documents-Required-and-Instructions-to-Register-Your-Alphanumeric-Sender-ID-in-Nigeria)
- [Twilio: Nigeria voice pricing](https://www.twilio.com/en-us/voice/pricing/ng)
- [Telnyx: Nigeria phone numbers](https://telnyx.com/phone-numbers/nigeria)
- [Telerivet: Nigeria sender ID and DND compliance](https://www.telerivet.com/blog/nigeria-sms-sender-id-dnd-compliance)
