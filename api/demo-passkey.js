"use strict";
/* MEDEXEC Demo Portal — passkey (WebAuthn) sign-in, $0.
   IEC MFA standard (DrMorgan, Dec 13 2026): Face/fingerprint
   passkey on every login screen; password + forgot stays fallback.
   POST /api/demo-passkey { action, email?, session?, credential?,
   challengeToken? }
     register-options / register-verify — signed-in demo account
       only (session checked server-side); credential stored on the
       registry account (entry.passkeys).
     login-options / login-verify — email names the account;
       generic failure, no account-existence leak; mints the same
       12h session as password login.
   Challenges are stateless HMAC tokens (DEMO_SESSION_SECRET),
   5-minute, bound to account + purpose — no warm-instance caveat.
   Seed account has no registry entry, so it cannot hold a passkey.
   Env: DEMO_SESSION_SECRET, DEMO_PROVISION_GITHUB_TOKEN. */
const crypto = require("crypto");
const registry = require("./_registry");
const pk = require("./_passkey");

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
function signChallenge(secret, email, purpose) {
  const nonce = pk.b64urlEncode(crypto.randomBytes(32));
  const payload = { c: nonce, e: email, p: purpose, exp: Math.floor(Date.now() / 1000) + 300 };
  const body = pk.b64urlEncode(Buffer.from(JSON.stringify(payload), "utf8"));
  const sig = pk.b64urlEncode(crypto.createHmac("sha256", secret).update(body).digest());
  return { nonce, token: body + "." + sig };
}
function challengeShim(secret, token) {
  return {
    consume(presented, kind, accountId, purpose) {
      try {
        const parts = String(token || "").split(".");
        if (parts.length !== 2) throw new Error("bad");
        const expect = pk.b64urlEncode(crypto.createHmac("sha256", secret).update(parts[0]).digest());
        if (!registry.timingSafeEqual(expect, parts[1])) throw new Error("bad");
        const p = JSON.parse(pk.b64urlDecode(parts[0]).toString("utf8"));
        if (p.c !== presented || p.e !== accountId || p.p !== purpose) throw new Error("bad");
        if (typeof p.exp !== "number" || p.exp < Math.floor(Date.now() / 1000)) throw new Error("bad");
      } catch (e) { throw new pk.PasskeyError("Passkey challenge is invalid or expired."); }
    }
  };
}
function storeFromRegistry(reg) {
  const store = new pk.PasskeyStore();
  for (const a of reg.accounts || []) {
    for (const c of a.passkeys || []) {
      store.credentials.set(c.id, { ...c, accountKind: "demo", accountId: registry.normalizeEmail(a.email) });
    }
  }
  return store;
}
function activeEntry(reg, email) {
  const e = registry.findByEmail(reg, email);
  return e && String(e.status || "").toLowerCase() === "active" ? e : null;
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") return reply(res, 405, { ok: false, error: "method_not_allowed" });
  const secret = process.env.DEMO_SESSION_SECRET || "";
  if (!secret || !process.env.DEMO_PROVISION_GITHUB_TOKEN) return reply(res, 503, { ok: false, error: "not_configured" });
  let rp;
  try { rp = pk.deriveRpContext(req.headers || {}); }
  catch (e) { return reply(res, 400, { ok: false, error: "passkey_unavailable_here" }); }
  const body = await readBody(req);
  const action = String(body.action || "");
  try {
    if (action === "register-options" || action === "register-verify") {
      const identity = registry.verifySession(String(body.session || ""), secret);
      if (!identity || registry.isSeedEmail(identity.email)) return reply(res, 401, { ok: false, error: "sign_in_first" });
      const { registry: reg } = await registry.loadRegistry();
      const entry = activeEntry(reg, identity.email);
      if (!entry) return reply(res, 401, { ok: false, error: "sign_in_first" });
      if (action === "register-options") {
        const ch = signChallenge(secret, identity.email, "register");
        const options = pk.buildRegistrationOptions({
          rpId: rp.rpId, accountKind: "demo", accountId: identity.email,
          userName: identity.email, displayName: entry.name || identity.email,
          existing: (entry.passkeys || []).map(c => ({ ...c, accountKind: "demo", accountId: identity.email })),
          challenge: ch.nonce
        });
        return reply(res, 200, { ok: true, options, challengeToken: ch.token });
      }
      const store = storeFromRegistry(reg);
      const record = pk.verifyRegistration(store, challengeShim(secret, body.challengeToken), {
        accountKind: "demo", accountId: identity.email, rp, credential: body.credential, label: "Demo passkey"
      });
      await registry.updateRegistry(r => {
        const e = activeEntry(r, identity.email);
        if (!e) return { skip: true, result: null };
        if (!Array.isArray(e.passkeys)) e.passkeys = [];
        if (!e.passkeys.some(c => c.credentialId === record.credentialId)) {
          const { accountKind, accountId, ...stored } = record;
          e.passkeys.push(stored);
        }
        return { registry: r, result: true };
      }, "MEDEXEC demo: passkey registered");
      return reply(res, 200, { ok: true, registered: true });
    }
    if (action === "login-options" || action === "login-verify") {
      const email = registry.normalizeEmail(body.email);
      if (!email) return reply(res, 400, { ok: false, error: "email_required" });
      const { registry: reg } = await registry.loadRegistry();
      const entry = activeEntry(reg, email);
      if (action === "login-options") {
        const ch = signChallenge(secret, email, "login");
        const creds = entry ? (entry.passkeys || []).map(c => ({ ...c, accountKind: "demo", accountId: email })) : [];
        return reply(res, 200, { ok: true, options: pk.buildLoginOptions({ rpId: rp.rpId, credentials: creds, challenge: ch.nonce }), challengeToken: ch.token });
      }
      if (!entry) return reply(res, 401, { ok: false, error: "passkey_failed" });
      const store = storeFromRegistry(reg);
      const record = pk.verifyAssertion(store, challengeShim(secret, body.challengeToken), { rp, credential: body.credential });
      if (record.accountId !== email) return reply(res, 401, { ok: false, error: "passkey_failed" });
      await registry.updateRegistry(r => {
        const e = activeEntry(r, email);
        const c = e && (e.passkeys || []).find(x => x.credentialId === record.credentialId);
        if (c) { c.signCount = record.signCount; c.lastUsedAt = record.lastUsedAt; }
        return { registry: r, result: true };
      }, "MEDEXEC demo: passkey sign-in");
      const session = registry.mintSession({ email: entry.email, name: entry.name || "" }, secret);
      return reply(res, 200, { ok: true, account: { name: entry.name || "", email: entry.email }, session });
    }
    return reply(res, 400, { ok: false, error: "unknown_action" });
  } catch (e) {
    if (e instanceof pk.PasskeyError) return reply(res, 401, { ok: false, error: "passkey_failed" });
    console.error("[demo-passkey] FAILED: " + (e && e.message));
    return reply(res, 502, { ok: false, error: "registry_unavailable" });
  }
};
module.exports._internals = { signChallenge, challengeShim, storeFromRegistry };
