import { ImportField } from "./enum";

// Header words people use for each field. Used when the AI can't propose a
// mapping (it is unavailable, or the allowance is used up), so the Owner
// starts from a guess instead of an empty screen, and by the fake provider.
const SYNONYMS: [ImportField, RegExp][] = [
  [ImportField.Phone, /\b(phone|tel|telephone|mobile|gsm|whatsapp|contact no|phone no)\b/],
  [ImportField.Email, /\be-?mail\b/],
  [ImportField.BuyerName, /\b(client|customer|buyer|subscriber|allottee|name|full name|purchaser)\b/],
  [ImportField.Unit, /\b(plot|unit|house|flat|apartment|block)\b( no| number| #)?/],
  [ImportField.Price, /\b(price|cost|value|amount payable|total cost|selling price)\b/],
  [ImportField.Plan, /\b(plan|terms|payment plan|duration|tenure)\b/],
  [ImportField.SaleDate, /\b(sale date|date sold|date of sale|allocation date|purchase date|offer date)\b/],
  [ImportField.PaymentDate, /\b(date paid|payment date|date of payment|date|paid on|value date)\b/],
  [ImportField.Amount, /\b(amt pd|amount paid|paid|payment|amt|deposit|amount|credit|naira)\b/],
  [ImportField.Reference, /\b(ref|reference|receipt|teller|transaction|txn)\b/],
  [ImportField.Notes, /\b(remarks?|notes?|comments?|narration|description)\b/],
];

// Running balances and totals are never money received.
const NEVER_AMOUNT = /\b(bal|balance|outstanding|owed|owing|due|total)\b/;

export const guessField = (header: string): ImportField => {
  const plain = header.toLowerCase().replace(/[._:/()-]+/g, " ").replace(/\s+/g, " ").trim();
  if (!plain) return ImportField.Ignore;
  const field = SYNONYMS.find(([, pattern]) => pattern.test(plain))?.[0] ?? ImportField.Ignore;
  return field === ImportField.Amount && NEVER_AMOUNT.test(plain) ? ImportField.Ignore : field;
};

// Each field once per table (notes and ignore may repeat): a later column
// with a field already taken becomes ignore.
export const guessColumns = (header: string[]) => {
  const taken = new Set<ImportField>();
  return header.map((text, index) => {
    let field = guessField(text);
    if (field !== ImportField.Ignore && field !== ImportField.Notes && taken.has(field)) field = ImportField.Ignore;
    taken.add(field);
    return { index, field };
  });
};
