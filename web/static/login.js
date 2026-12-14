/* Sign-in: post the form, land on the console. */
(function () {
  "use strict";
  const $ = (s) => document.querySelector(s);
  const form = $("#loginForm"), btn = $("#go"), err = $("#err");

  function fail(msg) {
    err.textContent = msg;
    err.classList.add("on");
    btn.disabled = false;
    btn.textContent = "Sign in";
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    err.classList.remove("on");
    btn.disabled = true;
    btn.textContent = "Signing in…";

    try {
      const r = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: $("#u").value, password: $("#p").value }),
      });
      if (!r.ok) {
        const d = await r.json().catch(() => ({}));
        return fail(d.detail || "Could not sign in. Try again.");
      }
      // Full navigation rather than fetch, so the session cookie is in play
      // for every request the next page makes.
      window.location.href = "/ops";
    } catch {
      fail("Cannot reach the server. Check that it is running.");
    }
  });

  // Hide the demo hint once this is a real deployment with a changed password.
  fetch("/api/health").then((r) => r.json()).then((h) => {
    if (h.org) document.getElementById("orgLine").textContent =
      h.org.split("·")[0].trim().toUpperCase();
    if (h.default_password_changed) document.getElementById("demoBox").remove();

    // A dealership photo dropped into /static/img/ replaces the built-in
    // backdrop. The server tells us whether one is there, so there is no
    // 404 logged on every visit just to find out.
    if (h.showroom_image) {
      document.getElementById("bgPhoto").style.backgroundImage = `url("${h.showroom_image}")`;
      document.getElementById("bgScrim").hidden = false;
      document.body.classList.add("has-photo");
    }
  }).catch(() => {});
})();
