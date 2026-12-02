import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { clauseBankApi, contractsApi, feedbackApi, playbookApi } from "../api/client";
import { useAuth } from "../context/AuthContext";
import CounselStrategyPanel from "./CounselStrategyPanel";
import FormattedText from "./FormattedText";
import LoopholeAuditPanel from "./LoopholeAuditPanel";
import ProtectMySidePanel from "./ProtectMySidePanel";
import {
  AlertTriangleIcon, BookmarkIcon, BookOpenIcon, CalendarIcon, CheckCircleIcon, CheckIcon, CopyIcon, DownloadIcon,
  FileTextIcon, GavelIcon, MailIcon, MessageIcon, PenToolIcon, PrinterIcon, RefreshIcon, ScaleIcon, SearchIcon,
  SendIcon, ShieldAlertIcon, ShieldCheckIcon, SlidersIcon, ThumbsDownIcon, ThumbsUpIcon, XIcon,
} from "./Icons";
import { ExpandableSection, FadePanel } from "./Motion";
import { EASE_EDITORIAL, SPRING_DRAWER, SPRING_SNAPPY } from "./motionTokens";

const SAMPLE_QUESTIONS = [
  "Who are the contracting parties and what are their primary obligations?",
  "Detail the payment schedule, advance/deposit conditions, and default interest.",
  "Under what triggers may either party terminate, and what cure periods apply?",
  "Which Indian statutes, exclusive court venues, or arbitration rules govern disputes?",
  "Identify the highest-exposure risks and loopholes requiring amendment before execution.",
];

const ROLE_OPTIONS = [
  { id: "neutral", label: "Neutral Review" },
  { id: "client_buyer", label: "Client / Buyer" },
  { id: "vendor_seller", label: "Vendor / Seller" },
  { id: "employee", label: "Employee" },
  { id: "employer", label: "Employer" },
  { id: "tenant", label: "Tenant / Lessee" },
  { id: "landlord", label: "Landlord / Lessor" },
  { id: "contractor", label: "Contractor" },
  { id: "founder_investor", label: "Founder / Licensor" },
];

const STANCE_OPTIONS = [
  { id: "balanced", label: "Balanced" },
  { id: "client_favorable", label: "Client-Favorable" },
  { id: "vendor_favorable", label: "Vendor-Favorable" },
];

const PLAYBOOK_PRESETS = [
  { id: "", label: "My Active Firm Playbook" },
  { id: "india_litigation_ready", label: "India Litigation & Loophole Hardening Pack" },
  { id: "india_commercial", label: "India Commercial (Contract Act)" },
  { id: "us_commercial", label: "US Commercial & SaaS" },
  { id: "uk_eu_gdpr", label: "UK & EU Commercial / GDPR" },
  { id: "freelance_contractor", label: "Freelancer & Contractor" },
];

const esc = (v) =>
  String(v || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function parsePage(cite = "") {
  const m = String(cite).match(/Page\s+(\d+)/i);
  return m ? Number(m[1]) : 1;
}

function inlineWordDiff(original = "", revised = "") {
  const a = String(original).trim().split(/(\s+)/);
  const b = String(revised).trim().split(/(\s+)/);
  if (a.length > 260 || b.length > 260) {
    return null;
  }
  const m = a.length;
  const n = b.length;
  const dp = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const out = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      out.push({ text: a[i], type: "same" });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      out.push({ text: a[i++], type: "del" });
    } else {
      out.push({ text: b[j++], type: "add" });
    }
  }
  while (i < m) out.push({ text: a[i++], type: "del" });
  while (j < n) out.push({ text: b[j++], type: "add" });
  return out;
}

