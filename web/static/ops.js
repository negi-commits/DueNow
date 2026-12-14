/* ============================================================
   OpsTrack client - priority board, live lights, alerts.
   Plain ES modules-free JS so it runs from any static host.
   ============================================================ */
const API = "";                       // same origin
const REFRESH_MS = 20000;

const state = {
  scope: "today", owner: "", outlet: "", status: "", q: "",
  items: [], stats: null, lastAlertId: 0, settings: null, serverSkewMs: 0,
};

const $  = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

/* ---------------------------------------------------------- utilities */
async function api(path, opts = {}) {
  const res = await fetch(API + path, {
    headers: { "Content-Type": "application/json", ...(opts.headers || {}) },
    ...opts,
  });
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  return res.status === 204 ? null : res.json();
}

function toast(msg, isError = false) {
  const el = document.createElement("div");
  el.className = "toast" + (isError ? " err" : "");
  el.textContent = msg;
  $("#toasts").appendChild(el);
  setTimeout(() => el.remove(), 4200);
}

const esc = (s) => String(s ?? "").replace(/[&<>"']/g,
  (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function fmtDelta(mins) {
  const m = Math.abs(Math.round(mins));
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60), r = m % 60;
  if (h < 24) return r ? `${h}h ${r}m` : `${h}h`;
  const d = Math.floor(h / 24), rh = h % 24;
  return rh ? `${d}d ${rh}h` : `${d}d`;
}

/* The light is colour + glyph + word, so it never depends on colour alone. */
const LIGHT_META = {
  overdue:     { glyph: "▲", word: "OVERDUE" },
  critical:    { glyph: "◆", word: "ACT NOW" },
  due_soon:    { glyph: "●", word: "DUE SOON" },
  approaching: { glyph: "○", word: "APPROACHING" },
  scheduled:   { glyph: "○", word: "SCHEDULED" },
  upcoming:    { glyph: "○", word: "UPCOMING" },
  blocked:     { glyph: "■", word: "BLOCKED" },
  done:        { glyph: "✔", word: "DONE" },
  late_done:   { glyph: "✔", word: "DONE LATE" },
  skipped:     { glyph: "—", word: "SKIPPED" },
};

/* ------------------------------------------------------------- loading */
async function loadBoard() {
  const p = new URLSearchParams({ scope: state.scope });
  if (state.owner)  p.set("owner", state.owner);
  if (state.outlet) p.set("outlet", state.outlet);
  if (state.status) p.set("status", state.status);
  if (state.q)      p.set("q", state.q);
  const data = await api(`/api/board?${p}`);
  state.items = data.items;
  state.serverSkewMs = new Date(data.server_time).getTime() - Date.now();
  renderBoard();
  populateOwners();
}

async function loadStats() {
  state.stats = await api("/api/stats");
  renderKpis();
  renderTrend();
  renderOwnerLoad();
}

async function loadAlerts(silent = true) {
  const data = await api("/api/notifications?limit=40");
  const badge = $("#unreadCount");
  badge.hidden = data.unread === 0;
  badge.textContent = data.unread > 99 ? "99+" : data.unread;

  // Raise a desktop notification for anything new since the last poll.
  const newest = data.items[0]?.id || 0;
  if (state.lastAlertId && newest > state.lastAlertId) {
    data.items.filter((n) => n.id > state.lastAlertId).reverse().forEach(raiseDesktop);
  }
  state.lastAlertId = newest;
  if (!silent) renderAlerts(data.items);
  else if ($("#alertDrawer").classList.contains("open")) renderAlerts(data.items);
}

function raiseDesktop(n) {
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  try {
    const note = new Notification(n.title, {
      body: n.body, icon: "/static/icon.svg", tag: `occ-${n.occurrence_id}-${n.stage}`,
      requireInteraction: n.urgency >= 5,          // critical stays on screen
      silent: n.urgency <= 2,
    });
    note.onclick = () => { window.focus(); note.close(); };
  } catch { /* some browsers block constructors outside a SW */ }
}

/* ------------------------------------------------------------ polish */
/* Numbers count up on first paint only. On a poll they snap, because a
   board that re-animates every 20 seconds is unreadable. */
function countUp(el, to) {
  const from = Number(String(el.textContent).replace(/[^\d.-]/g, "")) || 0;
  const suffix = /%$/.test(String(to)) ? "%" : "";
  const target = Number(String(to).replace(/[^\d.-]/g, "")) || 0;
  if (!state.firstPaint || from === target
      || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    el.textContent = to; return;
  }
  const t0 = performance.now(), dur = 620;
  (function step(t) {
    const k = Math.min(1, (t - t0) / dur);
    const eased = 1 - Math.pow(1 - k, 3);
    el.textContent = Math.round(from + (target - from) * eased) + suffix;
    if (k < 1) requestAnimationFrame(step); else el.textContent = to;
  })(t0);
}

/* A number on its own says nothing about direction. The badge compares
   today against the days before it, which is the question people ask. */
function deltaBadge(el, today, baseline) {
  el.querySelector(".delta")?.remove();
  if (baseline == null || baseline <= 0) return;
  const pct = Math.round(((today - baseline) / baseline) * 100);
  if (!isFinite(pct)) return;
  const dir = pct > 2 ? "up" : pct < -2 ? "down" : "flat";
  const arrow = dir === "up" ? "\u2191" : dir === "down" ? "\u2193" : "\u2192";
  const b = document.createElement("span");
  b.className = `delta ${dir}`;
  b.textContent = `${arrow} ${pct > 0 ? "+" : ""}${pct}%`;
  b.title = `vs ${Math.round(baseline)} on an average day before today`;
  el.querySelector(".val").appendChild(b);
}

const AV_COLOURS = ["#257de0", "#f47230", "#1a7f45", "#6d43b8", "#b3261e", "#0a4ea3"];
function avatar(name) {
  const n = String(name || "?").trim();
  const initials = n.split(/[\s.]+/).filter(Boolean).slice(0, 2)
    .map((w) => w[0]).join("") || "?";
  let h = 0;
  for (let i = 0; i < n.length; i++) h = (h * 31 + n.charCodeAt(i)) >>> 0;
  return `<span class="av" style="background:${AV_COLOURS[h % AV_COLOURS.length]}"
    aria-hidden="true">${esc(initials)}</span>`;
}

/* -------------------------------------------------------------- render */
function renderKpis() {
  const s = state.stats;
  const set = (id, value, sub) => {
    const el = $(id); countUp(el.querySelector(".val"), value);
    if (sub !== undefined) el.querySelector(".sub").textContent = sub;
  };
  set("#kpiOverdue", s.overdue, s.overdue ? "clear these first" : "nothing overdue");
  $("#kpiOverdue").classList.toggle("alive", s.overdue > 0);
  set("#kpiSoon", s.due_soon, `${s.approaching} more within 4h`);
  set("#kpiOpen", s.open);
  set("#kpiDone", s.done, `${s.on_time_pct}% on time`);
  set("#kpiRate", `${s.completion_pct}%`, `${s.done} of ${s.today_total} tasks`);
  // Baseline = the days before today, so "today" is judged against normal.
  const hist = (s.trend || []).slice(0, -1);
  if (hist.length) {
    const avgDone = hist.reduce((a, r) => a + r.done, 0) / hist.length;
    const avgMiss = hist.reduce((a, r) => a + r.missed, 0) / hist.length;
    deltaBadge($("#kpiDone"), s.done, avgDone);
    if (avgMiss > 0) deltaBadge($("#kpiOverdue"), s.overdue, avgMiss);
  }
  document.title = s.overdue
    ? `(${s.overdue}) Operations Tracker`
    : "Operations Tracker - Dealer Suite";
}

/* Grouped bars: completed vs missed. Two series, legend + table view. */
function renderTrend() {
  const all = state.stats.trend || [];
  // A board installed this morning has no fortnight to show. Thirteen empty
  // columns read as "the chart is broken", so start at the first real day.
  const firstReal = all.findIndex((r) => (r.total || 0) > 0);
  const rows = firstReal === -1 ? [] : all.slice(firstReal);
  const svg = $("#trendChart");
  const W = 720, H = 220, padL = 34, padR = 12, padT = 12, padB = 34;
  const plotW = W - padL - padR, plotH = H - padT - padB;
  // Round the ceiling up to a value the tick count divides cleanly, so the
  // axis reads 0/2/4/6 rather than 0/1/3/4.
  const peak = Math.max(4, ...rows.map((r) => Math.max(r.done, r.missed)));
  const ticks = 4;
  const step = Math.max(1, Math.ceil(peak / ticks));
  const max = step * ticks;
  const groupW = plotW / Math.max(1, rows.length);
  const barW = Math.max(4, Math.min(14, groupW / 2 - 3));   // thin marks
  const y = (v) => padT + plotH - (v / max) * plotH;

  let out = "";
  for (let i = 0; i <= ticks; i++) {
    const v = (max / ticks) * i, yy = y(v);
    out += `<line class="grid" x1="${padL}" x2="${W - padR}" y1="${yy}" y2="${yy}"/>`;
    out += `<text x="${padL - 7}" y="${yy + 3}" text-anchor="end">${Math.round(v)}</text>`;
  }
  rows.forEach((r, i) => {
    const cx = padL + groupW * i + groupW / 2;
    const label = r.day.slice(8) + "/" + r.day.slice(5, 7);
    // 2px surface gap between adjacent fills
    const x1 = cx - barW - 1, x2 = cx + 1;
    const hDone = plotH - (y(r.done) - padT), hMiss = plotH - (y(r.missed) - padT);
    if (r.done)   out += `<rect class="bar" style="animation-delay:${(i * 34)}ms" x="${x1}" y="${y(r.done)}" width="${barW}" height="${hDone}" rx="3" fill="var(--s1)"><title>${r.day}: ${r.done} completed</title></rect>`;
    if (r.missed) out += `<rect class="bar" style="animation-delay:${(i * 34 + 14)}ms" x="${x2}" y="${y(r.missed)}" width="${barW}" height="${hMiss}" rx="3" fill="var(--s2)"><title>${r.day}: ${r.missed} missed</title></rect>`;
    out += `<text x="${cx}" y="${H - 14}" text-anchor="middle">${label}</text>`;
    // direct label on the final day only - selective, never every point
    if (i === rows.length - 1) {
      if (r.done)   out += `<text x="${x1 + barW / 2}" y="${y(r.done) - 5}" text-anchor="middle" style="font-weight:700;fill:var(--ink-soft)">${r.done}</text>`;
      if (r.missed) out += `<text x="${x2 + barW / 2}" y="${y(r.missed) - 5}" text-anchor="middle" style="font-weight:700;fill:var(--ink-soft)">${r.missed}</text>`;
    }
  });
  if (rows.length <= 1) {
    const only = rows[0];
    out = `<text x="${W / 2}" y="${H / 2 - 6}" text-anchor="middle"
             style="font-weight:700;fill:var(--ink-soft)">${
             only ? "Day one" : "No history yet"}</text>
           <text x="${W / 2}" y="${H / 2 + 16}" text-anchor="middle">${
             only ? `${only.done} completed, ${only.missed} missed so far today`
                  : "The chart fills in as tasks are closed"}</text>`;
  }
  svg.innerHTML = out;

  $("#trendTable").innerHTML = rows.length
    ? `<table style="min-width:auto;width:100%"><thead><tr><th>Day</th><th>Scheduled</th><th>Completed</th><th>Missed</th></tr></thead><tbody>${
        rows.map((r) => `<tr><td>${r.day}</td><td>${r.total}</td><td>${r.done}</td><td>${r.missed}</td></tr>`).join("")
      }</tbody></table>`
    : "<p class='empty'>No history yet.</p>";
}

function renderOwnerLoad() {
  const rows = state.stats.by_owner || [];
  $("#ownerLoad").innerHTML = rows.length ? rows.map((r) => {
    const total = Math.max(1, r.total);
    const open = Math.max(0, r.total - r.done - r.overdue);
    return `<div class="owner-row">
      <div class="nm">${esc(r.owner)}</div>
      <div class="nu">${r.done}/${r.total}</div>
      <div class="meter" title="${r.done} done, ${r.overdue} overdue, ${open} open">
        <span class="m-done" style="width:${(r.done / total) * 100}%"></span>
        <span class="m-over" style="width:${(r.overdue / total) * 100}%"></span>
        <span class="m-open" style="width:${(open / total) * 100}%"></span>
      </div></div>`;
  }).join("") : "<p class='empty'>No data.</p>";
}

function renderBoard() {
  const body = $("#boardBody");
  const items = state.items;
  $("#boardCount").textContent = `${items.length} item${items.length === 1 ? "" : "s"}`;
  $("#boardEmpty").hidden = items.length > 0;

  body.innerHTML = items.map((it) => {
    const meta = LIGHT_META[it.state] || LIGHT_META.scheduled;
    const done = it.status === "done";
    const cls = [
      done ? "is-done" : "",
      it.is_overdue ? "is-overdue" : "",
      ["critical", "due_soon"].includes(it.state) ? "is-soon" : "",
    ].filter(Boolean).join(" ");

    const left = done
      ? `<span style="color:var(--good);font-weight:700">completed</span>`
      : it.is_overdue
        ? `<span style="color:var(--crit);font-weight:700">+${fmtDelta(it.overdue_minutes)} late</span>`
        : fmtDelta(it.minutes_left) + " left";

    // All outlets is the common case; spelling out three codes on every row
    // triples the row height for information nobody is scanning for.
    const codes = (it.outlet || "").split(",").map((o) => o.trim()).filter(Boolean);
    const allOutlets = (state.outlets || []).length && codes.length >= state.outlets.length;
    const outletPills = codes.length
      ? `<span class="chip n" title="${esc(codes.join(", "))}">${
          allOutlets ? "All outlets" : esc(codes.join(" \u00b7 "))}</span>`
      : "";

    return `<tr class="${cls}" data-id="${it.id}">
      <td class="rank">${it.priority_position}</td>
      <td><span class="light ${it.light}"><span class="lamp"></span><span class="glyph">${meta.glyph}</span>${meta.word}</span></td>
      <td class="mono">${esc(it.sno)}</td>
      <td>
        <div class="ttl">${esc(it.title)}</div>
        <div class="meta">${esc(it.category)} ${outletPills}
          <span class="chip n">${esc(it.frequency.replace(/_/g, " "))}</span>
          ${it.severity >= 4 ? '<span class="chip c">Key</span>' : ""}
          ${it.note ? " &middot; " + esc(it.note) : ""}</div>
      </td>
      <td><div class="ownercell">${avatar(it.owner)}<span class="onm" title="${esc(it.owner)}">${esc(it.owner)}</span></div></td>
      <td class="mono">${esc(it.window)}</td>
      <td class="mono">${esc(it.due_at.slice(5, 10))} ${esc(it.due_at.slice(11, 16))}</td>
      <td class="mono">${left}</td>
      <td>
        <div class="prog ${done ? "done" : ""}">
          <div class="track"><div class="fill" style="width:${it.progress}%"></div></div>
          <span class="pct">${it.progress}%</span>
        </div>
      </td>
      <td style="font-size:12px;color:var(--ink-soft)">${esc(it.remarks || "-")}</td>
      <td><div class="acts">
        ${done
          ? `<button class="btn sm" data-act="reopen">Reopen</button>`
          : `<button class="btn sm primary" data-act="done">Done</button>
             <button class="btn sm" data-act="progress">+25%</button>
             <button class="btn sm ghost" data-act="block" title="Mark blocked">Block</button>`}
      </div></td>
    </tr>`;
  }).join("");
}

function renderAlerts(items) {
  $("#alertList").innerHTML = items.length ? items.map((n) => `
    <div class="notice u${n.urgency}">
      <div class="n-title">${esc(n.title)}</div>
      <div class="n-body">${esc(n.body)}</div>
      <div class="n-time">${esc(n.sent_at.replace("T", " ").slice(0, 16))}${n.read_at ? "" : " &middot; new"}</div>
    </div>`).join("") : "<p class='empty'>No alerts yet. They appear here as deadlines approach.</p>";
}

function buildOutletFilter(outlets) {
  if (!outlets.length) return;
  const sel = document.createElement("select");
  sel.className = "btn"; sel.style.padding = "7px 10px"; sel.id = "outletFilter";
  sel.innerHTML = `<option value="">All outlets</option>` +
    outlets.map((o) => `<option>${esc(o)}</option>`).join("");
  sel.addEventListener("change", (e) => { state.outlet = e.target.value; loadBoard(); });
  $("#ownerFilter").before(sel);
}

function populateOwners() {
  const sel = $("#ownerFilter");
  const owners = [...new Set(state.items.map((i) => i.owner))].sort();
  if (sel.dataset.filled === owners.join("|")) return;
  sel.dataset.filled = owners.join("|");
  sel.innerHTML = `<option value="">All owners</option>` +
    owners.map((o) => `<option ${o === state.owner ? "selected" : ""}>${esc(o)}</option>`).join("");
}

/* ------------------------------------------------------------- actions */
async function act(id, action) {
  const item = state.items.find((i) => i.id === id);
  try {
    if (action === "done")     await api(`/api/occurrences/${id}/complete`, { method: "POST" });
    if (action === "reopen")   await api(`/api/occurrences/${id}/reopen`, { method: "POST" });
    if (action === "block")    await api(`/api/occurrences/${id}/status`, {
      method: "POST", body: JSON.stringify({ status: "blocked" }) });
    if (action === "progress") await api(`/api/occurrences/${id}/status`, {
      method: "POST",
      body: JSON.stringify({ status: "in_progress", progress: Math.min(100, (item?.progress || 0) + 25) }) });
    toast(action === "done" ? "Marked complete" : "Updated");
    await Promise.all([loadBoard(), loadStats()]);
  } catch (e) { toast("Update failed: " + e.message, true); }
}

/* ------------------------------------------------------------ settings */
async function loadSettings() {
  const s = await api("/api/settings");
  state.settings = s;
  $("#ntfyTopic").value  = s.ntfy_topic || "";
  $("#ntfyServer").value = s.ntfy_server || "https://ntfy.sh";
  $("#webhookUrl").value = s.webhook_url || "";
  $("#publicBase").value = s.public_base_url || "";

  // Say plainly where the buttons will point and whether a phone could open
  // it — a silent blank here is why Done/Pending/Later sometimes never show.
  const box = $("#actionStatus"), hint = $("#actionHint");
  if (s.actions_will_work) {
    const src = { detected: "detected automatically", setting: "from your setting",
                  env: "from the environment" }[s.action_base_source] || "";
    box.className = "status ok";
    box.innerHTML = `<b>Done · Pending · Later will work</b>
      Buttons point at <code>${esc(s.action_base_url)}</code> (${esc(src)}).`;
    hint.innerHTML = `Check it from the phone: open <a href="${esc(s.action_base_url)}"
      target="_blank" rel="noopener">${esc(s.action_base_url)}</a> in the phone's browser.
      If it does not load, the phone is on another network or the port is blocked
      by the firewall — the buttons will fail the same way.`;
  } else {
    const why = s.action_base_source.endsWith("_local")
      ? "The address you set points at localhost, which to a phone means the phone itself."
      : "No reachable address could be worked out for this machine.";
    box.className = "status bad";
    box.innerHTML = `<b>Buttons are switched off</b> ${esc(why)}
      Alerts still arrive — they just have nothing to tap.`;
    hint.textContent = "Enter the machine's network address below, e.g. " +
      "http://192.168.1.50:8000, or your public URL once deployed.";
  }
  const sug = $("#useSuggested");
  if (s.suggested_base_url) {
    sug.textContent = `Use ${s.suggested_base_url}`;
    sug.onclick = (e) => { e.preventDefault(); $("#publicBase").value = s.suggested_base_url; };
  } else { sug.style.display = "none"; }
  $("#subscribeUrl").textContent = s.subscribe_url || "set a topic first";
  $("#ladder").textContent =
    s.lead_times_minutes.map((m) => `${m}m before → ${m <= 15 ? "CRITICAL" : m <= 60 ? "HIGH" : "MEDIUM"}`)
      .join("   |   ") + "   |   deadline passed → CRITICAL, repeated until cleared";
}

async function saveSettings() {
  try {
    await api("/api/settings", { method: "PUT", body: JSON.stringify({
      ntfy_topic: $("#ntfyTopic").value.trim(),
      ntfy_server: $("#ntfyServer").value.trim() || "https://ntfy.sh",
      webhook_url: $("#webhookUrl").value.trim(),
      public_base_url: $("#publicBase").value.trim().replace(/\/$/, ""),
    })});
    await loadSettings();
    toast("Saved. Subscribe to the topic on your devices.");
  } catch (e) { toast("Save failed: " + e.message, true); }
}

/* ----------------------------------------------------------------- UI */
function openDrawer(el) { el.classList.add("open"); $("#overlay").classList.add("open"); }
function closeDrawers() {
  $$(".drawer").forEach((d) => d.classList.remove("open"));
  $("#overlay").classList.remove("open");
}

function wire() {
  $$("#scopeTabs button").forEach((b) => b.addEventListener("click", () => {
    $$("#scopeTabs button").forEach((x) => x.classList.remove("primary"));
    b.classList.add("primary");
    state.scope = b.dataset.scope;
    loadBoard();
  }));

  let t;
  $("#search").addEventListener("input", (e) => {
    clearTimeout(t);
    t = setTimeout(() => { state.q = e.target.value.trim(); loadBoard(); }, 300);
  });
  $("#ownerFilter").addEventListener("change", (e) => { state.owner = e.target.value; loadBoard(); });

  $("#runTickBtn").addEventListener("click", async () => {
    try {
      const r = await api("/api/scheduler/run", { method: "POST" });
      toast(`Scan done: ${r.alerts} alert(s) fired, ${r.checked} task(s) checked`);
      loadAlerts(false); loadBoard(); loadStats();
    } catch (e) { toast("Scan failed: " + e.message, true); }
  });

  $("#boardBody").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-act]");
    if (!btn) return;
    act(Number(btn.closest("tr").dataset.id), btn.dataset.act);
  });

  $("#bellBtn").addEventListener("click", async () => {
    openDrawer($("#alertDrawer"));
    await loadAlerts(false);
  });
  $("#markReadBtn").addEventListener("click", async () => {
    await api("/api/notifications/read", { method: "POST" });
    loadAlerts(false);
  });
  $("#settingsBtn").addEventListener("click", () => { openDrawer($("#settingsDrawer")); loadSettings(); });
  $("#overlay").addEventListener("click", closeDrawers);
  $$("[data-close]").forEach((b) => b.addEventListener("click", closeDrawers));
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeDrawers(); });

  $("#saveSettings").addEventListener("click", saveSettings);
  $$("[data-test]").forEach((b) => b.addEventListener("click", async () => {
    try {
      const r = await api(`/api/notifications/test?urgency=${b.dataset.test}`, { method: "POST" });
      const ok = r.channels?.ntfy?.ok;
      toast(ok ? "Push sent to your ntfy topic" : `In-app only: ${r.channels?.ntfy?.detail || "no topic set"}`, !ok);
      loadAlerts(false);
    } catch (e) { toast("Test failed: " + e.message, true); }
  }));

  $("#enableBrowserPush").addEventListener("click", async () => {
    if (!("Notification" in window)) return toast("This browser has no Notification API", true);
    const p = await Notification.requestPermission();
    toast(p === "granted" ? "Browser alerts enabled" : "Permission denied", p !== "granted");
  });

}

