"use strict";
/* MEDEXEC Demo Portal passkeys (WebAuthn) — $0, Node crypto only.
   Ported Dec 13 2026 from the proven CURA6 implementation
   (cura6-mso src/auth/passkeys.ts, commit 3d5a195): attestation
   "none", ES256/RS256, user verification (Face/fingerprint)
   required, signCount replay guard. RP pinned to getmedexec.com
   + localhost. Challenges are stateless HMAC-signed tokens
   (api/demo-passkey.js), so no warm-instance caveat. Credential
   records live on the registry account (entry.passkeys). */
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
var passkeys_exports = {};
__export(passkeys_exports, {
  CHALLENGE_TTL_MS: () => CHALLENGE_TTL_MS,
  ChallengeStore: () => ChallengeStore,
  PASSKEY_ALLOWED_HOSTS: () => PASSKEY_ALLOWED_HOSTS,
  PasskeyError: () => PasskeyError,
  PasskeyStore: () => PasskeyStore,
  b64urlDecode: () => b64urlDecode,
  b64urlEncode: () => b64urlEncode,
  buildLoginOptions: () => buildLoginOptions,
  buildRegistrationOptions: () => buildRegistrationOptions,
  decodeCbor: () => decodeCbor,
  deriveRpContext: () => deriveRpContext,
  verifyAssertion: () => verifyAssertion,
  verifyRegistration: () => verifyRegistration
});
module.exports = __toCommonJS(passkeys_exports);
var import_node_crypto = require("node:crypto");
class PasskeyError extends Error {
  code = "PASSKEY_FAILED";
  constructor(message = "Passkey verification failed.") {
    super(message);
    this.name = "PasskeyError";
  }
}
class PasskeyStore {
  credentials = /* @__PURE__ */ new Map();
  listForAccount(accountKind, accountId) {
    return [...this.credentials.values()].filter(
      (c) => c.accountKind === accountKind && c.accountId === accountId
    );
  }
  findByCredentialId(credentialId) {
    return [...this.credentials.values()].find(
      (c) => c.credentialId === credentialId
    );
  }
}
const CHALLENGE_TTL_MS = 5 * 60 * 1e3;
class ChallengeStore {
  challenges = /* @__PURE__ */ new Map();
  issue(accountKind, accountId, purpose, nowMs = Date.now()) {
    this.prune(nowMs);
    const challenge = b64urlEncode((0, import_node_crypto.randomBytes)(32));
    this.challenges.set(challenge, {
      accountKind,
      accountId,
      purpose,
      expiresAt: nowMs + CHALLENGE_TTL_MS
    });
    return challenge;
  }
  /**
   * Consume a presented challenge. The entry is burned on the
   * first presentation whether or not it matches the binding, so
   * a challenge can never be probed twice.
   */
  consume(presented, accountKind, accountId, purpose, nowMs = Date.now()) {
    this.prune(nowMs);
    const entry = this.challenges.get(presented);
    if (entry) this.challenges.delete(presented);
    if (!entry || entry.accountKind !== accountKind || entry.accountId !== accountId || entry.purpose !== purpose || entry.expiresAt <= nowMs) {
      throw new PasskeyError("Passkey challenge is invalid or expired.");
    }
  }
  prune(nowMs) {
    for (const [challenge, entry] of this.challenges) {
      if (entry.expiresAt <= nowMs) this.challenges.delete(challenge);
    }
  }
}
function b64urlEncode(input) {
  return input.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function b64urlDecode(input) {
  if (typeof input !== "string" || !/^[A-Za-z0-9_-]*$/.test(input)) {
    throw new PasskeyError("Malformed base64url value.");
  }
  const b64 = input.replace(/-/g, "+").replace(/_/g, "/");
  const pad = b64.length % 4 ? "=".repeat(4 - b64.length % 4) : "";
  return Buffer.from(b64 + pad, "base64");
}
const PASSKEY_ALLOWED_HOSTS = [
  "getmedexec.com",
  "localhost",
  "127.0.0.1"
];
function deriveRpContext(headers) {
  const hostHeader = Array.isArray(headers.host) ? headers.host[0] : headers.host;
  const hostname = String(hostHeader ?? "").trim().toLowerCase().replace(/:\d+$/, "");
  if (!PASSKEY_ALLOWED_HOSTS.includes(hostname)) {
    throw new PasskeyError(
      "Passkeys are available on getmedexec.com and localhost only."
    );
  }
  const isLocal = hostname === "localhost" || hostname === "127.0.0.1";
  const originHeader = Array.isArray(headers.origin) ? headers.origin[0] : headers.origin;
  if (originHeader) {
    let url;
    try {
      url = new URL(String(originHeader));
    } catch {
      throw new PasskeyError("Malformed Origin header.");
    }
    if (url.hostname.toLowerCase() !== hostname) {
      throw new PasskeyError("Origin does not match Host.");
    }
    if (url.protocol !== "https:" && !(isLocal && url.protocol === "http:")) {
      throw new PasskeyError("Passkeys require a secure origin.");
    }
    return { rpId: hostname, origin: url.origin };
  }
  const hostWithPort = String(hostHeader ?? "").trim().toLowerCase();
  return {
    rpId: hostname,
    origin: `${isLocal ? "http" : "https"}://${hostWithPort}`
  };
}
function decodeCbor(buf) {
  let offset = 0;
  const readByte = () => {
    if (offset >= buf.length) throw new PasskeyError("Truncated CBOR.");
    return buf[offset++];
  };
  const readArgument = (additional) => {
    if (additional < 24) return additional;
    if (additional === 24) return readByte();
    if (additional === 25) {
      const v = buf.readUInt16BE(offset);
      offset += 2;
      return v;
    }
    if (additional === 26) {
      const v = buf.readUInt32BE(offset);
      offset += 4;
      return v;
    }
    if (additional === 27) {
      const v = buf.readBigUInt64BE(offset);
      offset += 8;
      if (v > BigInt(Number.MAX_SAFE_INTEGER)) {
        throw new PasskeyError("CBOR integer too large.");
      }
      return Number(v);
    }
    if (additional === 31) return null;
    throw new PasskeyError("Reserved CBOR additional information.");
  };
  const decode = () => {
    const initial = readByte();
    const major = initial >> 5;
    const additional = initial & 31;
    switch (major) {
      case 0: {
        const v = readArgument(additional);
        if (v === null) throw new PasskeyError("Indefinite CBOR integer.");
        return v;
      }
      case 1: {
        const v = readArgument(additional);
        if (v === null) throw new PasskeyError("Indefinite CBOR integer.");
        return -1 - v;
      }
      case 2:
      case 3: {
        const len = readArgument(additional);
        if (len === null) {
          const chunks = [];
          for (; ; ) {
            if (offset >= buf.length) throw new PasskeyError("Truncated CBOR.");
            if (buf[offset] === 255) {
              offset += 1;
              break;
            }
            const chunk = decode();
            if (major === 2 && Buffer.isBuffer(chunk)) chunks.push(chunk);
            else if (major === 3 && typeof chunk === "string")
              chunks.push(Buffer.from(chunk, "utf8"));
            else throw new PasskeyError("Bad indefinite CBOR string chunk.");
          }
          const joined = Buffer.concat(chunks);
          return major === 2 ? joined : joined.toString("utf8");
        }
        if (offset + len > buf.length) throw new PasskeyError("Truncated CBOR.");
        const slice = buf.subarray(offset, offset + len);
        offset += len;
        return major === 2 ? Buffer.from(slice) : slice.toString("utf8");
      }
      case 4: {
        const len = readArgument(additional);
        const arr = [];
        if (len === null) {
          for (; ; ) {
            if (offset >= buf.length) throw new PasskeyError("Truncated CBOR.");
            if (buf[offset] === 255) {
              offset += 1;
              break;
            }
            arr.push(decode());
          }
        } else {
          for (let i = 0; i < len; i++) arr.push(decode());
        }
        return arr;
      }
      case 5: {
        const len = readArgument(additional);
        const map = /* @__PURE__ */ new Map();
        const readPair = () => {
          const key = decode();
          map.set(key, decode());
        };
        if (len === null) {
          for (; ; ) {
            if (offset >= buf.length) throw new PasskeyError("Truncated CBOR.");
            if (buf[offset] === 255) {
              offset += 1;
              break;
            }
            readPair();
          }
        } else {
          for (let i = 0; i < len; i++) readPair();
        }
        return map;
      }
      case 6: {
        readArgument(additional);
        return decode();
      }
      case 7: {
        if (additional < 20) return additional;
        if (additional === 20) return false;
        if (additional === 21) return true;
        if (additional === 22) return null;
        if (additional === 23) return void 0;
        if (additional === 24) return readByte();
        if (additional === 25) {
          const v = buf.readUInt16BE(offset);
          offset += 2;
          return decodeFloat16(v);
        }
        if (additional === 26) {
          const v = buf.readFloatBE(offset);
          offset += 4;
          return v;
        }
        if (additional === 27) {
          const v = buf.readDoubleBE(offset);
          offset += 8;
          return v;
        }
        throw new PasskeyError("Unsupported CBOR simple value.");
      }
      default:
        throw new PasskeyError("Unsupported CBOR major type.");
    }
  };
  const value = decode();
  return { value, bytesRead: offset };
}
function decodeFloat16(half) {
  const sign = half & 32768 ? -1 : 1;
  const exponent = half >> 10 & 31;
  const fraction = half & 1023;
  if (exponent === 0) return sign * (fraction / 1024) * 2 ** -14;
  if (exponent === 31) return fraction ? Number.NaN : sign * Number.POSITIVE_INFINITY;
  return sign * (1 + fraction / 1024) * 2 ** (exponent - 15);
}
const FLAG_UP = 1;
const FLAG_UV = 4;
const FLAG_AT = 64;
function parseAuthData(authData, rpId) {
  if (authData.length < 37) throw new PasskeyError("Authenticator data too short.");
  const rpIdHash = authData.subarray(0, 32);
  const expected = (0, import_node_crypto.createHash)("sha256").update(rpId, "utf8").digest();
  if (!(0, import_node_crypto.timingSafeEqual)(rpIdHash, expected)) {
    throw new PasskeyError("Authenticator data RP ID hash does not match.");
  }
  const flags = authData[32];
  if (!(flags & FLAG_UP)) throw new PasskeyError("User presence flag missing.");
  if (!(flags & FLAG_UV)) {
    throw new PasskeyError(
      "User verification (Face / fingerprint) is required."
    );
  }
  const signCount = authData.readUInt32BE(33);
  const parsed = { flags, signCount };
  if (flags & FLAG_AT) {
    if (authData.length < 55) throw new PasskeyError("Attested credential data too short.");
    const credIdLen = authData.readUInt16BE(53);
    const credIdStart = 55;
    const credIdEnd = credIdStart + credIdLen;
    if (credIdLen === 0 || credIdEnd > authData.length) {
      throw new PasskeyError("Attested credential id is malformed.");
    }
    parsed.credentialId = Buffer.from(authData.subarray(credIdStart, credIdEnd));
    const { value } = decodeCbor(authData.subarray(credIdEnd));
    if (!(value instanceof Map)) throw new PasskeyError("COSE key is not a map.");
    parsed.coseKey = value;
  }
  return parsed;
}
function coseKeyToJwk(cose) {
  const kty = cose.get(1);
  const alg = cose.get(3);
  if (alg !== -7 && alg !== -257) {
    throw new PasskeyError("Unsupported passkey algorithm.");
  }
  if (kty === 2 && alg === -7) {
    if (cose.get(-1) !== 1) throw new PasskeyError("Only P-256 passkeys are supported.");
    const x = cose.get(-2);
    const y = cose.get(-3);
    if (!Buffer.isBuffer(x) || x.length !== 32 || !Buffer.isBuffer(y) || y.length !== 32) {
      throw new PasskeyError("Malformed EC passkey public key.");
    }
    return {
      alg,
      jwk: { kty: "EC", crv: "P-256", x: b64urlEncode(x), y: b64urlEncode(y) }
    };
  }
  if (kty === 3 && alg === -257) {
    const n = cose.get(-1);
    const e = cose.get(-2);
    if (!Buffer.isBuffer(n) || n.length < 256 || !Buffer.isBuffer(e) || e.length === 0) {
      throw new PasskeyError("Malformed RSA passkey public key.");
    }
    return {
      alg,
      jwk: { kty: "RSA", n: b64urlEncode(n), e: b64urlEncode(e) }
    };
  }
  throw new PasskeyError("Unsupported passkey key type.");
}
function parseClientData(clientDataJSON) {
  let parsed;
  try {
    parsed = JSON.parse(clientDataJSON.toString("utf8"));
  } catch {
    throw new PasskeyError("clientDataJSON is not valid JSON.");
  }
  const data = parsed;
  if (!data || typeof data.type !== "string" || typeof data.challenge !== "string" || typeof data.origin !== "string") {
    throw new PasskeyError("clientDataJSON is incomplete.");
  }
  return data;
}
function checkClientData(data, expectedType, expectedOrigin) {
  if (data.type !== expectedType) {
    throw new PasskeyError("Unexpected clientData type.");
  }
  if (data.origin !== expectedOrigin) {
    throw new PasskeyError("Passkey origin does not match this site.");
  }
}
const KNOWN_TRANSPORTS = ["usb", "nfc", "ble", "internal", "hybrid", "smart-card"];
function sanitizeTransports(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (t) => typeof t === "string" && KNOWN_TRANSPORTS.includes(t)
  );
}
function buildRegistrationOptions(input) {
  return {
    challenge: input.challenge,
    rp: { id: input.rpId, name: "CURA6 \u2014 IEC MSO" },
    user: {
      id: b64urlEncode(Buffer.from(input.accountId, "utf8")),
      name: input.userName,
      displayName: input.displayName
    },
    pubKeyCredParams: [
      { type: "public-key", alg: -7 },
      { type: "public-key", alg: -257 }
    ],
    timeout: CHALLENGE_TTL_MS,
    attestation: "none",
    excludeCredentials: input.existing.map((c) => ({
      type: "public-key",
      id: c.credentialId,
      transports: c.transports
    })),
    authenticatorSelection: {
      residentKey: "preferred",
      userVerification: "required"
    }
  };
}
function buildLoginOptions(input) {
  return {
    challenge: input.challenge,
    rpId: input.rpId,
    timeout: CHALLENGE_TTL_MS,
    userVerification: "required",
    allowCredentials: input.credentials.map((c) => ({
      type: "public-key",
      id: c.credentialId,
      transports: c.transports
    }))
  };
}
function verifyRegistration(store, challenges, input) {
  const cred = input.credential ?? {};
  if (cred.type !== "public-key") throw new PasskeyError("Not a public-key credential.");
  const clientDataJSON = b64urlDecode(cred.response?.clientDataJSON);
  const clientData = parseClientData(clientDataJSON);
  challenges.consume(
    clientData.challenge,
    input.accountKind,
    input.accountId,
    "register",
    input.now?.getTime()
  );
  checkClientData(clientData, "webauthn.create", input.rp.origin);
  const attestationObject = b64urlDecode(cred.response?.attestationObject);
  const { value: attestation } = decodeCbor(attestationObject);
  if (!(attestation instanceof Map)) {
    throw new PasskeyError("Attestation object is not a map.");
  }
  if (attestation.get("fmt") !== "none") {
    throw new PasskeyError('Only attestation format "none" is accepted.');
  }
  const authDataRaw = attestation.get("authData");
  if (!Buffer.isBuffer(authDataRaw)) {
    throw new PasskeyError("Attestation authData is missing.");
  }
  const authData = parseAuthData(authDataRaw, input.rp.rpId);
  if (!authData.credentialId || !authData.coseKey) {
    throw new PasskeyError("Attestation carries no credential public key.");
  }
  const credentialId = b64urlEncode(authData.credentialId);
  const presentedId = typeof cred.rawId === "string" ? cred.rawId : cred.id;
  if (presentedId !== credentialId) {
    throw new PasskeyError("Credential id does not match attestation.");
  }
  const existing = store.findByCredentialId(credentialId);
  if (existing) {
    if (existing.accountKind === input.accountKind && existing.accountId === input.accountId) {
      return { ...existing };
    }
    throw new PasskeyError("This passkey is already registered to another account.");
  }
  const { jwk, alg } = coseKeyToJwk(authData.coseKey);
  (0, import_node_crypto.createPublicKey)({ key: jwk, format: "jwk" });
  const label = String(input.label ?? "").trim().slice(0, 64) || "Passkey";
  const record = {
    id: (0, import_node_crypto.randomUUID)(),
    accountKind: input.accountKind,
    accountId: input.accountId,
    credentialId,
    publicKeyJwk: jwk,
    alg,
    signCount: authData.signCount,
    transports: sanitizeTransports(cred.response?.transports),
    createdAt: (input.now ?? /* @__PURE__ */ new Date()).toISOString(),
    lastUsedAt: null,
    label
  };
  store.credentials.set(record.id, record);
  return { ...record };
}
function verifyAssertion(store, challenges, input) {
  const cred = input.credential ?? {};
  if (cred.type !== "public-key") throw new PasskeyError();
  const presentedId = typeof cred.rawId === "string" ? cred.rawId : cred.id;
  if (typeof presentedId !== "string" || !presentedId) throw new PasskeyError();
  const record = store.findByCredentialId(presentedId);
  if (!record) throw new PasskeyError();
  const clientDataJSON = b64urlDecode(cred.response?.clientDataJSON);
  const clientData = parseClientData(clientDataJSON);
  challenges.consume(
    clientData.challenge,
    record.accountKind,
    record.accountId,
    "login",
    input.now?.getTime()
  );
  checkClientData(clientData, "webauthn.get", input.rp.origin);
  const userHandle = cred.response?.userHandle;
  if (typeof userHandle === "string" && userHandle) {
    const handleAccount = b64urlDecode(userHandle).toString("utf8");
    if (handleAccount !== record.accountId) throw new PasskeyError();
  }
  const authDataRaw = b64urlDecode(cred.response?.authenticatorData);
  const authData = parseAuthData(authDataRaw, input.rp.rpId);
  if ((record.signCount > 0 || authData.signCount > 0) && authData.signCount <= record.signCount) {
    throw new PasskeyError();
  }
  const signature = b64urlDecode(cred.response?.signature);
  const clientDataHash = (0, import_node_crypto.createHash)("sha256").update(clientDataJSON).digest();
  const signed = Buffer.concat([authDataRaw, clientDataHash]);
  let valid = false;
  try {
    const verifier = (0, import_node_crypto.createVerify)("SHA256");
    verifier.update(signed);
    valid = verifier.verify(
      { key: record.publicKeyJwk, format: "jwk" },
      signature
    );
  } catch {
    valid = false;
  }
  if (!valid) throw new PasskeyError();
  const updated = {
    ...record,
    signCount: authData.signCount,
    lastUsedAt: (input.now ?? /* @__PURE__ */ new Date()).toISOString()
  };
  store.credentials.set(record.id, updated);
  return { ...updated };
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  CHALLENGE_TTL_MS,
  ChallengeStore,
  PASSKEY_ALLOWED_HOSTS,
  PasskeyError,
  PasskeyStore,
  b64urlDecode,
  b64urlEncode,
  buildLoginOptions,
  buildRegistrationOptions,
  decodeCbor,
  deriveRpContext,
  verifyAssertion,
  verifyRegistration
});
