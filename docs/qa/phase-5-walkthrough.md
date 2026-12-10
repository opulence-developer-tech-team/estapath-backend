**File: `docs/qa/phase-5-walkthrough.md`**

# Phase 5 walkthrough (5a: the AI foundation)

A real user's run through Estapath AI's foundation. The Owner/Admin, a sales rep and another company each take part, on a phone (390×844, slow 3G) and a desktop (1280×800). The scenarios are in `estapath-frontend/e2e/walkthrough/phase-5.spec.ts`, numbered 50–55 after Phase 4.

The local stacks run the **fake AI provider** (`AI_PROVIDER=fake` in `docker-compose.yml`): no call leaves the machine and nothing is billed. Each device works on its own QA estate ("QA AI <device> <run>"). The walkthrough reset removes that estate with its AI suggestions. Seeded estates, sales and payments are only read.

## Scenarios

| # | Scenario | Who |
| --- | --- | --- |
| 50 | Add a QA estate and a plan, approve a first version without the 5a items. The AI tab shows the switch off and disabled, "AI not active: 8 items missing", and each missing item with a link. The API refuses to switch it on (409) with the same list | Owner/Admin |
| 51 | Follow "Add what's included and extra fees": a new draft opens at that section. Fees together with "No extra fees" are refused. Add what's included, tick "No extra fees", answer the six required questions, approve. "AI ready · off", then switch it on | Owner/Admin |
| 52 | Suggest buyer questions: three suggestions marked "Suggested by Estapath AI". Accept one, edit one then accept, reject one. Both accepted questions are in draft version 3, unanswered, and approving it is refused until they are answered. AI usage shows USD 25.00, Claude Haiku 5.5 and the run on this estate | Owner/Admin |
| 53 | Stop offering the only plan: a warning says the AI would stop. Afterwards "AI not active: 1 item missing" with the notice, Suggest is disabled, the API refuses suggestions (409), and the estates list shows the badge | Owner/Admin |
| 54 | The switch is disabled with "Only an Owner or Admin…", and there is no Suggest button. The API refuses switching, suggesting, usage and suggestions (403). AI usage shows no meter | Sales rep |
| 55 | The estate's AI page shows nothing. Its status, impact and suggestions are 404 or an empty list, and so are switching it on and asking for suggestions. Their own AI usage lists nothing of this estate | Another company's owner |

## Verification (7–10 December 2026)

`npm run walkthrough` ran phases 1–5a four times against `estapath-test`, each from the reset. The four passes were:
- the Docker development stack on a phone and on a desktop;
- the production stack (`WALKTHROUGH_MODE=production`) on a phone and on a desktop.

The code is backend 66d4910 and frontend 90ae3ae. Counts come from `walkthrough-results/*.json`, not from the console.

| Phase | Mode | Device | Steps | Passed | Failed | Slowest step |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Development | Phone | 127 | 127 | 0 | 2.2, sign in unverified: 43.3 s |
| 2 | Development | Phone | 76 | 76 | 0 | 14.1, sign in as rep1: 19.4 s |
| 3 | Development | Phone | 113 | 113 | 0 | 33.1, three sign-ins: 34.5 s |
| 4 | Development | Phone | 123 | 123 | 0 | 35.2, a part payment confirmed: 88.7 s |
| 5a | Development | Phone | 36 | 36 | 0 | 53.1, sign in and open the plans: 18.4 s |
| 1 | Development | Desktop | 127 | 127 | 0 | 1b.1, waits for a code to pass 10 minutes: 278.6 s |
| 2 | Development | Desktop | 76 | 76 | 0 | 13.7, approve version 2: 10.1 s |
| 3 | Development | Desktop | 113 | 113 | 0 | 30.1, a buyer and two notes: 11.2 s |
| 4 | Development | Desktop | 123 | 123 | 0 | 36.2, a back-dated sale and its deposit: 70.1 s |
| 5a | Development | Desktop | 36 | 36 | 0 | 50.3, write and approve the first version: 12.6 s |
| 1 | Production | Phone | 127 | 127 | 0 | 2.2: 45.3 s |
| 2 | Production | Phone | 76 | 76 | 0 | 14.1: 19.4 s |
| 3 | Production | Phone | 113 | 113 | 0 | 25.1, three sign-ins: 30.2 s |
| 4 | Production | Phone | 123 | 123 | 0 | 36.2: 83.2 s |
| 5a | Production | Phone | 36 | 36 | 0 | 54.1, a rep opens the AI tab: 18.4 s |
| 1 | Production | Desktop | 127 | 127 | 0 | 1b.1 (the 10-minute wait): 183.5 s |
| 2 | Production | Desktop | 76 | 76 | 0 | 12.7, stop offering a plan: 12.6 s |
| 3 | Production | Desktop | 113 | 113 | 0 | 20.5, add and assign a buyer: 13.7 s |
| 4 | Production | Desktop | 123 | 123 | 0 | 36.2: 73.0 s |
| 5a | Production | Desktop | 36 | 36 | 0 | 50.3: 13.5 s |

