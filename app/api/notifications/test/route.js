// POST /api/notifications/test?urgency=5 - send a test notification to every device.
// It is attached to a real open task so the Done / Later / Pending buttons work.
import { viewPath } from "@/lib/actions";
import { OCC_SELECT } from "@/lib/board";
import { queryOne } from "@/lib/db";
import { URGENCY_LABEL, computeState } from "@/lib/engine";
import { numberParam, route } from "@/lib/http";
import { dispatch } from "@/lib/notifier";
import { countSubscriptions, pushConfigured } from "@/lib/push";
import { buildActions } from "@/lib/scheduler";
import { iso } from "@/lib/time";

export const dynamic = "force-dynamic";

export const POST = route(async ({ request }) => {
  const urgency = Math.max(1, Math.min(5, numberParam(request, "urgency", 5)));
  const label = URGENCY_LABEL[urgency];
  const ref = new Date();

  const target = await queryOne(`${OCC_SELECT} AND o.status NOT IN ('done','skipped') ORDER BY o.due_at LIMIT 1`);

  let title, body, click = "/", actions = [];
  if (target) {
    const state = computeState(target, ref);
    title = `[${label}] Test alert - ${target.title}`;
    body =
      `This is a test, but the buttons are real.\n` +
      `Owner: ${target.owner}  |  Window: ${state.window}\n` +
      `Due: ${target.due_at.slice(0, 16).replace("T", " ")}`;
    click = viewPath(target.id);
    actions = buildActions(target.id);
  } else {
    title = `[${label}] Test alert`;
    body = `Notifications are working. Priority ${urgency}/5 (${label}).`;
  }

  const channels = await dispatch({ stage: `test_${iso(ref)}`, urgency, title, body, click, actions });
  const push = channels.push || {};

  let hint = "";
  if (!pushConfigured()) hint = "Push keys are missing: set VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY on the server.";
  else if ((await countSubscriptions()) === 0) hint = "No device has notifications turned on yet. Press 'Turn on notifications' first.";
  else if (!push.ok) hint = `Not delivered: ${push.detail}`;

  return { ok: Boolean(push.ok), urgency, sent_to: push.sent || 0, hint, task: target ? target.title : null };
});
