"use strict";
/* IEC credentials standard (DrMorgan, Dec 13 2026) — demo portal:
   password eye toggle on every password field, forgot-password
   flow, passkey (Face/fingerprint) sign-in. $0, WebAuthn only. */
(function () {
  function b64urlToBuf(s) {
    var b64 = String(s).replace(/-/g, "+").replace(/_/g, "/");
    while (b64.length % 4) b64 += "=";
    var bin = atob(b64), buf = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
    return buf.buffer;
  }
  function bufToB64url(buf) {
    var bytes = new Uint8Array(buf), bin = "";
    bytes.forEach(function (b) { bin += String.fromCharCode(b); });
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  document.querySelectorAll("[data-eye]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var input = document.getElementById(btn.getAttribute("data-eye"));
      if (!input) return;
      var show = input.type === "password";
      input.type = show ? "text" : "password";
      btn.setAttribute("aria-pressed", show ? "true" : "false");
      btn.setAttribute("aria-label", show ? "Hide password" : "Show password");
      btn.textContent = show ? "Hide" : "Show";
    });
  });
  async function post(body) {
    var r = await fetch("/api/demo-passkey", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    return { ok: r.ok, data: await r.json().catch(function () { return {}; }) };
  }
  window.demoPasskeyLogin = async function (email) {
    if (!window.PublicKeyCredential) throw new Error("Passkeys are not supported on this device — use your password.");
    var opt = await post({ action: "login-options", email: email });
    if (!opt.ok || !opt.data.ok) throw new Error("Passkey sign-in is unavailable — use your password.");
    var o = opt.data.options;
    o.challenge = b64urlToBuf(o.challenge);
    o.allowCredentials = (o.allowCredentials || []).map(function (c) { return { type: c.type, id: b64urlToBuf(c.id), transports: c.transports }; });
    var cred = await navigator.credentials.get({ publicKey: o });
    var verify = await post({ action: "login-verify", email: email, challengeToken: opt.data.challengeToken, credential: {
      id: cred.id, rawId: bufToB64url(cred.rawId), type: cred.type,
      response: { authenticatorData: bufToB64url(cred.response.authenticatorData),
        clientDataJSON: bufToB64url(cred.response.clientDataJSON),
        signature: bufToB64url(cred.response.signature),
        userHandle: cred.response.userHandle ? bufToB64url(cred.response.userHandle) : null } } });
    if (!verify.ok || !verify.data.ok) throw new Error("Passkey sign-in failed — use your password or try again.");
    return verify.data;
  };
  window.demoPasskeyRegister = async function (sessionToken) {
    if (!window.PublicKeyCredential) throw new Error("Passkeys are not supported on this device.");
    var opt = await post({ action: "register-options", session: sessionToken });
    if (!opt.ok || !opt.data.ok) throw new Error("Could not start passkey setup — sign in again and retry.");
    var o = opt.data.options;
    o.challenge = b64urlToBuf(o.challenge);
    o.user.id = b64urlToBuf(o.user.id);
    o.excludeCredentials = (o.excludeCredentials || []).map(function (c) { return { type: c.type, id: b64urlToBuf(c.id), transports: c.transports }; });
    var cred = await navigator.credentials.create({ publicKey: o });
    var verify = await post({ action: "register-verify", session: sessionToken, challengeToken: opt.data.challengeToken, credential: {
      id: cred.id, rawId: bufToB64url(cred.rawId), type: cred.type,
      response: { attestationObject: bufToB64url(cred.response.attestationObject),
        clientDataJSON: bufToB64url(cred.response.clientDataJSON),
        transports: cred.response.getTransports ? cred.response.getTransports() : [] } } });
    if (!verify.ok || !verify.data.ok) throw new Error("Passkey setup failed — try again.");
    return verify.data;
  };
})();
