import type { TaskItem } from "./types";

export function isTaskExpired(
  task: Pick<TaskItem, "closesAt">,
  nowMs: number = Date.now()
): boolean {
  if (!task.closesAt) return false;
  const ts = new Date(task.closesAt).getTime();
  if (!Number.isFinite(ts)) return false;
  return ts <= nowMs;
}

export function isTaskClosedOrExpired(
  task: Pick<TaskItem, "isActive" | "quotaUsed" | "quotaTotal" | "closesAt">,
  nowMs: number = Date.now()
): boolean {
  if (task.isActive === false) return true;
  if (task.quotaUsed >= task.quotaTotal) return true;
  return isTaskExpired(task, nowMs);
}
