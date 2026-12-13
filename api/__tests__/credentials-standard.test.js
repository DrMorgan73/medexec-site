"use strict";
/* Credentials standard backends: forgot-password, passkey, contact. Synthetic only. */
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// ../../../../../tmp/auth-snippet.ts
var auth_snippet_exports = {};
__export(auth_snippet_exports, {
  SyntheticAuthenticator: () => SyntheticAuthenticator
});
module.exports = __toCommonJS(auth_snippet_exports);
var import_node_crypto = require("node:crypto");
var import_passkeys = require("../_passkey");
var RP = { rpId: "getmedexec.com", origin: "https://getmedexec.com" };
function cborHead(major, value) {
  if (value < 24) return Buffer.from([major << 5 | value]);
  if (value < 256) return Buffer.from([major << 5 | 24, value]);
  const buf = Buffer.alloc(3);
  buf[0] = major << 5 | 25;
  buf.writeUInt16BE(value, 1);
  return buf;
}
function cborEncode(value) {
  if (typeof value === "number") {
    return value >= 0 ? cborHead(0, value) : cborHead(1, -1 - value);
  }
  if (typeof value === "string") {
    const bytes = Buffer.from(value, "utf8");
    return Buffer.concat([cborHead(3, bytes.length), bytes]);
  }
  if (Buffer.isBuffer(value)) {
    return Buffer.concat([cborHead(2, value.length), value]);
  }
  if (value instanceof Map) {
    const parts = [cborHead(5, value.size)];
    for (const [k, v] of value) parts.push(cborEncode(k), cborEncode(v));
    return Buffer.concat(parts);
  }
  throw new Error(`test cbor: unsupported ${typeof value}`);
}
var FLAG_UP = 1;
var FLAG_UV = 4;
var FLAG_AT = 64;
var SyntheticAuthenticator = class {
  constructor(alg = "ES256", rp = RP, userHandleAccount = "op-1") {
    this.rp = rp;
    this.userHandleAccount = userHandleAccount;
    if (alg === "ES256") {
      const { publicKey, privateKey } = (0, import_node_crypto.generateKeyPairSync)("ec", {
        namedCurve: "P-256"
      });
      this.privateKey = privateKey;
      const jwk = publicKey.export({ format: "jwk" });
      this.coseKey = /* @__PURE__ */ new Map([
        [1, 2],
        [3, -7],
        [-1, 1],
        [-2, (0, import_passkeys.b64urlDecode)(jwk.x)],
        [-3, (0, import_passkeys.b64urlDecode)(jwk.y)]
      ]);
    } else {
      const { publicKey, privateKey } = (0, import_node_crypto.generateKeyPairSync)("rsa", {
        modulusLength: 2048
      });
      this.privateKey = privateKey;
      const jwk = publicKey.export({ format: "jwk" });
      this.coseKey = /* @__PURE__ */ new Map([
        [1, 3],
        [3, -257],
        [-1, (0, import_passkeys.b64urlDecode)(jwk.n)],
        [-2, (0, import_passkeys.b64urlDecode)(jwk.e)]
      ]);
    }
  }
  rp;
  userHandleAccount;
  credentialId = (0, import_node_crypto.randomBytes)(32);
  privateKey;
  coseKey;
  signCount = 0;
  authData(flags, attested) {
    const rpIdHash = (0, import_node_crypto.createHash)("sha256").update(this.rp.rpId, "utf8").digest();
    const head = Buffer.alloc(37);
    rpIdHash.copy(head, 0);
    head[32] = flags;
    head.writeUInt32BE(this.signCount, 33);
    if (!attested) return head;
    const credIdLen = Buffer.alloc(2);
    credIdLen.writeUInt16BE(this.credentialId.length, 0);
    return Buffer.concat([
      head,
      Buffer.alloc(16),
      // AAGUID
      credIdLen,
      this.credentialId,
      cborEncode(this.coseKey)
    ]);
  }
  clientData(type, challenge, origin = this.rp.origin) {
    return Buffer.from(
      JSON.stringify({ type, challenge, origin, crossOrigin: false }),
      "utf8"
    );
  }
  registration(challenge, opts = {}) {
    const attestation = cborEncode(
      /* @__PURE__ */ new Map([
        ["fmt", "none"],
        ["attStmt", /* @__PURE__ */ new Map()],
        ["authData", this.authData(opts.flags ?? FLAG_UP | FLAG_UV | FLAG_AT, true)]
      ])
    );
    return {
      id: (0, import_passkeys.b64urlEncode)(this.credentialId),
      rawId: (0, import_passkeys.b64urlEncode)(this.credentialId),
      type: "public-key",
      response: {
        attestationObject: (0, import_passkeys.b64urlEncode)(attestation),
        clientDataJSON: (0, import_passkeys.b64urlEncode)(
          this.clientData("webauthn.create", challenge, opts.origin)
        ),
        transports: ["internal", "hybrid"]
      }
    };
  }
  assertion(challenge, opts = {}) {
    if (opts.signCount !== void 0) this.signCount = opts.signCount;
    else this.signCount += 1;
    const authData = this.authData(opts.flags ?? FLAG_UP | FLAG_UV, false);
    const clientDataJSON = this.clientData("webauthn.get", challenge, opts.origin);
    const signed = Buffer.concat([
      authData,
      (0, import_node_crypto.createHash)("sha256").update(clientDataJSON).digest()
    ]);
    const signer = (0, import_node_crypto.createSign)("SHA256");
    signer.update(signed);
    const signature = signer.sign(this.privateKey);
    return {
      id: (0, import_passkeys.b64urlEncode)(this.credentialId),
      rawId: (0, import_passkeys.b64urlEncode)(this.credentialId),
      type: "public-key",
      response: {
        authenticatorData: (0, import_passkeys.b64urlEncode)(authData),
        clientDataJSON: (0, import_passkeys.b64urlEncode)(clientDataJSON),
        signature: (0, import_passkeys.b64urlEncode)(signature),
        userHandle: (0, import_passkeys.b64urlEncode)(Buffer.from(this.userHandleAccount, "utf8"))
      }
    };
  }
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  SyntheticAuthenticator
});
const test = require("node:test");
const assert = require("node:assert/strict");
const registry = require("../_registry");
const forgot = require("../demo-forgot");
const passkey = require("../demo-passkey");
const contact = require("../contact");
const { makeFakeGithub, mockReqRes, withEnv, withFetch, TEST_ENVS, syntheticAccount } = require("./helpers");
const HEADERS = { host: "getmedexec.com", origin: "https://getmedexec.com" };
function active(over) {
  return syntheticAccount({ status: "active", token: null,
    passwordHash: registry.hashPassword("guest-password-1"), ...(over || {}) });
}

