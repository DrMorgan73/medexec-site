"use strict";
/* Cinematic door intro (original, home only): shows once, opens on
   click / Enter / Escape, auto-opens shortly so it never blocks,
   Skip dismisses, reduced-motion disables, footer replays it. */
(function () {
  var KEY = "medexec_door_intro_v1";
  var replay = document.getElementById("replayIntro");
  if (replay) replay.addEventListener("click", function () {
    try { localStorage.removeItem(KEY); } catch (e) {}
    window.location.reload();
  });
  var intro = document.getElementById("doorIntro");
  if (!intro) return;
  var seen = false, reduced = false;
  try { seen = !!window.localStorage.getItem(KEY); } catch (e) {}
  try { reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) {}
  function finish(instant) {
    if (intro.dataset.done === "1") return;
    intro.dataset.done = "1";
    try { window.localStorage.setItem(KEY, "1"); } catch (e) {}
    document.body.classList.remove("door-lock");
    intro.classList.add("done");
    window.setTimeout(function () {
      if (intro.parentNode) intro.parentNode.removeChild(intro);
    }, instant ? 0 : 900);
  }
  function openDoor() {
    if (intro.dataset.done === "1" || intro.classList.contains("open")) return;
    intro.classList.add("open");
    window.setTimeout(function () { finish(false); }, 1950);
  }
  if (seen || reduced) { finish(true); return; }
  document.body.classList.add("door-lock");
  intro.addEventListener("click", openDoor);
  var skip = document.getElementById("doorSkip");
  if (skip) skip.addEventListener("click", function (e) {
    e.stopPropagation(); finish(false);
  });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") finish(false);
    else if (e.key === "Enter" || e.key === " ") openDoor();
  });
  window.setTimeout(openDoor, 2600);
})();
/* Contact form -> /api/contact (unchanged backend wiring). */
(function () {
  var form = document.getElementById("contact-form");
  if (!form) return;
  var status = document.getElementById("contact-status");
  form.addEventListener("submit", async function (e) {
    e.preventDefault();
    var data = Object.fromEntries(new FormData(form).entries());
    if (!data.name || !data.email || !data.message) { status.textContent = "Please complete name, work email, and message."; return; }
    status.textContent = "Sending…";
    try {
      var r = await fetch("/api/contact", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
      var out = await r.json().catch(function () { return {}; });
      if (r.ok && out.ok) { status.textContent = "Request received. We will reply from info@getmedexec.com."; form.reset(); }
      else status.textContent = "Could not send just now — please email info@getmedexec.com instead.";
    } catch (err) { status.textContent = "Could not send just now — please email info@getmedexec.com instead."; }
  });
})();
