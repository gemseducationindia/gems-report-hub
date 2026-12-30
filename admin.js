// Reports Hub admin console (Admin logins only): user management for every report, and the GEMS Pulse keys.
//
// Two login stores, same format (logins.py in each repo): each login has an RSA key pair; its private key is sealed with the
// password (PBKDF2 600k + AES-GCM); "meta" holds the login's name, private key and password sealed to every admin, so an admin
// can list, look up and reset logins without changing key pairs. Admins hold a GitHub token ("gh") limited to their repo, sealed
// to their own key, which saves logins.json. Nothing here is readable without an admin password.
//   - Dashboards (gems-team-productivity): productivity dashboard, Call audit, Central Team Manager, this hub.
//   - Marketing audit (gems-marketing-audit): its own logins. The hub links to it once: the marketing Admin's key is sealed to
//     the hub admins in gems-team-productivity hub/links.json, so after that no second sign-in is needed.
// GEMS Pulse keys: expiry dates in gems-team-productivity ask/status.json, renewed through the ask-admin.yml run (ask/admin.mjs),
// which needs a proof (ask/admin-proof.json) only an admin can open, so other logins can't swap keys.
(() => {
  "use strict";
  const X = window.GEMSHUB;   // {h, ME, short, ASK_PUB, b64, toB64, setSessionKey}
  const { h, b64, toB64 } = X;
  const $ = (s, r = document) => r.querySelector(s);
  const OAEP = { name: "RSA-OAEP", hash: "SHA-256" };
  const enc = (s) => new TextEncoder().encode(s), utf8 = (b) => new TextDecoder().decode(b);
  const rand = (n) => crypto.getRandomValues(new Uint8Array(n));
  const cat = (a, b) => { const o = new Uint8Array(a.length + b.byteLength); o.set(a); o.set(new Uint8Array(b), a.length); return o; };
  const hex = (buf) => [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, "0")).join("");
  const h12 = async (s) => hex(await crypto.subtle.digest("SHA-256", enc(s))).slice(0, 12);
  const sorted = (v) => Array.isArray(v) ? v.map(sorted) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v;
  const ls = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} } };
  const PROD = "gemseducationindia/gems-team-productivity", MKT = "gemseducationindia/gems-marketing-audit";

  const CAMPUSES = [["GMS Gurugram", "GEMS Millennium School - Gurugram", "Edelytics"], ["GMS Indirapuram", "GEMS Millennium School - Indirapuram", "Edelytics"],
    ["GMS Kochi", "GEMS Millennium School - Kochi", "Because"], ["GMS Varanasi", "GEMS Millennium School - Varanasi", "Edelytics"], ["GMS Raipur", "GEMS Millennium School - Raipur", "EchoVME"],
    ["GMS Vikhroli", "GEMS Millennium School - Vikhroli", "EchoVME"], ["GMS Kalyan", "GEMS Millennium School - Kalyan", "EchoVME"], ["GMA Kochi", "GEMS Modern Academy - Kochi", "Because"],
    ["GMA Coimbatore", "GEMS Modern Academy - Coimbatore", "EchoVME"], ["GSE Jodhpur", "GEMS School of Excellence - Jodhpur", "Edelytics"],
    ["GSE Lucknow", "GEMS School of Excellence - Lucknow", "Edelytics"], ["Little GEMS Kochi", "Little GEMS - Kochi", ""]];
  const short = (c) => (CAMPUSES.find((x) => x[1] === c) || [c])[0];
  const BRAND = (c) => /^GEMS Millennium/.test(c) ? "gms" : /^GEMS School of Excellence/.test(c) ? "gse" : "gma";   // GMS maroon, GSE navy, GMA + Little GEMS gold

  // ---------- the two login stores ----------
  const STORES = {
    prod: { id: "prod", title: "Dashboards", what: "Productivity dashboard, Call audit, Central Team Manager and this hub", repo: PROD, salt: "gems-productivity:",
      pub: { path: "users.json", ref: "gh-pages" }, refresh: "refresh.yml", live: "in about two minutes",
      pubFields: ["iter", "salt", "key", "file", "dispatch", "admin", "gh", "ctm", "manager", "ask"] },
    mkt: { id: "mkt", title: "Marketing audit", what: "Marketing audit (spend to enrolment)", repo: MKT, salt: "gems-audit:",
      pub: { path: "docs/users.json", ref: "main" }, refresh: "nightly.yml", live: "after the marketing refresh, in about 20 minutes",
      pubFields: ["iter", "salt", "key", "file", "admin", "gh"] },
  };
  // per store: {u, pk (CryptoKey), pkB64, name, gh, logins, names, keys, pw}
  const K = { prod: null, mkt: null };
  const V = { tab: "prod", view: "list", edit: null, q: "", f: "all", msg: null, bad: false, busy: false, newPass: null, show: {}, status: null, link: null, loading: {} };

  const api = (S, path, opt = {}, tok) => fetch("https://api.github.com/repos/" + S.repo + path, Object.assign({ cache: "no-store" }, opt, {
    headers: Object.assign({ Authorization: "Bearer " + (tok || K[S.id].gh), Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" }, opt.headers || {}) }));
  async function ghRead(S, path, ref, raw) {
    const r = await api(S, `/contents/${path}?ref=${ref}&t=${Date.now()}`);
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`Couldn't read ${path} (GitHub ${r.status})`);
    const j = await r.json(), text = utf8(b64(j.content.replace(/\n/g, "")));
    return { sha: j.sha, json: raw ? null : JSON.parse(text), text };
  }
  async function ghWrite(S, path, ref, obj, sha, message) {
    const content = toB64(enc(typeof obj === "string" ? obj : JSON.stringify(sorted(obj), null, 1) + "\n"));
    const r = await api(S, `/contents/${path}`, { method: "PUT", body: JSON.stringify(Object.assign({ message, content, branch: ref }, sha ? { sha } : {})) });
    if (r.status === 409 || r.status === 422) throw Object.assign(new Error("changed"), { conflict: true });
    if (!r.ok) throw new Error(`Couldn't save ${path} (GitHub ${r.status})`);
    return (await r.json()).content.sha;
  }
  // read a JSON file, apply change(json), write it back; on a clash with another save, read again and retry
  async function saveJSON(S, path, change, message, ref = "main") {
    for (let i = 0; i < 3; i++) {
      const f = await ghRead(S, path, ref), json = f ? f.json : {};
      if ((await change(json)) === false) return json;
      try { await ghWrite(S, path, ref, json, f && f.sha, message); return json; } catch (e) { if (!e.conflict) throw e; }
    }
    throw new Error("Someone else is saving right now, try again in a minute");
  }
  const saveLogins = async (S, change, message) => { const L = await saveJSON(S, "logins.json", change, message + " (Reports Hub)"); K[S.id].logins = L; return L; };
  async function patchPublished(S, change) {   // the published sign-in index, so a new password or a removal works at once
    try { await saveJSON(S, S.pub.path, change, "Reports Hub: update sign-in", S.pub.ref); return true; } catch (e) { return false; }
  }
  const startRefresh = async (S) => { try { return (await api(S, `/actions/workflows/${S.refresh}/dispatches`, { method: "POST", body: JSON.stringify({ ref: "main" }) })).ok; } catch (e) { return false; } };

  // ---------- crypto, the same as the dashboards' Users tabs ----------
  function genPassword() {
    const A = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789", r = rand(12);
    return [0, 4, 8].map((i) => [...r.slice(i, i + 4)].map((x) => A[x % A.length]).join("")).join("-");
  }
  async function derive(salt, iter, pass) {
    const base = await crypto.subtle.importKey("raw", enc(pass), "PBKDF2", false, ["deriveBits"]);
    return crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: iter, hash: "SHA-256" }, base, 256);
  }
  async function sealKey(name, pkB64, pass) {
    const salt = rand(16), iv = rand(12), raw = await derive(salt, 600000, pass);
    const kek = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt"]);
    const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, kek, enc(JSON.stringify({ name, pk: pkB64 })));
    return { fields: { iter: 600000, salt: toB64(salt), key: toB64(cat(iv, ct)) }, raw };
  }
  async function newKeyPair() {
    const kp = await crypto.subtle.generateKey({ name: "RSA-OAEP", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["encrypt", "decrypt"]);
    return { pk: toB64(await crypto.subtle.exportKey("pkcs8", kp.privateKey)), pub: toB64(await crypto.subtle.exportKey("spki", kp.publicKey)) };
  }
  const wrapFor = async (pub, bytes) => toB64(await crypto.subtle.encrypt({ name: "RSA-OAEP" }, await crypto.subtle.importKey("spki", b64(pub), OAEP, false, ["encrypt"]), bytes));
  const adminsOf = (L) => Object.entries(L).filter(([, e]) => e.admin);
  async function sealMeta(admins, info) {   // {w: {admin u: RSA(k)}, c: AES-GCM(info)}
    const k = rand(32), iv = rand(12), w = {};
    for (const [u, e] of admins) w[u] = await wrapFor(e.pub, k);
    const key = await crypto.subtle.importKey("raw", k, "AES-GCM", false, ["encrypt"]);
    return { w, c: toB64(cat(iv, await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc(JSON.stringify(info))))) };
  }
  async function metaKey(A, meta) { if (!meta || !meta.w || !meta.w[A.u]) return null; return new Uint8Array(await crypto.subtle.decrypt({ name: "RSA-OAEP" }, A.pk, b64(meta.w[A.u]))); }
  async function openMeta(A, meta) {
    const k = await metaKey(A, meta); if (!k) return null;
    const c = b64(meta.c), key = await crypto.subtle.importKey("raw", k, "AES-GCM", false, ["decrypt"]);
    return JSON.parse(utf8(await crypto.subtle.decrypt({ name: "AES-GCM", iv: c.slice(0, 12) }, key, c.slice(12))));
  }
  async function sealTo(pubB64, text) {   // RSA-OAEP(AES key) + IV + AES-GCM(text), as GEMS Pulse uses
    const pub = await crypto.subtle.importKey("spki", b64(pubB64), OAEP, false, ["encrypt"]);
    const k = rand(32), iv = rand(12), key = await crypto.subtle.importKey("raw", k, "AES-GCM", false, ["encrypt"]);
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc(text)));
    const w = new Uint8Array(await crypto.subtle.encrypt({ name: "RSA-OAEP" }, pub, k));
    const all = new Uint8Array(w.length + 12 + ct.length); all.set(w); all.set(iv, w.length); all.set(ct, w.length + 12);
    return toB64(all);
  }
  async function openSealed(pk, sealedB64) {
    const b = b64(sealedB64);
    const k = await crypto.subtle.importKey("raw", await crypto.subtle.decrypt({ name: "RSA-OAEP" }, pk, b.slice(0, 256)), "AES-GCM", false, ["decrypt"]);
    return utf8(await crypto.subtle.decrypt({ name: "AES-GCM", iv: b.slice(256, 268) }, k, b.slice(268)));
  }

  // ---------- admin keys for each store ----------
  async function prodAdmin() {
    if (K.prod) return K.prod;
    const M = X.ME;
    K.prod = { u: M.u, pk: M.pk, pkB64: M.pkB64, name: M.name, gh: M.gh || null };
    return K.prod;
  }
  // the marketing audit admin key, sealed to the hub admins (hub/links.json in gems-team-productivity)
  async function mktAdmin() {
    if (K.mkt) return K.mkt;
    const P = await prodAdmin(); if (!P.gh) return null;
    const f = await ghRead(STORES.prod, "hub/links.json", "main");
    if (!f || !f.json.mkt) return null;
    const info = await openMeta(P, f.json.mkt);
    if (!info) return null;
    const pk = await crypto.subtle.importKey("pkcs8", b64(info.pk), OAEP, false, ["decrypt"]);
    const users = await (await fetch("/gems-marketing-audit/users.json?t=" + Date.now(), { cache: "no-store" })).json();
    const entry = users[info.u];
    let gh = null; if (entry && entry.gh) try { gh = utf8(await crypto.subtle.decrypt({ name: "RSA-OAEP" }, pk, b64(entry.gh))); } catch (e) {}
    K.mkt = { u: info.u, pk, pkB64: info.pk, name: info.name, gh };
    return K.mkt;
  }
  async function linkMarketing(name, pass) {
    const uid = hex(await crypto.subtle.digest("SHA-256", enc("gems-audit:" + name.trim().toLowerCase()))).slice(0, 32);
    const entry = (await (await fetch("/gems-marketing-audit/users.json?t=" + Date.now(), { cache: "no-store" })).json())[uid];
    if (!entry) throw new Error("That marketing audit username and password didn't match.");
    let inner;
    try {
      const kek = await crypto.subtle.importKey("raw", await derive(b64(entry.salt), entry.iter, pass), "AES-GCM", false, ["decrypt"]);
      const kb = b64(entry.key);
      inner = JSON.parse(utf8(await crypto.subtle.decrypt({ name: "AES-GCM", iv: kb.slice(0, 12) }, kek, kb.slice(12))));
    } catch (e) { throw new Error("That marketing audit username and password didn't match."); }
    if (!entry.admin) throw new Error("That is not a marketing audit Admin login. Use the one that has the Users tab there.");
    const P = await prodAdmin();
    await saveJSON(STORES.prod, "hub/links.json", async (J) => {
      J.mkt = await sealMeta(adminsOf(await logins(STORES.prod)), { u: uid, name: inner.name, pk: inner.pk });
    }, "Reports Hub: link the marketing audit admin");
    K.mkt = null; await mktAdmin();
    if (!K.mkt) throw new Error("Linked, but its key couldn't be opened. Try again.");
    return P;
  }
  async function logins(S) { const f = await ghRead(S, "logins.json", "main"); return f.json; }

  async function load(S) {
    const A = S.id === "prod" ? await prodAdmin() : await mktAdmin();
    if (!A) return null;
    A.logins = A.gh ? await logins(S) : await (await fetch(`https://raw.githubusercontent.com/${S.repo}/main/logins.json?t=${Date.now()}`, { cache: "no-store" })).json();
    A.names = { [A.u]: A.name }; A.keys = {}; A.pw = {};
    await Promise.all(Object.entries(A.logins).map(async ([u, e]) => {
      try { const m = await openMeta(A, e.meta); if (m) { A.names[u] = m.name; if (m.pk) A.keys[u] = m.pk; if (m.pw) A.pw[u] = m.pw; } } catch (err) {}
    }));
    return A;
  }

  // ---------- user actions ----------
  // central desk counsellors who can have their own login (own Central desk numbers + own auto dialler)
  // + school counsellors with an auto dialler (Jay 23 Dec): their login opens only their dialler. The names come from the auto dialler's
  // status, sealed to admin logins (team-manager dialler.py "all"); nobody is named in these public repos. [[name, person id]]
  let couns = null;
  const counsellors = () => couns || (couns = (async () => {
    const st = await (await fetch("https://raw.githubusercontent.com/gemseducationindia/team-manager/dialler-status/status.json?t=" + Date.now(), { cache: "no-store" })).json();
    let list = st.agents;   // published before 30 Dec 2026
    if (!list) list = (await openMeta({ u: X.ME.u, pk: X.ME.pk }, { w: { [X.ME.u]: st.all.k[X.ME.u.slice(0, 16)] }, c: st.all.c })).agents;
    return Promise.all(list.map(async (a) => [a.name + (a.school && a.school !== "Central desk" ? ` (${a.school})` : ""), a.id || await personId(a.email)]));
  })().catch((e) => { couns = null; throw e; }));
  const personId = async (email) => hex(await crypto.subtle.digest("SHA-256", enc("gems-productivity:person:" + email.split("@")[0].trim().toLowerCase()))).slice(0, 16);
  async function scopeFromForm(S, f) {
    const kind = f.querySelector("input[name=kind]:checked").value;
    if (S.id === "prod" && kind === "manager") return { campuses: "central", business: false, manager: true };
    if (S.id === "prod" && kind === "counsellor") {
      const who = f.querySelector("select[name=person]").value;
      if (!who) throw new Error("Pick the counsellor this login belongs to");
      return { campuses: "counsellor", business: false, person: who };
    }
    if (kind !== "campus") return { campuses: kind, business: false };
    const picked = [...f.querySelectorAll(".camps input:checked")].map((c) => c.value);
    if (!picked.length) throw new Error("Pick at least one campus");
    return { campuses: picked, business: S.id === "prod" && f.querySelector("input[name=biz]").checked };
  }
  const liveNote = (S, ok) => ok ? `It goes live ${S.live}.` : "It goes live at the next scheduled refresh.";

  async function addUser(S, f) {
    const A = K[S.id];
    const name = f.querySelector("[name=uname]").value.trim(), pass = f.querySelector("[name=upass]").value;
    if (!name) throw new Error("Type a username");
    if (pass.length < 8) throw new Error("Use a password of at least 8 characters");
    const sc = await scopeFromForm(S, f);
    const u = hex(await crypto.subtle.digest("SHA-256", enc(S.salt + name.toLowerCase()))).slice(0, 32);
    const kp = await newKeyPair(), sealed = await sealKey(name, kp.pk, pass);
    await saveLogins(S, async (L) => {
      if (L[u]) throw new Error(`There is already a login called ${name}`);
      L[u] = Object.assign({ campuses: sc.campuses, pub: kp.pub, file: "d-" + u.slice(0, 16) + ".enc", meta: await sealMeta(adminsOf(L), { name, pk: kp.pk, pw: pass }) }, sealed.fields,
        sc.business ? { business: true } : {}, sc.manager ? { manager: true } : {}, sc.person ? { person: sc.person } : {},
        S.id === "prod" && X.ME.ask ? { ask: await wrapFor(kp.pub, enc(X.ME.ask)) } : {});   // GEMS Pulse works for them straight away
    }, "Add login");
    A.names[u] = name; A.keys[u] = kp.pk; A.pw[u] = pass;
    const ok = await startRefresh(S);
    V.view = "list"; V.newPass = { name, pass, store: S.id };
    V.msg = `Added ${name}. ${liveNote(S, ok)} Share the password below with them.`;
  }
  async function editUser(S, u, f) {
    const sc = await scopeFromForm(S, f);
    await saveLogins(S, async (L) => {
      const e = L[u]; if (!e) throw new Error("That login was removed");
      e.campuses = sc.campuses;
      if (S.id === "prod") {
        if (sc.business) e.business = true; else delete e.business;
        if (sc.person) e.person = sc.person; else delete e.person;
        if (sc.manager) e.manager = true; else { delete e.manager; if (!sc.person) delete e.ctm; }
      }
    }, "Change a login's access");
    const ok = await startRefresh(S);
    V.view = "list"; V.msg = `Saved ${K[S.id].names[u] || "the login"}'s access. ${liveNote(S, ok)}`;
  }
  async function resetPassword(S, u, pass) {
    const A = K[S.id];
    if (pass.length < 8) throw new Error("Use a password of at least 8 characters");
    const self = u === A.u, name = A.names[u];
    if (!name) throw new Error("This login's name isn't recorded, so its password can't be set here. Remove it and add it again.");
    let pk = self ? A.pkB64 : A.keys[u], fresh = null;
    if (!pk) {
      if (A.logins[u].admin) throw new Error(`${name} is an admin without a recovery record, so only they can change their own password.`);
      fresh = await newKeyPair(); pk = fresh.pk;   // an older login made before passwords were kept: new key pair, live after the refresh
    }
    const sealed = await sealKey(name, pk, pass);
    await saveLogins(S, async (L) => {
      const e = L[u]; if (!e) throw new Error("That login was removed");
      Object.assign(e, sealed.fields);
      if (fresh) { e.pub = fresh.pub; if (S.id === "prod") { if (X.ME.ask) e.ask = await wrapFor(fresh.pub, enc(X.ME.ask)); else delete e.ask; } }
      else if (S.id === "prod" && X.ME.ask && !e.ask && e.pub) e.ask = await wrapFor(e.pub, enc(X.ME.ask));   // GEMS Pulse + usage log for a login that had no token
      e.meta = await sealMeta(adminsOf(L), { name, pk, pw: pass });
    }, "Set a password");
    A.keys[u] = pk; A.pw[u] = pass;
    const live = await patchPublished(S, (idx) => { if (fresh) delete idx[u]; else if (idx[u]) Object.assign(idx[u], sealed.fields); });
    const ok = await startRefresh(S);
    if (self && S.id === "prod") X.setSessionKey(toB64(sealed.raw));
    V.view = "list"; V.newPass = self ? null : { name, pass, store: S.id };
    V.msg = fresh ? `New password set for ${name}. Their old one stopped working; the new one works ${ok ? S.live : "after the next refresh"}.`
      : `${self ? "Your" : name + "'s"} password is changed${live ? " and works now" : "; it works after the next refresh"}.`;
  }
  async function removeUser(S, u) {
    const A = K[S.id], name = A.names[u] || "this login";
    if (!confirm(`Remove ${name} from the ${S.title.toLowerCase()}? They won't be able to sign in any more.`)) return;
    await run(async () => {
      await saveLogins(S, async (L) => {
        if (L[u] && L[u].admin && adminsOf(L).length < 2) throw new Error("This is the only admin. Make someone else an admin first.");
        delete L[u];
      }, "Remove a login");
      await patchPublished(S, (idx) => { delete idx[u]; });
      await startRefresh(S);
      V.msg = `Removed ${name}. They can't sign in any more.`;
    });
  }
  async function setAdmin(S, u, on) {
    const A = K[S.id], name = A.names[u] || "this login";
    if (on && !confirm(`Make ${name} an admin? They will be able to add, change and remove every login${S.id === "prod" ? " and renew the GEMS Pulse keys" : ""}.`)) return;
    await run(async () => {
      let L = await saveLogins(S, async (L) => {
        const e = L[u]; if (!e) throw new Error("That login was removed");
        if (on) {   // seal every login's record and the GitHub token to the new admin too
          for (const x of Object.values(L)) { const k = await metaKey(A, x.meta); if (k) x.meta.w[u] = await wrapFor(e.pub, k); }
          e.admin = true; if (A.gh) e.gh = await wrapFor(e.pub, enc(A.gh));
        } else {
          if (adminsOf(L).length < 2) throw new Error("This is the only admin.");
          delete e.admin; delete e.gh;
          for (const x of Object.values(L)) if (x.meta && x.meta.w) delete x.meta.w[u];
        }
      }, on ? "Make a login an admin" : "Remove admin rights");
      if (S.id === "prod") {   // the marketing link and the GEMS Pulse admin proof follow the hub admins
        const P = K.prod, e = L[u];
        await saveJSON(S, "hub/links.json", async (J) => {
          if (!J.mkt) return false;
          if (on) { const k = await metaKey(P, J.mkt); if (k) J.mkt.w[u] = await wrapFor(e.pub, k); } else delete J.mkt.w[u];
        }, "Reports Hub: marketing link follows the admins");
        await saveJSON(S, "ask/admin-proof.json", async (J) => {
          if (on) { if (J[P.u]) J[u] = await sealTo(e.pub, await openSealed(P.pk, J[P.u])); } else delete J[u];
        }, "GEMS Pulse: admin proof follows the admins");
      }
      if (!on) await patchPublished(S, (idx) => { if (idx[u]) { delete idx[u].admin; delete idx[u].gh; } });
      const ok = await startRefresh(S);
      V.msg = on ? `${name} is now an admin. ${liveNote(S, ok)}` : `${name} is no longer an admin.`;
    });
  }
  // an admin GitHub token (the Users tab's): checked, then sealed to every admin of that store
  async function saveAdminToken(S, tok) {
    tok = tok.trim(); if (!tok) throw new Error("Paste the token first");
    const r = await api(S, "", {}, tok);
    if (!r.ok) throw new Error(`GitHub didn't accept that token (${r.status}). It must be for ${S.repo.split("/")[1]}, with Contents and Actions read and write.`);
    const A = K[S.id]; const prev = A.gh; A.gh = tok;
    try {
      const L = await saveLogins(S, async (L) => { for (const [, e] of adminsOf(L)) e.gh = await wrapFor(e.pub, enc(tok)); }, "Save the admin GitHub token");
      await patchPublished(S, (idx) => { for (const [u, e] of adminsOf(L)) if (idx[u]) { idx[u].admin = true; idx[u].gh = e.gh; } });
    } catch (e) { A.gh = prev; throw e; }
    if (S.id === "prod") X.ME.gh = tok;
  }

  // ---------- GEMS Pulse keys ----------
  async function readStatus() {
    const r = await fetch(`https://api.github.com/repos/${PROD}/contents/ask/status.json?ref=main&t=${Date.now()}`,
      { cache: "no-store", headers: { Authorization: "Bearer " + (X.ME.gh || X.ME.ask), Accept: "application/vnd.github.raw" } });
    return r.ok ? r.json() : {};
  }
  async function proof() {
    const f = await fetch(`https://api.github.com/repos/${PROD}/contents/ask/admin-proof.json?ref=main&t=${Date.now()}`,
      { cache: "no-store", headers: { Authorization: "Bearer " + (X.ME.gh || X.ME.ask), Accept: "application/vnd.github.raw" } });
    if (!f.ok) throw new Error("Couldn't read the admin proof (GitHub " + f.status + ")");
    const J = await f.json();
    if (!J[X.ME.u]) throw new Error("Your login isn't set up to renew keys yet. Make it an admin again from another admin login.");
    return openSealed(X.ME.pk, J[X.ME.u]);
  }
  // starts ask-admin.yml with a request sealed to the GEMS Pulse service key, and waits for its result
  async function keyRun(req, tok, wait = true) {
    const id = hex(rand(10));
    const p = await sealTo(X.ASK_PUB, JSON.stringify(Object.assign({ proof: await proof() }, req)));
    const r = await fetch(`https://api.github.com/repos/${PROD}/actions/workflows/ask-admin.yml/dispatches`, { method: "POST",
      headers: { Authorization: "Bearer " + (tok || X.ME.gh || X.ME.ask), Accept: "application/vnd.github+json" }, body: JSON.stringify({ ref: "main", inputs: { id, p } }) });
    if (!r.ok) throw new Error(r.status === 401 || r.status === 403 ? "GitHub didn't accept the token used to start the check. Renew the GitHub tokens first." : "Couldn't start the check (GitHub " + r.status + ")");
    if (!wait) return null;
    for (let i = 0; i < 60; i++) {   // about 5 minutes
      await new Promise((res) => setTimeout(res, i < 4 ? 10000 : 5000));
      const a = await fetch(`https://api.github.com/repos/${PROD}/contents/admin/${id}.json?ref=ask-answers&t=${Date.now()}`,
        { cache: "no-store", headers: { Authorization: "Bearer " + (tok || X.ME.gh || X.ME.ask), Accept: "application/vnd.github.raw" } });
      if (a.ok) { const j = await a.json(); if (!j.ok) throw new Error(j.msg || "That didn't work."); V.status = j.status; showWarning(); return j; }
    }
    throw new Error("The check is taking longer than usual. Look again in a few minutes.");
  }
  // what to send so the run can read each token's real expiry date
  async function tokensNow() {
    const t = { pat: X.ME.ask || undefined, gh: X.ME.gh || undefined };
    try { const M = await mktAdmin(); if (M && M.gh) t.ghm = M.gh; } catch (e) {}
    return t;
  }
  const KEYS = [
    { k: "claude", title: "GEMS Pulse: Claude sign-in", what: "Lets GEMS Pulse answer, on your Claude plan." },
    { k: "pat", title: "GEMS Pulse: GitHub token", what: "Lets every login send questions to GEMS Pulse." },
    { k: "gh", title: "Dashboards: admin GitHub token", what: "Saves dashboard logins (this page and the dashboard's Users tab)." },
    { k: "ghm", title: "Marketing audit: admin GitHub token", what: "Saves marketing audit logins." },
  ];
  const DAY = 86400e3;
  function daysLeft(x) {
    if (!x || !x.expires) return null;
    const end = Date.parse(x.expires.length === 10 ? x.expires + "T23:59:59+05:30" : x.expires);
    return Math.floor((end - Date.now()) / DAY);
  }
  const fmtDate = (iso) => new Date(iso.length === 10 ? iso + "T12:00:00+05:30" : iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
  function keyState(k, st) {
    const x = st && st[k];
    if (!x) return { level: "unknown", text: "Not checked yet" };
    if (k === "claude" && x.ok === false) return { level: "bad", text: "Not working" };
    const d = daysLeft(x);
    if (d === null) return { level: "ok", text: "No expiry date" };
    if (d < 0) return { level: "bad", text: "Expired " + fmtDate(x.expires) };
    if (d <= 5) return { level: "bad", text: `Expires in ${d} day${d === 1 ? "" : "s"}`, date: fmtDate(x.expires) };
    if (d <= 15) return { level: "warn", text: `Expires in ${d} days`, date: fmtDate(x.expires) };
    return { level: "ok", text: "Valid until " + fmtDate(x.expires) };
  }

  // home-page warning (admins): from 15 days before a key expires until it is renewed
  let warnSlot = null;
  async function banner(slot) {
    warnSlot = slot;
    let st = {};
    try { st = await readStatus(); } catch (e) {}
    V.status = st;
    // record the tokens' real expiry dates when they changed (or were never checked), at most every 30 minutes
    try {
      const t = await tokensNow(), last = +ls.get("gems-hub-keycheck") || 0;
      let stale = !st.claude;
      for (const k of ["pat", "gh", "ghm"]) if (t[k] && (!st[k] || st[k].h !== await h12(t[k]))) stale = true;
      if (stale && Date.now() - last > 30 * 60e3) { ls.set("gems-hub-keycheck", String(Date.now())); keyRun(Object.assign({ kind: "status" }, t), null, false).catch(() => {}); }
    } catch (e) {}
    showWarning();
  }
  function showWarning() {
    const slot = warnSlot, st = V.status || {}; if (!slot) return;
    const due = KEYS.map((x) => Object.assign({}, x, keyState(x.k, st))).filter((x) => x.level === "bad" || x.level === "warn");
    if (!due.length) { slot.hidden = true; return; }
    const bad = due.some((x) => x.level === "bad");
    slot.className = "keywarn" + (bad ? " bad" : "");
    slot.replaceChildren(h("span", { class: "kw-dot" }),
      h("div", null, h("b", null, due.length === 1 ? due[0].title + ": " + due[0].text.toLowerCase() + (due[0].date ? " (" + due[0].date + ")" : "") : due.length + " keys need renewing soon"),
        h("span", null, due.length === 1 ? " Renew it now so nothing stops working." : " " + due.map((x) => x.title.replace(/^[^:]+: /, "") + " (" + x.text.toLowerCase() + ")").join(", ") + ".")),
      h("button", { class: "kw-go", onclick: () => open("keys") }, "Renew"));
    slot.hidden = false;
  }

  // ---------- UI ----------
  const ICONS = {
    plus: '<path d="M8 3v10M3 8h10"/>', search: '<circle cx="7" cy="7" r="4.5"/><path d="m10.5 10.5 3 3"/>',
    edit: '<path d="M10.5 2.5 13.5 5.5 6 13H3v-3z"/>', key: '<circle cx="5.5" cy="10.5" r="3"/><path d="m7.6 8.4 5.9-5.9M11.5 4.5l1.5 1.5"/>',
    shield: '<path d="M8 1.8 13 3.8v4c0 3-2.2 5.3-5 6.4-2.8-1.1-5-3.4-5-6.4v-4z"/>', trash: '<path d="M2.5 4h11M6.5 4V2.5h3V4M4 4l.7 9.5h6.6L12 4"/>',
    copy: '<rect x="5" y="5" width="8.5" height="8.5" rx="1.5"/><path d="M3 10.5V3a.5.5 0 0 1 .5-.5H10.5"/>', x: '<path d="m4 4 8 8M12 4l-8 8"/>',
    check: '<path d="m3 8.5 3 3 7-7"/>', eye: '<path d="M1.5 8s2.5-4.5 6.5-4.5S14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z"/><circle cx="8" cy="8" r="2"/>',
  };
  const ico = (k) => h("span", { class: "ui", html: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${ICONS[k]}</svg>` });
  const initials = (n) => String(n).replace(/@.*/, "").split(/[\s._-]+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join("") || "?";
  const kindOf = (S, e) => S.id === "mkt" ? (e.campuses === "all" ? "all" : "school") : e.manager ? "manager" : e.campuses === "all" ? "all" : e.campuses === "central" ? "central" : e.campuses === "counsellor" ? "counsellor" : "school";
  const KIND = { all: "Everything", central: "Central desk", manager: "Team manager", counsellor: "Counsellor", school: "Campus" };
  const opens = (S, kind, e) => S.id === "mkt" ? ["Marketing audit"] : kind === "all" ? ["Central desk", "School calling", "Business", "Call audit"] : kind === "central" ? ["Central desk"]
    : kind === "manager" ? ["Central desk", "Team Manager"] : kind === "counsellor" ? ["Own Central desk numbers", "Own auto dialler"] : ["School calling", ...(e.business ? ["Business"] : []), "Call audit"];

  let root = null;
  async function run(fn) {
    if (V.busy) return;
    V.busy = true; V.bad = false;
    const m = $(".modal", root);
    if (m) { const b = $("button[type=submit]", m); if (b) { b.disabled = true; b.textContent = "Saving…"; } $(".merr", m).hidden = true; }
    else { V.msg = "Saving…"; render(); }
    try { await fn(); V.busy = false; render(); }
    catch (e) {
      V.busy = false;
      const msg = e.message || "Something went wrong; nothing was changed.";
      const m2 = $(".modal", root);
      if (m2) { const x = $(".merr", m2); x.textContent = msg; x.hidden = false; const b = $("button[type=submit]", m2); if (b) { b.disabled = false; b.textContent = b.dataset.label; } }
      else { V.msg = msg; V.bad = true; render(); }
    }
  }

  function scopeFields(S, e) {
    const kind = !e ? "campus" : S.id === "prod" && e.manager ? "manager" : Array.isArray(e.campuses) ? "campus" : e.campuses;
    const picked = new Set(e && Array.isArray(e.campuses) ? e.campuses : []);
    const boxes = CAMPUSES.map(([s, full, ag]) => { const cb = h("input", { type: "checkbox", value: full }); cb.checked = picked.has(full); return { full, ag, cb, el: h("label", { class: "chipck " + BRAND(full) }, cb, h("span", null, s)) }; });
    const kids = [h("div", { class: "camps" }, boxes.map((x) => x.el))];
    if (S.id === "mkt") kids.unshift(h("div", { class: "quick" }, h("span", null, "Agency's campuses:"),
      ["Edelytics", "EchoVME", "Because"].map((a) => h("button", { type: "button", class: "btn sm", onclick: () => boxes.forEach((x) => { x.cb.checked = x.ag === a; }) }, a))));
    if (S.id === "prod") { const biz = h("input", { type: "checkbox", name: "biz" }); biz.checked = e ? !!e.business : true; kids.push(h("label", { class: "ck" }, biz, "Also show the Business tab for these campuses")); }
    const campBox = h("div", { class: "campbox" }, kids);
    campBox.hidden = kind !== "campus";
    const sel = h("select", { name: "person" }, h("option", { value: "" }, "Loading counsellors…"));
    if (e && e.person) { sel.append(h("option", { value: e.person }, "Same counsellor as now")); sel.value = e.person; }
    counsellors().then((L) => {
      const now = sel.value, gone = now && !L.some(([, id]) => id === now);
      sel.replaceChildren(h("option", { value: "" }, "Pick the counsellor"), ...(gone ? [h("option", { value: now }, "Same counsellor as now")] : []), ...L.map(([n, id]) => h("option", { value: id }, n)));
      sel.value = now;
    }).catch(() => { sel.options[0].textContent = "Couldn't load the counsellors. Reload the page."; });
    const personBox = h("label", { class: "fld" }, h("span", { class: "lbl" }, "Which counsellor"), sel);
    personBox.hidden = kind !== "counsellor";
    const card = (v, title, sub) => {
      const r = h("input", { type: "radio", name: "kind", value: v }); r.checked = kind === v;
      r.onchange = () => { campBox.hidden = v !== "campus"; personBox.hidden = v !== "counsellor"; };
      return h("label", { class: "opt" }, r, h("span", null, h("b", null, title), h("small", null, sub)));
    };
    const opts = S.id === "mkt" ? [card("campus", "Chosen campuses", "Only the campuses you tick, e.g. an agency's"), card("all", "All campuses", "Every campus, like Corporate")]
      : [card("campus", "Campus team", "School calling for the campuses you tick"), card("central", "Central desk", "Central desk, whole team"),
        card("counsellor", "Central counsellor", "Own Central desk numbers and own auto dialler"),
        card("manager", "Team manager", "Central desk, and turns agents on or off"), card("all", "Everything", "Every report and campus, like Corporate")];
    return h("div", { class: "fld" }, h("span", { class: "lbl" }, "What they can see"), h("div", { class: "opts" + (S.id === "mkt" ? " two" : "") }, opts), campBox, S.id === "prod" ? personBox : null);
  }
  const passField = (val, hint) => {
    const inp = h("input", { type: "text", name: "upass", value: val || "", autocomplete: "new-password", spellcheck: "false", placeholder: "Type a password" });
    return h("label", { class: "fld" }, h("span", { class: "lbl" }, "Password"),
      h("div", { class: "row" }, inp, h("button", { type: "button", class: "btn", onclick: () => { inp.value = genPassword(); inp.focus(); } }, "Suggest one")),
      h("small", { class: "hint" }, hint || "8 characters or more."));
  };
  const close = () => { if (V.busy) return; V.view = "list"; render(); };
  function modal(title, sub, fields, submit, label) {
    const f = h("form", { class: "mbody" }, ...fields,
      h("div", { class: "mfoot" }, h("button", { class: "btn", type: "button", onclick: close }, "Cancel"), h("button", { class: "btn dark", type: "submit", "data-label": label }, label)));
    f.onsubmit = (ev) => { ev.preventDefault(); run(() => submit(f)); };
    const box = h("div", { class: "modal", role: "dialog", "aria-modal": "true", "aria-label": title },
      h("div", { class: "mhead" }, h("div", null, h("h3", null, title), sub ? h("p", null, sub) : null), h("button", { class: "iconbtn", type: "button", "aria-label": "Close", onclick: close }, ico("x"))),
      h("div", { class: "umsg bad merr", hidden: true }), f);
    const scrim = h("div", { class: "scrim", onmousedown: (e) => { if (e.target === scrim) close(); } }, box);
    setTimeout(() => { const i = box.querySelector("input[type=text], input[type=password]"); if (i) i.focus(); }, 0);
    return scrim;
  }
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && root && !root.hidden && V.view !== "list") close(); });

  function msgBar() {
    if (!V.msg) return null;
    const np = V.newPass;
    const where = np && (np.store === "mkt" ? location.origin + "/gems-marketing-audit/" : location.origin + "/gems-report-hub/");
    return h("div", { class: "umsg" + (V.bad ? " bad" : "") }, h("span", { class: "dot" }, ico(V.bad ? "x" : "check")),
      h("div", null, h("div", null, V.msg), np ? h("div", { class: "creds" }, h("span", null, "Username ", h("code", null, np.name)), h("span", null, "Password ", h("code", null, np.pass)),
        h("button", { class: "btn sm", onclick: (e) => navigator.clipboard.writeText(`GEMS reports: ${where}\nUsername: ${np.name}\nPassword: ${np.pass}`).then(() => { e.currentTarget.textContent = "Copied"; }) }, ico("copy"), "Copy login details")) : null),
      h("button", { class: "iconbtn", "aria-label": "Dismiss", onclick: () => { V.msg = null; V.newPass = null; render(); } }, ico("x")));
  }

  function usersView(S) {
    const A = K[S.id];
    if (S.id === "mkt" && !A) {
      if (V.loading.mkt === undefined) { V.loading.mkt = true; mktAdmin().then(() => { V.loading.mkt = false; render(); }, () => { V.loading.mkt = false; render(); }); }
      if (V.loading.mkt) return [h("div", { class: "card empty" }, "Loading…")];
      return [linkCard()];
    }
    if (!A || !A.logins) {
      if (!V.loading[S.id]) { V.loading[S.id] = true; load(S).then(() => { V.loading[S.id] = false; render(); }, (e) => { V.loading[S.id] = false; V.msg = "Couldn't load the logins: " + e.message; V.bad = true; render(); }); }
      return [h("div", { class: "card empty" }, "Loading logins…")];
    }
    const all = Object.entries(A.logins).filter(([, e]) => !e.service && !e.hub).map(([u, e]) => ({ u, e, name: A.names[u] || "(name not recorded)", kind: kindOf(S, e) }));
    const n = (fn) => all.filter(fn).length;
    const FILTERS = S.id === "mkt" ? [["all", "All", all.length], ["admin", "Admins", n((r) => r.e.admin)], ["everything", "All campuses", n((r) => r.kind === "all")], ["school", "Chosen campuses", n((r) => r.kind === "school")]]
      : [["all", "All", all.length], ["admin", "Admins", n((r) => r.e.admin)], ["everything", "Everything", n((r) => r.kind === "all")], ["school", "Campus", n((r) => r.kind === "school")],
        ["central", "Central desk", n((r) => ["central", "counsellor", "manager"].includes(r.kind))]];
    if (!FILTERS.some((f) => f[0] === V.f)) V.f = "all";
    const q = V.q.trim().toLowerCase();
    const rows = all.filter((r) => V.f === "all" || (V.f === "admin" ? r.e.admin : V.f === "everything" ? r.kind === "all" : V.f === "central" ? ["central", "counsellor", "manager"].includes(r.kind) : r.kind === V.f))
      .filter((r) => !q || r.name.toLowerCase().includes(q) || (Array.isArray(r.e.campuses) && r.e.campuses.some((c) => short(c).toLowerCase().includes(q) || c.toLowerCase().includes(q))))
      .sort((a, b) => (b.u === A.u) - (a.u === A.u) || (b.e.admin ? 1 : 0) - (a.e.admin ? 1 : 0) || a.name.localeCompare(b.name));

    const search = h("input", { type: "search", placeholder: "Search name or campus", value: V.q, "aria-label": "Search users" });
    search.oninput = () => { V.q = search.value; const pos = search.selectionStart; render(); const s = $(".usearch input", root); s.focus(); s.setSelectionRange(pos, pos); };
    const tools = h("div", { class: "utools" },
      h("div", { class: "seg small" }, FILTERS.map(([k, label, c]) => h("button", { class: V.f === k ? "on" : "", onclick: () => { V.f = k; render(); } }, label, h("span", { class: "c" }, String(c))))),
      h("label", { class: "usearch" }, ico("search"), search),
      A.gh ? h("button", { class: "btn dark", disabled: V.busy, onclick: () => { V.view = "add"; V.msg = null; V.newPass = null; render(); } }, ico("plus"), "Add user") : null);

    const ib = (k, label, fn, cls) => h("button", { class: "iconbtn" + (cls ? " " + cls : ""), title: label, "aria-label": label, disabled: V.busy || !A.gh, onclick: fn }, ico(k));
    const go = (view, u) => () => { V.view = view; V.edit = u; V.msg = null; V.newPass = null; render(); };
    const body = rows.map((r) => {
      const me = r.u === A.u, pw = A.pw[r.u], key = S.id + r.u;
      const camps = Array.isArray(r.e.campuses) ? r.e.campuses.slice().sort((a, b) => short(a).localeCompare(short(b))).map((c) => h("span", { class: "chip " + BRAND(c) }, short(c)))
        : [h("span", { class: "chip all" }, r.kind === "all" ? "All campuses" : "Central desk")];
      return h("tr", { class: me ? "self" : "" },
        h("td", null, h("div", { class: "who" }, h("span", { class: "av" + (r.e.admin ? " adm" : "") }, initials(r.name)),
          h("div", null, h("div", { class: "nm" }, r.name, r.e.admin ? h("span", { class: "tag adm" }, "Admin") : null, me ? h("span", { class: "tag" }, "You") : null),
            h("div", { class: "kd" }, (r.kind === "school" ? "" : KIND[r.kind] + " · ") + "Opens " + opens(S, r.kind, r.e).join(", "))))),
        h("td", null, h("div", { class: "chips" }, camps)),
        h("td", { class: "pwc" }, pw ? h("span", { class: "pwv" }, V.show[key] ? h("code", null, pw) : h("span", { class: "dots" }, "••••••••"),
          h("button", { class: "iconbtn sm", title: V.show[key] ? "Hide" : "Show password", "aria-label": V.show[key] ? "Hide password" : "Show password", onclick: () => { V.show[key] = !V.show[key]; render(); } }, ico(V.show[key] ? "x" : "eye")),
          V.show[key] ? h("button", { class: "iconbtn sm", title: "Copy", "aria-label": "Copy password", onclick: (e) => navigator.clipboard.writeText(pw).then(() => { e.currentTarget.classList.add("done"); }) }, ico("copy")) : null)
          : h("span", { class: "none", title: "Set before passwords were kept. Set a new one to see it here." }, "Not on record")),
        h("td", { class: "acts" }, me ? [ib("key", "Change my password", go("pass", r.u))] : [
          ib("edit", "Change access", go("edit", r.u)), ib("key", "Set a new password", go("pass", r.u)),
          (r.kind === "all" || r.e.admin) ? ib("shield", r.e.admin ? "Remove admin rights" : "Make admin", () => setAdmin(S, r.u, !r.e.admin), r.e.admin ? "on" : "") : h("span", { class: "iconbtn ghost" }),
          ib("trash", "Remove user", () => removeUser(S, r.u), "warn")]));
    });
    const out = [tools];
    if (!A.gh) out.push(tokenCard(S));
    out.push(h("div", { class: "card list" }, h("table", { class: "utable" },
      h("thead", null, h("tr", null, h("th", null, "User"), h("th", null, "Campuses"), h("th", null, "Password"), h("th", { class: "acts" }, ""))),
      h("tbody", null, body.length ? body : h("tr", null, h("td", { colspan: 4, class: "empty" }, "No users match."))))));
    out.push(h("p", { class: "foot" }, `${rows.length === all.length ? all.length : rows.length + " of " + all.length} logins · ${S.what}. Usernames aren't case sensitive. New users and access changes go live ${S.live}; new passwords and removals straight away.${S.id === "mkt" ? " Everyone on the Dashboards list also gets the marketing audit and Marketing creatives for their own campuses, opened from this hub (synced with the nightly marketing refresh), so they don't need a login here." : ""}`));
    if (A.gh && V.view === "add") out.push(modal("Add a user", S.title + " · they sign in with this username and password", [
      h("label", { class: "fld" }, h("span", { class: "lbl" }, "Username"), h("input", { type: "text", name: "uname", autocomplete: "off", autocapitalize: "none", spellcheck: "false", placeholder: "e.g. name@gemsedu.in" })),
      passField(""), scopeFields(S, null)], (f) => addUser(S, f), "Add user"));
    else if (A.gh && V.view === "edit") out.push(modal("Change access", A.names[V.edit] || "", [scopeFields(S, A.logins[V.edit])], (f) => editUser(S, V.edit, f), "Save"));
    else if (A.gh && V.view === "pass") {
      const cur = A.pw[V.edit], self = V.edit === A.u;
      out.push(modal(self ? "Your password" : "Set a password", (A.names[V.edit] || "") + (cur ? " · the current password is filled in" : ""),
        [passField(cur, cur ? "Saving a different password stops the old one working straight away." : "The current password isn't on record. Type a new one; from then on it shows here.")],
        (f) => resetPassword(S, V.edit, f.querySelector("[name=upass]").value), "Save password"));
    }
    return out;
  }

  function linkCard() {
    const u = h("input", { type: "text", name: "lu", placeholder: "Marketing audit admin username", autocomplete: "off", autocapitalize: "none", spellcheck: "false" });
    const p = h("input", { type: "password", name: "lp", placeholder: "Password", autocomplete: "off" });
    const err = h("div", { class: "umsg bad", hidden: true });
    const btn = h("button", { class: "btn dark", type: "submit" }, "Connect");
    const f = h("form", { class: "card setup" }, h("h3", null, "Connect the marketing audit"),
      h("p", null, "The marketing audit has its own logins. Sign in once with its Admin login. Its key is then kept encrypted for the hub's admins, so you manage both here without signing in again."),
      h("div", { class: "row" }, u, p, btn), err);
    f.onsubmit = async (e) => {
      e.preventDefault(); err.hidden = true; btn.disabled = true; btn.textContent = "Connecting…";
      try { await linkMarketing(u.value, p.value); V.msg = "Marketing audit connected."; V.bad = false; render(); }
      catch (x) { err.textContent = x.message; err.hidden = false; btn.disabled = false; btn.textContent = "Connect"; }
    };
    return f;
  }
  function tokenCard(S) {
    const inp = h("input", { type: "password", placeholder: "github_pat_…", autocomplete: "off", spellcheck: "false" });
    const f = h("form", { class: "card setup" }, h("h3", null, "Connect to GitHub to make changes"),
      h("p", null, `Logins are saved in the ${S.repo.split("/")[1]} repository, which needs an admin GitHub token. Paste it once; it is kept encrypted so only an admin password opens it.`),
      tokenSteps(S.repo.split("/")[1], "Contents and Actions, both Read and write"),
      h("div", { class: "row" }, inp, h("button", { class: "btn dark", type: "submit" }, "Save token")));
    f.onsubmit = (e) => { e.preventDefault(); run(async () => { await saveAdminToken(S, inp.value); await load(S); V.msg = "Token saved. You can manage logins now."; }); };
    return f;
  }
  const tokenSteps = (repo, perms) => h("ol", { class: "steps" },
    h("li", null, "On GitHub, signed in as gemseducationindia, open ", h("a", { href: "https://github.com/settings/personal-access-tokens/new", target: "_blank", rel: "noopener" }, "New fine-grained token"), "."),
    h("li", null, "Resource owner: gemseducationindia. Expiration: 366 days. Repository access: Only select repositories, ", h("b", null, repo), "."),
    h("li", null, "Repository permissions: ", h("b", null, perms), ". Generate it, copy it and paste it here."));

  function keysView() {
    if (!V.status && !V.loading.keys) { V.loading.keys = true; readStatus().then((s) => { V.status = s; V.loading.keys = false; render(); }, () => { V.status = {}; V.loading.keys = false; render(); }); }
    const st = V.status || {};
    const cards = KEYS.map((x) => {
      const s = keyState(x.k, st);
      const since = st[x.k] && st[x.k].since ? "Set " + fmtDate(st[x.k].since) : st[x.k] && st[x.k].checked ? "Checked " + fmtDate(st[x.k].checked) : "";
      return h("div", { class: "card key " + s.level },
        h("div", { class: "khead" }, h("b", null, x.title), h("span", { class: "pill " + s.level }, s.text)),
        h("p", null, x.what), h("div", { class: "kfoot" }, h("span", { class: "muted" }, since), h("button", { class: "btn", disabled: V.busy, onclick: () => { V.view = "renew-" + x.k; V.msg = null; render(); } }, "Renew")));
    });
    const out = [h("p", { class: "lead" }, "Each key lasts up to a year. The home page warns you 15 days before one expires and keeps warning until it is renewed. Renewing early is fine: the old key simply stops being used."),
      h("div", { class: "keys" }, cards),
      h("div", { class: "row end" }, h("button", { class: "btn", disabled: V.busy, onclick: () => run(async () => { await keyRun(Object.assign({ kind: "status" }, await tokensNow())); V.msg = "Expiry dates checked."; }) }, "Check all dates now"))];
    const R = V.view.startsWith("renew-") ? V.view.slice(6) : null;
    if (R === "claude") out.push(modal("Renew the Claude sign-in", "GEMS Pulse answers on your Claude plan with this sign-in", [
      h("ol", { class: "steps" }, h("li", null, "On your Mac, open Terminal and run ", h("code", null, "claude setup-token"), "."), h("li", null, "Sign in to Claude in the browser window that opens and approve."),
        h("li", null, "Copy the token it prints (it starts with sk-ant-) and paste it below.")),
      h("label", { class: "fld" }, h("span", { class: "lbl" }, "Claude token"), h("input", { type: "password", name: "tok", autocomplete: "off", spellcheck: "false", placeholder: "sk-ant-…" })),
      h("small", { class: "hint" }, "It is sent encrypted, checked with Claude, and only then replaces the old one. This takes about a minute.")],
      async (f) => { await keyRun({ kind: "update", claude: f.querySelector("[name=tok]").value.trim() }); V.view = "list"; V.msg = "Claude sign-in renewed. GEMS Pulse uses it from now on."; }, "Renew"));
    if (R === "pat") out.push(modal("Renew the GEMS Pulse GitHub token", "Every login uses this to send questions", [
      tokenSteps("gems-team-productivity", "Actions: Read and write. Contents: Read-only"),
      h("label", { class: "fld" }, h("span", { class: "lbl" }, "GitHub token"), h("input", { type: "password", name: "tok", autocomplete: "off", spellcheck: "false", placeholder: "github_pat_…" })),
      h("small", { class: "hint" }, "It is checked, then sealed to every login. Everyone has it within about two minutes.")],
      async (f) => { const t = f.querySelector("[name=tok]").value.trim(); await keyRun(Object.assign(await tokensNow(), { kind: "update", pat: t }), t); X.ME.ask = t; V.view = "list"; V.msg = "GEMS Pulse GitHub token renewed for every login."; }, "Renew"));
    if (R === "gh" || R === "ghm") {
      const S = STORES[R === "gh" ? "prod" : "mkt"];
      out.push(modal("Renew the " + S.title.toLowerCase() + " admin token", "Saves " + S.title.toLowerCase() + " logins", [
        tokenSteps(S.repo.split("/")[1], "Contents and Actions, both Read and write"),
        h("label", { class: "fld" }, h("span", { class: "lbl" }, "GitHub token"), h("input", { type: "password", name: "tok", autocomplete: "off", spellcheck: "false", placeholder: "github_pat_…" }))],
        async (f) => {
          if (R === "ghm" && !(await mktAdmin())) throw new Error("Connect the marketing audit first (Marketing audit tab).");
          const t = f.querySelector("[name=tok]").value.trim();
          await saveAdminToken(S, t);
          await keyRun(Object.assign(await tokensNow(), { kind: "status" }));
          V.view = "list"; V.msg = S.title + " admin token renewed.";
        }, "Renew"));
    }
    return out;
  }

  // ---------- GEMS Pulse questions: what people ask, and which ones still need the full AI (gems-team-productivity ask/log.mjs) ----------
  const P = { rows: null, loading: false, err: null };
  async function loadPulse() {
    const tok = X.ME.ask; if (!tok) throw new Error("This login has no GEMS Pulse token.");
    const S = STORES.prod;
    const t = await api(S, `/git/trees/ask-answers?recursive=1&t=${Date.now()}`, {}, tok);
    if (t.status === 404) return [];
    if (!t.ok) throw new Error("GitHub " + t.status);
    const since = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
    const paths = (await t.json()).tree.filter((x) => x.type === "blob" && /^log\/\d{4}-\d{2}-\d{2}\//.test(x.path) && x.path.slice(4, 14) >= since).map((x) => x.path).sort().reverse().slice(0, 400);
    const A = { u: X.ME.u, pk: X.ME.pk }, out = [];
    for (let i = 0; i < paths.length; i += 12) {
      await Promise.all(paths.slice(i, i + 12).map(async (p) => {
        try {
          const r = await api(S, `/contents/${p}?ref=ask-answers`, { headers: { Accept: "application/vnd.github.raw" } }, tok);
          if (r.ok) { const e = await openMeta(A, await r.json()); if (e) out.push(e); }
        } catch (e) {}
      }));
    }
    if (!K.prod || !K.prod.names) try { await load(S); } catch (e) {}
    return out.sort((a, b) => (a.at < b.at ? 1 : -1));
  }
  function pulseView() {
    if (!P.rows && !P.loading && !P.err) { P.loading = true; loadPulse().then((r) => { P.rows = r; P.loading = false; render(); }, (e) => { P.err = e.message; P.loading = false; render(); }); }
    if (P.err) return [h("div", { class: "card empty" }, "Couldn't load the questions: " + P.err)];
    if (!P.rows) return [h("div", { class: "card empty" }, "Loading questions…")];
    const R = P.rows, fast = R.filter((r) => r.how === "instant").length, names = (K.prod && K.prod.names) || {};
    const slow = R.filter((r) => r.how !== "instant");
    const when = (iso) => new Date(iso).toLocaleString("en-GB", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
    // AI-answered questions are learned by GEMS Pulse right after the AI answers (ask/learn.mjs). This teaches the ones from before.
    const qs = [...new Set(slow.filter((r) => r.ok !== false).map((r) => r.q.trim()))].slice(0, 40);
    const copy = h("button", { class: "btn", onclick: async () => {
      copy.disabled = true; copy.textContent = "Starting…";
      try {
        const r = await api(STORES.prod, "/actions/workflows/pulse-learn.yml/dispatches", { method: "POST",
          body: JSON.stringify({ ref: "main", inputs: { q: await sealTo(X.ASK_PUB, JSON.stringify({ qs })) } }) }, X.ME.ask);
        copy.textContent = r.ok ? "Teaching " + qs.length + " questions. Ready in a few minutes" : "Couldn't start (GitHub " + r.status + ")";
      } catch (e) { copy.textContent = "Couldn't start"; }
    } }, "Teach Pulse these " + qs.length + " questions");
    const rows = R.map((r) => h("tr", null,
      h("td", { style: "white-space:nowrap;color:var(--muted)" }, when(r.at)),
      h("td", { style: "white-space:nowrap" }, names[r.u] || "login " + String(r.u).slice(0, 6)),
      h("td", null, r.q),
      h("td", { style: "white-space:nowrap" }, r.how === "instant" ? h("span", { class: "pill ok" }, "⚡ Instant") : r.ok === false ? h("span", { class: "pill bad" }, "AI, failed") : h("span", { class: "pill warn" }, "AI" + (r.secs ? ", " + r.secs + " s" : "")))));
    return [
      h("p", { class: "lead" }, R.length ? `Last 30 days: ${R.length} question${R.length === 1 ? "" : "s"}, ${Math.round((100 * fast) / R.length)}% answered instantly. Pulse learns each question the AI answers, so the same question is instant next time.` : "No questions logged yet. Every question asked from now on shows here."),
      h("div", { class: "row end" }, qs.length ? copy : null, h("button", { class: "btn", onclick: () => { P.rows = null; P.err = null; render(); } }, "Refresh")),
      h("div", { class: "card list" }, h("table", { class: "utable" }, h("thead", null, h("tr", null, h("th", null, "When"), h("th", null, "Who"), h("th", null, "Question"), h("th", null, "Answered"))),
        h("tbody", null, rows.length ? rows : h("tr", null, h("td", { class: "empty", colspan: "4" }, "Nothing yet."))))),
    ];
  }

  // ---------- Usage: who signs in to the hub, which reports they open, who hasn't used it (gems-team-productivity ask/usage.mjs) ----------
  const U = { rows: null, loading: false, err: null, f: "all", q: "", who: null };
  async function loadUsage() {
    const tok = X.ME.ask; if (!tok) throw new Error("This login has no GEMS Pulse token.");
    const S = STORES.prod, A = { u: X.ME.u, pk: X.ME.pk }, out = [];
    const months = [0, 1, 2].map((i) => { const d = new Date(Date.now() + 330 * 60e3); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - i); return d.toISOString().slice(0, 7); });
    await Promise.all(months.map(async (m) => {
      const r = await api(S, `/contents/usage/${m}.json?ref=ask-answers&t=${Date.now()}`, { headers: { Accept: "application/vnd.github.raw" } }, tok);
      if (r.status === 404) return;
      if (!r.ok) throw new Error("GitHub " + r.status);
      const d = await openMeta(A, await r.json()); if (d && d.rows) out.push(...d.rows);
    }));
    if (!K.prod || !K.prod.names) { K.prod = await load(S); }
    // counsellors: their hub and auto dialler events are in the auto dialler's own log (team-manager usage/<month>.jsonl, sealed to admins)
    const full = Object.fromEntries(Object.keys(K.prod.logins).map((u) => [u.slice(0, 16), u]));
    await Promise.all(months.map(async (m) => {
      try {
        const r = await fetch(`https://raw.githubusercontent.com/gemseducationindia/team-manager/dialler-usage/usage/${m}.jsonl?t=${Date.now()}`, { cache: "no-store" });
        if (!r.ok) return;
        for (const l of (await r.text()).split("\n").filter(Boolean)) {
          const j = JSON.parse(l), d = await openMeta(A, { w: { [A.u]: j.k[A.u.slice(0, 16)] }, c: j.c });
          for (const x of [].concat(d || [])) if (full[x.u]) out.push({ at: x.at, to: x.to || undefined, u: full[x.u], e: x.e, r: x.r, ip: x.ip, loc: x.loc, d: x.ua, dial: x.site !== "hub" });
        }
      } catch (e) {}
    }));
    // a page that closed while sending sends the same events again next time: keep each once, an active stretch at its longest
    const once = new Map();
    for (const r of out) { const k = [r.u, r.at, r.e, r.dial ? 1 : 0].join("|"), o = once.get(k); if (!o || (r.to || "") > (o.to || "")) once.set(k, r); }
    return [...once.values()].sort((a, b) => (a.at < b.at ? 1 : -1));
  }
  const IST = (iso, o) => new Date(iso).toLocaleString("en-GB", Object.assign({ timeZone: "Asia/Kolkata" }, o));
  function ago(iso) {
    const d = (x) => IST(x, { year: "numeric", month: "2-digit", day: "2-digit" });
    const t = IST(iso, { hour: "numeric", minute: "2-digit", hour12: true }).replace(" ", "\u00a0");
    if (d(iso) === d(new Date())) return "Today " + t;
    if (d(iso) === d(new Date(Date.now() - 864e5))) return "Yesterday " + t;
    return IST(iso, { day: "numeric", month: "short" }) + ", " + t;
  }
  const ACT = { in: "signed in", visit: "opened the hub", open: "opened", ask: "asked GEMS Pulse a question", active: "was active", out: "signed out",
    start: "pressed Start", pause: "pressed Pause", saved: "saved a call", outcome: "logged an outcome" };
  const minsOf = (r) => r.e === "active" && r.to ? Math.max(0, Math.round((Date.parse(r.to) - Date.parse(r.at)) / 60e3)) : 0;
  const dur = (m) => m < 60 ? m + " min" : Math.floor(m / 60) + " h" + (m % 60 ? " " + (m % 60) + " min" : "");
  const endOf = (r) => Date.parse(r.to || r.at);
  // what an event says: "opened Business", "was active for 40 min", "pressed Start on the auto dialler (Fresh leads)"
  const said = (r) => r.e === "open" ? "opened " + r.r : r.e === "active" ? "was active for " + dur(minsOf(r)) + (r.dial ? " on the auto dialler" : "")
    : (r.dial && r.e === "visit" ? "opened the auto dialler" : (ACT[r.e] || r.e) + (r.dial ? " on the auto dialler" : "")) + (r.dial && r.r ? " (" + r.r + ")" : "");
  // IP address of an event (logged from 21 Dec 2026; older events have none) and its rough location (city, state, provider). Click an IP to copy.
  const ipCell = (ip) => h("td", { style: "white-space:nowrap;font-variant-numeric:tabular-nums;color:var(--muted)" }, ip
    ? h("span", { title: "Click to copy", style: "cursor:copy", onclick: (ev) => { ev.stopPropagation(); navigator.clipboard && navigator.clipboard.writeText(ip); } }, ip) : "–");
  function usageView() {
    if (!U.rows && !U.loading && !U.err) { U.loading = true; loadUsage().then((r) => { U.rows = r; U.loading = false; render(); }, (e) => { U.err = e.message; U.loading = false; render(); }); }
    if (U.err) return [h("div", { class: "card empty" }, "Couldn't load usage: " + U.err)];
    if (!U.rows || !K.prod) return [h("div", { class: "card empty" }, "Loading usage…")];
    const R = U.rows, A = K.prod, now = Date.now(), D30 = now - 30 * 864e5, D7 = now - 7 * 864e5;
    const name = (u) => A.names[u] || "login " + String(u).slice(0, 6);
    const since = R.length ? R[R.length - 1].at : null;
    const people = Object.entries(A.logins).filter(([, e]) => !e.service && !e.hub).map(([u, e]) => {
      const mine = R.filter((r) => r.u === u), m30 = mine.filter((r) => Date.parse(r.at) >= D30);
      const ins = mine.filter((r) => r.e === "in" || r.e === "visit"), opens30 = m30.filter((r) => r.e === "open"), lastOpen = mine.find((r) => r.e === "open");
      const top = {}; opens30.forEach((r) => { top[r.r] = (top[r.r] || 0) + 1; });
      const last = mine.reduce((t, r) => Math.max(t, endOf(r)), 0), withIp = mine.find((r) => r.ip);
      return { u, name: name(u), mine, lastIp: withIp ? withIp.ip : null, lastLoc: withIp ? withIp.loc || null : null, ips30: new Set(m30.filter((r) => r.ip).map((r) => r.ip)).size, lastIn: ins[0], lastAny: last, signIns: m30.filter((r) => r.e === "in" || r.e === "visit").length,
        opens: opens30.length, asks: m30.filter((r) => r.e === "ask").length, lastOpen, top: Object.entries(top).sort((a, b) => b[1] - a[1])[0],
        mins: m30.reduce((t, r) => t + minsOf(r), 0), st: !last ? (e.ask || e.ctm ? "never" : "off") : last >= D7 ? "active" : "idle", idle: last ? Math.floor((now - last) / 864e5) : null, noTok: !e.ask && !e.ctm };
    }).sort((a, b) => b.lastAny - a.lastAny || a.name.localeCompare(b.name));

    if (U.who) {   // one person's history
      const p = people.find((x) => x.u === U.who) || { name: name(U.who), mine: R.filter((r) => r.u === U.who) };
      return [
        h("div", { class: "row" }, h("button", { class: "btn", onclick: () => { U.who = null; render(); } }, "← All people"), h("p", { class: "lead", style: "margin-left:8px" }, h("b", null, p.name), ` · ${p.mine.length} event${p.mine.length === 1 ? "" : "s"} in the last 90 days` + (p.mine.some((r) => r.ip) ? ` · ${new Set(p.mine.filter((r) => r.ip).map((r) => r.ip)).size} IP address${new Set(p.mine.filter((r) => r.ip).map((r) => r.ip)).size === 1 ? "" : "es"}` : ""))),
        h("div", { class: "card list" }, h("table", { class: "utable" }, h("thead", null, h("tr", null, h("th", null, "When"), h("th", null, "What"), h("th", null, "IP address"), h("th", null, "Location"), h("th", null, "Device"))),
          h("tbody", null, p.mine.length ? p.mine.map((r) => h("tr", null, h("td", { style: "white-space:nowrap;color:var(--muted);width:200px" }, ago(r.at)),
            h("td", null, r.e === "open" ? ["Opened ", h("b", null, r.r)] : said(r)[0].toUpperCase() + said(r).slice(1)),
            ipCell(r.ip), h("td", { style: "white-space:nowrap;color:var(--muted)" }, r.loc || "–"), h("td", { style: "white-space:nowrap;color:var(--muted)" }, r.d || "–"))) : h("tr", null, h("td", { class: "empty", colspan: "5" }, "Nothing yet."))))),
      ];
    }

    const n = (st) => people.filter((p) => p.st === st).length;
    const opens30 = R.filter((r) => r.e === "open" && Date.parse(r.at) >= D30), asks30 = R.filter((r) => r.e === "ask" && Date.parse(r.at) >= D30).length;
    const act30 = people.filter((p) => p.lastAny >= D30).length;
    const kpi = (l, v, s, cls) => h("div", { class: "card ukpi" }, h("div", { class: "l" }, l), h("div", { class: "v" + (cls ? " " + cls : "") }, v), h("div", { class: "s" }, s));
    const kpis = h("div", { class: "ukpis" },
      kpi("Active last 7 days", [String(n("active")), h("small", null, " / " + people.length)], "used the hub at least once"),
      kpi("Active last 30 days", String(act30), people.length ? Math.round((100 * act30) / people.length) + "% of logins" : ""),
      kpi("Never used", String(n("never")), since ? "since tracking began " + IST(since, { day: "numeric", month: "short" }) : "tracking has just started", n("never") ? "bad" : ""),
      kpi("Reports opened, 30 days", String(opens30.length), asks30 + " Pulse question" + (asks30 === 1 ? "" : "s")));

    const q = U.q.trim().toLowerCase();
    const list = people.filter((p) => U.f === "all" || p.st === U.f).filter((p) => !q || p.name.toLowerCase().includes(q) || p.mine.some((r) => (r.ip && r.ip.toLowerCase().includes(q)) || (r.loc && r.loc.toLowerCase().includes(q))));
    const search = h("input", { type: "search", placeholder: "Search people, IP or place", value: U.q });
    search.oninput = () => { U.q = search.value; const pos = search.selectionStart; render(); const el = $(".usearch input", root); el.focus(); el.setSelectionRange(pos, pos); };
    const F = [["all", "All", people.length], ["active", "Active", n("active")], ["idle", "Idle", n("idle")], ["never", "Never", n("never")]].concat(n("off") ? [["off", "Not tracked", n("off")]] : []);
    const tools = h("div", { class: "utools" },
      h("div", { class: "seg small" }, F.map(([k, label, c]) => h("button", { class: U.f === k ? "on" : "", onclick: () => { U.f = k; render(); } }, label, h("span", { class: "c" }, String(c))))),
      h("label", { class: "usearch" }, search),
      h("button", { class: "btn", onclick: () => { U.rows = null; U.err = null; render(); } }, "Refresh"));
    const status = (p) => p.st === "active" ? h("span", { class: "pill ok" }, "Active") : p.st === "idle" ? h("span", { class: "pill warn" }, "Idle " + p.idle + " days")
      : p.st === "off" ? h("span", { class: "pill unknown", title: "This login has no GEMS Pulse token, so its use can't be logged. Set its password again on the Dashboards tab to switch it on." }, "Not tracked")
      : h("span", { class: "pill bad" }, "Never used");
    const td = (x, cls) => h("td", { class: cls || "", style: "white-space:nowrap" }, x);
    const rows = list.map((p) => h("tr", { style: "cursor:pointer", title: "See " + p.name + "'s history", onclick: () => { U.who = p.u; render(); } },
      h("td", null, h("b", { style: "font-weight:500" }, p.name), p.noTok && p.st !== "off" ? h("span", { class: "tag", style: "margin-left:6px", title: "This login has no GEMS Pulse token now, so new use isn't logged." }, "not tracked") : null),
      td([p.lastIn ? ago(p.lastIn.at) : "Never", p.lastAny ? h("div", { class: "mut", style: "font-size:12px" }, "active " + ago(new Date(p.lastAny).toISOString())) : null]), td(String(p.signIns), "num"), td(p.mins ? dur(p.mins) : "–", "num"), td(String(p.opens), "num"),
      td(p.lastOpen ? [p.lastOpen.r, h("small", { class: "mut" }, " " + ago(p.lastOpen.at))] : "–"), td(p.top ? p.top[0] : "–"),
      td(p.lastIp ? [p.lastIp, p.ips30 > 1 ? h("small", { class: "mut", title: p.ips30 + " different IP addresses in the last 30 days" }, " +" + (p.ips30 - 1)) : null,
        p.lastLoc ? h("div", { class: "mut", style: "font-size:12px" }, p.lastLoc) : null] : "–"), td(status(p))));
    const table = h("div", { class: "card list" }, h("table", { class: "utable" },
      h("thead", null, h("tr", null, h("th", null, "Person"), h("th", null, "Last sign-in, last active"), h("th", { class: "num" }, "Sign-ins 30d"), h("th", { class: "num" }, "Time active 30d"), h("th", { class: "num" }, "Opens 30d"),
        h("th", null, "Last report opened"), h("th", null, "Most used"), h("th", null, "Last IP and location"), h("th", null, "Status"))),
      h("tbody", null, rows.length ? rows : h("tr", null, h("td", { class: "empty", colspan: "9" }, "No one here.")))));

    const byR = {}; opens30.forEach((r) => { byR[r.r] = (byR[r.r] || 0) + 1; });
    const top = Object.entries(byR).sort((a, b) => b[1] - a[1]).slice(0, 8), max = top.length ? top[0][1] : 1;
    const side = h("div", { class: "uside" },
      h("div", { class: "card" }, h("h3", null, "Most opened reports, 30 days"),
        top.length ? top.map(([r, c]) => h("div", { class: "ubar" }, h("span", { class: "t" }, r), h("i", { style: `width:${Math.max(4, Math.round((110 * c) / max))}px` }), h("span", { class: "c" }, String(c))))
          : h("div", { class: "ubar mut" }, "No reports opened yet.")),
      h("div", { class: "card feed" }, h("h3", null, "Latest activity"),
        R.slice(0, 12).map((r) => h("div", null, h("b", null, name(r.u)), " " + said(r), h("span", { class: "mut" }, " · " + ago(r.at) + (r.ip ? " · " + r.ip : "") + (r.loc ? " · " + r.loc : "")))),
        R.length ? null : h("div", { class: "mut" }, "Nothing yet. Activity shows here from now on.")));
    return [kpis, tools, h("div", { class: "ucols" }, table, side)];
  }

  function render() {
    if (!root || root.hidden) return;
    const tabs = [["prod", "Dashboards"], ["mkt", "Marketing audit"], ["keys", "Keys"], ["pulse", "Pulse questions"], ["usage", "Usage"]];
    const head = h("div", { class: "ahead" },
      h("div", null, h("div", { class: "date" }, "Admin"), h("h1", null, V.tab === "keys" ? "Keys" : V.tab === "pulse" ? "Pulse questions" : V.tab === "usage" ? "Usage" : "Users"),
        h("p", null, V.tab === "keys" ? "The keys that keep GEMS Pulse and user management working." : V.tab === "pulse" ? "What people ask GEMS Pulse, and how it answered. Only admins can read this." : V.tab === "usage" ? "Who signs in, what they open, and who hasn't used the hub. Only admins can see this." : "Add people, choose what they see, and set or look up their passwords.")),
      h("div", { class: "seg" }, tabs.map(([k, label]) => h("button", { class: V.tab === k ? "on" : "", onclick: () => { if (V.busy) return; V.tab = k; V.view = "list"; V.msg = null; V.newPass = null; render(); } }, label))));
    const parts = [head];
    const m = msgBar(); if (m) parts.push(m);
    parts.push(...(V.tab === "keys" ? keysView() : V.tab === "pulse" ? pulseView() : V.tab === "usage" ? usageView() : usersView(STORES[V.tab])));
    root.replaceChildren(h("div", { class: "adm" }, ...parts));
  }
  function open(tab) { if (tab) V.tab = tab; V.view = "list"; X.showAdmin(true); render(); }
  function attach(el) { root = el; }

  window.GEMS_ADMIN = { attach, render, open, banner };
})();
