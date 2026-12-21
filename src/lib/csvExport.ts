import {
  deterministicShuffle,
  MIN_K_ANONYMITY,
  redactRespondentPii,
} from "./privacyGuard";
import type { TaskItem, TaskSubmission } from "./types";

function escapeCsvCell(value: unknown): string {
  let str = String(value ?? "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .replace(/\r?\n/g, " ");
  // Neutralize spreadsheet formula / DDE injection (=, +, -, @, leading tab)
  if (/^\s*[=+\-@]/.test(str) || str.startsWith("\t")) {
    str = `'${str}`;
  }
  if (/[",]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Exports all approved survey responses as UTF-8 BOM CSV (opens cleanly in Microsoft Excel with Cyrillic).
 */
export function downloadSurveyCsv(
  task: TaskItem,
  submissions: TaskSubmission[]
): number {
  const approved = submissions.filter(
    (s) => s.taskId === task.id && s.status === "approved"
  );
  const questions = task.questions ?? [];

  const headers = [
    "Огноо",
    "Хэрэглэгч",
    "Чанар (/100)",
    "Хугацаа (сек)",
    ...questions.map((q, idx) => `А${idx + 1}: ${q.prompt}`),
  ];

  const rows = approved.map((sub) => [
    sub.createdAt.slice(0, 16).replace("T", " "),
    sub.userName,
    sub.qualityScore ?? 100,
    sub.durationSec ?? "",
    ...questions.map((q) => sub.answers?.[q.id] ?? sub.proofText ?? ""),
  ]);

  const csvContent =
    "\uFEFF" +
    [headers, ...rows]
      .map((row) => row.map(escapeCsvCell).join(","))
      .join("\r\n");

  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  const safeFilePrefix = task.id.replace(/[^a-zA-Z0-9_-]/g, "_") || "survey";
  link.href = url;
  link.download = `${safeFilePrefix}-hariultuud.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);

  return approved.length;
}

/**
 * Exports a strict k-anonymized (MIN_K_ANONYMITY = 5), zero-identifier,
 * timing-shuffled, PII-redacted CSV report safe for campaign owners/advertisers.
 */
export function downloadAnonymizedAdvertiserCsv(
  task: TaskItem,
  submissions: TaskSubmission[]
): { ok: boolean; count: number; message: string } {
  const approved = submissions.filter(
    (s) => s.taskId === task.id && s.status === "approved"
  );

  if (approved.length < MIN_K_ANONYMITY) {
    return {
      ok: false,
      count: approved.length,
      message:
        "Оролцогчдын нууцлалыг хамгаалах (k-Anonymity) үүднээс дор хаяж 5 баталгаажсан хариулт цугларсны дараа CSV тайлан татах боломжтой.",
    };
  }

  const publicQuestions = (task.questions ?? []).filter(
    (q) => !q.trapExpectedValue
  );
  const shuffled = deterministicShuffle(approved, (s) => `${task.id}:${s.id}`);

  const headers = [
    "Хариулт #",
    "Огноо (Өдрөөр)",
    ...publicQuestions.map((q, idx) => `А${idx + 1}: ${q.prompt}`),
  ];

  const rows = shuffled.map((sub, idx) => [
    idx + 1,
    sub.createdAt.slice(0, 10),
    ...publicQuestions.map((q) =>
      redactRespondentPii(sub.answers?.[q.id] ?? "")
    ),
  ]);

  const csvContent =
    "\uFEFF" +
    [headers, ...rows]
      .map((row) => row.map(escapeCsvCell).join(","))
      .join("\r\n");

  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  const safeFilePrefix = task.id.replace(/[^a-zA-Z0-9_-]/g, "_") || "survey";
  link.href = url;
  link.download = `${safeFilePrefix}-anonymized-report.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);

  return {
    ok: true,
    count: approved.length,
    message: `${approved.length} оролцогчийн нууцалсан CSV тайлан татагдлаа.`,
  };
}