test("forgot: unknown email gets generic ok, nothing sent or written", async (t) => {
  withEnv(t, TEST_ENVS);
  const fake = makeFakeGithub([active()]); withFetch(t, fake.fetch);
  const r = mockReqRes({ method: "POST", body: { action: "request", email: "nobody@example.com" } });
  await forgot(r.req, r.res);
  assert.equal(r.res.statusCode, 200); assert.deepEqual(r.res.body, { ok: true });
  assert.equal(fake.sent.length, 0); assert.equal(fake.store.puts, 0);
});

test("forgot: active account gets one-time link; reset burns it and mints session", async (t) => {
  withEnv(t, TEST_ENVS);
  const fake = makeFakeGithub([active()]); withFetch(t, fake.fetch);
  let r = mockReqRes({ method: "POST", body: { action: "request", email: "guest-a@example.com" } });
  await forgot(r.req, r.res);
  assert.equal(fake.sent.length, 1);
  const m = String(fake.sent[0].text).match(/reset=([0-9a-f]{64})/);
  assert.ok(m, "reset link in email");
  assert.ok(!JSON.stringify(fake.store.registry).includes(m[1]), "raw token never stored");
  r = mockReqRes({ method: "GET", url: "/api/demo-forgot?token=" + m[1] });
  await forgot(r.req, r.res); assert.equal(r.res.body.state, "ready");
  r = mockReqRes({ method: "POST", body: { action: "reset", token: m[1], password: "new-password-2" } });
  await forgot(r.req, r.res);
  assert.equal(r.res.statusCode, 200); assert.match(r.res.body.session, /^v1\./);
  assert.ok(registry.verifyPassword("new-password-2", fake.store.registry.accounts[0].passwordHash));
  r = mockReqRes({ method: "POST", body: { action: "reset", token: m[1], password: "another-pass-3" } });
  await forgot(r.req, r.res); assert.equal(r.res.statusCode, 400);
});