In total, 1,900 steps passed and none failed.

**Interruptions.** The laptop restarted on 7 December, during the first development pass, and switched off on 10 December, during the last production pass. Each interrupted pass was run again in full from the reset; the table has only complete passes. After the restart, `docker compose logs --since` returned nothing for containers started before it. The walkthrough could not read its emails until the containers were recreated (RUNBOOK §11).

**Failures found on the way:**
- **Phase 2, 9.5.** The step expected four estate sections. 5a adds "Estapath AI", and the step now expects five (fe 90ae3ae). This was not an app bug.
- **Phase 5a, 50.4 and 50.6** (first try). The step expected "2 items missing". The count is each missing detail (2 for what's included and fees, 6 questions), as the backend tests set out, so the step now expects 8 (fe d0cfb8b).

**The seeded money is unchanged.** The read-only snapshot covers the seeded buyers' sales, accounts, instalments, schedules, `SEED-` payments, their events and ledger entries. It was taken before the runs and after all of them (the e2e runs, the four passes and the design shots). The overall digest was `d5698646c2c58b07` both times, the same as after UI-M Part 2. No ledger entry on a seeded sale came from a non-seeded payment.

## Design shots (Phase 5a)

`WALKTHROUGH_MODE=production DESIGN_SET=5a DESIGN_SHOTS=after npx playwright test -c e2e/design/design.config.ts`, on the production stack. The shots are in [docs/design/5a/after/](../design/5a/after/), for phone, tablet and desktop:

1. The gate: Palm Grove (seeded, missing items) on its Estapath AI tab.
2. The estates list with each estate's AI badge.
3. The switch on, with three suggestions to accept, edit or reject.
4. A suggestion being edited.
5. The property-information editor opened from a missing item's link, at "What's included" and "Extra fees".
6. Settings → AI usage.
7. Platform admin → Organisations, with each company's AI spend and the AI allowance button.
8. Platform admin → Health, with the platform cap.

Every check is at 0 on all three sizes: axe WCAG 2.1 A/AA, "e.g." placeholders and clipped figures; on the phone also 48 px touch targets and nothing under the FAB. The check files are `axe.json`, `placeholders.json`, `clipped.json`, `touchTargets.json` and `underFab.json`. The first run found one problem: the AI usage totals were not a valid definition list. It was fixed (fe d0cfb8b).

## Results

<!-- results:start -->
_Generated by `npm run walkthrough` on 2026-12-07 10:55 UTC._

### Phone (390×844, slow 3G)

36 steps: 36 passed, 0 failed, 0 with no screen.

#### 50. Estapath AI can't be switched on while information is missing (Owner/Admin)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 50.1 | Sign in and add a QA estate | The new estate's page | As expected. | ✅ pass |
| 50.2 | Add a payment plan: outright | Listed under Payment plans | As expected. | ✅ pass |
| 50.3 | Write and approve the first version: price, plan, title, inspection, location | Approved version 1 | As expected. | ✅ pass |
| 50.4 | Open the estate's Estapath AI tab | Switch off and disabled; AI not active: 8 items missing (2 for what's included and fees, 6 questions) | As expected. | ✅ pass |
| 50.5 | Read what the AI needs | What's included and fees, and the six buyer questions, marked Missing with links | As expected. | ✅ pass |
| 50.6 | Ask the API to switch it on anyway | Refused (409) with the same missing items | 409: Estapath AI can't be switched on for QA AI phone mxd3vdog yet: 8 items are missing from its approved property information. | ✅ pass |

[Screenshot 50.6](screenshots/phase-5/phone/50-ai-refused.png)

