/**
 * Pure parsers, pagination, and print-to-PDF layout helpers for formal legal drafts
 * (commercial contracts and Indian advocate legal notices).
 */

const ARTICLE_RE = /^(?:ARTICLE|SECTION|SCHEDULE|ANNEXURE|EXHIBIT|APPENDIX|PART|PROTECTIVE ADDENDUM)\s+[A-Z0-9IVX]+/i;
const NUM_HEADING_RE = /^\d{1,2}\.\s+[A-Z][A-Z0-9\s,&/()'’-]{2,}$/;
const STANDALONE_HEADINGS = new Set([
  "RECITALS",
  "PREAMBLE",
  "PARTIES AND PREAMBLE",
  "DEFINITIONS",
  "DEFINITIONS AND INTERPRETATION",
  "OPERATIVE PROVISIONS",
  "GENERAL PROVISIONS",
  "MISCELLANEOUS",
  "WITNESSES",
  "WITNESSES:",
  "EXECUTION",
  "SIGNATURES",
  "SCHEDULES",
]);
const SUBCLAUSE_RE = /^(\d{1,2}\.\d+(?:\.\d+)?)\s+(.+)$/;
const ALPHA_ITEM_RE = /^(\([a-z]{1,3}\)|\([ivxlcdm]+\)|[a-z]\))\s+(.+)$/i;
const NOTICE_PARA_RE = /^(\d{1,2}\.)\s+(.+)$/;
const TABLE_LINE_RE = /^\|.+\|$/;
const TABLE_SEP_RE = /^\|[\s:|-]+\|$/;

export function isArticleHeading(line) {
  const s = line.trim();
  if (!s || s.length > 115) return false;
  if (ARTICLE_RE.test(s) || NUM_HEADING_RE.test(s)) return true;
  if (STANDALONE_HEADINGS.has(s.toUpperCase())) return true;
  return false;
}

export function ensureNoticeNewlines(raw) {
  const text = String(raw || "").replace(/\r\n/g, "\n").trim();
  if (!text) return "";
  const nonEmptyLines = text.split("\n").filter((l) => l.trim());
  if (nonEmptyLines.length >= 8) return text;

  let t = text;
  t = t.replace(/\s*(WITHOUT PREJUDICE\.?)\s*/gi, "\nWITHOUT PREJUDICE\n");
  t = t.replace(/\s*(BY REGISTERED POST[^.\n]*?(?:EMAIL|MAIL|COURIER)\.?)\s*/gi, "\n$1\n\n");
  t = t.replace(/\s+(Ref\.?\s*No\.?\s*:)/gi, "\n$1");
  t = t.replace(/\s+(Date\s*:)/gi, "\n$1");
  t = t.replace(/\s+(TO\s*[,:])\s*/g, "\n\nTO,\n");
  t = t.replace(/\s+(SUBJECT\s*:)/gi, "\n\nSUBJECT:");
  t = t.replace(/\s+(Dear\s+Sir\s*\/?\s*Madam\s*,?)/gi, "\n\n$1\n\n");
  t = t.replace(/([.:;])\s+(\d{1,2}\.\s+(?:That\b|[A-Z]))/g, "$1\n\n$2");
  t = t.replace(/([:;])\s+(\([a-z]\)\s+)/gi, "$1\n$2");
  t = t.replace(/\s+(A copy of this Notice\b)/gi, "\n\n$1");
  t = t.replace(/\s+(Yours\s+faithfully\s*,?)/gi, "\n\n$1\n\n");
  t = t.replace(/\n{3,}/g, "\n\n");
  return t.trim();
}

