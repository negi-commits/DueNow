/* Who is signed in, and how to leave. */
(function () {
  "use strict";
  const chip = document.getElementById("userChip");
  const out = document.getElementById("signOut");

  fetch("/api/auth/me")
    .then((r) => (r.ok ? r.json() : null))
    .then((u) => {
      if (!u || !chip) return;
      chip.textContent = u.name || u.username;
      chip.hidden = false;
    })
    .catch(() => {});

  if (out) out.addEventListener("click", async () => {
    try { await fetch("/api/auth/logout", { method: "POST" }); } catch {}
    window.location.href = "/login";
  });
})();
