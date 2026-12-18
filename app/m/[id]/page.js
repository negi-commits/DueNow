// /m/123?t=TOKEN - the page that opens when you tap a notification.
// No sign-in: the link carries a token for this one task.
import { makeToken, verifyToken } from "@/lib/actions";
import { getOccurrence } from "@/lib/board";
import { config } from "@/lib/config";
import { ensureReady } from "@/lib/bootstrap";
import { computeState } from "@/lib/engine";
import PhoneActions from "@/components/PhoneActions";

export const dynamic = "force-dynamic";

export default async function PhonePage({ params, searchParams }) {
  const { id } = await params;
  const { t } = await searchParams;
  const occId = parseInt(id, 10);

  if (!verifyToken(occId, "view", t)) {
    return (
      <main className="phone">
        <h1>Link not valid</h1>
        <p className="muted">This link is wrong or has expired.</p>
      </main>
    );
  }

  await ensureReady();
  const occ = await getOccurrence(occId);
  if (!occ) {
    return (
      <main className="phone">
        <h1>Task not found</h1>
        <p className="muted">It may have been removed since the alert was sent.</p>
      </main>
    );
  }

  const state = computeState(occ);
  const dueText =
    occ.status === "done"
      ? "Already done"
      : state.is_overdue
      ? `Overdue · was due ${occ.due_at.slice(11, 16)}`
      : `Due ${occ.due_at.slice(11, 16)}`;

  // One token per button, created on the server so the secret never reaches the browser.
  const tokens = { done: makeToken(occId, "done"), pending: makeToken(occId, "pending"), later: makeToken(occId, "later") };

  return (
    <main className="phone">
      <p className="eyebrow">{config.appName}</p>
      <h1>{occ.title}</h1>
      <div className="chips">
        <span className={`chip ${state.light}`}>{dueText}</span>
        {occ.owner && <span className="chip">{occ.owner}</span>}
        {occ.outlet && <span className="chip">{occ.outlet}</span>}
      </div>
      <PhoneActions occId={occId} tokens={tokens} />
    </main>
  );
}
