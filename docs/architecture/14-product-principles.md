**File:** `estapath-backend/docs/architecture/14-product-principles.md`

# 14. Product principles

Written 24 December 2026. **Design document: waiting for the owner's approval.** Nothing uses it until it is approved.

## 0. What this is, and what it is not

**What it is.** Estapath's product principles, written as plain product rules. Each rule names the Bible passages it is drawn from. It is for the people who build Estapath: when a design question has no rule in the spec, these say which way to lean.

**What it is not.** It is not scripture in the product. No verse, reference or religious wording goes into:
- the UI, emails or any text a buyer or developer reads;
- AI prompts or AI output;
- seed data, sample files or test data;
- marketing text.

Estapath is not a religious app. It serves customers of every belief, and the rules below stand on their own as plain business rules. A test or review that finds a verse or reference in any of those places is a bug.

**Translation.** Every passage is quoted from the **World English Bible (WEB)**, which is in the public domain. The text is from the 2020 stable edition published by eBible.org (its copyright page: "The World English Bible is in the Public Domain"; "This is the 2020 stable text edition of the World English Bible").

**How each passage was checked** (24 December 2026):
- Each verse was read on eBible.org's WEB chapter page (the URL is given with each principle). The quotes below are copied from those pages, with only the verse numbers and footnote marks left out.
- Each verse was also compared with bible-api.com (`?translation=web`). That site serves an **earlier edition** of the WEB: 29 verses differ in small wording (for example Micah 6:11 reads "Shall I be pure with dishonest scales" there, "Shall I tolerate dishonest scales" on eBible.org; Proverbs 18:13 "He who gives answer" against "He who answers"). No difference changes a passage's meaning. The 2020 edition is quoted.
- Every passage was read with the verses around it (named under "Context"). Where a rule is our application and not what the passage directly says, it says **"applied to Estapath"**.
- No passage is quoted from memory. Every source opened; none had to be left out.

## 1. The principles

### 1. The figure shown is the true figure

**Rule.** Every amount, balance and status Estapath shows is exactly what the records say, worked out the same way for everyone, never rounded, padded or guessed.

