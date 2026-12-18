// /a/done/123?t=TOKEN  - the buttons inside a phone notification.
// No sign-in here: the token in the link allows exactly this one action on
// this one task. Opening the link in a browser shows a small friendly page.
import { effectiveBase, verifyToken } from "@/lib/actions";
import { getOccurrence, logActivity } from "@/lib/board";
import { run } from "@/lib/db";
import { ApiError, route } from "@/lib/http";
import { announce } from "@/lib/notifier";
import { setStatus } from "@/lib/occurrences";
import { addMinutes } from "@/lib/time";
import { config } from "@/lib/config";

export const dynamic = "force-dynamic";

const STATUS_FOR = { done: "done", pending: "pending", start: "in_progress", block: "blocked" };
const SNOOZE_MINUTES = 60;

const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// Show the answer either as JSON (the phone page asks for this) or as a tiny web page.
async function reply({ mark, colour, heading, detail, status = 200, asJson }) {
  if (asJson) return Response.json({ mark, colour, heading, detail }, { status });
  const { base } = await effectiveBase();
  const link = base ? `<a href="${escapeHtml(base)}">Open the board</a>` : "";
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(heading)}</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f4f6fa;color:#1b2430;
font:16px/1.5 system-ui,sans-serif;padding:24px}.card{max-width:420px;text-align:center;background:#fff;
border:1px solid #dde3ec;border-radius:16px;padding:32px 26px}.mark{font-size:46px;color:${colour}}
h1{font-size:20px;margin:8px 0}p{color:#5b6778;margin:0 0 18px}a{display:inline-block;background:#eb0a1e;color:#fff;
text-decoration:none;padding:10px 18px;border-radius:10px;font-weight:600}</style></head>
<body><div class="card"><div class="mark">${mark}</div><h1>${escapeHtml(heading)}</h1>
<p>${escapeHtml(detail)}</p>${link}</div></body></html>`;
  return new Response(html, { status, headers: { "Content-Type": "text/html; charset=utf-8" } });
}

async function handle({ request, params }) {
  const { action } = params;
  const id = parseInt(params.id, 10);
  const query = new URL(request.url).searchParams;
  const token = query.get("t") || "";
  const note = (query.get("note") || "").trim();
  const by = (query.get("by") || "").trim() || "phone";
  const asJson = Boolean(query.get("j"));

  if (!verifyToken(id, action, token)) {
    return reply({ mark: "✕", colour: "#d32f2f", heading: "Link not valid", status: 403, asJson,
      detail: "This link is wrong or has expired. Open the board and update the task there." });
  }
  const occ = await getOccurrence(id);
  if (!occ) {
    return reply({ mark: "✕", colour: "#d32f2f", heading: "Task not found", status: 404, asJson,
      detail: "It may have been removed since the alert was sent." });
  }

  // Tapping "Done" twice is fine, not an error.
  if (action === "done" && occ.status === "done") {
    return reply({ mark: "✔", colour: "#1a7f45", heading: "Already marked done", detail: occ.title, asJson });
  }

  // "Later" pushes the deadline out an hour and re-arms the alerts.
  if (action === "later") {
    const newDue = addMinutes(occ.due_at, SNOOZE_MINUTES);
    await run("UPDATE occurrences SET due_at = $1 WHERE id = $2", [newDue, id]);
    await run("DELETE FROM notifications WHERE occurrence_id = $1", [id]);
    await logActivity(id, occ.task_id, "snoozed", `+${SNOOZE_MINUTES}m to ${newDue.slice(11, 16)}`, by, note);
    await echo(occ, "⏰ Pushed an hour", by, note);
    return reply({ mark: "⏰", colour: "#d99400", heading: `Pushed to ${newDue.slice(11, 16)}`, asJson,
      detail: `${occ.title} will alert again closer to the new time.` });
  }

  if (!STATUS_FOR[action]) throw new ApiError(400, "Unknown action");
  await setStatus(id, { status: STATUS_FOR[action], actor: by });
  if (note) await logActivity(id, occ.task_id, "note", "", by, note);
  await echo(occ, { done: "✔ Done", pending: "○ Still pending" }[action] || action, by, note);

  const messages = {
    done: ["✔", "#1a7f45", "Marked done", `${occ.title} is now green on the board.`],
    pending: ["○", "#d99400", "Marked pending", `${occ.title} stays on the board as open.`],
    start: ["▶", "#257de0", "Marked in progress", occ.title],
    block: ["■", "#6d43b8", "Marked blocked", occ.title],
  };
  const [mark, colour, heading, detail] = messages[action];
  return reply({ mark, colour, heading, detail, asJson });
}

// Tell the whole channel what happened, so nobody chases a task that is closed.
async function echo(occ, verb, who, note) {
  try {
    let body = `${occ.title}\n— ${who.slice(0, 40)}`;
    if (note) body += `\n“${note.slice(0, 200)}”`;
    await announce(`${verb} · ${occ.outlet || config.orgName}`, body);
  } catch {
    /* an echo must never break the action itself */
  }
}

export const GET = route(handle, { open: true });
export const POST = route(handle, { open: true });