#### 51. Fill the missing items from the AI's links and switch Estapath AI on (Owner/Admin)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 51.1 | Sign in and open the estate's Estapath AI tab | 8 items missing | As expected. | ✅ pass |
| 51.2 | Follow Add what's included and extra fees | A new draft opens at What's included | As expected. | ✅ pass |
| 51.3 | Tick No extra fees together with a fee | Refused: fees or the tick, not both | Message: Remove the extra fees, or untick "No extra fees". | ✅ pass |
| 51.4 | Add what's included, keep No extra fees, answer the six questions; save | Draft version 2 saved | As expected. | ✅ pass |
| 51.5 | Review and approve version 2 | Approved version 2 lists what's included and no extra fees | As expected. | ✅ pass |
| 51.6 | Back on the AI tab | AI ready · off; the switch can be used; every item Done | As expected. | ✅ pass |
| 51.7 | Switch Estapath AI on | On; the violet AI ready badge in the estate's header | As expected. | ✅ pass |

[Screenshot 51.7](screenshots/phase-5/phone/51-ai-on.png)

#### 52. Suggest buyer questions: accept, edit and reject, then AI usage (Owner/Admin)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 52.1 | Sign in and open the estate's Estapath AI tab | AI on | As expected. | ✅ pass |
| 52.2 | Ask for buyer questions | Three suggestions, each marked Suggested by Estapath AI | As expected. | ✅ pass |
| 52.3 | Accept the first | Added to the draft; two left | As expected. | ✅ pass |
| 52.4 | Edit the next, then save and accept | One left | As expected. | ✅ pass |
| 52.5 | Reject the last | Nothing waiting | As expected. | ✅ pass |
| 52.6 | Open the draft | The two accepted questions are in draft version 3, unanswered | As expected. | ✅ pass |
| 52.7 | Try to approve it unanswered | Refused: answer the questions first | Message: 2 questions have no answer yet. Answer them before approving. | ✅ pass |
| 52.8 | Open AI usage | This month's spend of USD 25.00, the model per task, and the run on this estate | As expected. | ✅ pass |

[Screenshot 52.8](screenshots/phase-5/phone/52-ai-usage.png)

#### 53. Stop offering the only plan: warned first, then Estapath AI is inactive (Owner/Admin)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 53.1 | Sign in and open the estate's payment plans | The plan is on offer | As expected. | ✅ pass |
| 53.2 | Stop offering it | A warning says the AI would stop; after it, Not offered | Warning: Estapath AI would stop working on this estate: "QA Outright" is listed in its approved information, so it would be missing price and payment plans. Continue? | ✅ pass |
| 53.3 | Open the AI tab | On but not active: 1 item missing, with the notice | As expected. | ✅ pass |
| 53.4 | Ask the API for suggestions anyway | Refused (409); nothing sent to the AI | 409: Estapath AI isn't active for QA AI phone mxd3vdog: 1 item missing. A person handles it until the information is complete. | ✅ pass |
| 53.5 | Estates list | The estate's card shows AI not active | As expected. | ✅ pass |

[Screenshot 53.5](screenshots/phase-5/phone/53-ai-inactive.png)

#### 54. A sales rep sees Estapath AI's state but can't change it

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 54.1 | Sign in as a rep and open the estate's AI tab | The switch is disabled with a note | As expected. | ✅ pass |
| 54.2 | Switch it off through the API | Refused (403) | As expected. | ✅ pass |
| 54.3 | Ask for suggestions through the API | Refused (403) | As expected. | ✅ pass |
| 54.4 | Read AI usage through the API | Refused (403) | As expected. | ✅ pass |
| 54.5 | Look for AI usage in the menu | Not offered to a rep | As expected. | ✅ pass |

[Screenshot 54.5](screenshots/phase-5/phone/54-rep-ai.png)

#### 55. Another company's owner sees none of this estate's AI

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 55.1 | Sign in as Second Homes' owner | Their dashboard | As expected. | ✅ pass |
| 55.2 | Open the estate's AI by its address | Not found | As expected. | ✅ pass |
| 55.3 | Read its AI status, impact and suggestions through the API | 404, 404 and an empty list | As expected. | ✅ pass |
| 55.4 | Switch it on and ask for suggestions through the API | 404 both times | As expected. | ✅ pass |
| 55.5 | Open their own AI usage | Their own allowance; no run on the QA estate | As expected. | ✅ pass |