**Passages** (https://ebible.org/eng-web/LEV19.htm, DEU25.htm, PRO11.htm, AMO08.htm, MIC06.htm):

> “ ‘You shall do no unrighteousness in judgment, in measures of length, of weight, or of quantity. You shall have just balances, just weights, a just ephah, and a just hin. I am Yahweh your God, who brought you out of the land of Egypt. (Leviticus 19:35-36)

> You shall not have in your bag diverse weights, one heavy and one light. You shall not have in your house diverse measures, one large and one small. You shall have a perfect and just weight. You shall have a perfect and just measure, that your days may be long in the land which Yahweh your God gives you. (Deuteronomy 25:13-15)

> A false balance is an abomination to Yahweh, but accurate weights are his delight. (Proverbs 11:1)

> saying, ‘When will the new moon be gone, that we may sell grain? And the Sabbath, that we may market wheat, making the ephah small, and the shekel large, and dealing falsely with balances of deceit; (Amos 8:5)

> Shall I tolerate dishonest scales, and a bag of deceitful weights? (Micah 6:11)

**Context.** Leviticus 19 and Deuteronomy 25 are laws for trade; "diverse weights, one heavy and one light" is one weight for buying and another for selling. Amos 8:4-6 is spoken against traders who "swallow up the needy" by shrinking the measure and raising the price. The passages are about the measure itself being honest. Applied to Estapath: our measures are the ledger and the figures we compute from it.

**What Estapath already does:**
- Money is integer minor units, never floating point (spec §8, §8a item 7; `src/utils/money.ts`).
- Balances, credit and overdue figures come only from the append-only ledger, by one set of rules for every sale, and can be rebuilt as of any past date (spec §8; `04-ledger-worked-examples.md`; `src/ledger`).
- A payment's status is derived from its events, never typed in (spec §8 PaymentEvent).
- Pending payments never count as paid (04 §2), and reports never add different currencies (spec §2a).
- The AI never computes money: the import and receipt tasks return text, and code parses it and checks it against its source (09 §9.3, 11 §5).

**Gap (proposal only).** None found in the money code. For the AI: every figure in an AI summary must appear in its source text, checked by code (13 §6.1).

### 2. Know the state of the business, and keep working at it

**Rule.** The developer always knows exactly where every buyer and every naira stands, and every lead is followed up, including those who don't look promising yet.

**Passages** (https://ebible.org/eng-web/PRO27.htm, PRO21.htm, ECC11.htm):

> Know well the state of your flocks, and pay attention to your herds, (Proverbs 27:23)

> The plans of the diligent surely lead to profit; and everyone who is hasty surely rushes to poverty. (Proverbs 21:5)

> In the morning sow your seed, and in the evening don’t withhold your hand; for you don’t know which will prosper, whether this or that, or whether they both will be equally good. (Ecclesiastes 11:6)

**Context.** Proverbs 27:23-27 is advice to a herder to watch his own stock "for riches are not forever" (27:24). Ecclesiastes 11:1-6 is about working without knowing which effort will succeed. Applied to Estapath: the herd is the buyer list and the collections; "you don't know which will prosper" is the reason not to discard buyers who seem unlikely.

**What Estapath already does:**
- The collections page and dashboard: collected this month, overdue, due in 7 and 30 days, overdue buyers (spec §7 item 12; P4-S4).
- The qualifying principle: buyers who aren't ready are followed up, not discarded (spec §15 item 11).
- Next action and date on every buyer (spec §7 item 3); the daily action list is Phase 6.

**Gap (proposal only).** Phase 6's daily list should include buyers with no next action at all, so none is forgotten.

### 3. Count the cost before committing

**Rule.** Before anything that commits money, records or AI spend, Estapath shows what it will do and what it will cost, and asks first.

**Passage** (https://ebible.org/eng-web/LUK14.htm):

> For which of you, desiring to build a tower, doesn’t first sit down and count the cost, to see if he has enough to complete it? Or perhaps, when he has laid a foundation and isn’t able to finish, everyone who sees begins to mock him, saying, ‘This man began to build and wasn’t able to finish.’ (Luke 14:28-30)

**Context.** Luke 14:25-33 is about the cost of following Jesus; the builder and the king (14:31-32) are illustrations of thinking a commitment through before starting. The rule is applied to Estapath; the passage itself is not about software or business.

**What Estapath already does:**
- A sale shows its whole schedule before it is saved (P4-S2).
- An import runs a dry run with the real ledger operations and shows the totals before anyone confirms (09 §6).
- The AI allowance warns at 80% and stops with a clear message at 100%; a photo import asks before it would pass the allowance (spec §15 item 3; RUNBOOK §12).

**Gap (proposal only).** A long chat import should say before reading it that only its most recent part will be read by the AI, and which dates that covers (13 §6.7; the approved design reads only the most recent 60,000 characters, with a word check of every message).

### 4. Records that last

**Rule.** What happened is recorded once, kept, and never quietly changed; a correction is a new record that points to the old one.

**Passage** (https://ebible.org/eng-web/JER32.htm):

> I signed the deed, sealed it, called witnesses, and weighed the money in the balances to him. So I took the deed of the purchase, both that which was sealed, containing the terms and conditions, and that which was open; and I delivered the deed of the purchase to Baruch the son of Neriah, the son of Mahseiah, in the presence of Hanamel my uncle’s son, and in the presence of the witnesses who signed the deed of the purchase, before all the Jews who sat in the court of the guard. “I commanded Baruch before them, saying, Yahweh of Armies, the God of Israel, says: ‘Take these deeds, this deed of the purchase which is sealed, and this deed which is open, and put them in an earthen vessel, that they may last many days.’ (Jeremiah 32:10-14)

**Context.** Jeremiah buys a field during a siege (32:6-15). The purchase is signed, witnessed and kept in two copies, sealed and open, "that they may last many days", as a sign that "houses and fields and vineyards will yet again be bought in this land" (32:15). It is a land purchase recorded so it can be proved later, which is close to what Estapath keeps for a developer, but the rule below is still our application.

**What Estapath already does:**
- Payments, payment events, ledger entries, instalments and schedule versions are append-only; corrections are new records (spec §8, §8a item 2; `src/plugins`).
- The audit log of every change and AI action (spec §7 item 14).
- The database user cannot remove history (12 §2), and imported money keeps a trace to its cell (`importRef`, 09 §2).

**Gap (proposal only).** The nightly backup copy outside Atlas (12 §8, hosting plan) is still to be built in Phase 8.

### 5. Trustworthy people handle money, and small things are done faithfully

**Rule.** Only the people allowed to touch money can, a second person can be required to verify, and small amounts get the same care as large ones.

**Passages** (https://ebible.org/eng-web/NEH13.htm, LUK16.htm):

> I made treasurers over the treasuries, Shelemiah the priest, and Zadok the scribe, and of the Levites, Pedaiah: and next to them was Hanan the son of Zaccur, the son of Mattaniah; for they were counted faithful, and their business was to distribute to their brothers. (Nehemiah 13:13)

> He who is faithful in a very little is faithful also in much. He who is dishonest in a very little is also dishonest in much. (Luke 16:10)

**Context.** In Nehemiah 13:10-14 the Levites' portions had not been paid, so Nehemiah puts people "counted faithful" in charge of the stores and of sharing them out. Luke 16:10-12 follows the parable of the dishonest manager and is about faithfulness with what belongs to another. Applied to Estapath: permissions and verification are how a developer puts trusted people in charge of money.

**What Estapath already does:**
- Roles and permissions: only Owner/Admin, or reps given the permission, record or verify payments (Phase 1; spec §7 item 10).
- "Require a different person to verify" (Q22), applied to imported and receipt payments too (09 §14, 11 §2).
- Least-privilege database users (12) and rep scope on every buyer route.
- Every kobo is counted: allocations sum exactly to the payment, and credit is never lost (spec §7 item 11).

**Gap (proposal only).** None for 5d.

### 6. See for yourself before you speak or act

**Rule.** Nothing is decided on someone's word or the AI's reading alone: a person checks the source first.

**Passages** (https://ebible.org/eng-web/NEH02.htm, PRO18.htm):

> I went out by night by the valley gate toward the jackal’s well, then to the dung gate; and I inspected the walls of Jerusalem, which were broken down, and its gates were consumed with fire. Then I went on to the spring gate and to the king’s pool, but there was no place for the animal that was under me to pass. Then I went up in the night by the brook and inspected the wall; and I turned back, and entered by the valley gate, and so returned. The rulers didn’t know where I went, or what I did. I had not as yet told it to the Jews, nor to the priests, nor to the nobles, nor to the rulers, nor to the rest who did the work. Then I said to them, “You see the bad situation that we are in, how Jerusalem lies waste, and its gates are burned with fire. Come, let’s build up the wall of Jerusalem, that we won’t be disgraced.” (Nehemiah 2:13-17)

> He who answers before he hears, that is folly and shame to him. (Proverbs 18:13)

**Context.** Nehemiah inspects the walls himself, at night, before telling anyone his plan (2:11-18). Proverbs 18:13 is about answering before hearing a matter out. Applied to Estapath: the "walls" are the bank statement and the source text.

**What Estapath already does:**
- A receipt is not proof of payment: a payment is confirmed only after a person checks the bank (spec §5 rule 8; 11 §2).
- Every AI suggestion is decided by a person, with its source shown (spec §5 rule 3; 5a).
- The import's review and dry run before confirming (09 §5-6).

**Gap (proposal only).** None.

### 7. Plain, honest speech, and no pressure

**Rule.** Estapath and its AI say plainly what is known and what isn't, never overstate, and never push a buyer.

**Passage** (https://ebible.org/eng-web/MAT05.htm):

> But let your ‘Yes’ be ‘Yes’ and your ‘No’ be ‘No.’ Whatever is more than these is of the evil one. (Matthew 5:37)

**Context.** Matthew 5:33-37 is about oaths: rather than swearing to back up a promise, speak so plainly that no oath is needed. Applied to Estapath: plain statements with nothing added to make them sound surer, and no pressure.

**What Estapath already does:**
- "Reassure, never pressure", and saying clearly when the AI doesn't know (spec §4).
- The AI is honest about being an AI (spec §5 rule 6), states facts only from approved information (rule 1), and never offers unapproved discounts or promises (rule 2).
- Plain words in every message (CLAUDE.md).

**Gap (proposal only).** Phase 6's drafted messages should be checked against a short list of pressure phrases ("last chance", "only today", a countdown); none is in the playbook yet.

### 8. Pay what is owed, and keep promises

**Rule.** Money owed to a buyer (credit, a refund) is shown and never forgotten, and what Estapath tells a buyer it will do, it does.

**Passages** (https://ebible.org/eng-web/PRO03.htm, LEV19.htm, ECC05.htm):

> Don’t withhold good from those to whom it is due, when it is in the power of your hand to do it. Don’t say to your neighbor, “Go, and come again; tomorrow I will give it to you,” when you have it by you. (Proverbs 3:27-28)

> “ ‘You shall not oppress your neighbor, nor rob him. “ ‘The wages of a hired servant shall not remain with you all night until the morning. (Leviticus 19:13)

> When you vow a vow to God, don’t defer to pay it; for he has no pleasure in fools. Pay that which you vow. It is better that you should not vow, than that you should vow and not pay. (Ecclesiastes 5:4-5)

**Context.** Proverbs 3:27-28 is about not delaying what you owe a neighbour. Leviticus 19:13 is about paying a worker the same day. Ecclesiastes 5:4-5 is about vows to God; better not to promise than to promise and not pay. Applied to Estapath: credit and refunds are what the developer owes, and a reminder schedule or promised follow-up is a promise.

**What Estapath already does:**
- Overpayment is held as credit on the sale "and shown clearly; it is never silently lost" (spec §7 item 11).
- Money held on a buyer with no sale is shown on their page (P4 Part B).
- Refunds are recorded as their own records, up to the refundable amount (spec §7 item 11).

**Gap (proposal only).** An Owner/Admin list of all credit and held money across buyers, so nothing owed waits unseen (after 5d).

### 9. Put right what was wrongly taken

**Rule.** When money was taken or recorded wrongly, it is put right in the open, with a record of what was corrected and why.

**Passage** (https://ebible.org/eng-web/NEH05.htm):

> Also I said, “The thing that you do is not good. Shouldn’t you walk in the fear of our God because of the reproach of the nations, our enemies? I likewise, my brothers and my servants, lend them money and grain. Please let us stop this usury. Please restore to them, even today, their fields, their vineyards, their olive groves, and their houses, also the hundredth part of the money, and of the grain, the new wine, and the oil, that you are charging them.” (Nehemiah 5:9-11)

**Context.** In a famine, people had mortgaged their fields and sold their children into debt to their own countrymen (5:1-5). Nehemiah tells the lenders to stop charging interest and give back what they took, and they agree and swear to it (5:12). The passage is about lenders exploiting the poor; applied to Estapath, it is about undoing a wrong charge or match openly.

**What Estapath already does:**
- Reversals and refunds are new records that undo allocations, never edits (spec §7 item 11).
- A wrong match is corrected by a new `matched` event that supersedes the old one (spec §8).
- Estapath charges no interest or late fees.

**Gap (proposal only).** If late fees or interest are ever proposed, that is an owner's decision, with this principle in mind.

### 10. Serve the buyer, and treat them as you'd want to be treated

**Rule.** Every feature that touches a buyer treats them as the developer's team would want to be treated: their wishes respected, their privacy kept, and nothing assumed about them.

**Passages** (https://ebible.org/eng-web/MAT07.htm, MAT20.htm):

> Therefore, whatever you desire for men to do to you, you shall also do to them; for this is the law and the prophets. (Matthew 7:12)

> But Jesus summoned them, and said, “You know that the rulers of the nations lord it over them, and their great ones exercise authority over them. It shall not be so among you; but whoever desires to become great among you shall be your servant. (Matthew 20:25-26)

**Context.** Matthew 7:12 sums up how to treat others. Matthew 20:20-28 answers a request for places of honour: greatness is serving. Applied to Estapath: the buyer is the one served, not managed.

**What Estapath already does:**
- Opt-outs are respected (spec §5 rule 5).
- Never inferring what someone can afford from their name, location or profile (spec §15 item 11; `GOLDEN_RULES` rule 4).
- Bank and identity numbers are masked before the AI sees them (11 §6); only the fields a task needs are sent (Q47).

**Gap (proposal only).** None for 5d beyond the opt-out flag (13 §6.6).

## 2. How the principles shape 5d

| Principle | The 5d behaviour it affects (design 13) |
| --- | --- |
| 1. The figure shown is the true figure | A summary never states a figure that isn't in the chat (checked by code); a budget is parsed by code from the buyer's own message |
| 2. Know the state of the business | The summary and next action keep the buyer's record current; a buyer who says "not now" gets a next action, not Lost |
| 3. Count the cost | A long chat says that only its most recent part is read, and which dates were read; cost per chat is estimated and metered |
| 4. Records that last | Imported messages are append-only and kept apart from live messages; nothing silently dropped (unreadable lines counted and shown) |
| 5. Faithful with money | No 5d path creates or changes a payment, sale or balance (tested) |
| 6. See for yourself | "I have paid" in a chat is a claim: "check the bank", with a link to record a payment by hand; who is who is confirmed by a person before anything is attributed to the buyer |
| 7. Plain speech, no pressure | A discount, price or date in the chat is shown as "said in the chat", never as a fact or an approved offer |
| 8. Pay what is owed, keep promises | A promise the team made in the chat is surfaced so it can be kept |
| 9. Put right what was wrong | Accepting never overwrites a newer value; a stale suggestion says so and changes nothing |
| 10. Serve the buyer | "Stop messaging me" is flagged first and clearly; budget, seriousness and ability to pay are never inferred; other people's messages in a group chat are not stored |
