"use strict";
/* MEDEXEC public contact — pilot requests to info@getmedexec.com
   via the existing Resend route. Honeypot + length caps; the form
   warns against patient data and this endpoint stores nothing.
   Env: RESEND_API_KEY, DEMO_PROVISION_FROM / DEMO_NOTIFY_FROM. */
const FROM = process.env.DEMO_PROVISION_FROM || process.env.DEMO_NOTIFY_FROM ||
  "MEDEXEC Demo Portal <onboarding@resend.dev>";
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
module.exports = async function handler(req, res) {
  if (req.method !== "POST") return reply(res, 405, { ok: false, error: "method_not_allowed" });
  const body = await readBody(req);
  if (String(body.website || "").trim()) return reply(res, 200, { ok: true }); // honeypot: silent drop
  const name = String(body.name || "").trim().slice(0, 120);
  const email = String(body.email || "").trim().toLowerCase().slice(0, 254);
  const org = String(body.organization || "").trim().slice(0, 160);
  const message = String(body.message || "").trim().slice(0, 2000);
  if (!name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !message) {
    return reply(res, 400, { ok: false, error: "invalid_request" });
  }
  const key = process.env.RESEND_API_KEY || "";
  if (!key) return reply(res, 503, { ok: false, error: "not_configured" });
  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: FROM, to: ["info@getmedexec.com"], reply_to: email,
        subject: "MEDEXEC pilot request — " + (org || name),
        text: ["Name: " + name, "Email: " + email, "Organization: " + (org || "—"), "", message].join("\n")
      })
    });
    if (!r.ok) throw new Error("resend_" + r.status);
    return reply(res, 200, { ok: true });
  } catch (e) {
    console.error("[contact] FAILED: " + (e && e.message));
    return reply(res, 502, { ok: false, error: "send_failed" });
  }
};
