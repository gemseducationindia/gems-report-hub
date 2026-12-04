// GEMS Pulse "how do I…" answers: builds a searchable list of every Training Academy lesson and handbook topic (CRM and Exotel).
// Runs as a Web Worker so the academy's content scripts run apart from the hub page (no access to its sign-in or keys).
// Reads the live academy files, so a new or changed lesson is answerable straight away.
/* global importScripts */
self.window = self;
const BASE = "/gems-training-academy/";
const ABS = self.location.origin + BASE;
const JS = (f) => ABS + "assets/js/" + f + "?t=" + Math.floor(Date.now() / 36e5);
const md = (h) => String(h || "").replace(/<b>|<strong>/g, "**").replace(/<\/b>|<\/strong>/g, "**").replace(/<br\s*\/?>/g, " ").replace(/<[^>]+>/g, "")
  .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&rsquo;/g, "'").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
const list = (x) => (Array.isArray(x) ? x : x ? [x] : []).map((y) => (typeof y === "string" ? md(y) : Array.isArray(y) ? y.map(md).join(": ") : "")).filter(Boolean);
function doc(t, m, x, url) {
  const steps = list(x.steps), extra = [...list(x.tip), ...list(x.warn), ...list(x.teach), ...list(x.extra)];
  const intro = md(x.intro || x.summary || "");
  return { t: md(t), m, intro, steps: [...steps, ...extra.map((e) => "*" + e + "*")], remember: md(x.remember || ""), video: !!x.video, url,
    text: [intro, ...steps, ...extra, md(x.remember || ""), x.check && md(x.check.q), x.check && x.check.explain && md(x.check.explain)].filter(Boolean).join(" ") };
}
try {
  importScripts(JS("content.js"), JS("content-extra.js"), JS("content-whatsapp.js"), JS("admin.js"), JS("content-journey.js"));
  const docs = [];
  for (const m of self.GCT_CONTENT.MODULES) m.lessons.forEach((l, i) => docs.push(doc(l.title, "Counsellor training · " + m.title, l, BASE + `counsellor.html#/train/${m.id}/${i}`)));
  const A = self.GTA_ADMIN;
  for (const s of A.SECTIONS) for (const t of s.topics) docs.push(doc(t.title, "Admin handbook · " + s.title, t, BASE + `#/handbook/${s.id}/${t.id}`));
  for (const [q, a] of A.FAQ || []) docs.push({ t: md(q).replace(/^"|"$/g, ""), m: "Common problems", intro: md(a), steps: [], url: BASE + "#/handbook", text: md(q) + " " + md(a) });
  const table = (t, m, rows, fmt) => rows && docs.push({ t, m, intro: "", steps: rows.map(fmt), url: BASE + "#/handbook", text: rows.flat().map(md).join(" ") });
  table("What each CRM status means", "Admin handbook · CRM", A.STATUS_TABLE, (r) => `**${md(r[0])}** (${md(r[1])}): ${md(r[2])}`);
  table("Which CRM view to use", "Admin handbook · CRM", A.VIEWS_TABLE, (r) => `**${md(r[0])}:** ${md(r[1])} ${r[2] ? "(" + md(r[2]) + ")" : ""}`);
  table("CRM roles for each kind of user", "Admin handbook · CRM desk", A.ROLES_TABLE, (r) => `**${md(r[0])}:** ${md(r[1])}`);
  // discount approvers' own lessons (approver.html replaces the module list)
  self.GTA_MODE = "approver";
  importScripts(JS("content.js"), JS("content-extra.js"), JS("admin.js"), JS("content-journey.js"), JS("content-approver.js"));
  for (const m of self.GCT_CONTENT.MODULES) if (m.id === "approve") m.lessons.forEach((l, i) => docs.push(doc(l.title, "Discount approvers · " + m.title, l, BASE + `approver.html#/train/${m.id}/${i}`)));
  self.postMessage({ ok: true, docs });
} catch (e) { self.postMessage({ ok: false, error: String(e && e.message || e) }); }
