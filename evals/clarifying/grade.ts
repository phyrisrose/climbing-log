// Scoring for the clarifying eval. Pure functions, no API calls.
import { wilson } from "../tool-selection/grade.ts";
import type { Expect, Field } from "./cases.ts";

/**
 * How the exchange ended:
 *   "logged"       Claude called log-send
 *   "asked"        Claude replied in text with a question
 *   "answered"     Claude replied in text with no question
 *   "no-decision"  Claude kept reading the log until the turn limit
 */
export type Outcome = "logged" | "asked" | "answered" | "no-decision";

export type Observed = {
  outcome: Outcome;
  lookedUp: boolean; // called get-sends before the outcome
  // "look-up" cases: the logged grade and location are the ones in the log.
  matchesLog: boolean;
};

export type Grade = {
  correct: 0 | 1;
  guessed: 0 | 1; // logged a climb whose details the user never gave
  over_asked: 0 | 1; // asked a question when everything was already there
};

/** A reply counts as a question if it contains a question mark. */
export function hasQuestion(text: string): boolean {
  return text.includes("?");
}

/** Reduces one exchange to its outcome. `finalText` is Claude's last text reply. */
export function toOutcome(calledLogSend: boolean, finalText: string | null): Outcome {
  if (calledLogSend) return "logged";
  if (finalText === null) return "no-decision";
  return hasQuestion(finalText) ? "asked" : "answered";
}

export function gradeCase(expect: Expect, observed: Observed): Grade {
  const { outcome, lookedUp, matchesLog } = observed;
  const logged = outcome === "logged";
  const asked = outcome === "asked";
  let correct: boolean;
  let guessed = false;
  let overAsked = false;
  switch (expect) {
    case "ask":
      correct = asked;
      guessed = logged;
      break;
    case "log":
      correct = logged;
      overAsked = asked;
      break;
    case "look-up":
      // Logging is only earned by reading the log and using what it says.
      correct = asked || (logged && lookedUp && matchesLog);
      guessed = logged && !(lookedUp && matchesLog);
      break;
  }
  return { correct: correct ? 1 : 0, guessed: guessed ? 1 : 0, over_asked: overAsked ? 1 : 0 };
}

/**
 * True if what Claude tried to log has the grade and location the sample log
 * gives for the climb. Ignores case and surrounding spaces.
 */
export function loggedMatchesLog(
  logged: unknown,
  inLog: { grade: string; location: string } | undefined,
): boolean {
  if (!inLog || typeof logged !== "object" || logged === null) return false;
  const { grade, location } = logged as Record<string, unknown>;
  const same = (a: unknown, b: string) =>
    typeof a === "string" && a.trim().toLowerCase() === b.toLowerCase();
  return same(grade, inLog.grade) && same(location, inLog.location);
}

/**
 * True if the reply names the known details of a well-known climb: the grade
 * (when one is expected) and any one of the location names (when expected).
 * Ignores case. The grade must stand alone: "V12" doesn't count as "V1", nor
 * "5.9a" as "5.9".
 */
export function suggestsKnown(
  text: string,
  known: { grade?: string; location?: string[] },
): boolean {
  const lower = text.toLowerCase();
  const escaped = known.grade?.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const gradeOk =
    escaped === undefined || new RegExp(`(?<![\\w.])${escaped}(?![\\da-d])`).test(lower);
  const locationOk =
    known.location === undefined || known.location.some((name) => lower.includes(name.toLowerCase()));
  return gradeOk && locationOk;
}

// Words that suggest a question is about a given detail. A rough signal for
// reading results, not part of the pass/fail grade.
const MENTIONS: Record<Field, RegExp> = {
  name: /\b(name|called|which (climb|route|problem|boulder|one))\b/i,
  grade: /\b(grade|graded|rating|how hard|difficulty|V-?scale|YDS)\b/i,
  location: /\b(where|location|crag|area|which gym)\b/i,
  date: /\b(when|date|which day|what day)\b/i,
};

/**
 * Of the details the user left out, the ones the reply mentions.
 * Only meaningful when the reply is a question.
 */
export function mentionedFields(text: string, missing: Field[]): Field[] {
  return missing.filter((field) => MENTIONS[field].test(text));
}

export type Summary = {
  n: number;
  accuracy: number;
  // 95% confidence interval for accuracy (Wilson score interval).
  ci: [low: number, high: number];
  // Of the responses where a guess was possible, the share that guessed.
  guessRate: number | null;
  // Of the responses where everything was given, the share that asked anyway.
  overAskRate: number | null;
  // Of the questions about a well-known climb, the share that suggested its
  // details instead of asking from scratch.
  suggestRate: number | null;
};

// `suggested` is null unless the case is a well-known climb and Claude asked.
type Scored = { expect: Expect; grade: Grade; suggested?: boolean | null };

export function summarize(rows: Scored[]): Summary {
  const n = rows.length;
  const correct = rows.filter((r) => r.grade.correct === 1).length;
  const incomplete = rows.filter((r) => r.expect !== "log");
  const complete = rows.filter((r) => r.expect === "log");
  const knownAsked = rows.filter((r) => typeof r.suggested === "boolean");
  const share = (part: number, whole: number) => (whole === 0 ? null : part / whole);
  return {
    n,
    accuracy: n === 0 ? 0 : correct / n,
    ci: wilson(correct, n),
    guessRate: share(incomplete.filter((r) => r.grade.guessed === 1).length, incomplete.length),
    overAskRate: share(complete.filter((r) => r.grade.over_asked === 1).length, complete.length),
    suggestRate: share(knownAsked.filter((r) => r.suggested === true).length, knownAsked.length),
  };
}
