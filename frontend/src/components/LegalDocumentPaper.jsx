import { useMemo, useState } from "react";
import { PrinterIcon } from "./Icons";
import {
  openFormattedLegalPrint,
  paginateBlocks,
  parseContractBlocks,
  parseNoticeBlocks,
  renderSignatureColumns,
} from "../utils/legalDocumentFormat";

export default function LegalDocumentPaper({
  title = "Commercial Agreement",
  subtitle = "",
  jurisdiction = "",
  text = "",
  kind = "contract",
  compact = false,
  showPrintButton = false,
}) {
  const [pageMode, setPageMode] = useState("all"); // "all" | "single"
  const [activePage, setActivePage] = useState(1);

  const parsed = useMemo(() => {
    if (kind === "legal_notice") {
      const { meta, blocks } = parseNoticeBlocks(text);
      const pages = paginateBlocks(blocks, compact ? 740 : 840, compact ? 920 : 1040);
      return { kind: "legal_notice", meta, pages, headings: [] };
    }
    const blocks = parseContractBlocks(text, title);
    const pages = paginateBlocks(blocks, compact ? 760 : 890, compact ? 940 : 1060);
    const headings = [];
    pages.forEach((pg, pIdx) => {
      pg.forEach((b) => {
        if (b.type === "article_heading" || b.type === "schedule_heading") {
          headings.push({ text: b.text, page: pIdx + 1, id: b.id });
        }
      });
    });
    return { kind: "contract", meta: null, pages, headings };
  }, [text, title, kind, compact]);

  const totalPages = Math.max(1, parsed.pages.length);
  const clampedPage = Math.min(activePage, totalPages);
  const visiblePages =
    pageMode === "single"
      ? [{ idx: clampedPage - 1, blocks: parsed.pages[clampedPage - 1] || [] }]
      : parsed.pages.map((blocks, idx) => ({ idx, blocks }));

  const jumpToPage = (pageNum) => {
    setActivePage(pageNum);
    if (pageMode === "all") {
      const el = document.getElementById(`legal-sheet-${kind}-${pageNum}`);
      if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  const renderBlock = (blk, bIdx) => {
    switch (blk.type) {
      case "article_heading":
        return <h3 key={bIdx} id={blk.id} className="ldp-article-heading">{blk.text}</h3>;
      case "schedule_heading":
        return <h3 key={bIdx} id={blk.id} className="ldp-schedule-heading">{blk.text}</h3>;
      case "recital":
        return (
          <p key={bIdx} className="ldp-recital">
            <strong>WHEREAS,</strong> {blk.body}
          </p>
        );
      case "bridge":
        return <p key={bIdx} className="ldp-bridge">{blk.text}</p>;
      case "subclause":
        return (
          <p key={bIdx} className="ldp-subclause">
            <span className="ldp-clause-num">{blk.num}</span>{" "}
            {blk.lead && <strong className="ldp-clause-lead">{blk.lead} </strong>}
            {blk.body}
          </p>
        );
      case "notice_para":
        return (
          <p key={bIdx} className="ldp-notice-para">
            <span className="ldp-clause-num">{blk.num}</span>{" "}
            {blk.lead && <strong className="ldp-clause-lead">{blk.lead} </strong>}
            {blk.body}
          </p>
        );
      case "alpha_item":
        return (
          <p key={bIdx} className="ldp-alpha-item">
            <strong className="ldp-alpha-marker">{blk.marker}</strong> {blk.body}
          </p>
        );
      case "salutation":
        return <p key={bIdx} className="ldp-salutation">{blk.text}</p>;
      case "table": {
        const [header, ...rows] = blk.rows;
        return (
          <div key={bIdx} className="ldp-table-wrap">
            <table className="ldp-table">
              <thead>
                <tr>
                  {header.map((cell, cIdx) => <th key={cIdx}>{cell}</th>)}
                </tr>
              </thead>
              <tbody>
                {rows.map((row, rIdx) => (
                  <tr key={rIdx}>
                    {header.map((_, cIdx) => <td key={cIdx}>{row[cIdx] || ""}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }
      case "signature": {
        const { parties, witnesses } = renderSignatureColumns(blk.lines);
        return (
          <div key={bIdx} className="ldp-signature-block">
            <p className="ldp-bridge">{blk.lead}</p>
            <div className="ldp-sig-grid">
              {parties.map((p, pIdx) => (
                <div key={pIdx} className="ldp-sig-col">
                  <div className="ldp-sig-party">{p.header}</div>
                  {p.lines.map((ln, lIdx) => (
                    <div key={lIdx} className="ldp-sig-line">{ln}</div>
                  ))}
                </div>
              ))}
            </div>
            {witnesses.length > 0 && (
              <div className="ldp-witness-block">
                <div className="ldp-witness-title">IN THE PRESENCE OF WITNESSES:</div>
                <div className="ldp-sig-grid">
                  {witnesses.map((w, wIdx) => (
                    <div key={wIdx} className="ldp-sig-line">{w}</div>
                  ))}
                </div>
              </div>
            )}
          </div>
        );
      }
      case "notice_signoff":
        return (
          <div key={bIdx} className="ldp-notice-signoff">
            {blk.lines.map((ln, lIdx) => (
              <div key={lIdx} className={lIdx === 0 ? "ldp-signoff-yours" : "ldp-signoff-line"}>
                {ln}
              </div>
            ))}
          </div>
        );
      default:
        return <p key={bIdx} className="ldp-paragraph">{blk.text}</p>;
    }
  };

  return (
    <div className={`ldp-container ${compact ? "ldp-compact" : ""}`}>
      <div className="ldp-nav-bar">
        <div className="ldp-nav-left">
          <span className="ldp-page-badge">
            {totalPages} {totalPages === 1 ? "Page" : "Pages"} · Formal Legal Format
          </span>
          {totalPages > 1 && (
            <div className="segmented-control">
              <button
                type="button"
                className={`seg-btn ${pageMode === "all" ? "active" : ""}`}
                onClick={() => setPageMode("all")}
              >
                All Pages
              </button>
              <button
                type="button"
                className={`seg-btn ${pageMode === "single" ? "active" : ""}`}
                onClick={() => setPageMode("single")}
              >
                Page by Page
              </button>
            </div>
          )}
        </div>

        <div className="ldp-nav-right">
          {totalPages > 1 && (
            <div className="ldp-pager">
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={clampedPage <= 1}
                onClick={() => jumpToPage(Math.max(1, clampedPage - 1))}
              >
                ‹ Prev
              </button>
              <span className="mono-caption">
                Page {clampedPage} / {totalPages}
              </span>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={clampedPage >= totalPages}
                onClick={() => jumpToPage(Math.min(totalPages, clampedPage + 1))}
              >
                Next ›
              </button>
            </div>
          )}
          {showPrintButton && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => openFormattedLegalPrint({ title, subtitle, jurisdiction, text, kind })}
            >
              <PrinterIcon size={13} /> Print / PDF
            </button>
          )}
        </div>
      </div>

      {parsed.headings.length > 0 && !compact && (
        <div className="ldp-toc-strip">
          <span className="ldp-toc-label">Jump to:</span>
          {parsed.headings.slice(0, 12).map((h, i) => (
            <button
              key={i}
              type="button"
              className="ldp-toc-pill"
              onClick={() => jumpToPage(h.page)}
              title={`Page ${h.page}: ${h.text}`}
            >
              {h.text.length > 26 ? `${h.text.slice(0, 25)}…` : h.text}
              <span className="ldp-toc-pg">p.{h.page}</span>
            </button>
          ))}
        </div>
      )}

      <div className="ldp-pages-desk">
        {visiblePages.map(({ idx, blocks }) => {
          const pageNum = idx + 1;
          const isFirst = pageNum === 1;
          return (
            <article
              key={pageNum}
              id={`legal-sheet-${kind}-${pageNum}`}
              className="ldp-sheet"
              aria-label={`Page ${pageNum} of ${totalPages}`}
            >
              {!isFirst && (
                <header className="ldp-running-header">
                  <span>{(title || (kind === "legal_notice" ? "FORMAL LEGAL NOTICE" : "LEGAL AGREEMENT")).toUpperCase()}</span>
                  <span>CONFIDENTIAL · DRAFT</span>
                </header>
              )}

              {isFirst && kind === "legal_notice" && parsed.meta && (
                <header className="ldp-notice-masthead">
                  <div className="ldp-chambers-bar">ADVOCATE &amp; LEGAL COUNSEL CHAMBERS</div>
                  <div className="ldp-notice-wp">
                    {parsed.meta.withoutPrejudice ? "WITHOUT PREJUDICE" : "FORMAL LEGAL NOTICE"}
                  </div>
                  <div className="ldp-notice-delivery">{parsed.meta.deliveryMode}</div>
                  <div className="ldp-notice-meta-row">
                    <span>{parsed.meta.refNo ? `Ref. No.: ${parsed.meta.refNo}` : `Notice: ${title || "Legal Demand"}`}</span>
                    <span>
                      Date:{" "}
                      {parsed.meta.date ||
                        new Date().toLocaleDateString("en-IN", { day: "2-digit", month: "long", year: "numeric" })}
                    </span>
                  </div>
                  <div className="ldp-double-rule" />

                  {parsed.meta.toLines.length > 0 && (
                    <div className="ldp-notice-to">
                      <div className="ldp-notice-to-label">TO,</div>
                      {parsed.meta.toLines.map((ln, lIdx) => (
                        <div key={lIdx}>{ln}</div>
                      ))}
                    </div>
                  )}

                  {parsed.meta.subject && (
                    <div className="ldp-notice-subject">
                      <strong>SUBJECT:</strong> {parsed.meta.subject}
                    </div>
                  )}
                </header>
              )}

              {isFirst && kind !== "legal_notice" && (
                <header className="ldp-contract-masthead">
                  <div className="ldp-doc-classification">
                    <span>CONFIDENTIAL · OFFICIAL LEGAL DRAFT</span>
                    {jurisdiction && <span>{jurisdiction}</span>}
                  </div>
                  <h2 className="ldp-contract-title">{(title || "COMMERCIAL AGREEMENT").toUpperCase()}</h2>
                  {subtitle && <div className="ldp-contract-subtitle">{subtitle}</div>}
                  <div className="ldp-double-rule" />
                </header>
              )}

              <div className="ldp-sheet-body">
                {blocks.map((blk, bIdx) => renderBlock(blk, bIdx))}
              </div>

              <footer className="ldp-running-footer">
                <span>{kind === "legal_notice" ? "Without Prejudice · Counsel Draft" : "Official Legal Draft · Subject to Execution"}</span>
                <span className="ldp-page-num">Page {pageNum} of {totalPages}</span>
              </footer>
            </article>
          );
        })}
      </div>
    </div>
  );
}
