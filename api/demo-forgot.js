"use strict";
/* MEDEXEC Demo Portal — forgot password (IEC credentials standard,
   DrMorgan Dec 13 2026: eye toggle + forgot flow on every login).
   POST { action:"request", email } → always generic { ok:true }.
     Only an ACTIVE registry account gets a reset email: one-time
     token (sha256 hash stored, 1h expiry) via the existing Resend
     route. Unknown/invited/paused/revoked/seed: nothing sent,
     nothing written, same answer — no account-existence leak.
   GET ?token= → { ok, state:"ready"|"expired"|"unknown" }
   POST { action:"reset", token, password } → sets the scrypt hash,
     burns the token, mints the same 12h session as login.
   Env: DEMO_SESSION_SECRET, DEMO_PROVISION_GITHUB_TOKEN,
        RESEND_API_KEY, DEMO_PROVISION_FROM / DEMO_NOTIFY_FROM. */
const crypto = require("crypto");
const registry = require("./_registry");
const { SIGNATURE_TEXT, SIGNATURE_HTML } = require("./_signature");
const FROM = process.env.DEMO_PROVISION_FROM || process.env.DEMO_NOTIFY_FROM ||
  "MEDEXEC Demo Portal <onboarding@resend.dev>";
const RESET_BASE = "https://getmedexec.com/demo/activate/?reset=";

function readBody(req) {
  if (req.body && typeof req.body === "object") return Promise.resolve(req.body);
  if (typeof req.body === "string" && req.body) {
    try { return Promise.resolve(JSON.parse(req.body)); } catch (e) { return Promise.resolve({}); }
  }
  return new Promise(resolve => {
    let data = "";
    if (typeof req.on !== "function") return resolve({});
    req.on("data", c => { data += c; });
    req.on("end", () => { try { resolve(JSON.parse(data || "{}")); } catch (e) { resolve({}); } });
    req.on("error", () => resolve({}));
  });
}
function reply(res, code, obj) {
  if (typeof res.status === "function" && typeof res.json === "function") return res.status(code).json(obj);
  res.statusCode = code; res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(obj));
}
function findByResetHash(reg, token) {
  if (!token) return null;
  const h = registry.tokenHash ? registry.tokenHash(token)
    : crypto.createHash("sha256").update(String(token)).digest("hex");
  return (reg.accounts || []).find(a => a.resetTokenHash && a.resetTokenHash === h) || null;
}
async function sendResetEmail(key, name, email, token) {
  const link = RESET_BASE + token;
  const text = ["Hello" + (name ? " " + name : "") + ",", "",
    "A password reset was requested for your MEDEXEC Demo Portal account.",
    "Set a new password within 1 hour using this one-time link:", link, "",
    "If you did not request this, ignore this email — your password is unchanged.",
    "", SIGNATURE_TEXT].join("\n");
  const html = "<p>Hello" + (name ? " " + name : "") + ",</p>" +
    "<p>A password reset was requested for your MEDEXEC Demo Portal account. " +
    "Set a new password within 1 hour using this one-time link:</p>" +
    '<p><a href="' + link + '">Reset your demo password</a></p>' +
    "<p>If you did not request this, ignore this email — your password is unchanged.</p>" + SIGNATURE_HTML;
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
    body: JSON.stringify({ from: FROM, to: [email], subject: "Reset your MEDEXEC demo password", text, html })
  });
  if (!r.ok) throw new Error("resend_" + r.status);
  const data = await r.json().catch(() => ({}));
  return data.id || null;
}

module.exports = async function handler(req, res) {
  const secret = process.env.DEMO_SESSION_SECRET || "";
  if (!secret || !process.env.DEMO_PROVISION_GITHUB_TOKEN) return reply(res, 503, { ok: false, error: "not_configured" });
  try {
    if (req.method === "GET") {
      const url = new URL(req.url || "/api/demo-forgot", "https://getmedexec.com");
      const { registry: reg } = await registry.loadRegistry();
      const entry = findByResetHash(reg, url.searchParams.get("token") || "");
      if (!entry) return reply(res, 200, { ok: true, state: "unknown" });
      const expired = !entry.resetExpiresAt || Date.parse(entry.resetExpiresAt) < Date.now();
      return reply(res, 200, { ok: true, state: expired ? "expired" : "ready" });
    }
    if (req.method !== "POST") return reply(res, 405, { ok: false, error: "method_not_allowed" });
    const body = await readBody(req);
    if (body.action === "request") {
      const email = registry.normalizeEmail(body.email);
      const { registry: reg } = await registry.loadRegistry();
      const entry = registry.findByEmail(reg, email);
      const active = entry && String(entry.status || "").toLowerCase() === "active";
      if (active && !registry.isSeedEmail(email)) {
        const token = crypto.randomBytes(32).toString("hex");
        const expires = new Date(Date.now() + 60 * 60 * 1000).toISOString();
        await registry.updateRegistry(r => {
          const e = registry.findByEmail(r, email);
          if (e && String(e.status || "").toLowerCase() === "active") {
            e.resetTokenHash = crypto.createHash("sha256").update(token).digest("hex");
            e.resetExpiresAt = expires;
          }
          return { registry: r, result: true };
        }, "MEDEXEC demo: password reset requested");
        const key = process.env.RESEND_API_KEY || "";
        if (!key) console.log("[demo-forgot] NO-OP SEND — RESEND_API_KEY not configured; reset link not emailed.");
        else await sendResetEmail(key, entry.name || "", entry.email, token);
      }
      return reply(res, 200, { ok: true });
    }
    if (body.action === "reset") {
      const password = String(body.password || "");
      if (password.length < 8) return reply(res, 400, { ok: false, error: "password_too_short" });
      let identity = null;
      const out = await registry.updateRegistry(r => {
        const e = findByResetHash(r, String(body.token || ""));
        if (!e || String(e.status || "").toLowerCase() !== "active" ||
            !e.resetExpiresAt || Date.parse(e.resetExpiresAt) < Date.now()) {
          return { skip: true, result: null };
        }
        e.passwordHash = registry.hashPassword(password);
        delete e.resetTokenHash; delete e.resetExpiresAt;
        identity = { email: e.email, name: e.name || "" };
        return { registry: r, result: identity };
      }, "MEDEXEC demo: password reset completed");
      if (!identity) return reply(res, 400, { ok: false, error: "reset_link_invalid" });
      const session = registry.mintSession(identity, secret);
      return reply(res, 200, { ok: true, account: identity, session });
    }
    return reply(res, 400, { ok: false, error: "unknown_action" });
  } catch (e) {
    console.error("[demo-forgot] FAILED: " + (e && e.message));
    return reply(res, 502, { ok: false, error: "reset_unavailable" });
  }
};
