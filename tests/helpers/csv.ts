import TestAgent from "supertest/lib/agent";

// A small RFC 4180 reader, so the tests read a file as a spreadsheet would.
export const parseCsv = (text: string) => {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"') quoted = true;
    else if (char === ",") {
      row.push(cell);
      cell = "";
    } else if (char === "\r" && text[i + 1] === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
      i++;
    } else cell += char;
  }
  if (cell || row.length) rows.push([...row, cell]);
  return rows;
};

// GET a CSV export, its body read as UTF-8 text.
export const downloadCsv = (agent: TestAgent, url: string) =>
  agent
    .get(url)
    .buffer(true)
    .parse((res, done) => {
      let data = "";
      res.setEncoding("utf8");
      res.on("data", (chunk: string) => (data += chunk));
      res.on("end", () => done(null, data));
    });

// The file's rows as objects keyed by the header's column names.
export const csvRecords = (body: string) => {
  const [header, ...rows] = parseCsv(body.replace(/^﻿/, ""));
  return rows.map((row) => Object.fromEntries(header.map((name, i) => [name, row[i]])));
};
