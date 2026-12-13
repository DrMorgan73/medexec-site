"use strict";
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
