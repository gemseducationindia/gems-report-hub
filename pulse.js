// GEMS Pulse instant answers: common questions answered in the browser in well under a second, from the same data the dashboards
// show this login (its own productivity file, its own marketing audit file, and the public campus fact files). Nothing is sent
// anywhere to answer. A question it can't match with confidence returns null, and the hub sends it to the full AI as before.
// The counting rules are the ones in gems-team-productivity ask/tools.mjs, so instant and AI answers agree.
(function (root) {
  "use strict";
  const SHORT = {
    "GEMS Millennium School - Gurugram": "GMS Gurugram", "GEMS Millennium School - Indirapuram": "GMS Indirapuram",
    "GEMS School of Excellence - Jodhpur": "GSE Jodhpur", "GEMS School of Excellence - Lucknow": "GSE Lucknow",
    "GEMS Millennium School - Varanasi": "GMS Varanasi", "GEMS Modern Academy - Kochi": "GMA Kochi",
    "GEMS Millennium School - Kochi": "GMS Kochi", "Little GEMS - Kochi": "Little GEMS Kochi",
    "GEMS Millennium School - Vikhroli": "GMS Vikhroli", "GEMS Millennium School - Kalyan": "GMS Kalyan",
    "GEMS Modern Academy - Coimbatore": "GMA Coimbatore", "GEMS Millennium School - Raipur": "GMS Raipur", "GR8 School - Kochi": "GR8 Kochi",
  };
  const short = (c) => SHORT[c] || c;
  const SEASON = "2026-09-01";   // the 2027-28 admissions season started in September 2026

  // ---------- numbers and dates ----------
  const inr = (n) => Math.round(n).toLocaleString("en-IN");
  function rupees(n) {
    if (n == null) return "–";
    const a = Math.abs(n);
    if (a >= 1e7) return "₹" + (n / 1e7).toFixed(2).replace(/\.?0+$/, "") + " crore";
    if (a >= 1e5) return "₹" + (n / 1e5).toFixed(1).replace(/\.0$/, "") + " lakh";
    return "₹" + inr(n);
  }
  const pct = (n, d) => (d ? Math.round((1000 * n) / d) / 10 : null);
  const inRange = (d, a, b) => !!d && d >= a && d <= b;
  const iso = (t) => t.toISOString().slice(0, 10);
  const addDays = (d, n) => { const t = new Date(d + "T00:00:00Z"); t.setUTCDate(t.getUTCDate() + n); return iso(t); };
  const monday = (d) => { const t = new Date(d + "T00:00:00Z"); return addDays(d, -((t.getUTCDay() + 6) % 7)); };
  const nice = (d) => new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
  const span = (a, b) => (a === b ? nice(a) : nice(a) + " – " + nice(b));
  function istToday() { return iso(new Date(Date.now() + 330 * 60e3)); }
  const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

  function period(q, today) {
    let m;
    const y = +today.slice(0, 4), mo = +today.slice(5, 7);
    const monthRange = (i, yr) => { const a = `${yr}-${String(i + 1).padStart(2, "0")}-01`; const e = iso(new Date(Date.UTC(yr, i + 1, 0))); return [a, e < today ? e : today]; };
    if (/\btoday\b|so far today|this morning/.test(q)) return { from: today, to: today, label: "today" };
    if (/day before yesterday/.test(q)) { const d = addDays(today, -2); return { from: d, to: d, label: nice(d) }; }
    if (/\byesterday\b|\byday\b/.test(q)) { const d = addDays(today, -1); return { from: d, to: d, label: "yesterday" }; }
    if (/\b(this|current) (week|wk)\b|\bweek so far\b|\bwtd\b/.test(q)) return { from: monday(today), to: today, label: "this week" };
    if (/\b(last|previous|past|prev) (week|wk)\b/.test(q)) { const a = addDays(monday(today), -7); return { from: a, to: addDays(a, 6), label: "last week" }; }
    if ((m = q.match(/\b(?:last|past|previous)\s+(\d{1,3})\s+(day|week|month)s?\b/))) {
      const n = +m[1], k = m[2]; const from = k === "day" ? addDays(today, -(n - 1)) : k === "week" ? addDays(today, -(7 * n - 1)) : addDays(today, -(30 * n - 1));
      return { from, to: today, label: `last ${n} ${k}s` };
    }
    if (/\b(this|current) month\b|\bmtd\b|month so far/.test(q)) return { from: today.slice(0, 8) + "01", to: today, label: "this month" };
    if (/\b(last|previous|past) month\b/.test(q)) { const [a, b] = monthRange((mo + 10) % 12, mo === 1 ? y - 1 : y); return { from: a, to: b, label: "last month" }; }
    if ((m = q.match(/\b(\d{4})-(\d{2})-(\d{2})\b/))) { const d = m[0]; return { from: d, to: d, label: nice(d) }; }
    if ((m = q.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/)) || (m = q.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+(\d{1,2})(?:st|nd|rd|th)?\b/))) {
      const day = /\d/.test(m[1]) ? +m[1] : +m[2], mon = MONTHS.indexOf(/\d/.test(m[1]) ? m[2] : m[1]);
      let d = `${y}-${String(mon + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`; if (d > today) d = `${y - 1}` + d.slice(4);
      return { from: d, to: d, label: nice(d) };
    }
    if ((m = q.match(/\b(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)\b/))) {
      const i = MONTHS.indexOf(m[1].slice(0, 3)); const yr = i + 1 > mo ? y - 1 : y; const [a, b] = monthRange(i, yr);
      return { from: a, to: b, label: new Date(a + "T00:00:00Z").toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }) };
    }
    if (/since (launch|start|september|the start)|so far|till date|to date|\bytd\b|overall|all time|this season|whole season|in total|total\b|cumulative/.test(q))
      return { from: SEASON, to: today, label: "since 1 Sep (season so far)" };
    return null;
  }

  // ---------- what the question is about ----------
  const M = [   // [key, test] — order matters: the more specific first
    ["cpl", /cost per lead|\bcpl\b/], ["cac", /cost per (enrol|admission|student|conversion|acquisition)|\bcac\b|\bcpa\b/], ["roi", /\broi\b|return on/],
    ["spend", /\bspend|\bspent|ad cost|marketing cost|media cost/], ["impressions", /impression/], ["clicks", /\bclicks?\b(?! to call)/],
    ["connect_rate", /connect(ion|ivity)? ?(rate|%|percent|ratio)|pick ?up rate|answer rate|% (of calls )?connect/], ["talk", /talk ?time|minutes on (the )?(call|phone)|call duration/],
    ["unique", /unique (number|lead|caller)s?|numbers? (called|dialled|dialed)/], ["incoming", /\bincoming|\binbound/], ["outgoing", /\boutgoing|\boutbound/],
    ["connects", /\bconnects?\b|\bconnected\b|picked up|answered calls?/], ["dials", /\bdials?\b|\bdialled|\bcalls?\b|\bcalling\b|call volume/],
    ["walk_ins", /walk[- ]?ins?|visits? (done|completed|happened)|visited|footfalls?|came (in|to (the )?(school|campus))|campus visits?\b(?! (booked|scheduled))/],
    ["visits_booked", /visits? (booked|scheduled|planned|lined up)|(booked|scheduled) visits?|visit bookings?|bookings?\b/],
    ["untouched", /untouched|not (yet )?(called|contacted|touched|dialled)|never (called|contacted|dialled)|no (call|contact) yet/],
    ["target", /\btargets?\b|achievement|achieved|vs plan|against plan/],
    ["hot", /\bhot\b/], ["warm", /\bwarm\b/],
    ["applications", /\bapplications?\b|\bapplied\b|application stage/],
    ["admissions", /\badmissions?\b|\badmitted\b|\benrol|\benroll|conversions?\b|\bconverted\b|\bjoined\b|blocking fee/],
    ["billing", /\bbilling\b|\bbilled\b/], ["revenue", /\brevenue\b|gross fees?/], ["discount", /\bdiscounts?\b|concessions?/],
    ["leads", /\bleads?\b|enquir|inquir|\bqueries\b/],
    ["transport", /\bbus\b|\bbuses\b|transport|\broutes?\b|pick ?up point|van/], ["facilities", /facilit|infrastructure|amenit|\blabs?\b|swimming|sports|\bpool\b/],
    ["fees", /\bfees?\b|tuition|how much (is|does|for)|price/],
  ];
  const MKT_WORDS = /\bchannels?\b|\bmeta\b|facebook|instagram|\bgoogle\b|\bwebsite\b|campaign|\bads?\b|marketing|\bspend|\bcpl\b|\bcac\b|\broi\b|cost per/;
  const AI_ONLY = /\btomorrow\b|next (week|month)|upcoming|coming (week|days)|\bwhy\b|reason|explain|suggest|recommend|\bshould\b|improve|predict|forecast|insight|analy[sz]|summar|strategy|plan for|what (can|should) we|how (can|do) (we|i)|last year|year on year|\byoy\b|compare(d)? (to|with) (last|previous)|versus last|vs last|\btrend|growth|draft|write|email|message|list (the |all )?(names|leads|parents)|who (is|are) the|phone number|mobile|contact details/;
  function metrics(q) {
    const out = [];
    for (const [k, re] of M) if (re.test(q)) out.push(k);
    if (out.includes("connect_rate")) { const i = out.indexOf("connects"); if (i >= 0) out.splice(i, 1); }
    if (out.includes("connect_rate") || out.includes("connects") || out.includes("talk")) { const i = out.indexOf("dials"); if (i >= 0 && !/\bdials?\b|how many calls|calls (made|done)|number of calls/.test(q)) out.splice(i, 1); }
    if (out.some((k) => ["cpl", "cac", "roi"].includes(k))) for (const k of ["spend", "leads", "admissions"]) { const i = out.indexOf(k); if (i >= 0) out.splice(i, 1); }
    if (out.includes("walk_ins") || out.includes("visits_booked")) { const i = out.indexOf("leads"); if (i >= 0 && !/\bleads? (and|&)|\band leads?\b/.test(q)) out.splice(i, 1); }
    if (out.includes("untouched")) for (const k of ["leads", "dials"]) { const i = out.indexOf(k); if (i >= 0) out.splice(i, 1); }
    if (out.includes("hot") || out.includes("warm")) { const i = out.indexOf("leads"); if (i >= 0) out.splice(i, 1); }
    if (out.includes("target")) for (const k of ["admissions"]) { const i = out.indexOf(k); if (i >= 0) out.splice(i, 1); }
    if (["fees", "transport", "facilities"].some((k) => out.includes(k)) && out.length > 1) return out.filter((k) => ["fees", "transport", "facilities"].includes(k)).slice(0, 1);
    return out;
  }
  function groupOf(q) {
    if (/\b(by|per|each|every|across|all) (campus|campuses|school|schools|branch|branches)\b|(campus|school|branch)[- ]?wise|which (campus|school|branch)|campuses? (rank|ranking|compared)/.test(q)) return "campus";
    if (/\b(by|per|each|across) channels?\b|channel[- ]?wise|which channel|meta (vs|versus|or) google|google (vs|versus|or) meta/.test(q)) return "channel";
    if (/\b(by|per|each|across) (grade|class)e?s?\b|(grade|class)[- ]?wise|which (grade|class)/.test(q)) return "grade";
    if (/\b(by|per|each) (counsell?or|person|agent|caller|staff|team member)s?\b|(counsell?or|agent|person)[- ]?wise|which (counsell?or|agent|caller)|who (made|did|has|had|called)|leaderboard|top (counsell?or|caller|agent)s?/.test(q)) return "person";
    if (/\bdaily\b|\bby day\b|day[- ]?wise|each day|per day|day by day/.test(q)) return "day";
    if (/\bweekly\b|\bby week\b|week[- ]?wise|each week|per week|week by week/.test(q)) return "week";
    if (/\bmonthly\b|\bby month\b|month[- ]?wise|each month|per month|month by month/.test(q)) return "month";
    if (/\b(by|per) (team)\b|central (vs|versus|or|and) school|school (vs|versus|or|and) central/.test(q)) return "team";
    return null;
  }
  const extreme = (q) => (/\b(lowest|least|worst|bottom|minimum|fewest|weakest|poorest)\b/.test(q) ? "min" : /\b(highest|most|best|top|maximum|biggest|strongest|leading)\b/.test(q) ? "max" : null);

  // campus names in the question: longest alias first, so "GMA Kochi" doesn't also pull in "GMS Kochi"
  function campusesIn(q, names) {
    const al = [];
    for (const n of names) {
      const s = short(n).toLowerCase(), city = s.replace(/^(gms|gma|gse|little gems|gr8)\s+/, "");
      const brand = s.split(" ")[0], words = { gms: "millennium", gma: "modern academy", gse: "excellence" }[brand];
      [s, n.toLowerCase(), words && `${words} ${city}`, city === "gurugram" && "gurgaon", s === "little gems kochi" && "little gems", s === "gr8 kochi" && "gr8"].filter(Boolean).forEach((a) => al.push([a, n, false]));
      al.push([city, n, true]);   // a bare city ("Kochi") can mean several campuses
    }
    al.sort((a, b) => b[0].length - a[0].length);
    let rest = " " + q + " ";
    const hit = new Set();
    for (const [a, n, isCity] of al) {
      const re = new RegExp("(^|[^a-z])" + a.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?=[^a-z]|$)");
      if (re.test(rest)) {
        if (!isCity) { hit.add(n); rest = rest.replace(re, "$1 "); }
        else { for (const [b, n2, c2] of al) if (c2 && b === a) hit.add(n2); }
      }
    }
    if (hit.size) { const bare = [...hit]; return bare; }
    return null;
  }

  // ---------- the counting (same rules as ask/tools.mjs) ----------
  const bucket = (by, d) => (!d ? "total" : by === "day" ? new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }) : by === "week" ? "w/c " + nice(monday(d)) : by === "month" ? new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" }) : "total");
  const timeKey = (by, d) => (by === "day" ? d : by === "week" ? monday(d) : by === "month" ? d.slice(0, 7) : "");

  function calling(D, S, { from, to, by, want }) {
    const label = (p) => (p.t === "c" ? "Central desk" : short(D.campuses[p.c]));
    const agg = new Map(), order = new Map();
    for (const [d, pi, dials, conn, talk, nums, inc] of D.days) {
      const p = D.people[pi];
      if (!p || !inRange(d, from, to)) continue;
      if (want) { if (p.t === "c" || !want.includes(D.campuses[p.c])) continue; }
      const key = by === "person" ? `${p.n} (${label(p)})` : by === "team" ? (p.t === "c" ? "Central desk" : "School teams") : by === "campus" ? label(p) : bucket(by, d);
      if (by && ["day", "week", "month"].includes(by)) order.set(key, timeKey(by, d));
      const a = agg.get(key) || { dials: 0, connects: 0, talk: 0, incoming: 0, nums: new Set() };
      a.dials += dials; a.connects += conn; a.talk += talk; a.incoming += inc; nums.forEach((n) => a.nums.add(n));
      agg.set(key, a);
    }
    return [...agg.entries()].map(([k, a]) => ({ key: k, sort: order.get(k) ?? k, dials: a.dials, connects: a.connects, connect_rate: pct(a.connects, a.dials),
      talk: a.talk, incoming: a.incoming, outgoing: a.dials - a.incoming, unique: a.nums.size }));
  }
  function visits(D, S, { from, to, by, want }) {
    const agg = new Map(), order = new Map();
    const add = (key, sched, done, ok) => {
      const a = agg.get(key) || { visits_booked: 0, walk_ins: 0 };
      if (inRange(sched, from, to)) a.visits_booked++;
      if (inRange(done, from, to)) a.walk_ins++;
      agg.set(key, a);
    };
    const keyOf = (camp, names, sched, done) => {
      const d = inRange(done, from, to) ? done : sched;
      if (["day", "week", "month"].includes(by)) { const k = bucket(by, d); order.set(k, timeKey(by, d)); return k; }
      return by === "campus" ? camp : by === "person" ? names : "total";
    };
    if (D.svis.length || D.role === "school" || D.role === "corporate") {
      for (const [sched, done, ps] of D.svis) {
        const p = D.people[ps[0]]; if (!p) continue;
        const c = D.campuses[p.c];
        if (want && !want.includes(c)) continue;
        if (!inRange(sched, from, to) && !inRange(done, from, to)) continue;
        add(keyOf(short(c), ps.map((i) => D.people[i].n).join(" + ") + ` (${short(c)})`, sched, done), sched, done);
      }
      if (by === "team" && !want) for (const [sched, done] of D.cvis) if (inRange(sched, from, to) || inRange(done, from, to)) add("Central desk (its own leads)", sched, done);
    } else {
      for (const [sched, done, ps] of D.cvis) {
        if (!inRange(sched, from, to) && !inRange(done, from, to)) continue;
        add(keyOf("Central desk", ps.map((i) => D.people[i].n).join(" + "), sched, done), sched, done);
      }
    }
    return [...agg.entries()].map(([k, a]) => ({ key: k, sort: order.get(k) ?? k, ...a }));
  }
  function business(D, S, { from, to, by, want, grade }) {
    const B = D.biz;
    const okC = (ci) => !want || want.includes(B.campuses[ci]);
    const okG = (gi) => !grade || gradeMatch(B.grades[gi], grade);
    const order = new Map();
    const keyOf = (ci, gi, d) => {
      if (by === "campus") return short(B.campuses[ci]);
      if (by === "grade") { order.set(B.grades[gi], String(gi).padStart(2, "0")); return B.grades[gi]; }
      if (["day", "week", "month"].includes(by)) { const k = bucket(by, d); order.set(k, timeKey(by, d)); return k; }
      return "total";
    };
    const agg = new Map();
    const A = (k) => agg.get(k) || agg.set(k, { leads: 0, visits_booked: 0, walk_ins: 0, warm: 0, hot: 0, applications: 0, admissions: 0, revenue: 0, discount: 0, billing: 0 }).get(k);
    for (const [ci, gi, ld, vb, vd, pipe] of B.leads) {
      if (!okC(ci) || !okG(gi)) continue;
      if (inRange(ld, from, to)) { const a = A(keyOf(ci, gi, ld)); a.leads++; if (pipe === "H") a.hot++; if (pipe === "W") a.warm++; }
      if (inRange(vb, from, to)) A(keyOf(ci, gi, vb)).visits_booked++;
      if (inRange(vd, from, to)) A(keyOf(ci, gi, vd)).walk_ins++;
    }
    for (const [ci, gi, d] of B.wait || []) if (okC(ci) && okG(gi) && inRange(d, from, to)) A(keyOf(ci, gi, d)).applications++;
    for (const [ci, gi, , d, fees] of B.deals) {
      if (!okC(ci) || !okG(gi) || !inRange(d, from, to)) continue;
      const a = A(keyOf(ci, gi, d)); a.admissions++;
      for (const [p, x] of fees) { a.revenue += p; a.discount += x; a.billing += p - x; }
    }
    return [...agg.entries()].map(([k, a]) => ({ key: k, sort: order.get(k) ?? k, ...a }));
  }
  function targets(D, { want }) {
    const B = D.biz, rows = [];
    for (const [ci, n] of B.tgt || []) {
      if (want && !want.includes(B.campuses[ci])) continue;
      let got = 0; for (const [cj, , , d] of B.deals) if (cj === ci && inRange(d, SEASON, D.today || istToday())) got++;
      rows.push({ key: short(B.campuses[ci]), sort: short(B.campuses[ci]), target: n, admissions: got, achieved_pct: pct(got, n) });
    }
    return rows;
  }
  function marketing(X, { from, to, by, want, channel }) {
    const okC = (ci) => !want || want.includes(X.campuses[ci]);
    const okCh = (ch) => !channel || X.channels[ch].toLowerCase() === channel;
    const order = new Map();
    const keyOf = (ci, ch, d) => {
      if (by === "campus") return short(X.campuses[ci]);
      if (by === "channel") return X.channels[ch];
      if (["day", "week", "month"].includes(by)) { const k = bucket(by, d); order.set(k, timeKey(by, d)); return k; }
      return "total";
    };
    const agg = new Map();
    const A = (k) => agg.get(k) || agg.set(k, { spend: 0, impressions: 0, clicks: 0, leads: 0, walk_ins: 0, applications: 0, admissions: 0, billing: 0 }).get(k);
    for (const [d, ci, ch, sp, im, cl] of X.spend) if (okC(ci) && okCh(ch) && inRange(d, from, to)) { const a = A(keyOf(ci, ch, d)); a.spend += sp; a.impressions += im; a.clicks += cl; }
    for (const l of X.leads) if (okC(l[1]) && okCh(l[2]) && inRange(l[0], from, to)) { const a = A(keyOf(l[1], l[2], l[0])); a.leads++; a.walk_ins += l[7] ? 1 : 0; }
    for (const [ci, ch, app, enr] of X.students) if (okC(ci) && okCh(ch)) {
      if (inRange(app, from, to)) A(keyOf(ci, ch, app)).applications++;
      if (inRange(enr, from, to)) A(keyOf(ci, ch, enr)).admissions++;
    }
    for (const [d, ci, ch, amt] of X.billing || []) if (okC(ci) && okCh(ch) && inRange(d, from, to)) A(keyOf(ci, ch, d)).billing += amt;
    return [...agg.entries()].map(([k, a]) => ({ key: k, sort: order.get(k) ?? k, ...a,
      cpl: a.leads && a.spend ? a.spend / a.leads : null, cac: a.admissions && a.spend ? a.spend / a.admissions : null, roi: a.spend ? (100 * a.billing) / a.spend : null }));
  }
  function books(D, { by, want }) {
    const out = new Map();
    const use = D.sbook.length ? D.sbook : D.cbook;
    for (const [st, ps, fl] of use) {
      const p = D.people[ps[0]]; if (!p) continue;
      const camp = p.t === "c" ? "Central desk" : short(D.campuses[p.c]);
      if (want && (p.t === "c" || !want.includes(D.campuses[p.c]))) continue;
      const k = by === "campus" ? camp : by === "person" ? ps.map((i) => D.people[i].n).join(" + ") + (p.t === "c" ? "" : ` (${camp})`) : "total";
      const a = out.get(k) || { open: 0, untouched: 0 };
      if (st <= 3) a.open++; if (fl & 2) a.untouched++;
      out.set(k, a);
    }
    return [...out.entries()].map(([k, a]) => ({ key: k, sort: k, ...a }));
  }

  // ---------- campus fact files ----------
  const norm = (s) => String(s || "").toLowerCase().replace(/junior/g, "jr").replace(/senior/g, "sr").replace(/pre[- ]?kg|pre[- ]?kindergarten|prekg/g, "prekg").replace(/[^a-z0-9]/g, "");
  function gradeMatch(name, g) { const a = norm(name), b = norm(g); const n = (String(g).match(/\d+/) || [])[0]; return n ? (String(name).match(/\d+/) || [])[0] === n : a.includes(b) || b.includes(a); }
  function gradeIn(q) {
    let m = q.match(/\b(?:grade|class|std|standard|gr)\s*(\d{1,2})\b/) || q.match(/\b(\d{1,2})(?:st|nd|rd|th)\s+(?:grade|class|std|standard)\b/);
    if (m) return "Grade " + m[1];
    if ((m = q.match(/\b(pre[- ]?kg|pre[- ]?kindergarten|nursery|play ?group|jr\.? ?kg|junior kg|lkg|sr\.? ?kg|senior kg|ukg|ey ?1|ey ?2|pre ?ey)\b/)))
      return { lkg: "Junior KG", ukg: "Senior KG", "jr kg": "Junior KG", "jrkg": "Junior KG", "sr kg": "Senior KG", "srkg": "Senior KG", playgroup: "Playgroup", "play group": "Playgroup" }[m[1].replace(".", "")] || m[1];
    return null;
  }
  function factCampuses(q, C) {
    const n = (s) => String(s).toLowerCase();
    const exact = C.filter((c) => new RegExp("\\b" + n(c.short) + "\\b").test(q) || (c.slug === "kochi-gma" && /\bgma kochi|modern academy kochi/.test(q)) || (c.slug === "kochi-gms" && /\bgms kochi|millennium (school )?kochi/.test(q)));
    if (exact.length) return exact;
    const hit = C.filter((c) => n(c.city).split(/[ ,]+/).filter((w) => w.length > 3 && !["mumbai", "ghaziabad"].includes(w)).some((w) => new RegExp("\\b" + w + "\\b").test(q)) || q.includes(c.slug) || (c.slug === "gurugram" && /gurgaon/.test(q)));
    return hit.length ? hit : null;
  }
  function factsAnswer(kind, q, C) {
    const list = factCampuses(q, C);
    if (!list) return null;   // which campus? let the AI ask
    const grade = gradeIn(q), out = [];
    for (const c of list.slice(0, 3)) {
      if (kind === "fees") {
        let rows = c.feeRows || [];
        if (grade) rows = rows.filter((r) => gradeMatch(r.grade, typeof grade === "string" ? grade : ""));
        if (/\bib\b/.test(q)) rows = rows.filter((r) => /ib/i.test(r.grade)); else if (/cambridge|igcse/.test(q)) rows = rows.filter((r) => /cambridge/i.test(r.grade)); else if (/\bcbse\b/.test(q)) rows = rows.filter((r) => /cbse/i.test(r.grade)); else if (/\bicse\b/.test(q)) rows = rows.filter((r) => /icse/i.test(r.grade) || !/\(/.test(r.grade));
        if (!rows.length) return null;
        out.push(`**${c.short}** · 2027-28 fees${grade ? " for " + grade : ""}`);
        out.push("| Grade | Tuition / yr | Annual fee | Total / yr |\n|---|---|---|---|\n" + rows.slice(0, 14).map((r) => `| ${r.grade} | ₹${inr(r.tuition || 0)} | ${r.annual ? "₹" + inr(r.annual) : "–"} | ₹${inr((r.tuition || 0) + (r.annual || 0))} |`).join("\n"));
        out.push(`One-time: registration ₹${inr(+c.applicationFee || 0)}, admission ₹${inr(+c.admissionFee || 0)}.`);
      } else if (kind === "transport") {
        const t = (c.transport || []).map(([d, f]) => `| ${d} | ₹${inr(f)} |`).join("\n");
        out.push(`**${c.short}** · school bus, per year by distance`);
        out.push(t ? "| Distance | Fee / yr |\n|---|---|\n" + t : "No transport fees in the fact file.");
        const bus = (c.bus || []).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join(" · ");
        if (bus) out.push(bus);
      } else {
        out.push(`**${c.short}** · facilities`);
        out.push((c.facilities || []).map(([g, xs]) => `- **${g}:** ${(xs || []).filter(Boolean).join(", ")}`).join("\n") || "Not in the fact file.");
      }
    }
    return { md: out.join("\n\n"), note: "From the campus fact files." };
  }

  // ---------- answering ----------
  const LABEL = { dials: "Dials", connects: "Connects", connect_rate: "Connect rate", talk: "Talk time", unique: "Unique numbers", incoming: "Incoming", outgoing: "Outgoing",
    walk_ins: "Walk-ins", visits_booked: "Visits booked", leads: "Leads", hot: "Hot", warm: "Warm", applications: "Applications", admissions: "New admissions",
    revenue: "Revenue", discount: "Discount", billing: "Billing", spend: "Spend", impressions: "Impressions", clicks: "Clicks", cpl: "Cost per lead", cac: "Cost per enrolment",
    roi: "ROI", untouched: "Untouched leads", open: "Open leads", target: "Target", achieved_pct: "Achieved" };
  const fmt = (k, v) => v == null ? "–" : ["revenue", "discount", "billing", "spend", "cpl", "cac"].includes(k) ? rupees(v) : ["connect_rate", "achieved_pct"].includes(k) ? v.toFixed(1) + "%"
    : k === "roi" ? Math.round(v) + "%" : k === "talk" ? (v >= 3600 ? (v / 3600).toFixed(1) + " h" : Math.round(v / 60) + " min") : inr(v);
  const RATE = ["connect_rate", "cpl", "cac", "roi", "achieved_pct"];

  function answer(question, ctx, last) {
    const q = " " + String(question || "").toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, " ").trim() + " ";
    if (q.trim().length < 3 || AI_ONLY.test(q)) return null;
    const D = ctx.prod, X = ctx.mkt, today = (D && D.today) || istToday();
    let ms = metrics(q);
    let per = period(q, today), by = groupOf(q);
    const ext = extreme(q);
    // a short follow-up ("and last week?", "for Kalyan?") reuses the previous question's metrics
    const follow = !ms.length && last && q.split(" ").filter(Boolean).length <= 6;
    if (follow) { ms = last.ms; per = per || last.per; by = by || (per || /campus|school/.test(q) ? null : last.by); }
    if (!ms.length) return null;

    // fees, transport, facilities: public fact files
    if (["fees", "transport", "facilities"].includes(ms[0])) {
      if (!ctx.facts) return null;
      const r = factsAnswer(ms[0], q, ctx.facts);
      return r && { md: r.md, note: r.note, intent: { ms, per: null, by: null } };
    }
    if (!D) return null;
    const S = { biz: !!D.biz, mkt: !!X };
    if (!per) per = { from: SEASON, to: today, label: "since 1 Sep (season so far)" };
    const names = [...new Set([...(D.campuses || []), ...((D.biz && D.biz.campuses) || []), ...((X && X.campuses) || [])])];
    const want = campusesIn(q, names);
    const other = (campusesIn(q, Object.keys(SHORT)) || []).filter((n) => !names.includes(n));
    if (other.length && !(want || []).length) return { md: `${other.map(short).join(", ")} isn't on your login, so I can only answer for ${names.length ? names.map(short).join(", ") : "the central desk"}.`, note: "", intent: { ms, per, by } };
    const channelM = q.match(/\b(meta|facebook|instagram|google|website|others?)\b/);
    const channel = channelM ? ({ facebook: "meta", instagram: "meta", other: "others" }[channelM[1]] || channelM[1]) : null;
    if (ext && !by) by = /channel/.test(q) ? "channel" : /counsell?or|agent|caller|person|who/.test(q) ? "person" : /grade|class/.test(q) ? "grade" : /day/.test(q) ? "day" : "campus";
    const useMkt = MKT_WORDS.test(q) || by === "channel";

    // which source each metric comes from
    const CALL = ["dials", "connects", "connect_rate", "talk", "unique", "incoming", "outgoing"];
    const BIZ = ["leads", "hot", "warm", "applications", "admissions", "revenue", "discount", "billing"];
    const MKT = ["spend", "impressions", "clicks", "cpl", "cac", "roi"];
    let src;
    if (ms.includes("target")) src = "targets";
    else if (ms.includes("untouched")) src = "books";
    else if (ms.every((k) => CALL.includes(k))) src = "calling";
    else if (ms.some((k) => MKT.includes(k)) || (useMkt && ms.every((k) => [...MKT, "leads", "admissions", "applications", "walk_ins", "billing"].includes(k)))) src = "marketing";
    else if (ms.every((k) => ["walk_ins", "visits_booked"].includes(k)) && by !== "grade") src = "visits";
    else if (ms.every((k) => [...BIZ, "walk_ins", "visits_booked"].includes(k))) src = "business";
    else return null;   // a mix of sources: let the AI do it

    let rows, note = "", cols = ms.filter((k) => k !== "target");
    if (src === "calling") {
      if (by === "grade" || by === "channel") return null;
      rows = calling(D, S, { ...per, by, want });
      note = "Exotel calls. Connect rate = connects ÷ dials.";
    } else if (src === "visits") {
      if (by === "channel") return null;
      rows = visits(D, S, { ...per, by, want });
      note = "Each lead counted once. Walk-in = visit done.";
    } else if (src === "business") {
      if (!D.biz) return null;   // no Business tab: the AI can still count live CRM leads for campus logins
      if (by === "person" || by === "channel" || by === "team") return null;
      rows = business(D, S, { ...per, by, want, grade: gradeIn(q) });
      if (ms.includes("hot") || ms.includes("warm")) note = "Hot / warm = leads from these dates still in the pipeline. ";
      note += "Business tab rules: no duplicates, tests or bulk imports. New admissions = blocking fee paid, by its date.";
    } else if (src === "marketing") {
      if (!X) return null;
      if (by === "person" || by === "grade" || by === "team") return null;
      rows = marketing(X, { ...per, by, want, channel });
      if (cols.includes("cpl")) cols = ["spend", "leads", "cpl"];
      else if (cols.includes("cac")) cols = ["spend", "admissions", "cac"];
      else if (cols.includes("roi")) cols = ["spend", "billing", "roi"];
      note = "Marketing audit rules. Spend: Meta from Meta, Google from the agency sheets" + (X.spend_upto ? ` (sheets up to ${X.spend_upto})` : "") + ". Enrolment = admission fee paid.";
    } else if (src === "targets") {
      if (!D.biz) return null;
      rows = targets(D, { want }); cols = ["target", "admissions", "achieved_pct"]; by = by || (rows.length > 1 ? "campus" : null);
      per = { from: SEASON, to: today, label: "2027-28 season so far" };
      note = "2027-28 admission targets. New admissions = blocking fee paid.";
      if (!by && rows.length) rows = [rows.reduce((a, r) => ({ key: "total", target: a.target + r.target, admissions: a.admissions + r.admissions }), { target: 0, admissions: 0 })].map((r) => ({ ...r, achieved_pct: pct(r.admissions, r.target) }));
    } else if (src === "books") {
      if (by && by !== "campus" && by !== "person") return null;
      rows = books(D, { by, want }); cols = ["untouched", "open"]; per = { label: "right now" };
      note = "Untouched = status New and never dialled. Open = New, Contacted, Visit Scheduled or Visit Done. Bulk imports left out.";
    }
    if (by === "team" && src !== "calling" && src !== "visits") by = null;
    if (!by) {   // one total
      const tot = {};
      for (const r of rows) for (const [k, v] of Object.entries(r)) if (typeof v === "number" && !RATE.includes(k)) tot[k] = (tot[k] || 0) + v;
      if (src === "calling") tot.connect_rate = pct(tot.connects || 0, tot.dials || 0);
      if (src === "marketing") { tot.cpl = tot.leads && tot.spend ? tot.spend / tot.leads : null; tot.cac = tot.admissions && tot.spend ? tot.spend / tot.admissions : null; tot.roi = tot.spend ? (100 * (tot.billing || 0)) / tot.spend : null; }
      if (src === "targets" && rows[0]) Object.assign(tot, rows[0]);
      const where = want ? want.map(short).join(", ") : src === "marketing" && channel ? "" : "";
      const parts = cols.map((k) => `**${fmt(k, tot[k] ?? 0)}** ${(src === "marketing" && k === "admissions" ? "enrolments" : LABEL[k].toLowerCase())}`);
      const lead = (src === "targets" ? `**${inr(tot.admissions || 0)}** new admissions against a target of **${inr(tot.target || 0)}** (${fmt("achieved_pct", tot.achieved_pct)})`
        : parts.length === 1 ? parts[0] : parts.slice(0, -1).join(", ") + " and " + parts.slice(-1))
        + (where ? ` at ${where}` : "") + (channel ? ` from ${channel[0].toUpperCase() + channel.slice(1)}` : "") + (per.from ? `, ${per.label} (${span(per.from, per.to)})` : ` ${per.label}`) + ".";
      if (src === "calling" && cols.length === 1 && cols[0] === "connect_rate") return done(`Connect rate **${fmt("connect_rate", tot.connect_rate)}**${where ? " at " + where : ""}, ${per.label} (${span(per.from, per.to)}): ${inr(tot.connects || 0)} connects from ${inr(tot.dials || 0)} dials.`);
      return done(lead);
    }
    // grouped
    let list = rows.filter((r) => cols.some((k) => r[k]));
    const main = cols.find((k) => ["cpl", "cac", "roi"].includes(k)) || cols[0], sortKey = src === "targets" ? "achieved_pct" : main;
    if (["day", "week", "month", "grade"].includes(by)) list.sort((a, b) => String(a.sort).localeCompare(String(b.sort)));
    else list.sort((a, b) => (b[sortKey] ?? -1) - (a[sortKey] ?? -1));
    if (!list.length) return done(`Nothing to show for ${per.label}${per.from ? " (" + span(per.from, per.to) + ")" : ""}.`);
    let lead = "";
    if (ext) {
      // rates only count rows with enough behind them, so one call at 100% doesn't win
      const base = main === "connect_rate" ? "dials" : main === "cpl" ? "leads" : main === "cac" ? "admissions" : null;
      const pool = base ? list.filter((r) => (r[base] || 0) >= (base === "dials" ? 30 : 1) && r[main] != null) : list.filter((r) => r[main] != null);
      if (pool.length) {
        const lowGood = ["cpl", "cac"].includes(main);
        const pick = pool.reduce((a, r) => ((ext === "min") !== (r[main] < a[main]) ? a : r));
        const word = ext === "min" ? (lowGood ? "the lowest (best)" : "the lowest") : (lowGood ? "the highest" : "the highest");
        lead = `**${pick.key}** has ${word} ${LABEL[main].toLowerCase()}: **${fmt(main, pick[main])}**, ${per.label} (${span(per.from, per.to)}).`;
        if (ext === "min" && !["day", "week", "month", "grade"].includes(by)) list.sort((a, b) => (a[main] ?? 1e18) - (b[main] ?? 1e18));
      }
    }
    if (!lead) {
      const total = cols.length === 1 && !RATE.includes(main) ? list.reduce((s, r) => s + (r[main] || 0), 0) : null;
      if (src === "targets") { const T = list.reduce((a, r) => ({ t: a.t + r.target, g: a.g + r.admissions }), { t: 0, g: 0 }); lead = `**${inr(T.g)}** new admissions against a target of **${inr(T.t)}** (${fmt("achieved_pct", pct(T.g, T.t))}), 2027-28 season so far.`; }
      else if (src === "marketing" && RATE.includes(main)) {
        const T = list.reduce((x, r) => ({ spend: x.spend + r.spend, leads: x.leads + r.leads, admissions: x.admissions + r.admissions, billing: x.billing + r.billing }), { spend: 0, leads: 0, admissions: 0, billing: 0 });
        const v = main === "cpl" ? (T.leads ? T.spend / T.leads : null) : main === "cac" ? (T.admissions ? T.spend / T.admissions : null) : (T.spend ? (100 * T.billing) / T.spend : null);
        lead = `${LABEL[main]} overall **${fmt(main, v)}**, ${per.label} (${span(per.from, per.to)}).`;
      }
      else lead = (total != null ? `**${fmt(main, total)}** ${LABEL[main].toLowerCase()} in all` : LABEL[main]) + `, ${per.label}${per.from ? " (" + span(per.from, per.to) + ")" : ""}.`;
    }
    const extra = src === "calling" && cols.includes("connect_rate") && !cols.includes("dials") ? ["dials", ...cols] : cols;
    const shown = list.slice(0, 12);
    const head = { campus: "Campus", channel: "Channel", grade: "Grade", person: "Person", day: "Day", week: "Week", month: "Month", team: "Team" }[by];
    const L = (k) => (src === "marketing" && k === "admissions" ? "Enrolments" : LABEL[k]);
    const table = `| ${head} | ${extra.map(L).join(" | ")} |\n|---|${extra.map(() => "---").join("|")}|\n` + shown.map((r) => `| ${r.key} | ${extra.map((k) => fmt(k, r[k])).join(" | ")} |`).join("\n");
    return done(lead + "\n\n" + table + (list.length > 12 ? `\n\n${list.length - 12} more not shown.` : ""));

    function done(md) {
      const asOf = src === "marketing" ? X.taken : D.generated ? nice(D.generated.slice(0, 10)) + ", " + D.generated.slice(11, 16) + " IST" : "";
      return { md, note: note + (asOf ? ` Data as of ${asOf}.` : ""), intent: { ms, per, by } };
    }
  }

  // ---------- how to use the CRM and Exotel: the Training Academy's lessons, searched in the browser ----------
  // docs: [{t: title, m: module or handbook section, text, steps: [markdown], remember, url, kind}] built by the hub from the academy
  const STOP = new Set("a an the i we my our me you your to of in on for at by with and or is are was be do does did can could should would how what where when which who whom why it its this that these those there from as if no yes please help want need get got have has had will shall may might just any some all into out up about then than so make someone something see use using way crm".split(" "));
  const SYN = { dial: "call", dialled: "call", calls: "call", calling: "call", phone: "call", ring: "call", enquiry: "lead", enquiries: "lead", inquiry: "lead", leads: "lead", parent: "lead", family: "lead",
    password: "login", signin: "login", logged: "log", logging: "log", exophone: "number", mobile: "number", numbers: "number", sim: "number", whatsapp: "whatsapp", wa: "whatsapp",
    discount: "discount", concession: "discount", approve: "approval", approved: "approval", approving: "approval", fee: "fee", fees: "fee", payment: "fee", paid: "fee", pay: "fee",
    walkin: "visit", visits: "visit", visited: "visit", tour: "visit", junk: "junk", lost: "lost", status: "status", stage: "status", filter: "filter", filters: "filter", view: "view", views: "view",
    task: "task", tasks: "task", reminder: "task", followup: "task", note: "note", notes: "note", email: "email", mail: "email", user: "user", users: "user", counsellor: "user", agent: "user",
    enrol: "enrol", enrolled: "enrol", enroll: "enrol", admission: "enrol", application: "application", apply: "application", documents: "document", docs: "document", recording: "record", recorded: "record" };
  const tok = (t) => String(t).toLowerCase().replace(/<[^>]+>/g, " ").replace(/walk[- ]in/g, "walkin").replace(/sign[- ]in|log[- ]in/g, "login").replace(/follow[- ]up/g, "followup").replace(/set[- ]?up/g, "setup").replace(/not called/g, "notcalled").replace(/did not pick|didn.t pick|not picked|no answer/g, "dnp").match(/[a-z0-9]+/g) || [];
  const stem = (w) => SYN[w] || (w.length > 4 ? w.replace(/(ing|ed|es|s)$/, "") : w);
  const terms = (t) => tok(t).filter((w) => !STOP.has(w)).map(stem);
  let IDX = null;
  function index(docs) {
    if (IDX && IDX.docs === docs) return IDX;
    const df = new Map(), rows = docs.map((d) => {
      const tf = new Map(), add = (t, w) => terms(t).forEach((x) => tf.set(x, (tf.get(x) || 0) + w));
      add(d.t, 3); add(d.m, 1); add(d.text, 1);
      for (const k of tf.keys()) df.set(k, (df.get(k) || 0) + 1);
      return { d, tf, len: [...tf.values()].reduce((a, b) => a + b, 0) };
    });
    const avg = rows.reduce((a, r) => a + r.len, 0) / (rows.length || 1);
    return (IDX = { docs, rows, df, avg, N: rows.length });
  }
  const HOWTO = /^\s*(how (do|can|to|should|does|will)|how i |where (do|can|is|are)|steps|what (is|are|does|do) (a |an |the )?(dnp|view|views|status|statuses|intent|exophone|telephony|junk|lost|hot|warm|cold|blocking|application|commitment)|can i|can we|i (can't|cannot|am unable|don't see|do not see)|unable|not able|why (is|isn't|can't|doesn't|don't|am i)|my (call|exotel|crm)|teach|explain how|show me how|what happens (when|after|if))|\b(not (working|connecting|showing|visible|coming)|error|doesn't work|stuck)\b/;
  const isHowTo = (q) => HOWTO.test(String(q).toLowerCase()) && !/how many|how much/.test(String(q).toLowerCase());
  function howto(question, docs, min = 2.2) {
    if (!docs || !docs.length) return null;
    const I = index(docs), qs = terms(question).filter((w, i, a) => a.indexOf(w) === i);
    if (!qs.length) return null;
    const k1 = 1.2, b = 0.75;
    const scored = I.rows.map((r) => {
      let sc = 0, hit = 0;
      for (const t of qs) {
        const f = r.tf.get(t); if (!f) continue; hit++;
        const idf = Math.log(1 + (I.N - I.df.get(t) + 0.5) / (I.df.get(t) + 0.5));
        sc += idf * (f * (k1 + 1)) / (f + k1 * (1 - b + (b * r.len) / I.avg));
      }
      // words next to each other in the question and in the title (e.g. "log call", "application fee") count extra
      const tt = terms(r.d.t).join(" "), tx = " " + terms(r.d.text).join(" ") + " ";
      for (let i = 0; i + 1 < qs.length; i++) { const bg = qs[i] + " " + qs[i + 1]; if (tt.includes(bg)) sc += 3; else if (tx.includes(" " + bg + " ")) sc += 1; }
      return { r, sc: sc * (hit / qs.length) };
    }).filter((x) => x.sc > 0).sort((a, b) => b.sc - a.sc);
    if (howto.debug) howto.debug(scored.slice(0, 3).map((x) => x.sc.toFixed(1) + " " + x.r.d.t));
    if (!scored.length || scored[0].sc < min) return null;   // not sure: let the AI answer
    const d = scored[0].r.d, more = scored.slice(1, 3).filter((x) => x.sc > scored[0].sc * 0.6).map((x) => x.r.d);
    const out = [`**${d.t}** · ${d.m}`];
    if (d.intro) out.push(d.intro);
    if (d.steps && d.steps.length) out.push(d.steps.map((x) => "- " + x).join("\n"));
    if (d.remember) out.push("**Remember:** " + d.remember);
    out.push(`[${d.video ? "Watch the clip and the full lesson" : "Open the lesson"} in the Training Academy ↗](${d.url})`);
    if (more.length) out.push("Related: " + more.map((x) => `[${x.t}](${x.url})`).join(" · "));
    return { md: out.join("\n\n"), note: "From the Training Academy.", intent: null };
  }

  // the same key as gems-team-productivity ask/learn.mjs uses for questions the full AI taught it
  const qkey = (q) => String(q || "").toLowerCase().replace(/[’']/g, "").replace(/[^a-z0-9₹%]+/g, " ").trim();

  root.Pulse = { answer, howto, isHowTo, norm: qkey, _t: { period, metrics, groupOf, campusesIn } };
})(typeof window !== "undefined" ? window : globalThis);
