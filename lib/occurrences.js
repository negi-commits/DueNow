// Changing the status of one dated task (used by the board buttons AND the phone buttons).
import { ApiError } from "./http.js";
import { getOccurrence, logActivity } from "./board.js";
import { queryOne, run } from "./db.js";
import { decorate } from "./engine.js";
import { iso } from "./time.js";

export const STATUSES = ["pending", "in_progress", "done", "blocked", "skipped"];

export async function setStatus(id, { status, progress, note, actor = "user" }) {
  const occ = await queryOne("SELECT * FROM occurrences WHERE id = $1", [id]);
  if (!occ) throw new ApiError(404, "Task not found");
  if (status && !STATUSES.includes(status)) throw new ApiError(400, "Unknown status");

  const newStatus = status || occ.status;
  let newProgress = progress ?? occ.progress;
  const newNote = note ?? occ.note;
  let completedAt = occ.completed_at;
  let completedBy = occ.completed_by;

  if (newStatus === "done") {
    newProgress = 100;
    completedAt = completedAt || iso();
    completedBy = actor;
  } else {
    completedAt = null;
    completedBy = null;
    if (newStatus === "pending" && newProgress === 100) newProgress = 0;
  }

  await run(
    "UPDATE occurrences SET status=$1, progress=$2, note=$3, completed_at=$4, completed_by=$5 WHERE id=$6",
    [newStatus, newProgress, newNote, completedAt, completedBy, id]
  );
  await logActivity(id, occ.task_id, `status:${newStatus}`, `progress=${newProgress}`, actor);

  return decorate([await getOccurrence(id)])[0];
}