[Screenshot 55.5](screenshots/phase-5/phone/55-other-company-ai.png)

### Desktop (1280×800)

36 steps: 36 passed, 0 failed, 0 with no screen.

#### 50. Estapath AI can't be switched on while information is missing (Owner/Admin)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 50.1 | Sign in and add a QA estate | The new estate's page | As expected. | ✅ pass |
| 50.2 | Add a payment plan: outright | Listed under Payment plans | As expected. | ✅ pass |
| 50.3 | Write and approve the first version: price, plan, title, inspection, location | Approved version 1 | As expected. | ✅ pass |
| 50.4 | Open the estate's Estapath AI tab | Switch off and disabled; AI not active: 8 items missing (2 for what's included and fees, 6 questions) | As expected. | ✅ pass |
| 50.5 | Read what the AI needs | What's included and fees, and the six buyer questions, marked Missing with links | As expected. | ✅ pass |
| 50.6 | Ask the API to switch it on anyway | Refused (409) with the same missing items | 409: Estapath AI can't be switched on for QA AI desktop mxd5kdwq yet: 8 items are missing from its approved property information. | ✅ pass |

[Screenshot 50.6](screenshots/phase-5/desktop/50-ai-refused.png)

#### 51. Fill the missing items from the AI's links and switch Estapath AI on (Owner/Admin)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 51.1 | Sign in and open the estate's Estapath AI tab | 8 items missing | As expected. | ✅ pass |
| 51.2 | Follow Add what's included and extra fees | A new draft opens at What's included | As expected. | ✅ pass |
| 51.3 | Tick No extra fees together with a fee | Refused: fees or the tick, not both | Message: Remove the extra fees, or untick "No extra fees". | ✅ pass |
| 51.4 | Add what's included, keep No extra fees, answer the six questions; save | Draft version 2 saved | As expected. | ✅ pass |
| 51.5 | Review and approve version 2 | Approved version 2 lists what's included and no extra fees | As expected. | ✅ pass |
| 51.6 | Back on the AI tab | AI ready · off; the switch can be used; every item Done | As expected. | ✅ pass |
| 51.7 | Switch Estapath AI on | On; the violet AI ready badge in the estate's header | As expected. | ✅ pass |

[Screenshot 51.7](screenshots/phase-5/desktop/51-ai-on.png)

#### 52. Suggest buyer questions: accept, edit and reject, then AI usage (Owner/Admin)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 52.1 | Sign in and open the estate's Estapath AI tab | AI on | As expected. | ✅ pass |
| 52.2 | Ask for buyer questions | Three suggestions, each marked Suggested by Estapath AI | As expected. | ✅ pass |
| 52.3 | Accept the first | Added to the draft; two left | As expected. | ✅ pass |
| 52.4 | Edit the next, then save and accept | One left | As expected. | ✅ pass |
| 52.5 | Reject the last | Nothing waiting | As expected. | ✅ pass |
| 52.6 | Open the draft | The two accepted questions are in draft version 3, unanswered | As expected. | ✅ pass |
| 52.7 | Try to approve it unanswered | Refused: answer the questions first | Message: 2 questions have no answer yet. Answer them before approving. | ✅ pass |
| 52.8 | Open AI usage | This month's spend of USD 25.00, the model per task, and the run on this estate | As expected. | ✅ pass |

[Screenshot 52.8](screenshots/phase-5/desktop/52-ai-usage.png)

#### 53. Stop offering the only plan: warned first, then Estapath AI is inactive (Owner/Admin)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 53.1 | Sign in and open the estate's payment plans | The plan is on offer | As expected. | ✅ pass |
| 53.2 | Stop offering it | A warning says the AI would stop; after it, Not offered | Warning: Estapath AI would stop working on this estate: "QA Outright" is listed in its approved information, so it would be missing price and payment plans. Continue? | ✅ pass |
| 53.3 | Open the AI tab | On but not active: 1 item missing, with the notice | As expected. | ✅ pass |
| 53.4 | Ask the API for suggestions anyway | Refused (409); nothing sent to the AI | 409: Estapath AI isn't active for QA AI desktop mxd5kdwq: 1 item missing. A person handles it until the information is complete. | ✅ pass |
| 53.5 | Estates list | The estate's card shows AI not active | As expected. | ✅ pass |

