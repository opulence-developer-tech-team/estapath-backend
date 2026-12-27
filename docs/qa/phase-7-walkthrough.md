**File: `docs/qa/phase-7-walkthrough.md`**

# Phase 7 walkthrough (Performance)

A real user's run through Phase 7 on a phone (390×844, slow 3G) and a desktop (1280×800). The scenarios are in `estapath-frontend/e2e/walkthrough/phase-7.spec.ts`, numbered 90 to 97 after Phase 6. The local stacks run the **fake AI provider**: nothing leaves the machine and nothing is billed. Every scenario makes its own QA reps, buyers, sales, payments and campaigns; the seeded money is read as part of the totals and never touched.

## Scenarios

| # | Scenario | Who |
| --- | --- | --- |
| 90 | Each thing recorded moves its own figure by the right amount, and no other figure: an enquiry, qualified, a visit booked and completed, a sale, a payment recorded, confirmed and partly reversed. The money is compared with Collections and the sale's page; a ₦12,345,678,900 sale | Owner/Admin |
| 91 | Dates (last month, this year, chosen by hand, the wrong way round, a day that doesn't exist); the list behind six figures, its rows counted and added up | Owner/Admin |
| 92 | A buyer moves to another rep: the money moves, the enquiry and the sale stay. A rep sees only their own figures, also by typing a colleague's address | Owner/Admin, sales reps |
| 93 | A campaign's ad spend and what each enquiry cost; the sources and the campaigns each add up to the company | Owner/Admin |
| 94 | Figures typed for a month before Estapath, corrected, compared, and in the activity log; a month Estapath has is refused | Owner/Admin |
| 95 | What became of the AI's suggestions | Owner/Admin |
| 96 | An empty company, another company, and a page that couldn't be read | Owner/Admin, another company |
| 97 | Reading every page changes nothing; labels, names and focus on each | Owner/Admin |

## Results

<!-- results:start -->
<!-- results:end -->

<!-- results-production:start -->
<!-- results-production:end -->
