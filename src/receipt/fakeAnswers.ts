import { ILlmRequest } from "../llm/interface";
import { IReceiptReadOutput } from "../llm/schemas";

// What the fake provider reads from a receipt (no network, no cost): from
// pasted text, the usual bank-alert labels; from an image, a fixed
// believable receipt dated today. Real reading is the live check's job.

const untrustedText = (request: ILlmRequest) => {
  const match = request.content.match(/<untrusted_data[^>]*>\n([\s\S]*?)\n<\/untrusted_data>/);
  return (match?.[1] ?? "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
};

const first = (text: string, pattern: RegExp) => text.match(pattern)?.[1]?.trim() || null;

const isoDay = (value: string | null) => {
  if (!value) return null;
  const iso = value.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return iso[0];
  const dayFirst = value.match(/(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/);
  return dayFirst ? `${dayFirst[3]}-${dayFirst[2].padStart(2, "0")}-${dayFirst[1].padStart(2, "0")}` : null;
};

const today = () => new Date().toISOString().slice(0, 10);

export const fakeReceiptText = (request: ILlmRequest): IReceiptReadOutput => {
  const text = untrustedText(request);
  const sum = first(text, /(?:NGN|₦|USD|\$|GBP|£|Amt|Amount)[:\s]*([\d,]+(?:\.\d{2})?)/i);
  const code = /USD|\$/.test(text) ? "USD" : /GBP|£/.test(text) ? "GBP" : /NGN|₦/.test(text) ? "NGN" : null;
  const isReceipt = Boolean(sum) && /credit|transfer|alert|amount|amt|receipt|paid/i.test(text);
  if (!isReceipt) {
    return { isReceipt: false, sum: null, isoCode: null, day: null, time: null, sender: null, toBank: null, reference: null, narration: null, sumConfidence: 0, dayConfidence: 0 };
  }
  return {
    isReceipt,
    sum,
    isoCode: code,
    day: isoDay(first(text, /(?:Date|DT)[:\s]*([\d/.-]{8,10})/i)),
    time: first(text, /\b(\d{2}:\d{2})\b/),
    sender: first(text, /(?:from|sender|by)[:\s]+([A-Za-z][A-Za-z .'-]{1,60}?)(?=\s*(?:\n|ref|desc|narr|$|,|\.(?:\s|$)))/i),
    toBank: first(text, /\b((?:Zenith|GTBank|Guaranty Trust|Access|First|UBA|Wema|Opay|Kuda|Moniepoint|Fidelity|Sterling|Stanbic)(?: Bank)?)\b/i),
    reference: first(text, /(?:Ref(?:erence)?|Session(?: ID)?)[:\s]*([A-Za-z0-9/-]{4,60})/i),
    narration: first(text, /(?:Desc|Narration|Remark)[:\s]*([^\n]{1,200})/i),
    sumConfidence: 0.95,
    dayConfidence: 0.9,
  };
};

export const fakeReceiptImage = (): IReceiptReadOutput => ({
  isReceipt: true,
  sum: "250,000.00",
  isoCode: "NGN",
  day: today(),
  time: "10:15",
  sender: "QA Receipt Sender",
  toBank: "Zenith Bank",
  reference: "000013251214101530000123456789",
  narration: "Plot payment",
  sumConfidence: 0.93,
  dayConfidence: 0.9,
});