[Screenshot 53.5](screenshots/phase-5/desktop/53-ai-inactive.png)

#### 54. A sales rep sees Estapath AI's state but can't change it

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 54.1 | Sign in as a rep and open the estate's AI tab | The switch is disabled with a note | As expected. | ✅ pass |
| 54.2 | Switch it off through the API | Refused (403) | As expected. | ✅ pass |
| 54.3 | Ask for suggestions through the API | Refused (403) | As expected. | ✅ pass |
| 54.4 | Read AI usage through the API | Refused (403) | As expected. | ✅ pass |
| 54.5 | Look for AI usage in the menu | Not offered to a rep | As expected. | ✅ pass |

[Screenshot 54.5](screenshots/phase-5/desktop/54-rep-ai.png)

#### 55. Another company's owner sees none of this estate's AI

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 55.1 | Sign in as Second Homes' owner | Their dashboard | As expected. | ✅ pass |
| 55.2 | Open the estate's AI by its address | Not found | As expected. | ✅ pass |
| 55.3 | Read its AI status, impact and suggestions through the API | 404, 404 and an empty list | As expected. | ✅ pass |
| 55.4 | Switch it on and ask for suggestions through the API | 404 both times | As expected. | ✅ pass |
| 55.5 | Open their own AI usage | Their own allowance; no run on the QA estate | As expected. | ✅ pass |

[Screenshot 55.5](screenshots/phase-5/desktop/55-other-company-ai.png)

<!-- results:end -->

## Bugs found

## Questions


<!-- results-production:start -->
_Generated by `WALKTHROUGH_MODE=production npm run walkthrough` on 2026-12-10 16:11 UTC._

### Phone (390×844, slow 3G), production mode

36 steps: 36 passed, 0 failed, 0 with no screen.

#### 50. Estapath AI can't be switched on while information is missing (Owner/Admin)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 50.1 | Sign in and add a QA estate | The new estate's page | As expected. | ✅ pass |
| 50.2 | Add a payment plan: outright | Listed under Payment plans | As expected. | ✅ pass |
| 50.3 | Write and approve the first version: price, plan, title, inspection, location | Approved version 1 | As expected. | ✅ pass |
| 50.4 | Open the estate's Estapath AI tab | Switch off and disabled; AI not active: 8 items missing (2 for what's included and fees, 6 questions) | As expected. | ✅ pass |
| 50.5 | Read what the AI needs | What's included and fees, and the six buyer questions, marked Missing with links | As expected. | ✅ pass |
| 50.6 | Ask the API to switch it on anyway | Refused (409) with the same missing items | 409: Estapath AI can't be switched on for QA AI phone-production mxd7seoq yet: 8 items are missing from its approved property information. | ✅ pass |

[Screenshot 50.6](screenshots/phase-5/phone-production/50-ai-refused.png)

#### 51. Fill the missing items from the AI's links and switch Estapath AI on (Owner/Admin)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 51.1 | Sign in and open the estate's Estapath AI tab | 8 items missing | As expected. | ✅ pass |
| 51.2 | Follow Add what's included and extra fees | A new draft opens at What's included | As expected. | ✅ pass |
| 51.3 | Tick No extra fees together with a fee | Refused: fees or the tick, not both | Message: Remove the extra fees, or untick "No extra fees". | ✅ pass |
| 51.4 | Add what's included, keep No extra fees, answer the six questions; save | Draft version 2 saved | As expected. | ✅ pass |
| 51.5 | Review and approve version 2 | Approved version 2 lists what's included and no extra fees | As expected. | ✅ pass |
| 51.6 | Back on the AI tab | AI ready · off; the switch can be used; every item Done | As expected. | ✅ pass |
| 51.7 | Switch Estapath AI on | On; the violet AI ready badge in the estate's header | As expected. | ✅ pass |

[Screenshot 51.7](screenshots/phase-5/phone-production/51-ai-on.png)

