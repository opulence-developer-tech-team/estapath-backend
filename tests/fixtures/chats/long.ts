// Sample 7 (13 §9.2): a very long chat, generated so its expected result is
// exact. 2,400 messages over 14 months (1 Oct 2025 – Nov 2026), the buyer and
// one team member taking turns, with a stop request in month 2, a payment
// claim in month 13, and three broken lines whose line numbers are known.

export interface ILongChat {
  text: string;
  messages: number;
  brokenLines: number[];
  stopLine: number;
  paidLine: number;
}

const pad = (value: number) => String(value).padStart(2, "0");

export const longChat = (): ILongChat => {
  const lines: string[] = [];
  const brokenLines: number[] = [];
  let stopLine = 0;
  let paidLine = 0;
  const start = Date.UTC(2025, 9, 1, 8, 0, 0);
  // 2,400 messages across ~420 days: one every ~4 hours 12 minutes.
  const step = Math.floor((420 * 24 * 60 * 60 * 1000) / 2400);
  for (let i = 0; i < 2400; i++) {
    const at = new Date(start + i * step);
    const stamp = `[${pad(at.getUTCDate())}/${pad(at.getUTCMonth() + 1)}/${at.getUTCFullYear()}, ${pad(at.getUTCHours())}:${pad(at.getUTCMinutes())}:${pad(at.getUTCSeconds())}]`;
    const buyer = i % 2 === 0;
    const sender = buyer ? "Seun Afolabi" : "Ada Okafor";
    let text = buyer ? `Message ${i + 1} about the plot in Palm Grove` : `Reply ${i + 1}: noted, I will check`;
    if (i === 300) text = "Please stop messaging me for now, I am busy";
    if (i === 2200) text = "I have paid 2 million for the first instalment";
    lines.push(`${stamp} ${sender}: ${text}`);
    if (i === 300) stopLine = lines.length;
    if (i === 2200) paidLine = lines.length;
    // Three broken lines: a cut-off time, a date that doesn't exist either
    // way round, and a header without its closing bracket.
    if (i === 100) {
      lines.push("[03/01/2026, 09:1] Seun Afolabi: hello?");
      brokenLines.push(lines.length);
    }
    if (i === 1000) {
      lines.push("[31/02/2026, 10:00:00] Seun Afolabi: are you there");
      brokenLines.push(lines.length);
    }
    if (i === 2000) {
      lines.push("[15/03/2026 10:00:00 Seun Afolabi: hi");
      brokenLines.push(lines.length);
    }
  }
  return { text: `${lines.join("\n")}\n`, messages: 2400, brokenLines, stopLine, paidLine };
};