function printReport(contract, clauses) {
  const f = contract.keyFacts || {};
  const r = contract.riskSummary || { high: 0, medium: 0, low: 0, overallLevel: "low", score: 0 };
  const nb = contract.negotiationBrief || {};
  const missing = contract.missingClauses || [];
  const obligations = f.obligationsAndDeadlines || [];
  const win = window.open("", "_blank", "width=920,height=780");
  if (!win) return;

  win.document.open();
  win.document.write(`<!doctype html><html><head><meta charset="utf-8"/><title>${esc(contract.title || contract.fileName)}</title>
  <style>body{font-family:system-ui,sans-serif;color:#14181f;max-width:820px;margin:32px auto;padding:0 24px;line-height:1.55}
  h2{font-size:12px;text-transform:uppercase;letter-spacing:.06em;color:#4a5260;border-bottom:1px solid #e4e1d8;padding-bottom:6px;margin-top:24px}
  .grid{display:grid;grid-template-columns:1fr 1fr;gap:10px;font-size:13px}.box{border:1px solid #e4e1d8;padding:8px 12px;border-radius:6px;background:#faf9f5}
  table{width:100%;border-collapse:collapse;font-size:13px;margin-top:8px}th,td{border:1px solid #e4e1d8;padding:7px 10px;text-align:left}th{background:#f7f6f2}
  .clause{border:1px solid #e4e1d8;border-left:3px solid #182230;padding:10px 14px;margin:10px 0;page-break-inside:avoid}
  .clause.high{border-left-color:#d92d20}.clause.medium{border-left-color:#d97706}.clause.low{border-left-color:#079455}.quote{white-space:pre-wrap;font-size:13px}
  .disclaimer{background:#f7f6f2;border:1px solid #e4e1d8;border-radius:6px;padding:8px 12px;font-size:12px;color:#4a5260;margin:12px 0}</style></head><body>
  <h1>${esc(contract.title || contract.fileName)}</h1>
  <p style="font-size:13px;color:#4a5260">${esc(contract.fileName)} · Risk: <b>${esc((r.overallLevel || "low").toUpperCase())} (${r.score || 0}/100)</b> · ${clauses.length} clauses</p>
  <p class="disclaimer"><b>Notice:</b> Contract review work product prepared for commercial assessment and counsel reference only; consult qualified counsel before execution.</p>
  <h2>Executive Summary</h2><p>${esc(contract.summary || "No summary generated.")}</p>
  ${nb.verdict ? `<h2>Negotiation Brief</h2><p><b>Verdict:</b> ${esc(nb.verdict)} · <b>Posture:</b> ${esc(nb.counterpartyPosture || "Balanced")}</p>${nb.topDealBreakers?.length ? `<ul>${nb.topDealBreakers.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}` : ""}
  <h2>Key Facts</h2><div class="grid">
  <div class="box"><b>Parties:</b> ${esc((f.parties || []).join(", ") || "Not specified")}</div>
  <div class="box"><b>Effective Date:</b> ${esc(f.effectiveDate || "Not specified")}</div>
  <div class="box"><b>Term:</b> ${esc(f.expiryOrTerm || "Not specified")}</div>
  <div class="box"><b>Payment:</b> ${esc(f.paymentTerms || "Not specified")}</div>
  <div class="box"><b>Notice:</b> ${esc(f.noticePeriod || "Not specified")}</div>
  <div class="box"><b>Governing Law:</b> ${esc(f.governingLaw || "Not specified")}</div></div>
  ${obligations.length ? `<h2>Obligations &amp; Deadlines</h2><table><thead><tr><th>Party</th><th>Obligation</th><th>Deadline</th><th>Ref</th></tr></thead><tbody>${obligations.map((ob) => `<tr><td>${esc(ob.party)}</td><td>${esc(ob.obligation)}</td><td>${esc(ob.deadline)}</td><td>${esc(ob.sourceRef || "—")}</td></tr>`).join("")}</tbody></table>` : ""}
  ${missing.length ? `<h2>Missing Protections</h2><ul>${missing.map((m) => `<li><b>${esc(m.clauseType)}</b> (${esc((m.severity || "medium").toUpperCase())}): ${esc(m.reason)}</li>`).join("")}</ul>` : ""}
  <h2>Clauses (${clauses.length})</h2>
  ${clauses.map((c) => `<div class="clause ${esc(c.riskLevel || "low")}"><b>${esc(c.clauseType)} — Page ${c.pageNumber || 1}, ${esc(c.sectionHeading || "General")} (${esc((c.riskLevel || "low").toUpperCase())})</b>${c.plainEnglish ? `<p style="font-size:13px;margin:6px 0"><b>Explanation:</b> ${esc(c.plainEnglish)}</p>` : ""}${c.indianLawRef ? `<p style="font-size:12px;color:#0f6e65;margin:4px 0"><b>Indian Law:</b> ${esc(c.indianLawRef)}</p>` : ""}${c.riskReason ? `<p style="font-size:12.5px;color:#4a5260">${esc(c.riskReason)}</p>` : ""}<p class="quote">${esc(c.text)}</p></div>`).join("")}
  </body></html>`);
  win.document.close();
  win.focus();
  setTimeout(() => win.print(), 250);
}

function historyItemToTurn(item) {
  return {
    id: item._id,
    qaId: item._id,
    query: item.query,
    answer: item.answer || "",
    citations: item.citations || [],
    indian_law_refs: item.indianLawRefs || [],
    suggested_followups: [],
    confidence: item.confidence || "NONE",
    insufficient_information: Boolean(item.insufficientInformation),
    latencyMs: item.latencyMs || 0,
    results: [],
    createdAt: item.createdAt,
  };
}

export default function ContractDrawer({
  contract: initialContract,
  initialTab = "overview",
  token,
  onClose,
  onContractUpdated,
}) {
  const { user } = useAuth();
  const [contractOverride, setContractOverride] = useState(null);
  const contract =
    contractOverride && contractOverride._id === initialContract?._id
      ? contractOverride
      : initialContract;
  const [tab, setTab] = useState(initialTab);
  const [clauses, setClauses] = useState([]);
  const [loading, setLoading] = useState(Boolean(initialContract && token));
  const [error, setError] = useState(null);
  const [reanalyzing, setReanalyzing] = useState(false);
  const [visibilityBusy, setVisibilityBusy] = useState(false);

  const [riskFilter, setRiskFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [clauseSearch, setClauseSearch] = useState("");
  const [copiedId, setCopiedId] = useState(null);

  // Clause Redline Studio per clause
  const [redlineOpenId, setRedlineOpenId] = useState(null);
  const [redlineStance, setRedlineStance] = useState({});
  const [redlineNote, setRedlineNote] = useState({});
  const [redlineViewDiff, setRedlineViewDiff] = useState({});
  const [redlines, setRedlines] = useState({});
  const [redlineBusy, setRedlineBusy] = useState({});
  const [savedBankId, setSavedBankId] = useState(null);

  // Party perspective & Pre-Signing Negotiation Email Desk
  const [perspParty, setPerspParty] = useState(initialContract?.userPartyName || "");
  const [perspRole, setPerspRole] = useState(initialContract?.userRole || "neutral");
  const [perspBusy, setPerspBusy] = useState(false);
  const [emailTone, setEmailTone] = useState("collaborative");
  const [emailBusy, setEmailBusy] = useState(false);
  const [negEmail, setNegEmail] = useState(null);
  const [qaMode, setQaMode] = useState("facts");

  // Missing-clause AI drafter
  const [draftedMissing, setDraftedMissing] = useState({});
  const [draftMissingBusy, setDraftMissingBusy] = useState({});

  // Inline Playbook Compliance Audit
  const [playbookPreset, setPlaybookPreset] = useState("");
  const [playbookEval, setPlaybookEval] = useState(null);
  const [playbookBusy, setPlaybookBusy] = useState(false);

  // Document viewer state
  const [docPage, setDocPage] = useState(1);
  const [showAllPages, setShowAllPages] = useState(true);
  const [highlightText, setHighlightText] = useState("");
  const [pdfUrl, setPdfUrl] = useState(null);
  const [pdfError, setPdfError] = useState(null);
  const pageRefs = useRef({});
  const chatEndRef = useRef(null);
  const turnSeqRef = useRef(0);

  // Multi-turn Q&A state
  const [qaQuery, setQaQuery] = useState("");
  const [qaLoading, setQaLoading] = useState(false);
  const [pendingQuery, setPendingQuery] = useState("");
  const [qaError, setQaError] = useState(null);
  const [chatTurns, setChatTurns] = useState([]);
  const [feedbackMap, setFeedbackMap] = useState({});
  const [feedbackBusy, setFeedbackBusy] = useState({});
  const [exporting, setExporting] = useState(false);

  const contractId = contract?._id;
  const isPdf = (contract?.fileType || "").toLowerCase() === "pdf";
  const pdfLoading = tab === "document" && isPdf && Boolean(contractId && token) && !pdfUrl && !pdfError;

  useEffect(() => {
    if (!contractId || !token) return;
    let cancelled = false;
    Promise.all([
      contractsApi.clauses(token, contractId),
      contractsApi.qaHistory(token, contractId).catch(() => ({ history: [] })),
    ])
      .then(([cData, hData]) => {
        if (cancelled) return;
        setClauses(cData.clauses || []);
        const hist = hData.history || [];
        setChatTurns(hist.slice(0, 12).reverse().map(historyItemToTurn));
        const map = {};
        hist.forEach((h) => { if (h.feedback?.rating) map[h._id] = h.feedback.rating; });
        setFeedbackMap(map);
        setError(null);
      })
      .catch((err) => { if (!cancelled) setError(err.message); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [contractId, token]);

  useEffect(() => {
    if (tab === "qa" && (chatTurns.length > 0 || qaLoading)) {
      chatEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }, [tab, chatTurns.length, qaLoading]);

  useEffect(() => {
    if (tab !== "document" || !isPdf || !contractId || !token || pdfUrl || pdfError) return undefined;
    let cancelled = false;
    contractsApi
      .fetchFileBlobUrl(token, contractId)
      .then((url) => {
        if (!cancelled) setPdfUrl(url);
        else URL.revokeObjectURL(url);
      })
      .catch((err) => {
        if (!cancelled) setPdfError(err.message || "Inline PDF preview unavailable.");
      });
    return () => { cancelled = true; };
  }, [tab, isPdf, contractId, token, pdfUrl, pdfError]);

  useEffect(() => () => { if (pdfUrl) URL.revokeObjectURL(pdfUrl); }, [pdfUrl]);

  useEffect(() => {
    if (!contractId) return;
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [contractId, onClose]);

  const riskCounts = useMemo(() => {
    if (!clauses.length) {
      return {
        high: contract?.riskSummary?.high || 0,
        medium: contract?.riskSummary?.medium || 0,
        low: contract?.riskSummary?.low || 0,
      };
    }
    return clauses.reduce(
      (acc, c) => {
        const lvl = (c.riskLevel || "low").toLowerCase();
        acc[lvl] = (acc[lvl] || 0) + 1;
        return acc;
      },
      { high: 0, medium: 0, low: 0 }
    );
  }, [clauses, contract]);

  const categories = useMemo(
    () => Array.from(new Set(clauses.map((c) => c.clauseType).filter(Boolean))).sort(),
    [clauses]
  );

  const filteredClauses = useMemo(() => {
    const q = clauseSearch.trim().toLowerCase();
    return clauses.filter((c) => {
      if (riskFilter !== "all" && (c.riskLevel || "low").toLowerCase() !== riskFilter) return false;
      if (categoryFilter !== "all" && c.clauseType !== categoryFilter) return false;
      if (!q) return true;
      return `${c.clauseType} ${c.plainEnglish || ""} ${c.indianLawRef || ""} ${c.text} ${c.sectionHeading} ${c.riskReason}`.toLowerCase().includes(q);
    });
  }, [clauses, riskFilter, categoryFilter, clauseSearch]);

  const clausesByPage = useMemo(() => {
    const pages = new Map();
    clauses.forEach((c) => {
      const p = c.pageNumber || 1;
      if (!pages.has(p)) pages.set(p, []);
      pages.get(p).push(c);
    });
    return Array.from(pages.entries()).sort((a, b) => a[0] - b[0]);
  }, [clauses]);

  if (!contract) return null;

  const totalPages = Math.max(1, contract.pageCount || clausesByPage.length || 1);
  const facts = contract.keyFacts || {};
  const brief = contract.negotiationBrief || {};
  const obligationsAndDeadlines = Array.isArray(facts.obligationsAndDeadlines)
    ? facts.obligationsAndDeadlines
    : [];
  const missing = contract.missingClauses || [];
  const totalRisk = Math.max(1, riskCounts.high + riskCounts.medium + riskCounts.low);
  const overall = contract.riskSummary?.overallLevel || (riskCounts.high ? "high" : riskCounts.medium ? "medium" : "low");
  const riskScore = contract.riskSummary?.score ?? 0;

  const jumpToPage = (pageNum) => {
    const clamped = Math.max(1, Math.min(totalPages, pageNum));
    setDocPage(clamped);
    const el = pageRefs.current[clamped];
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const openDocumentAt = (page = 1, snippet = "") => {
    const targetPage = Math.max(1, Math.min(totalPages, page || 1));
    setDocPage(targetPage);
    setHighlightText(snippet || "");
    setTab("document");
    setTimeout(() => {
      const el = pageRefs.current[targetPage];
      if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 120);
  };

  const copyText = async (id, text) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 1600);
    } catch { /* ignore */ }
  };

  const handleReanalyze = async () => {
    if (reanalyzing) return;
    setReanalyzing(true);
    setError(null);
    try {
      const data = await contractsApi.extract(token, contract._id);
      if (data.document) {
        setContractOverride(data.document);
        onContractUpdated?.(data.document);
      }
      const cData = await contractsApi.clauses(token, contract._id);
      setClauses(cData.clauses || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setReanalyzing(false);
    }
  };

  const toggleVisibility = async () => {
    if (visibilityBusy) return;
    const nextVis = contract.visibility === "team" ? "private" : "team";
    setVisibilityBusy(true);
    setError(null);
    try {
      await contractsApi.setVisibility(token, contract._id, nextVis);
      const updated = { ...contract, visibility: nextVis };
      setContractOverride(updated);
      onContractUpdated?.(updated);
    } catch (err) {
      setError(err.message);
    } finally {
      setVisibilityBusy(false);
    }
  };

  const runRedline = async (clause, stanceOverride) => {
    if (!clause?._id || redlineBusy[clause._id]) return;
    const chosenStance = stanceOverride || redlineStance[clause._id] || "balanced";
    const instruction = (redlineNote[clause._id] || "").trim();
    setRedlineOpenId(clause._id);
    setRedlineStance((p) => ({ ...p, [clause._id]: chosenStance }));
    setRedlineBusy((p) => ({ ...p, [clause._id]: true }));
    try {
      const data = await contractsApi.suggestRedline(token, contract._id, clause._id, {
        stance: chosenStance,
        customInstruction: instruction,
      });
      setRedlines((p) => ({ ...p, [clause._id]: data }));
    } catch (err) {
      setError(err.message);
    } finally {
      setRedlineBusy((p) => ({ ...p, [clause._id]: false }));
    }
  };

  const handleDraftMissingClause = async (item) => {
    const key = item.clauseType;
    if (!key || draftMissingBusy[key]) return;
    setDraftMissingBusy((p) => ({ ...p, [key]: true }));
    setError(null);
    try {
      const data = await contractsApi.draftMissingClause(token, contract._id, {
        clauseType: item.clauseType,
        reason: item.reason,
      });
      setDraftedMissing((p) => ({ ...p, [key]: data }));
    } catch (err) {
      setError(err.message);
    } finally {
      setDraftMissingBusy((p) => ({ ...p, [key]: false }));
    }
  };

  const runPlaybookAudit = async (presetOverride) => {
    const targetPreset = presetOverride !== undefined ? presetOverride : playbookPreset;
    setPlaybookBusy(true);
    setError(null);
    try {
      const res = await playbookApi.evaluate(token, contract._id, {
        presetId: targetPreset || undefined,
        useAiAudit: true,
      });
      setPlaybookEval(res);
    } catch (err) {
      setError(err.message);
    } finally {
      setPlaybookBusy(false);
    }
  };

  const handleSavePerspective = async (nextParty, nextRole) => {
    setPerspParty(nextParty);
    setPerspRole(nextRole);
    setPerspBusy(true);
    setError(null);
    try {
      const res = await contractsApi.setPerspective(token, contract._id, {
        userPartyName: nextParty,
        userRole: nextRole,
      });
      if (res.document) {
        setContractOverride(res.document);
        onContractUpdated?.(res.document);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setPerspBusy(false);
    }
  };

  const handleDraftNegEmail = async () => {
    if (emailBusy) return;
    setEmailBusy(true);
    setError(null);
    try {
      const accepted = Object.entries(redlines).map(([, rl]) => ({
        clause_type: rl.clause_type,
        suggested_text: rl.suggested_text,
      }));
      const res = await contractsApi.negotiationEmail(token, contract._id, {
        representedParty: contract.userPartyName || perspParty,
        tone: emailTone,
        acceptedRedlines: accepted,
      });
      setNegEmail(res);
    } catch (err) {
      setError(err.message);
    } finally {
      setEmailBusy(false);
    }
  };

  const saveRedlineToClauseBank = async (clause, rl) => {
    try {
      await clauseBankApi.save(token, {
        title: `${clause.clauseType} (${(rl.stance || "balanced").replace("_", " ")})`,
        clauseType: clause.clauseType,
        stance: rl.stance || "balanced",
        jurisdiction: facts.governingLaw || "India",
        text: rl.suggested_text,
      });
      setSavedBankId(clause._id);
      setTimeout(() => setSavedBankId(null), 1800);
    } catch (err) {
      setError(err.message);
    }
  };

  const askQuestion = async (questionText) => {
    const q = (questionText ?? qaQuery).trim();
    if (!q || qaLoading) return;
    setQaQuery("");
    setPendingQuery(q);
    setQaLoading(true);
    setQaError(null);

    const recentTurns = chatTurns
      .filter((t) => !t.insufficient_information && t.answer)
      .slice(-6)
      .map((t) => ({ query: t.query, answer: t.answer }));

    try {
      const data = await contractsApi.ask(token, contract._id, q, recentTurns, qaMode);
      turnSeqRef.current += 1;
      const newTurn = {
        id: data.qaId || `live-${turnSeqRef.current}`,
        qaId: data.qaId || null,
        query: q,
        answer: data.answer || data.message || "",
        message: data.message || "",
        citations: data.citations || [],
        indian_law_refs: data.indian_law_refs || [],
        suggested_followups: data.suggested_followups || [],
        confidence: data.confidence || "NONE",
        insufficient_information: Boolean(data.insufficient_information),
        latencyMs: data.latencyMs || 0,
        results: data.results || [],
        createdAt: new Date().toISOString(),
      };
      setChatTurns((prev) => [...prev, newTurn]);
    } catch (err) {
      setQaError(err.message);
    } finally {
      setPendingQuery("");
      setQaLoading(false);
    }
  };

  const rateAnswer = async (qaId, rating) => {
    if (!qaId || feedbackBusy[qaId]) return;
    setFeedbackBusy((p) => ({ ...p, [qaId]: true }));
    setQaError(null);
    try {
      await feedbackApi.submit(token, { qaId, rating });
      setFeedbackMap((p) => ({ ...p, [qaId]: rating }));
    } catch (err) {
      setQaError(err.message || "Could not save your rating.");
    } finally {
      setFeedbackBusy((p) => ({ ...p, [qaId]: false }));
    }
  };

  const exportMd = async () => {
    setExporting(true);
    try {
      await contractsApi.downloadReport(token, contract._id, contract.title || contract.fileName);
    } catch (err) {
      setError(err.message);
    } finally {
      setExporting(false);
    }
  };

  const factRows = [
    ["Parties", Array.isArray(facts.parties) && facts.parties.length ? facts.parties.join(" · ") : "Not specified"],
    ["Effective Date", facts.effectiveDate || "Not specified"],
    ["Term / Duration", facts.expiryOrTerm || "Not specified"],
    ["Payment Terms", facts.paymentTerms || "Not specified"],
    ["Notice Period", facts.noticePeriod || "Not specified"],
    ["Governing Law", facts.governingLaw || "Not specified"],
  ];

  const visiblePages = showAllPages
    ? clausesByPage
    : clausesByPage.filter(([p]) => p === docPage);

  const verdictTone =
    /high/i.test(brief.verdict || "") || overall === "high"
      ? "high"
      : /negotiate/i.test(brief.verdict || "") || overall === "medium"
        ? "medium"
        : "low";

  return (
    <motion.div
      className="drawer-backdrop"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.2 }}
      onClick={onClose}
    >
      <motion.aside
        className="drawer-panel"
        role="dialog"
        aria-modal="true"
        aria-label={`Inspect ${contract.title}`}
        initial={{ x: 56, opacity: 0.5 }}
        animate={{ x: 0, opacity: 1 }}
        exit={{ x: 56, opacity: 0 }}
        transition={SPRING_DRAWER}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="drawer-header">
          <div className="drawer-title-group">
            <div className="drawer-meta-line">
              <span className="mono-tag">{(contract.fileType || "doc").toUpperCase()}</span>
              {contract.ocrUsed && <span className="mono-tag">OCR</span>}
              {contract.visibility === "team" && <span className="mono-tag">TEAM</span>}
              <span className={`risk-pill risk-${overall}`}>{overall.toUpperCase()} RISK · {riskScore}/100</span>
              <span className="drawer-meta-sep">{totalPages} {totalPages === 1 ? "page" : "pages"}</span>
            </div>
            <h2 className="drawer-title">{contract.title || contract.fileName}</h2>
            <p className="drawer-filename">{contract.fileName}</p>
          </div>

          <div className="drawer-header-actions">
            {user?.organizationId && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={toggleVisibility}
                disabled={visibilityBusy}
                title="Toggle team visibility"
              >
                {contract.visibility === "team" ? "Shared" : "Private"}
              </button>
            )}
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handleReanalyze}
              disabled={reanalyzing}
              title="Re-extract clauses, risk scores, negotiation brief, and vectors"
            >
              <RefreshIcon size={14} /> {reanalyzing ? "Analyzing..." : "Re-analyze"}
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => printReport(contract, clauses)}>
              <PrinterIcon size={14} /> PDF
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={exportMd} disabled={exporting}>
              <DownloadIcon size={14} /> {exporting ? "..." : ".md"}
            </button>
            <button type="button" className="icon-btn" onClick={onClose} aria-label="Close panel">
              <XIcon size={18} />
            </button>
          </div>
        </div>

        <div className="perspective-bar">
          <span className="mono-caption">Reviewing As:</span>
          {(facts.parties || []).slice(0, 2).map((p) => (
            <button
              key={p}
              type="button"
              className={`chip-btn ${perspParty === p ? "chip-active" : ""}`}
              disabled={perspBusy}
              onClick={() => handleSavePerspective(p, perspRole === "neutral" ? "client_buyer" : perspRole)}
            >
              {p.length > 28 ? `${p.slice(0, 28)}…` : p}
            </button>
          ))}
          <select
            className="select-compact"
            value={perspRole}
            disabled={perspBusy}
            aria-label="Represented commercial role"
            onChange={(e) => handleSavePerspective(perspParty, e.target.value)}
          >
            {ROLE_OPTIONS.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
          </select>
          {perspBusy && <span className="mono-caption">Recalibrating...</span>}
        </div>

        <div className="drawer-tabs" role="tablist">
          {[
            { id: "overview", label: "Overview", icon: <FileTextIcon size={14} /> },
            { id: "clauses", label: "Clauses", icon: <ShieldAlertIcon size={14} />, count: clauses.length },
            { id: "loopholes", label: "Loopholes", icon: <AlertTriangleIcon size={14} />, count: contract.loopholes?.length || null },
            { id: "protect", label: "Protect Side", icon: <PenToolIcon size={14} /> },
            { id: "counsel", label: "Counsel", icon: <GavelIcon size={14} /> },
            { id: "document", label: "Document", icon: <BookOpenIcon size={14} /> },
            { id: "qa", label: "Research", icon: <MessageIcon size={14} />, count: chatTurns.length || null },
            { id: "playbook", label: "Playbook", icon: <ShieldCheckIcon size={14} /> },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              className={`drawer-tab ${tab === t.id ? "active" : ""}`}
              onClick={() => setTab(t.id)}
            >
              {t.icon} {t.label}
              {t.count !== undefined && t.count !== null && <span className="tab-count">{t.count}</span>}
              {tab === t.id && (
                <motion.span
                  layoutId="drawer-tab-underline"
                  className="drawer-tab-underline"
                  transition={SPRING_SNAPPY}
                />
              )}
            </button>
          ))}
        </div>

        <div className="drawer-body">
          {error && <div className="alert alert-error" style={{ marginBottom: 14 }}>{error}</div>}

          <AnimatePresence mode="wait">
            {tab === "overview" && (
              <FadePanel panelKey="overview" className="drawer-stack">
                <section className="panel-section">
                  <div className="section-head-row">
                    <span className="section-eyebrow">Executive Summary</span>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => { setTab("playbook"); if (!playbookEval) runPlaybookAudit(); }}
                    >
                      <ShieldCheckIcon size={14} /> Run Playbook Audit
                    </button>
                  </div>
                  <p className="summary-prose">{contract.summary || "Click Re-analyze to generate an executive summary."}</p>
                </section>

                {(brief.verdict || brief.topDealBreakers?.length > 0 || brief.negotiationPriorities?.length > 0) && (
                  <section className="panel-section">
                    <div className="section-head-row">
                      <span className="section-eyebrow"><ScaleIcon size={13} /> Pre-Signing Negotiation Desk</span>
                      <div className="risk-jump-pills">
                        {brief.counterpartyPosture && <span className="mono-tag">{brief.counterpartyPosture}</span>}
                        {brief.verdict && <span className={`risk-pill risk-${verdictTone}`}>{brief.verdict}</span>}
                      </div>
                    </div>
                    <div className="brief-two-col">
                      {brief.topDealBreakers?.length > 0 && (
                        <div className="brief-card">
                          <span className="brief-card-label">Critical Deal-Breakers</span>
                          <ul className="clean-list">
                            {brief.topDealBreakers.map((item, idx) => <li key={idx}>{item}</li>)}
                          </ul>
                        </div>
                      )}
                      {brief.negotiationPriorities?.length > 0 && (
                        <div className="brief-card">
                          <span className="brief-card-label">Recommended Pre-Signing Amendments</span>
                          <ul className="clean-list">
                            {brief.negotiationPriorities.map((item, idx) => <li key={idx}>{item}</li>)}
                          </ul>
                        </div>
                      )}
                      {brief.walkAwayRedLines?.length > 0 && (
                        <div className="brief-card">
                          <span className="brief-card-label">Walk-Away Red Lines</span>
                          <ul className="clean-list">
                            {brief.walkAwayRedLines.map((item, idx) => <li key={idx}>{item}</li>)}
                          </ul>
                        </div>
                      )}
                      {brief.tradeOffStrategy?.length > 0 && (
                        <div className="brief-card">
                          <span className="brief-card-label">Tactical Trade-Off Strategy</span>
                          <ul className="clean-list">
                            {brief.tradeOffStrategy.map((item, idx) => <li key={idx}>{item}</li>)}
                          </ul>
                        </div>
                      )}
                    </div>

                    <div className="neg-email-bar">
                      <div className="segmented-control">
                        {["collaborative", "firm", "executive"].map((t) => (
                          <button key={t} type="button" className={`seg-btn ${emailTone === t ? "active" : ""}`} onClick={() => setEmailTone(t)}>
                            {t[0].toUpperCase() + t.slice(1)}
                          </button>
                        ))}
                      </div>
                      <div className="clause-head-right">
                        <button type="button" className="btn btn-secondary btn-sm" onClick={handleDraftNegEmail} disabled={emailBusy}>
                          <MailIcon size={13} /> {emailBusy ? "Drafting Email..." : "Draft Counterparty Negotiation Email"}
                        </button>
                        <button type="button" className="btn btn-primary btn-sm" onClick={() => setTab("protect")}>
                          <PenToolIcon size={13} /> Rewrite Contract for My Side
                        </button>
                      </div>
                    </div>

                    {negEmail && (
                      <div className="drafted-missing-box" style={{ marginTop: 10 }}>
                        <div className="section-head-row">
                          <strong>Subject: {negEmail.subject}</strong>
                          <button type="button" className="btn btn-ghost btn-sm" onClick={() => copyText("neg-email", `Subject: ${negEmail.subject}\n\n${negEmail.email_body}`)}>
                            {copiedId === "neg-email" ? <><CheckIcon size={13} /> Copied</> : <><CopyIcon size={13} /> Copy Email</>}
                          </button>
                        </div>
                        <pre className="paper-manuscript" style={{ marginTop: 6, fontSize: 12.5 }}>{negEmail.email_body}</pre>
                      </div>
                    )}
                  </section>
                )}

                {contract.scorecard?.overallHealth > 0 && (
                  <section className="panel-section">
                    <div className="section-head-row">
                      <span className="section-eyebrow">5-Axis Legal Health Scorecard</span>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setTab("loopholes")}>
                        View Loopholes &amp; Corrective Measures →
                      </button>
                    </div>
                    <div className="scorecard-grid">
                      {[
                        ["Health", contract.scorecard.overallHealth],
                        ["Loophole Seal", contract.scorecard.loopholeScore],
                        ["User Protection", contract.scorecard.userFavorability],
                        ["Enforceability", contract.scorecard.enforceabilityScore],
                      ].map(([lbl, val]) => (
                        <div key={lbl} className="scorecard-cell">
                          <div className="section-head-row">
                            <span className="scorecard-label">{lbl}</span>
                            <strong className="mono-caption">{val}/100</strong>
                          </div>
                          <div className="mini-score-track">
                            <span className={`mini-score-fill ${val >= 75 ? "seg-low" : val >= 50 ? "seg-medium" : "seg-high"}`} style={{ width: `${Math.max(4, Math.min(100, val))}%` }} />
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                <section className="panel-section">
                  <div className="section-head-row">
                    <span className="section-eyebrow">Risk Distribution</span>
                    <div className="risk-jump-pills">
                      {["high", "medium", "low"].map((lvl) => (
                        <button
                          key={lvl}
                          type="button"
                          className={`risk-pill risk-${lvl} clickable-pill`}
                          onClick={() => { setRiskFilter(lvl); setTab("clauses"); }}
                        >
                          {riskCounts[lvl]} {lvl[0].toUpperCase() + lvl.slice(1)}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="risk-bar" role="img" aria-label="Clause risk breakdown">
                    <motion.div
                      className="risk-bar-seg seg-high"
                      initial={{ width: 0 }}
                      animate={{ width: `${(riskCounts.high / totalRisk) * 100}%` }}
                      transition={{ duration: 0.4, ease: EASE_EDITORIAL }}
                    />
                    <motion.div
                      className="risk-bar-seg seg-medium"
                      initial={{ width: 0 }}
                      animate={{ width: `${(riskCounts.medium / totalRisk) * 100}%` }}
                      transition={{ duration: 0.4, delay: 0.05, ease: EASE_EDITORIAL }}
                    />
                    <motion.div
                      className="risk-bar-seg seg-low"
                      initial={{ width: 0 }}
                      animate={{ width: `${(riskCounts.low / totalRisk) * 100}%` }}
                      transition={{ duration: 0.4, delay: 0.1, ease: EASE_EDITORIAL }}
                    />
                  </div>
                </section>

                <section className="panel-section">
                  <div className="section-eyebrow">Extracted Key Facts</div>
                  <dl className="facts-grid">
                    {factRows.map(([label, val]) => (
                      <div key={label} className="fact-item"><dt>{label}</dt><dd>{val}</dd></div>
                    ))}
                  </dl>
                </section>

                {obligationsAndDeadlines.length > 0 ? (
                  <section className="panel-section">
                    <div className="section-head-row">
                      <span className="section-eyebrow">Obligations &amp; Deadlines</span>
                      <div className="clause-head-right">
                        <span className="mono-caption">{obligationsAndDeadlines.length} tracked</span>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => contractsApi.downloadDeadlinesIcs(token, contract._id, contract.title || "contract")}
                        >
                          <CalendarIcon size={13} /> Export .ics
                        </button>
                      </div>
                    </div>
                    <div className="obligations-table-wrap">
                      <table className="obligations-table">
                        <thead>
                          <tr>
                            <th>Party</th>
                            <th>Obligation</th>
                            <th>Deadline</th>
                            <th>Ref</th>
                          </tr>
                        </thead>
                        <tbody>
                          {obligationsAndDeadlines.map((ob, idx) => (
                            <tr key={idx}>
                              <td className="obligation-party">{ob.party || "Party"}</td>
                              <td>{ob.obligation}</td>
                              <td className="obligation-deadline">{ob.deadline || "Ongoing"}</td>
                              <td>
                                {ob.sourceRef ? (
                                  <button
                                    type="button"
                                    className="clause-location-link"
                                    onClick={() => openDocumentAt(parsePage(ob.sourceRef), ob.obligation)}
                                  >
                                    {ob.sourceRef}
                                  </button>
                                ) : (
                                  <span className="mono-caption">—</span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </section>
                ) : (
                  Array.isArray(facts.keyObligations) && facts.keyObligations.length > 0 && (
                    <section className="panel-section">
                      <div className="section-eyebrow">Primary Obligations</div>
                      <ul className="clean-list">
                        {facts.keyObligations.map((ob, i) => <li key={i}>{ob}</li>)}
                      </ul>
                    </section>
                  )
                )}

                {missing.length > 0 && (
                  <section className="panel-section">
                    <div className="section-head-row">
                      <span className="section-eyebrow">Missing Standard Protections</span>
                      <span className="mono-caption">{missing.length} flagged</span>
                    </div>
                    <div className="missing-list">
                      {missing.map((m, i) => {
                        const drafted = draftedMissing[m.clauseType];
                        const busy = Boolean(draftMissingBusy[m.clauseType]);
                        return (
                          <div key={i} className="missing-item">
                            <div className="missing-item-head">
                              <span className="missing-item-title">
                                <AlertTriangleIcon size={14} /> {m.clauseType}
                              </span>
                              <div className="clause-head-right">
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm"
                                  onClick={() => handleDraftMissingClause(m)}
                                  disabled={busy}
                                >
                                  <PenToolIcon size={13} /> {busy ? "Drafting..." : drafted ? "Regenerate" : "Draft Clause"}
                                </button>
                                <span className={`risk-pill risk-${m.severity || "medium"}`}>
                                  {(m.severity || "medium").toUpperCase()}
                                </span>
                              </div>
                            </div>
                            <p className="missing-item-reason">{m.reason}</p>

                            <AnimatePresence>
                              {drafted && (
                                <ExpandableSection className="drafted-missing-box">
                                  <div className="section-head-row">
                                    <span className="section-eyebrow">Ready-to-Insert Clause · {drafted.clause_heading}</span>
                                    <button
                                      type="button"
                                      className="btn btn-ghost btn-sm"
                                      onClick={() => copyText(`miss-${m.clauseType}`, `${drafted.clause_heading}\n\n${drafted.suggested_clause_text}`)}
                                    >
                                      {copiedId === `miss-${m.clauseType}` ? <><CheckIcon size={13} /> Copied</> : <><CopyIcon size={13} /> Copy</>}
                                    </button>
                                  </div>
                                  <p className="redline-suggested-text">{drafted.suggested_clause_text}</p>
                                  {drafted.placement_guidance && (
                                    <p className="mono-caption">Placement: {drafted.placement_guidance}</p>
                                  )}
                                  {drafted.negotiation_rationale && (
                                    <p className="muted-caption">{drafted.negotiation_rationale}</p>
                                  )}
                                </ExpandableSection>
                              )}
                            </AnimatePresence>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                )}

                <p className="legal-disclaimer">
                  Review work product prepared for commercial assessment and counsel reference — confirm with qualified counsel prior to execution.
                </p>
              </FadePanel>
            )}

            {tab === "loopholes" && (
              <FadePanel panelKey="loopholes">
                <LoopholeAuditPanel
                  contract={contract}
                  token={token}
                  onContractUpdated={(updatedDoc) => {
                    setContractOverride(updatedDoc);
                    onContractUpdated?.(updatedDoc);
                  }}
                  onOpenProtectRewrite={() => setTab("protect")}
                />
              </FadePanel>
            )}

            {tab === "protect" && (
              <FadePanel panelKey="protect">
                <ProtectMySidePanel
                  contract={contract}
                  token={token}
                  onSavedNewVersion={(newDoc) => onContractUpdated?.(newDoc)}
                />
              </FadePanel>
            )}

            {tab === "counsel" && (
              <FadePanel panelKey="counsel">
                <CounselStrategyPanel contract={contract} token={token} />
              </FadePanel>
            )}

            {tab === "clauses" && (
              <FadePanel panelKey="clauses" className="drawer-stack">
                <div className="clause-toolbar">
                  <div className="segmented-control">
                    {[
                      ["all", `All (${clauses.length})`],
                      ["high", `High (${riskCounts.high})`],
                      ["medium", `Med (${riskCounts.medium})`],
                      ["low", `Low (${riskCounts.low})`],
                    ].map(([k, label]) => (
                      <button
                        key={k}
                        type="button"
                        className={`seg-btn ${riskFilter === k ? "active" : ""}`}
                        onClick={() => setRiskFilter(k)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <select className="select-compact" value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} aria-label="Filter by category">
                    <option value="all">All Categories</option>
                    {categories.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                  <div className="inline-search">
                    <SearchIcon size={14} />
                    <input type="text" value={clauseSearch} onChange={(e) => setClauseSearch(e.target.value)} placeholder="Filter clauses..." />
                  </div>
                </div>

                {loading ? (
                  <div className="state-box"><div className="spinner" /><p>Loading clauses...</p></div>
                ) : !filteredClauses.length ? (
                  <div className="state-box"><p>No clauses match your filter.</p></div>
                ) : (
                  <div className="clause-list">
                    {filteredClauses.map((clause, i) => {
                      const lvl = (clause.riskLevel || "low").toLowerCase();
                      const cid = clause._id || String(i);
                      const rl = redlines[cid];
                      const studioOpen = redlineOpenId === cid || Boolean(rl);
                      const curStance = redlineStance[cid] || "balanced";
                      const showDiff = redlineViewDiff[cid] !== false;
                      const diffSegs = rl && showDiff ? inlineWordDiff(clause.text, rl.suggested_text) : null;

                      return (
                        <article key={cid} className={`clause-item border-risk-${lvl}`}>
                          <div className="clause-item-head">
                            <div className="clause-title-wrap">
                              <span className="clause-category">{clause.clauseType}</span>
                              <button
                                type="button"
                                className="clause-location-link"
                                onClick={() => openDocumentAt(clause.pageNumber || 1, clause.text)}
                              >
                                Page {clause.pageNumber || 1} · {clause.sectionHeading || "General"} →
                              </button>
                            </div>
                            <div className="clause-head-right">
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                onClick={() => {
                                  if (studioOpen && !rl) setRedlineOpenId(null);
                                  else if (!rl) runRedline(clause, curStance);
                                  else setRedlineOpenId((curr) => (curr === cid ? null : cid));
                                }}
                                disabled={Boolean(redlineBusy[cid])}
                              >
                                <SlidersIcon size={13} />
                                {redlineBusy[cid] ? "Drafting..." : rl ? "Redline Studio" : "Redline"}
                              </button>
                              <button
                                type="button"
                                className="icon-btn"
                                onClick={() => copyText(cid, `[${clause.clauseType} — Page ${clause.pageNumber || 1}]\n${clause.text}`)}
                                aria-label="Copy clause"
                              >
                                {copiedId === cid ? <CheckIcon size={14} className="text-accent" /> : <CopyIcon size={14} />}
                              </button>
                              <span className={`risk-pill risk-${lvl}`}>{lvl.toUpperCase()}</span>
                            </div>
                          </div>

                          {clause.plainEnglish && (
                            <div className="clause-explanation-box">
                              <span className="section-eyebrow">Clause Interpretation</span>
                              <p className="clause-explanation-text">{clause.plainEnglish}</p>
                            </div>
                          )}

                          {clause.indianLawRef && (
                            <div className="law-ref-row">
                              <span className="law-ref-badge">Indian Statute</span>
                              <span className="law-ref-text">{clause.indianLawRef}</span>
                            </div>
                          )}

                          {clause.ipcBnsRef && (
                            <div className="law-ref-row">
                              <span className="law-ref-badge law-ref-penal">IPC / BNS 2023</span>
                              <span className="law-ref-text">{clause.ipcBnsRef}</span>
                            </div>
                          )}

                          {clause.riskReason && <p className="clause-rationale"><strong>Risk note:</strong> {clause.riskReason}</p>}

                          <details className="clause-source-details">
                            <summary>Original contract wording (Page {clause.pageNumber || 1} · {clause.sectionHeading || "General"})</summary>
                            <p className="clause-quote">{clause.text}</p>
                          </details>

                          <AnimatePresence>
                            {studioOpen && (
                              <ExpandableSection className="redline-studio-box">
                                <div className="redline-controls">
                                  <div className="segmented-control">
                                    {STANCE_OPTIONS.map((opt) => (
                                      <button
                                        key={opt.id}
                                        type="button"
                                        className={`seg-btn ${curStance === opt.id ? "active" : ""}`}
                                        disabled={Boolean(redlineBusy[cid])}
                                        onClick={() => runRedline(clause, opt.id)}
                                      >
                                        {opt.label}
                                      </button>
                                    ))}
                                  </div>
                                  <div className="redline-directive-row">
                                    <input
                                      type="text"
                                      className="text-input input-sm"
                                      placeholder="Optional instruction (e.g., 'Cap at 6 months fees' or 'Add 30-day cure')"
                                      value={redlineNote[cid] || ""}
                                      onChange={(e) => setRedlineNote((p) => ({ ...p, [cid]: e.target.value }))}
                                      disabled={Boolean(redlineBusy[cid])}
                                    />
                                    <button
                                      type="button"
                                      className="btn btn-primary btn-sm"
                                      onClick={() => runRedline(clause, curStance)}
                                      disabled={Boolean(redlineBusy[cid])}
                                    >
                                      {redlineBusy[cid] ? "Drafting..." : "Regenerate"}
                                    </button>
                                  </div>
                                </div>

                                {rl && (
                                  <div className="redline-result-body">
                                    <div className="section-head-row">
                                      <span className="section-eyebrow">
                                        Proposed Redline ({(rl.stance || curStance).replace("_", " ")})
                                      </span>
                                      <div className="clause-head-right">
                                        {inlineWordDiff(clause.text, rl.suggested_text) && (
                                          <button
                                            type="button"
                                            className="btn btn-ghost btn-sm"
                                            onClick={() => setRedlineViewDiff((p) => ({ ...p, [cid]: !showDiff }))}
                                          >
                                            {showDiff ? "Clean Wording" : "Show Diff"}
                                          </button>
                                        )}
                                        <button
                                          type="button"
                                          className="btn btn-ghost btn-sm"
                                          onClick={() => saveRedlineToClauseBank(clause, rl)}
                                        >
                                          {savedBankId === clause._id ? <><CheckIcon size={13} /> Saved</> : <><BookmarkIcon size={13} /> Save to Bank</>}
                                        </button>
                                        <button
                                          type="button"
                                          className="btn btn-ghost btn-sm"
                                          onClick={() => copyText(`rl-${cid}`, rl.suggested_text)}
                                        >
                                          {copiedId === `rl-${cid}` ? <><CheckIcon size={13} /> Copied</> : <><CopyIcon size={13} /> Copy</>}
                                        </button>
                                      </div>
                                    </div>

                                    {rl.risk_reduction_summary && (
                                      <div className="risk-reduction-line">{rl.risk_reduction_summary}</div>
                                    )}

                                    <div className="redline-suggested-text">
                                      {diffSegs ? (
                                        <p className="redline-prose">
                                          {diffSegs.map((s, idx) =>
                                            s.type === "del" ? <del key={idx} className="diff-del">{s.text}</del>
                                            : s.type === "add" ? <ins key={idx} className="diff-add">{s.text}</ins>
                                            : <span key={idx}>{s.text}</span>
                                          )}
                                        </p>
                                      ) : (
                                        <p>{rl.suggested_text}</p>
                                      )}
                                    </div>

                                    {rl.rationale && <p className="muted-caption">{rl.rationale}</p>}

                                    {rl.fallback_compromise && (
                                      <div className="tier2-box">
                                        <div className="section-head-row">
                                          <span className="mono-caption">Tier-2 Compromise (if counterparty pushes back)</span>
                                          <button
                                            type="button"
                                            className="btn btn-ghost btn-sm"
                                            onClick={() => copyText(`rl2-${cid}`, rl.fallback_compromise)}
                                          >
                                            {copiedId === `rl2-${cid}` ? <CheckIcon size={12} /> : <CopyIcon size={12} />}
                                          </button>
                                        </div>
                                        <p>{rl.fallback_compromise}</p>
                                      </div>
                                    )}

                                    {rl.talking_points?.length > 0 && (
                                      <ul className="clean-list">
                                        {rl.talking_points.map((pt, j) => <li key={j}>{pt}</li>)}
                                      </ul>
                                    )}
                                  </div>
                                )}
                              </ExpandableSection>
                            )}
                          </AnimatePresence>
                        </article>
                      );
                    })}
                  </div>
                )}
                <p className="legal-disclaimer">
                  Clause risk assessments, interpretations, and proposed redlines are prepared for counsel review prior to execution.
                </p>
              </FadePanel>
            )}

            {tab === "document" && (
              <FadePanel panelKey="document" className="drawer-stack">
                <div className="section-head-row">
                  <div>
                    <span className="section-eyebrow">Source Document Viewer</span>
                    <p className="muted-caption">
                      Page {docPage} of {totalPages}{highlightText ? " · Cited clause highlighted" : ""}
                    </p>
                  </div>
                  <div className="page-jump-controls">
                    {pdfUrl && (
                      <a href={pdfUrl} target="_blank" rel="noopener noreferrer" className="btn btn-secondary btn-sm">
                        Open PDF
                      </a>
                    )}
                    <button type="button" className="seg-btn" disabled={docPage <= 1} onClick={() => jumpToPage(docPage - 1)}>
                      Prev
                    </button>
                    {Array.from({ length: Math.min(totalPages, 10) }, (_, i) => i + 1).map((p) => (
                      <button key={p} type="button" className={`seg-btn ${docPage === p ? "active" : ""}`} onClick={() => jumpToPage(p)}>
                        P{p}
                      </button>
                    ))}
                    <button type="button" className="seg-btn" disabled={docPage >= totalPages} onClick={() => jumpToPage(docPage + 1)}>
                      Next
                    </button>
                  </div>
                </div>

                {isPdf && (
                  <div className="pdf-viewer-frame">
                    {pdfLoading ? (
                      <div className="state-box"><div className="spinner" /><p>Loading PDF preview...</p></div>
                    ) : pdfUrl ? (
                      <iframe
                        key={`${pdfUrl}-${docPage}`}
                        src={`${pdfUrl}#page=${docPage}`}
                        title={contract.title || contract.fileName}
                        className="pdf-iframe"
                      />
                    ) : (
                      <div className="state-box muted">
                        <p>{pdfError || "Inline PDF preview unavailable; synchronized clauses shown below."}</p>
                      </div>
                    )}
                  </div>
                )}

                <div className="section-head-row">
                  <span className="section-eyebrow">Synchronized Extracted Text</span>
                  <div className="segmented-control">
                    <button type="button" className={`seg-btn ${showAllPages ? "active" : ""}`} onClick={() => setShowAllPages(true)}>
                      All Pages
                    </button>
                    <button type="button" className={`seg-btn ${!showAllPages ? "active" : ""}`} onClick={() => setShowAllPages(false)}>
                      Page {docPage} Only
                    </button>
                  </div>
                </div>

                <div className="source-reader-pages">
                  {visiblePages.map(([pageNum, list]) => (
                    <section
                      key={pageNum}
                      ref={(el) => { pageRefs.current[pageNum] = el; }}
                      className="source-page-block"
                    >
                      <div className="source-page-header">
                        <span>Page {pageNum}</span>
                        <span className="mono-caption">{list.length} {list.length === 1 ? "provision" : "provisions"}</span>
                      </div>
                      {list.map((c, idx) => {
                        const hit = highlightText && (c.text.includes(highlightText.slice(0, 60)) || highlightText.includes(c.text.slice(0, 60)));
                        return (
                          <div key={c._id || idx} className={`source-clause-row ${hit ? "highlighted-citation" : ""}`}>
                            <div className="source-clause-meta">
                              <span className="clause-category">{c.clauseType}</span>
                              <span className="mono-caption">{c.sectionHeading || "General"}</span>
                            </div>
                            <p className="source-clause-body">{c.text}</p>
                          </div>
                        );
                      })}
                    </section>
                  ))}
                </div>
              </FadePanel>
            )}

            {tab === "qa" && (
              <FadePanel panelKey="qa" className="chat-workspace">
                <div className="section-head-row" style={{ marginBottom: 8 }}>
                  <span className="mono-caption">Research Mode:</span>
                  <div className="segmented-control">
                    <button type="button" className={`seg-btn ${qaMode === "facts" ? "active" : ""}`} onClick={() => setQaMode("facts")}>
                      Contract Facts
                    </button>
                    <button type="button" className={`seg-btn ${qaMode === "counsel_strategy" ? "active" : ""}`} onClick={() => setQaMode("counsel_strategy")}>
                      Counsel Strategy &amp; IPC/BNS
                    </button>
                  </div>
                </div>

                <div className="chat-thread">
                  {chatTurns.length === 0 && !qaLoading ? (
                    <div className="chat-empty-state">
                      <h3>Clause Research &amp; Statutory Query</h3>
                      <p>
                        Every response cites exact page numbers and quotes the governing provision verbatim. Switch to Counsel Strategy mode to evaluate civil remedies and IPC/BNS 2023 applicability.
                      </p>
                      <div className="prompt-chips">
                        {SAMPLE_QUESTIONS.map((q) => (
                          <button key={q} type="button" className="chip-btn" onClick={() => askQuestion(q)} disabled={qaLoading}>{q}</button>
                        ))}
                      </div>
                    </div>
                  ) : (
                    chatTurns.map((turn, turnIdx) => {
                      const isLatest = turnIdx === chatTurns.length - 1;
                      return (
                        <motion.div
                          key={turn.id}
                          className="chat-turn"
                          initial={{ opacity: 0, y: 8 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ duration: 0.24, ease: EASE_EDITORIAL }}
                        >
                          <div className="chat-bubble-user">{turn.query}</div>

                          {turn.insufficient_information ? (
                            <div className="chat-bubble-ai is-refusal">
                              <div className="qa-refusal-head">
                                <AlertTriangleIcon size={15} />
                                <strong>Not specified in this contract</strong>
                              </div>
                              <FormattedText text={turn.answer || turn.message} className="qa-refusal-body" />
                            </div>
                          ) : (
                            <div className="chat-bubble-ai">
                              <div className="qa-answer-top">
                                <span className="qa-answer-label">
                                  <CheckCircleIcon size={14} /> Plain-English Answer
                                </span>
                                <div className="qa-answer-badges">
                                  {turn.latencyMs > 0 && <span className="mono-caption">{(turn.latencyMs / 1000).toFixed(1)}s</span>}
                                  {turn.confidence && turn.confidence !== "NONE" && (
                                    <span className={`confidence-pill conf-${turn.confidence.toLowerCase()}`}>{turn.confidence}</span>
                                  )}
                                  <button
                                    type="button"
                                    className="icon-btn"
                                    onClick={() => copyText(turn.id, turn.answer)}
                                    aria-label="Copy answer"
                                  >
                                    {copiedId === turn.id ? <CheckIcon size={13} className="text-accent" /> : <CopyIcon size={13} />}
                                  </button>
                                </div>
                              </div>

                              <FormattedText text={turn.answer} />

                              {turn.indian_law_refs?.length > 0 && (
                                <div className="law-ref-stack">
                                  <span className="law-ref-badge">Relevant Indian Law</span>
                                  <div className="citation-row">
                                    {turn.indian_law_refs.map((law, i) => (
                                      <span key={i} className="law-ref-pill">{law}</span>
                                    ))}
                                  </div>
                                </div>
                              )}

                              {turn.citations?.length > 0 && (
                                <div className="citation-row">
                                  {turn.citations.map((cite, i) => (
                                    <button
                                      key={i}
                                      type="button"
                                      className="citation-tag clickable-citation"
                                      onClick={() => openDocumentAt(parsePage(cite), turn.results?.[i]?.text || "")}
                                    >
                                      {cite}
                                    </button>
                                  ))}
                                </div>
                              )}

                              {turn.results?.length > 0 && (
                                <details className="evidence-details">
                                  <summary>Supporting contract passages ({turn.results.length})</summary>
                                  <div className="evidence-list">
                                    {turn.results.map((item, i) => (
                                      <div key={item.chunk_id || i} className="evidence-card">
                                        <div className="evidence-meta">
                                          <button type="button" className="clause-location-link" onClick={() => openDocumentAt(item.page_number || 1, item.text)}>
                                            {item.citation || `Page ${item.page_number}, ${item.section}`} →
                                          </button>
                                          <span className="mono-caption">{Math.round((item.score || 0) * 100)}% relevance</span>
                                        </div>
                                        <p className="evidence-text">{item.text}</p>
                                      </div>
                                    ))}
                                  </div>
                                </details>
                              )}

                              {isLatest && turn.suggested_followups?.length > 0 && (
                                <div className="followup-row">
                                  <span className="chip-prefix">Suggested follow-ups</span>
                                  <div className="prompt-chips">
                                    {turn.suggested_followups.map((fq, fIdx) => (
                                      <button
                                        key={fIdx}
                                        type="button"
                                        className="chip-btn"
                                        onClick={() => askQuestion(fq)}
                                        disabled={qaLoading}
                                      >
                                        {fq}
                                      </button>
                                    ))}
                                  </div>
                                </div>
                              )}

                              {turn.qaId && (
                                <div className="feedback-bar">
                                  <span className="feedback-prompt">Was this answer helpful?</span>
                                  <div className="feedback-btns">
                                    <button type="button" className={`feedback-btn ${feedbackMap[turn.qaId] === "up" ? "active-up" : ""}`} onClick={() => rateAnswer(turn.qaId, "up")} disabled={feedbackBusy[turn.qaId]}>
                                      <ThumbsUpIcon size={13} /> Helpful
                                    </button>
                                    <button type="button" className={`feedback-btn ${feedbackMap[turn.qaId] === "down" ? "active-down" : ""}`} onClick={() => rateAnswer(turn.qaId, "down")} disabled={feedbackBusy[turn.qaId]}>
                                      <ThumbsDownIcon size={13} /> Needs review
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>
                          )}
                        </motion.div>
                      );
                    })
                  )}

                  {qaLoading && (
                    <div className="chat-turn">
                      {pendingQuery && <div className="chat-bubble-user">{pendingQuery}</div>}
                      <div className="chat-thinking-bubble">
                        <span className="typing-dots" aria-hidden="true"><span /><span /><span /></span>
                        <span>Reading contract sections and verifying citations...</span>
                      </div>
                    </div>
                  )}

                  {qaError && <div className="alert alert-error">{qaError}</div>}
                  <div ref={chatEndRef} />
                </div>

                <div className="chat-composer-sticky">
                  <form className="qa-form" onSubmit={(e) => { e.preventDefault(); askQuestion(); }}>
                    <input
                      type="text"
                      className="text-input"
                      value={qaQuery}
                      onChange={(e) => setQaQuery(e.target.value)}
                      placeholder="Ask a follow-up question about dates, amounts, clauses, risks, or obligations..."
                      disabled={qaLoading}
                    />
                    <button type="submit" className="btn btn-primary" disabled={qaLoading || !qaQuery.trim()}>
                      <SendIcon size={14} /> {qaLoading ? "Reviewing..." : "Send"}
                    </button>
                  </form>
                </div>
              </FadePanel>
            )}

            {tab === "playbook" && (
              <FadePanel panelKey="playbook" className="drawer-stack">
                <section className="panel-section">
                  <div className="section-head-row">
                    <div>
                      <span className="section-eyebrow">Playbook Compliance Check</span>
                      <p className="muted-caption">
                        Check this agreement against your saved playbook or a standard jurisdiction rule pack.
                      </p>
                    </div>
                  </div>

                  <div className="qa-form">
                    <select
                      className="select-input"
                      value={playbookPreset}
                      onChange={(e) => setPlaybookPreset(e.target.value)}
                      disabled={playbookBusy}
                      aria-label="Choose playbook to evaluate against"
                    >
                      {PLAYBOOK_PRESETS.map((p) => (
                        <option key={p.id} value={p.id}>{p.label}</option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => runPlaybookAudit(playbookPreset)}
                      disabled={playbookBusy}
                    >
                      <ShieldCheckIcon size={14} /> {playbookBusy ? "Auditing..." : "Run Audit"}
                    </button>
                  </div>
                </section>

                {playbookBusy ? (
                  <div className="state-box">
                    <div className="spinner" />
                    <p>Running deterministic checks and semantic playbook compliance audit...</p>
                  </div>
                ) : !playbookEval ? (
                  <div className="chat-empty-state">
                    <h3>Audit contract compliance</h3>
                    <p>
                      Select your firm playbook or a jurisdiction rule pack above and run an automated semantic compliance check to surface deviations and tailored remediation wording.
                    </p>
                  </div>
                ) : (
                  <div className="drawer-stack">
                    <div className="playbook-score-banner">
                      <div>
                        <span className="section-eyebrow">{playbookEval.playbookName}</span>
                        <div className="playbook-score-counts">
                          {playbookEval.summary?.passed || 0} passed · {playbookEval.summary?.warned || 0} warnings · {playbookEval.summary?.failed || 0} failed
                          {playbookEval.provider && ` · ${playbookEval.provider}`}
                        </div>
                        {playbookEval.ai_audit_summary && (
                          <p className="summary-prose" style={{ marginTop: 8 }}>{playbookEval.ai_audit_summary}</p>
                        )}
                      </div>
                      <span
                        className={`risk-pill ${
                          playbookEval.compliance_score >= 80
                            ? "risk-low"
                            : playbookEval.compliance_score >= 50
                              ? "risk-medium"
                              : "risk-high"
                        }`}
                      >
                        {playbookEval.compliance_score}% COMPLIANT
                      </span>
                    </div>

                    <div className="session-list">
                      {(playbookEval.results || []).map((r) => (
                        <div key={r.ruleId} className="session-row">
                          <div className="session-info">
                            <div className="session-title-line">
                              {r.status === "pass" ? (
                                <CheckCircleIcon size={15} className="text-accent" />
                              ) : (
                                <AlertTriangleIcon size={15} className={r.status === "fail" ? "text-danger" : "text-warn"} />
                              )}
                              <strong>{r.name}</strong>
                              {r.aiVerified && <span className="mono-tag">Counsel Verified</span>}
                            </div>
                            <span className="muted-caption">{r.detail}</span>
                            {r.status !== "pass" && r.remediation && (
                              <div className="remediation-note">
                                <strong>Remediation:</strong> {r.remediation}
                              </div>
                            )}
                          </div>
                          <span className={`risk-pill ${r.status === "pass" ? "risk-low" : r.status === "warn" ? "risk-medium" : "risk-high"}`}>
                            {r.status.toUpperCase()}
                          </span>
                        </div>
                      ))}
                    </div>

                    <p className="legal-disclaimer">
                      Playbook compliance checks flag policy deviations for counsel review prior to execution.
                    </p>
                  </div>
                )}
              </FadePanel>
            )}
          </AnimatePresence>
        </div>
      </motion.aside>
    </motion.div>
  );
}