#### 52. Suggest buyer questions: accept, edit and reject, then AI usage (Owner/Admin)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 52.1 | Sign in and open the estate's Estapath AI tab | AI on | As expected. | ✅ pass |
| 52.2 | Ask for buyer questions | Three suggestions, each marked Suggested by Estapath AI | As expected. | ✅ pass |
| 52.3 | Accept the first | Added to the draft; two left | As expected. | ✅ pass |
| 52.4 | Edit the next, then save and accept | One left | As expected. | ✅ pass |
| 52.5 | Reject the last | Nothing waiting | As expected. | ✅ pass |
| 52.6 | Open the draft | The two accepted questions are in draft version 3, unanswered | As expected. | ✅ pass |
| 52.7 | Try to approve it unanswered | Refused: answer the questions first | Message: 2 questions have no answer yet. Answer them before approving. | ✅ pass |
| 52.8 | Open AI usage | This month's spend of USD 25.00, the model per task, and the run on this estate | As expected. | ✅ pass |

[Screenshot 52.8](screenshots/phase-5/phone-production/52-ai-usage.png)

#### 53. Stop offering the only plan: warned first, then Estapath AI is inactive (Owner/Admin)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 53.1 | Sign in and open the estate's payment plans | The plan is on offer | As expected. | ✅ pass |
| 53.2 | Stop offering it | A warning says the AI would stop; after it, Not offered | Warning: Estapath AI would stop working on this estate: "QA Outright" is listed in its approved information, so it would be missing price and payment plans. Continue? | ✅ pass |
| 53.3 | Open the AI tab | On but not active: 1 item missing, with the notice | As expected. | ✅ pass |
| 53.4 | Ask the API for suggestions anyway | Refused (409); nothing sent to the AI | 409: Estapath AI isn't active for QA AI phone-production mxd7seoq: 1 item missing. A person handles it until the information is complete. | ✅ pass |
| 53.5 | Estates list | The estate's card shows AI not active | As expected. | ✅ pass |

[Screenshot 53.5](screenshots/phase-5/phone-production/53-ai-inactive.png)

#### 54. A sales rep sees Estapath AI's state but can't change it

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 54.1 | Sign in as a rep and open the estate's AI tab | The switch is disabled with a note | As expected. | ✅ pass |
| 54.2 | Switch it off through the API | Refused (403) | As expected. | ✅ pass |
| 54.3 | Ask for suggestions through the API | Refused (403) | As expected. | ✅ pass |
| 54.4 | Read AI usage through the API | Refused (403) | As expected. | ✅ pass |
| 54.5 | Look for AI usage in the menu | Not offered to a rep | As expected. | ✅ pass |

[Screenshot 54.5](screenshots/phase-5/phone-production/54-rep-ai.png)

#### 55. Another company's owner sees none of this estate's AI

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 55.1 | Sign in as Second Homes' owner | Their dashboard | As expected. | ✅ pass |
| 55.2 | Open the estate's AI by its address | Not found | As expected. | ✅ pass |
| 55.3 | Read its AI status, impact and suggestions through the API | 404, 404 and an empty list | As expected. | ✅ pass |
| 55.4 | Switch it on and ask for suggestions through the API | 404 both times | As expected. | ✅ pass |
| 55.5 | Open their own AI usage | Their own allowance; no run on the QA estate | As expected. | ✅ pass |

[Screenshot 55.5](screenshots/phase-5/phone-production/55-other-company-ai.png)

### Desktop (1280×800), production mode

36 steps: 36 passed, 0 failed, 0 with no screen.

#### 50. Estapath AI can't be switched on while information is missing (Owner/Admin)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 50.1 | Sign in and add a QA estate | The new estate's page | As expected. | ✅ pass |
| 50.2 | Add a payment plan: outright | Listed under Payment plans | As expected. | ✅ pass |
| 50.3 | Write and approve the first version: price, plan, title, inspection, location | Approved version 1 | As expected. | ✅ pass |
| 50.4 | Open the estate's Estapath AI tab | Switch off and disabled; AI not active: 8 items missing (2 for what's included and fees, 6 questions) | As expected. | ✅ pass |
| 50.5 | Read what the AI needs | What's included and fees, and the six buyer questions, marked Missing with links | As expected. | ✅ pass |
| 50.6 | Ask the API to switch it on anyway | Refused (409) with the same missing items | 409: Estapath AI can't be switched on for QA AI desktop-production mxhr5lov yet: 8 items are missing from its approved property information. | ✅ pass |

[Screenshot 50.6](screenshots/phase-5/desktop-production/50-ai-refused.png)

