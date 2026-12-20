"use strict";
/* Guard: CURA6 website standard (DrMorgan Dec 13 2026) — short
   equal public pages, no repetition, no dead buttons, honest
   HIPAA sentence, synthetic labeled, demo credentials standard. */
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const ROOT = path.join(__dirname, "..", "..");
const PAGES = ["index.html", "algorithms.html", "carriers.html", "about.html", "contact.html"];
const read = f => fs.readFileSync(path.join(ROOT, f), "utf8");
function words(html) {
  return html.replace(/<script[\s\S]*?<\/script>/g, " ").replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
}
test("public pages are short and roughly equal", () => {
  const counts = PAGES.map(p => words(read(p)).length);
  for (const c of counts) assert.ok(c >= 120 && c <= 320, "page word count " + c);
  assert.ok(Math.max(...counts) - Math.min(...counts) <= 140, counts.join(","));
});
test("no dead links or placeholder buttons anywhere served", () => {
  for (const f of [...PAGES, "demo/index.html", "demo/activate/index.html", "demo/app/index.html"]) {
    const t = read(f);
    assert.ok(!t.includes('href="#"'), f + " has href=#");
    assert.ok(!t.includes('onclick="return false"'), f + " has dead onclick");
  }
});
test("every public link resolves to a real page or action", () => {
  const allowed = new Set([...PAGES, "demo/", "https://app.getmedexec.com/signin",
    "mailto:info@getmedexec.com", "#main", "site.css", "logo.png"]);
  for (const p of PAGES) {
    for (const m of read(p).matchAll(/href="([^"]+)"/g)) {
      assert.ok(allowed.has(m[1]), p + " -> " + m[1]);
    }
  }
});
test("no repeated body sentences across public pages", () => {
  const seen = new Map();
  for (const p of PAGES) {
    const main = read(p).replace(/<header[\s\S]*?<\/header>/," ").replace(/<footer[\s\S]*?<\/footer>/," ");
    const sentences = words(main).join(" ").split(/(?<=[.!?])\s+/)
      .map(s => s.trim().toLowerCase()).filter(s => s.split(" ").length >= 8);
    for (const s of sentences) {
      assert.ok(!seen.has(s) || seen.get(s) === p, "repeated: " + s.slice(0, 80));
      seen.set(s, p);
    }
  }
});
test("HIPAA honesty: executed BAAs named, compliance not claimed", () => {
  const all = PAGES.map(read).join("\n");
  assert.match(all, /AWS and Anthropic Business Associate Agreements are executed/);
  assert.match(all, /not yet proven HIPAA compliant/);
  assert.ok(!/HIPAA[- ]compliant platform|fully HIPAA compliant|Business Associate Agreements are in place with our/i.test(all));
});
test("synthetic labeling stays on home and demo", () => {
  assert.match(read("index.html"), /synthetic/i);
  assert.match(read("demo/index.html"), /SYNTHETIC DATA ONLY/);
  assert.match(read("demo/app/index.html"), /SYNTHETIC DEMO DATA/);
});
test("demo credentials standard: eye, forgot, passkey wired", () => {
  const demo = read("demo/index.html"), act = read("demo/activate/index.html");
  assert.match(demo, /data-eye="li-password"/);
  assert.match(demo, /Forgot password\?/);
  assert.match(demo, /id="passkey-login"/);
  assert.match(demo, /id="passkey-register"/);
  assert.match(act, /data-eye="ac-password"/);
  assert.match(act, /data-eye="ac-confirm"/);
  assert.ok(fs.existsSync(path.join(ROOT, "api/demo-forgot.js")));
  assert.ok(fs.existsSync(path.join(ROOT, "api/demo-passkey.js")));
  assert.ok(fs.existsSync(path.join(ROOT, "api/contact.js")));
});
test("original branded design restored: palette, serif, door intro, exact BAA sentence", () => {
  const css = read("site.css");
  for (const token of ["#071f3d", "#0b6f70", "#00a8cf", "#22b878", "Georgia"])
    assert.ok(css.includes(token), "site.css missing " + token);
  const home = read("index.html");
  assert.match(home, /id="doorIntro"/);
  assert.match(home, /id="doorSkip"/);
  assert.match(home, /id="replayIntro"/);
  assert.match(home, /MEDEXEC was developed by doctors to help doctors\./);
  assert.match(read("site.js"), /medexec_door_intro_v1/);
  assert.match(read("about.html"),
    /AWS and Anthropic Business Associate Agreements are executed; IEC is completing the remaining BAA chain before handling PHI, and MEDEXEC is not yet proven HIPAA compliant overall\./);
  for (const p of PAGES) assert.match(read(p), /class="pilot-strip"/, p + " missing pilot strip");
});
test("contact form is backend-wired and warns off PHI", () => {
  assert.match(read("contact.html"), /id="contact-form"/);
  assert.match(read("contact.html"), /Do not send patient records/);
  assert.match(read("site.js"), /\/api\/contact/);
});