test("passkey: register (signed-in) then login mints session; generic failures", async (t) => {
  withEnv(t, TEST_ENVS);
  const fake = makeFakeGithub([active()]); withFetch(t, fake.fetch);
  const auth = new SyntheticAuthenticator("ES256", undefined, "guest-a@example.com");
  const session = registry.mintSession({ email: "guest-a@example.com", name: "Guest A" }, TEST_ENVS.DEMO_SESSION_SECRET);
  let r = mockReqRes({ method: "POST", headers: HEADERS, body: { action: "register-options", session } });
  await passkey(r.req, r.res); assert.equal(r.res.statusCode, 200);
  const reg = r.res.body;
  r = mockReqRes({ method: "POST", headers: HEADERS, body: { action: "register-verify", session,
    challengeToken: reg.challengeToken, credential: auth.registration(reg.options.challenge) } });
  await passkey(r.req, r.res);
  assert.equal(r.res.statusCode, 200, JSON.stringify(r.res.body));
  assert.equal(fake.store.registry.accounts[0].passkeys.length, 1);
  r = mockReqRes({ method: "POST", headers: HEADERS, body: { action: "login-options", email: "guest-a@example.com" } });
  await passkey(r.req, r.res); const login = r.res.body;
  assert.equal(login.options.allowCredentials.length, 1);
  r = mockReqRes({ method: "POST", headers: HEADERS, body: { action: "login-verify", email: "guest-a@example.com",
    challengeToken: login.challengeToken, credential: auth.assertion(login.options.challenge) } });
  await passkey(r.req, r.res);
  assert.equal(r.res.statusCode, 200, JSON.stringify(r.res.body));
  assert.match(r.res.body.session, /^v1\./);
  // unknown account: options still generic, verify fails generic
  r = mockReqRes({ method: "POST", headers: HEADERS, body: { action: "login-options", email: "nobody@example.com" } });
  await passkey(r.req, r.res);
  assert.equal(r.res.statusCode, 200); assert.equal(r.res.body.options.allowCredentials.length, 0);
  // register without session refused
  r = mockReqRes({ method: "POST", headers: HEADERS, body: { action: "register-options", session: "bad" } });
  await passkey(r.req, r.res); assert.equal(r.res.statusCode, 401);
});

test("contact: honeypot drops silently; valid request emails info@; invalid rejected", async (t) => {
  withEnv(t, TEST_ENVS);
  const fake = makeFakeGithub([]); withFetch(t, fake.fetch);
  let r = mockReqRes({ method: "POST", body: { name: "Bot", email: "bot@example.com", message: "spam", website: "x" } });
  await contact(r.req, r.res); assert.equal(r.res.statusCode, 200); assert.equal(fake.sent.length, 0);
  r = mockReqRes({ method: "POST", body: { name: "Guest", email: "guest@example.com", organization: "Synthetic TPA", message: "50 claims please" } });
  await contact(r.req, r.res); assert.equal(r.res.statusCode, 200);
  assert.deepEqual(fake.sent[0].to, ["info@getmedexec.com"]);
  r = mockReqRes({ method: "POST", body: { name: "", email: "nope", message: "" } });
  await contact(r.req, r.res); assert.equal(r.res.statusCode, 400);
});