#### 51. Fill the missing items from the AI's links and switch Estapath AI on (Owner/Admin)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 51.1 | Sign in and open the estate's Estapath AI tab | 8 items missing | As expected. | ✅ pass |
| 51.2 | Follow Add what's included and extra fees | A new draft opens at What's included | As expected. | ✅ pass |
| 51.3 | Tick No extra fees together with a fee | Refused: fees or the tick, not both | Message: Remove the extra fees, or untick "No extra fees". | ✅ pass |
| 51.4 | Add what's included, keep No extra fees, answer the six questions; save | Draft version 2 saved | As expected. | ✅ pass |
| 51.5 | Review and approve version 2 | Approved version 2 lists what's included and no extra fees | As expected. | ✅ pass |
| 51.6 | Back on the AI tab | AI ready · off; the switch can be used; every item Done | As expected. | ✅ pass |
| 51.7 | Switch Estapath AI on | On; the violet AI ready badge in the estate's header | As expected. | ✅ pass |

[Screenshot 51.7](screenshots/phase-5/desktop-production/51-ai-on.png)

#### 52. Suggest buyer questions: accept, edit and reject, then AI usage (Owner/Admin)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 52.1 | Sign in and open the estate's Estapath AI tab | AI on | As expected. | ✅ pass |
| 52.2 | Ask for buyer questions | Three suggestions, each marked Suggested by Estapath AI | As expected. | ✅ pass |
| 52.3 | Accept the first | Added to the draft; two left | As expected. | ✅ pass |
| 52.4 | Edit the next, then save and accept | One left | As expected. | ✅ pass |
| 52.5 | Reject the last | Nothing waiting | As expected. | ✅ pass |
| 52.6 | Open the draft | The two accepted questions are in draft version 3, unanswered | As expected. | ✅ pass |
| 52.7 | Try to approve it unanswered | Refused: answer the questions first | Message: 2 questions have no answer yet. Answer them before approving. | ✅ pass |
| 52.8 | Open AI usage | This month's spend of USD 25.00, the model per task, and the run on this estate | As expected. | ✅ pass |

[Screenshot 52.8](screenshots/phase-5/desktop-production/52-ai-usage.png)

#### 53. Stop offering the only plan: warned first, then Estapath AI is inactive (Owner/Admin)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 53.1 | Sign in and open the estate's payment plans | The plan is on offer | As expected. | ✅ pass |
| 53.2 | Stop offering it | A warning says the AI would stop; after it, Not offered | Warning: Estapath AI would stop working on this estate: "QA Outright" is listed in its approved information, so it would be missing price and payment plans. Continue? | ✅ pass |
| 53.3 | Open the AI tab | On but not active: 1 item missing, with the notice | As expected. | ✅ pass |
| 53.4 | Ask the API for suggestions anyway | Refused (409); nothing sent to the AI | 409: Estapath AI isn't active for QA AI desktop-production mxhr5lov: 1 item missing. A person handles it until the information is complete. | ✅ pass |
| 53.5 | Estates list | The estate's card shows AI not active | As expected. | ✅ pass |

[Screenshot 53.5](screenshots/phase-5/desktop-production/53-ai-inactive.png)

#### 54. A sales rep sees Estapath AI's state but can't change it

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 54.1 | Sign in as a rep and open the estate's AI tab | The switch is disabled with a note | As expected. | ✅ pass |
| 54.2 | Switch it off through the API | Refused (403) | As expected. | ✅ pass |
| 54.3 | Ask for suggestions through the API | Refused (403) | As expected. | ✅ pass |
| 54.4 | Read AI usage through the API | Refused (403) | As expected. | ✅ pass |
| 54.5 | Look for AI usage in the menu | Not offered to a rep | As expected. | ✅ pass |

[Screenshot 54.5](screenshots/phase-5/desktop-production/54-rep-ai.png)

#### 55. Another company's owner sees none of this estate's AI

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 55.1 | Sign in as Second Homes' owner | Their dashboard | As expected. | ✅ pass |
| 55.2 | Open the estate's AI by its address | Not found | As expected. | ✅ pass |
| 55.3 | Read its AI status, impact and suggestions through the API | 404, 404 and an empty list | As expected. | ✅ pass |
| 55.4 | Switch it on and ask for suggestions through the API | 404 both times | As expected. | ✅ pass |
| 55.5 | Open their own AI usage | Their own allowance; no run on the QA estate | As expected. | ✅ pass |

[Screenshot 55.5](screenshots/phase-5/desktop-production/55-other-company-ai.png)

<!-- results-production:end -->