export function ensureContractNewlines(raw, title = "") {
  let text = String(raw || "").replace(/\r\n/g, "\n").trim();
  if (!text) return "";
  text = text.replace(/^Version\s+\d+(?:\.\d+)?\s*[—-]\s*Negotiated\s*&?\s*Balanced.*$/gim, "").trim();

  const lines = text.split("\n");
  const firstIdx = lines.findIndex((l) => l.trim());
  if (firstIdx !== -1 && title) {
    const cleanFirst = lines[firstIdx].trim().replace(/^#+\s*/, "").toUpperCase();
    const cleanTitle = title.trim().toUpperCase();
    if (cleanFirst === cleanTitle) {
      lines.splice(firstIdx, 1);
    }
  }
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

function parseTable(tableLines) {
  const rows = [];
  for (const ln of tableLines) {
    if (TABLE_SEP_RE.test(ln.trim())) continue;
    const cells = ln
      .trim()
      .replace(/^\|/, "")
      .replace(/\|$/, "")
      .split("|")
      .map((c) => c.trim());
    if (cells.length) rows.push(cells);
  }
  return rows;
}

export function parseContractBlocks(rawText, title) {
  const cleaned = ensureContractNewlines(rawText, title);
  const lines = cleaned.split("\n");
  const blocks = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i].trim();
    if (!line) {
      i += 1;
      continue;
    }

    if (TABLE_LINE_RE.test(line)) {
      const tblLines = [];
      while (i < lines.length && TABLE_LINE_RE.test(lines[i].trim())) {
        tblLines.push(lines[i].trim());
        i += 1;
      }
      const rows = parseTable(tblLines);
      if (rows.length) {
        blocks.push({ type: "table", rows, weight: 80 + rows.length * 46 });
      }
      continue;
    }

    if (/^IN WITNESS WHEREOF\b/i.test(line)) {
      const sigLines = [];
      i += 1;
      while (i < lines.length) {
        const s = lines[i].trim();
        if (s) sigLines.push(s);
        i += 1;
      }
      blocks.push({ type: "signature", lead: line, lines: sigLines, weight: 320 });
      break;
    }

    const plain = line.replace(/^#{1,3}\s+/, "").replace(/\*\*/g, "").trim();

    if (/^WHEREAS\b/i.test(plain)) {
      blocks.push({ type: "recital", lead: "WHEREAS", body: plain.replace(/^WHEREAS,?\s*/i, ""), weight: 55 + Math.ceil(plain.length / 72) * 22 });
      i += 1;
      continue;
    }

    if (/^NOW,?\s+THEREFORE\b/i.test(plain)) {
      blocks.push({ type: "bridge", text: plain, weight: 65 + Math.ceil(plain.length / 72) * 22 });
      i += 1;
      continue;
    }

    if (isArticleHeading(plain)) {
      const isSchedule = /^(?:SCHEDULE|ANNEXURE|EXHIBIT)\b/i.test(plain);
      blocks.push({
        type: isSchedule ? "schedule_heading" : "article_heading",
        text: plain,
        id: `sec-${blocks.length}`,
        weight: 70,
      });
      i += 1;
      continue;
    }

    const subMatch = plain.match(SUBCLAUSE_RE);
    if (subMatch) {
      const num = subMatch[1];
      const rest = subMatch[2];
      const leadMatch = rest.match(/^([A-Z][^.:]{2,60}[.:])\s+(.+)$/);
      blocks.push({
        type: "subclause",
        num,
        lead: leadMatch ? leadMatch[1] : "",
        body: leadMatch ? leadMatch[2] : rest,
        weight: 36 + Math.ceil(plain.length / 74) * 22,
      });
      i += 1;
      continue;
    }

    const alphaMatch = plain.match(ALPHA_ITEM_RE);
    if (alphaMatch) {
      blocks.push({
        type: "alpha_item",
        marker: alphaMatch[1],
        body: alphaMatch[2],
        weight: 28 + Math.ceil(plain.length / 70) * 22,
      });
      i += 1;
      continue;
    }

    const numMatch = plain.match(/^(\d{1,2}\.)\s+(.+)$/);
    if (numMatch) {
      const leadMatch = numMatch[2].match(/^([A-Z][^.:]{2,55}[.:])\s+(.+)$/);
      blocks.push({
        type: "subclause",
        num: numMatch[1],
        lead: leadMatch ? leadMatch[1] : "",
        body: leadMatch ? leadMatch[2] : numMatch[2],
        weight: 40 + Math.ceil(plain.length / 74) * 22,
      });
      i += 1;
      continue;
    }

    blocks.push({
      type: "paragraph",
      text: plain,
      weight: 34 + Math.ceil(plain.length / 76) * 22,
    });
    i += 1;
  }

  return blocks;
}

export function parseNoticeBlocks(rawText) {
  const cleaned = ensureNoticeNewlines(rawText);
  const lines = cleaned.split("\n");
  const meta = {
    withoutPrejudice: false,
    deliveryMode: "BY REGISTERED POST A.D. / SPEED POST & ELECTRONIC MAIL",
    date: "",
    refNo: "",
    toLines: [],
    subject: "",
  };
  const blocks = [];

  let i = 0;
  let inTo = false;
  let inSignOff = false;
  const signOffLines = [];

  while (i < lines.length) {
    const raw = lines[i].trim().replace(/\*\*/g, "");
    if (!raw) {
      if (inTo && meta.toLines.length > 0) inTo = false;
      i += 1;
      continue;
    }

    if (inSignOff) {
      signOffLines.push(raw);
      i += 1;
      continue;
    }

    if (/^WITHOUT PREJUDICE\.?$/i.test(raw)) {
      meta.withoutPrejudice = true;
      i += 1;
      continue;
    }
    if (/^BY\s+(?:REGISTERED|SPEED|COURIER|EMAIL)/i.test(raw)) {
      meta.deliveryMode = raw.replace(/\.$/, "").toUpperCase();
      i += 1;
      continue;
    }
    if (/^Ref\.?\s*No\.?\s*:/i.test(raw)) {
      meta.refNo = raw.replace(/^Ref\.?\s*No\.?\s*:\s*/i, "").trim();
      i += 1;
      continue;
    }
    if (/^Date\s*:/i.test(raw) && !meta.date && blocks.length === 0) {
      meta.date = raw.replace(/^Date\s*:\s*/i, "").trim();
      i += 1;
      continue;
    }
    if (/^TO[,:]?$/i.test(raw) && blocks.length === 0) {
      inTo = true;
      i += 1;
      continue;
    }
    if (/^TO[,:]\s+.+/i.test(raw) && blocks.length === 0) {
      meta.toLines.push(raw.replace(/^TO[,:]\s*/i, "").trim());
      inTo = true;
      i += 1;
      continue;
    }
    if (/^SUBJECT\s*:/i.test(raw)) {
      inTo = false;
      meta.subject = raw.replace(/^SUBJECT\s*:\s*/i, "").trim();
      i += 1;
      continue;
    }
    if (inTo && !/^Dear\b/i.test(raw)) {
      meta.toLines.push(raw);
      i += 1;
      continue;
    }

    if (/^Dear\s+/i.test(raw)) {
      inTo = false;
      blocks.push({ type: "salutation", text: raw, weight: 40 });
      i += 1;
      continue;
    }

    if (/^(?:Yours\s+(?:faithfully|sincerely|truly)|For\s+and\s+on\s+behalf\s+of)/i.test(raw)) {
      inSignOff = true;
      signOffLines.push(raw);
      i += 1;
      continue;
    }

    if (isArticleHeading(raw)) {
      blocks.push({ type: "article_heading", text: raw, id: `sec-${blocks.length}`, weight: 58 });
      i += 1;
      continue;
    }

    const numMatch = raw.match(NOTICE_PARA_RE);
    if (numMatch) {
      const rest = numMatch[2];
      const leadMatch = rest.match(/^([A-Z][A-Z\s&/-]{3,50}[:.])\s+(.+)$/);
      blocks.push({
        type: "notice_para",
        num: numMatch[1],
        lead: leadMatch ? leadMatch[1] : "",
        body: leadMatch ? leadMatch[2] : rest,
        weight: 42 + Math.ceil(raw.length / 74) * 22,
      });
      i += 1;
      continue;
    }

    const alphaMatch = raw.match(ALPHA_ITEM_RE);
    if (alphaMatch) {
      blocks.push({
        type: "alpha_item",
        marker: alphaMatch[1],
        body: alphaMatch[2],
        weight: 30 + Math.ceil(raw.length / 70) * 22,
      });
      i += 1;
      continue;
    }

    blocks.push({ type: "paragraph", text: raw, weight: 36 + Math.ceil(raw.length / 76) * 22 });
    i += 1;
  }

  if (signOffLines.length) {
    blocks.push({ type: "notice_signoff", lines: signOffLines, weight: 210 });
  }

  return { meta, blocks };
}

export function paginateBlocks(blocks, firstPageBudget = 820, pageBudget = 960) {
  if (!blocks.length) return [[]];
  const pages = [];
  let current = [];
  let used = 0;
  let budget = firstPageBudget;

  for (let i = 0; i < blocks.length; i++) {
    const blk = blocks[i];
    const next = blocks[i + 1];
    const isHeading = blk.type === "article_heading" || blk.type === "schedule_heading";

    if (blk.type === "schedule_heading" && current.length > 0 && used > budget * 0.55) {
      pages.push(current);
      current = [];
      used = 0;
      budget = pageBudget;
    }

    const needed = isHeading && next ? blk.weight + Math.min(next.weight, 95) : blk.weight;

    if (current.length > 0 && used + needed > budget) {
      pages.push(current);
      current = [];
      used = 0;
      budget = pageBudget;
    }

    current.push(blk);
    used += blk.weight;
  }
  if (current.length) pages.push(current);
  return pages;
}

export function renderSignatureColumns(sigLines) {
  const parties = [];
  const witnesses = [];
  let inWitness = false;
  let activeParty = null;

  for (const ln of sigLines) {
    if (/^WITNESS(?:ES)?:?$/i.test(ln)) {
      inWitness = true;
      continue;
    }
    if (inWitness) {
      witnesses.push(ln);
      continue;
    }
    if (/^For\s+/i.test(ln) || /^(?:First|Second)\s+Party/i.test(ln) || /^(?:Vendor|Purchaser|Client|Provider|Employer|Employee|Lessor|Lessee)\s*:/i.test(ln)) {
      if (activeParty) parties.push(activeParty);
      activeParty = { header: ln, lines: [] };
    } else if (activeParty) {
      activeParty.lines.push(ln);
    } else {
      activeParty = { header: "AUTHORIZED SIGNATORY", lines: [ln] };
    }
  }
  if (activeParty) parties.push(activeParty);

  if (parties.length === 0) {
    parties.push(
      { header: "For First Party", lines: ["Authorized Signatory: _______________________", "Name & Designation: _______________________", "Date & Place: _______________________"] },
      { header: "For Second Party", lines: ["Authorized Signatory: _______________________", "Name & Designation: _______________________", "Date & Place: _______________________"] }
    );
  }

  return { parties: parties.slice(0, 2), witnesses };
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function openFormattedLegalPrint({ title, subtitle = "", jurisdiction = "", text, kind = "contract" }) {
  const win = window.open("", "_blank", "width=920,height=820");
  if (!win) return;

  const isNotice = kind === "legal_notice";
  let bodyHtml;

  if (isNotice) {
    const { meta, blocks } = parseNoticeBlocks(text);
    const toHtml = meta.toLines.length
      ? `<div class="to-box"><div class="to-label">TO,</div>${meta.toLines.map((l) => `<div>${escapeHtml(l)}</div>`).join("")}</div>`
      : "";
    bodyHtml = `
      <div class="masthead">
        <div class="chambers">ADVOCATE &amp; LEGAL COUNSEL CHAMBERS</div>
        <div class="wp">${meta.withoutPrejudice ? "WITHOUT PREJUDICE" : "FORMAL LEGAL NOTICE"}</div>
        <div class="delivery">${escapeHtml(meta.deliveryMode)}</div>
        <div class="meta-bar">
          <span>${meta.refNo ? `Ref. No.: ${escapeHtml(meta.refNo)}` : "Ref. No.: Legal Notice"}</span>
          <span>Date: ${escapeHtml(meta.date || new Date().toLocaleDateString("en-IN", { day: "2-digit", month: "long", year: "numeric" }))}</span>
        </div>
      </div>
      ${toHtml}
      ${meta.subject ? `<div class="subject"><strong>SUBJECT:</strong> ${escapeHtml(meta.subject)}</div>` : ""}
      ${blocks
        .map((b) => {
          if (b.type === "salutation") return `<p class="salutation">${escapeHtml(b.text)}</p>`;
          if (b.type === "article_heading") return `<h3>${escapeHtml(b.text)}</h3>`;
          if (b.type === "notice_para") return `<p class="para"><strong>${escapeHtml(b.num)} ${escapeHtml(b.lead)}</strong> ${escapeHtml(b.body)}</p>`;
          if (b.type === "alpha_item") return `<p class="alpha"><strong>${escapeHtml(b.marker)}</strong> ${escapeHtml(b.body)}</p>`;
          if (b.type === "notice_signoff") return `<div class="signoff">${b.lines.map((l) => `<div>${escapeHtml(l)}</div>`).join("")}</div>`;
          return `<p class="para">${escapeHtml(b.text)}</p>`;
        })
        .join("")}
    `;
  } else {
    const blocks = parseContractBlocks(text, title);
    bodyHtml = `
      <div class="masthead">
        <div class="eyebrow">CONFIDENTIAL · EXECUTION DRAFT</div>
        <h1>${escapeHtml((title || "COMMERCIAL AGREEMENT").toUpperCase())}</h1>
        ${subtitle || jurisdiction ? `<div class="sub">${escapeHtml([subtitle, jurisdiction].filter(Boolean).join("  •  "))}</div>` : ""}
      </div>
      ${blocks
        .map((b) => {
          if (b.type === "article_heading" || b.type === "schedule_heading") return `<h2>${escapeHtml(b.text)}</h2>`;
          if (b.type === "recital") return `<p class="para"><strong>WHEREAS,</strong> ${escapeHtml(b.body)}</p>`;
          if (b.type === "bridge") return `<p class="bridge">${escapeHtml(b.text)}</p>`;
          if (b.type === "subclause") return `<p class="subclause"><strong>${escapeHtml(b.num)} ${escapeHtml(b.lead)}</strong> ${escapeHtml(b.body)}</p>`;
          if (b.type === "alpha_item") return `<p class="alpha"><strong>${escapeHtml(b.marker)}</strong> ${escapeHtml(b.body)}</p>`;
          if (b.type === "table") {
            const [head, ...rest] = b.rows;
            return `<table><thead><tr>${head.map((c) => `<th>${escapeHtml(c)}</th>`).join("")}</tr></thead><tbody>${rest
              .map((r) => `<tr>${r.map((c) => `<td>${escapeHtml(c)}</td>`).join("")}</tr>`)
              .join("")}</tbody></table>`;
          }
          if (b.type === "signature") {
            const { parties, witnesses } = renderSignatureColumns(b.lines);
            return `<div class="sig-block"><p class="bridge">${escapeHtml(b.lead)}</p><div class="sig-grid">${parties
              .map((p) => `<div class="sig-col"><div class="sig-head">${escapeHtml(p.header)}</div>${p.lines.map((l) => `<div>${escapeHtml(l)}</div>`).join("")}</div>`)
              .join("")}</div>${witnesses.length ? `<div class="witness"><strong>WITNESSES:</strong>${witnesses.map((w) => `<div>${escapeHtml(w)}</div>`).join("")}</div>` : ""}</div>`;
          }
          return `<p class="para">${escapeHtml(b.text)}</p>`;
        })
        .join("")}
    `;
  }

  win.document.open();
  win.document.write(`<!doctype html><html><head><meta charset="utf-8"/><title>${escapeHtml(title || "Legal Document")}</title>
  <style>
    @page { size: A4; margin: 22mm 20mm; }
    body { font-family: Georgia, "Times New Roman", serif; color: #161b22; font-size: 11pt; line-height: 1.62; margin: 0; padding: 24px; max-width: 780px; margin-inline: auto; }
    .masthead { text-align: center; border-bottom: 3px double #182230; padding-bottom: 14px; margin-bottom: 18px; }
    .eyebrow, .chambers { font-family: system-ui, sans-serif; font-size: 8.5pt; letter-spacing: 0.14em; color: #4b5563; font-weight: 700; text-transform: uppercase; }
    .wp { font-size: 13pt; font-weight: 700; letter-spacing: 0.12em; margin-top: 8px; text-decoration: underline; color: #182230; }
    .delivery { font-family: system-ui, sans-serif; font-size: 8.5pt; letter-spacing: 0.06em; color: #374151; margin-top: 4px; }
    .meta-bar { display: flex; justify-content: space-between; margin-top: 12px; font-size: 9.5pt; color: #374151; }
    h1 { font-size: 16pt; letter-spacing: 0.04em; margin: 8px 0 4px; color: #182230; }
    .sub { font-size: 9.5pt; font-style: italic; color: #4b5563; }
    .to-box { border-left: 3px solid #182230; padding: 6px 12px; margin: 14px 0; font-size: 10.5pt; }
    .to-label { font-weight: 700; margin-bottom: 2px; }
    .subject { margin: 14px 0; padding: 8px 10px; background: #f8f7f3; border: 1px solid #d7d2c5; font-size: 10.5pt; }
    .salutation { font-weight: 600; margin: 14px 0 10px; }
    h2, h3 { font-size: 11.5pt; text-transform: uppercase; letter-spacing: 0.03em; color: #182230; margin: 18px 0 6px; page-break-after: avoid; }
    .para, .subclause { text-align: justify; margin: 0 0 9px; }
    .subclause { padding-left: 14px; }
    .alpha { text-align: justify; margin: 0 0 6px; padding-left: 32px; }
    .bridge { font-weight: 700; text-align: justify; margin: 12px 0; }
    table { width: 100%; border-collapse: collapse; margin: 12px 0; font-size: 9.5pt; page-break-inside: avoid; }
    th, td { border: 1px solid #9ca3af; padding: 6px 8px; text-align: left; }
    th { background: #efece4; color: #182230; font-weight: 700; }
    .sig-block { margin-top: 22px; page-break-inside: avoid; }
    .sig-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 28px; margin-top: 14px; }
    .sig-head { font-weight: 700; border-bottom: 1px solid #182230; padding-bottom: 4px; margin-bottom: 10px; }
    .sig-col div { margin-bottom: 6px; font-size: 10pt; }
    .witness { margin-top: 18px; padding-top: 10px; border-top: 1px dashed #9ca3af; font-size: 10pt; }
    .signoff { margin-top: 24px; page-break-inside: avoid; }
    .signoff div { margin-bottom: 5px; }
    .footer-note { margin-top: 24px; padding-top: 8px; border-top: 1px solid #d1d5db; font-family: system-ui, sans-serif; font-size: 8pt; color: #6b7280; text-align: center; }
  </style></head><body>${bodyHtml}<div class="footer-note">Prepared with Legal Contract Agent · Verify with qualified legal counsel prior to execution.</div></body></html>`);
  win.document.close();
  win.focus();
  setTimeout(() => win.print(), 250);
}