function startClock() {
  setInterval(() => {
    const d = new Date(Date.now() + state.serverSkewMs);
    $("#clock").textContent = d.toLocaleString(undefined,
      { weekday: "short", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit" });
  }, 1000);
}

/* --------------------------------------------------------------- boot */
(async function init() {
  document.querySelector('[data-nav="ops"]')?.classList.add("on");
  wire();
  startClock();
  try {
    const h = await api("/api/health");
    state.outlets = h.outlets || [];
    $("#orgLine").textContent = h.org || "Thirty Six Toyota";
    if (h.logo_image) {                 // dealer-supplied mark, if present
      const lg = $("#brandLogo"); lg.src = h.logo_image; lg.hidden = false;
      lg.alt = h.org || "";
    }
    buildOutletFilter(h.outlets || []);
  } catch { /* keep default */ }

  state.firstPaint = true;
  document.body.classList.add("first-paint");
  await Promise.all([loadBoard(), loadStats(), loadAlerts(true), loadSettings()]);
  // Animations are a greeting, not a behaviour. Switch them off once seen.
  setTimeout(() => { state.firstPaint = false; }, 1400);

  // Live refresh. The board re-sorts itself, so overdue work rises on its own.
  setInterval(() => { loadBoard(); loadAlerts(true); }, REFRESH_MS);
  setInterval(loadStats, REFRESH_MS * 3);
})();
