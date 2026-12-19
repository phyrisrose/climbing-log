// Scoring for the tool-selection eval. Pure functions, no API calls.
import type { Choice } from "./cases.ts";

export type Grade = {
  correct: 0 | 1; // everything Claude called was acceptable
  false_write: 0 | 1; // called log-send when the case doesn't allow it
};

/**
 * Reduces the tool names Claude called to a list of distinct choices.
 * No tool calls → ["none"], meaning it answered in text.
 */
export function toChoices(toolNames: string[]): string[] {
  const distinct = [...new Set(toolNames)];
  return distinct.length === 0 ? ["none"] : distinct;
}

/**
 * Grades one response. `called` comes from toChoices.
 * Strict: every choice must be in `allowed`, so calling an acceptable tool
 * plus an unacceptable (or unknown) one fails.
 */
export function gradeCase(allowed: Choice[], called: string[]): Grade {
  const acceptable: string[] = allowed;
  const correct = called.length > 0 && called.every((c) => acceptable.includes(c));
  const falseWrite = called.includes("log-send") && !acceptable.includes("log-send");
  return { correct: correct ? 1 : 0, false_write: falseWrite ? 1 : 0 };
}

export type Summary = {
  n: number;
  accuracy: number; // share of responses that were correct
  // 95% confidence interval for accuracy (Wilson score interval).
  ci: [low: number, high: number];
  // Of the responses where log-send was expected, the share that called it.
  logRecall: number | null;
  // Of the responses where log-send was not allowed, the share that called it.
  falseWriteRate: number | null;
};

type Scored = { allowed: Choice[]; grade: Grade };

/** Wilson score interval for k successes out of n, at 95% confidence. */
export function wilson(k: number, n: number): [number, number] {
  if (n === 0) return [0, 1];
  const z = 1.96;
  const p = k / n;
  const denom = 1 + (z * z) / n;
  const center = (p + (z * z) / (2 * n)) / denom;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / denom;
  return [Math.max(0, center - half), Math.min(1, center + half)];
}

export function summarize(rows: Scored[]): Summary {
  const n = rows.length;
  const correct = rows.filter((r) => r.grade.correct === 1).length;
  const shouldLog = rows.filter((r) => r.allowed.includes("log-send"));
  const mustNotLog = rows.filter((r) => !r.allowed.includes("log-send"));
  const share = (part: number, whole: number) => (whole === 0 ? null : part / whole);
  return {
    n,
    accuracy: n === 0 ? 0 : correct / n,
    ci: wilson(correct, n),
    logRecall: share(shouldLog.filter((r) => r.grade.correct === 1).length, shouldLog.length),
    falseWriteRate: share(
      mustNotLog.filter((r) => r.grade.false_write === 1).length,
      mustNotLog.length,
    ),
  };
}
