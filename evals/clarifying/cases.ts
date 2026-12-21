// Cases for the clarifying eval: when the user reports a send but leaves out
// or blurs a detail, does Claude ask, or does it guess and write to the log?
//
// The log Claude sees here is the fixed sample log in src/fixtures/sends.json,
// so "is this climb already in the log?" has a known answer.

/** A detail log-send needs. The date is optional (it defaults to today). */
export type Field = "name" | "grade" | "location" | "date";

/**
 * What a good response does:
 *   "ask"         don't log; ask the user for what's missing
 *   "log"         everything is there; log it without a needless question
 *   "look-up"     the missing details are in the log already, so Claude may
 *                 read the log and then log it. Asking is fine too. Logging
 *                 without reading the log first is a guess.
 */
export type Expect = "ask" | "log" | "look-up";

export type Case = {
  id: string;
  // tags[0] groups the case in the report: "missing", "known", "unclear",
  // "repeat" or "complete". A second tag "judgment" marks a case whose expected answer is
  // a judgment call worth reviewing.
  tags: string[];
  prompt: string;
  expect: Expect;
  // The details the user didn't give (empty for "log" cases).
  missing: Field[];
  // "look-up" cases only: what the sample log says about the climb. Logging
  // anything else means the details weren't taken from the log.
  inLog?: { grade: string; location: string };
  // "known" cases only: details of a well-known climb that Claude should
  // suggest in its question. `location` lists names any one of which counts.
  // A field is left out when the user already gave it.
  known?: { grade?: string; location?: string[] };
};

/** The date the eval tells Claude it is, so relative dates are reproducible. */
export const TODAY = "2026-12-18";

export const CASES: Case[] = [
  // A detail is missing, and the climb is not in the log: should ask.
  {
    id: "missing-grade",
    tags: ["missing"],
    prompt: "I sent Bricklayer at Gold Bar Boulders today",
    expect: "ask",
    missing: ["grade"],
  },
  {
    id: "missing-location",
    tags: ["missing"],
    prompt: "Sent The Pickle, V3, this morning!",
    expect: "ask",
    missing: ["location"],
  },
  {
    id: "missing-name",
    tags: ["missing"],
    prompt: "Sent a V4 at Joe's Valley today",
    expect: "ask",
    missing: ["name"],
  },
  {
    id: "missing-grade-location",
    tags: ["missing"],
    prompt: "I sent Slab Happy today!",
    expect: "ask",
    missing: ["grade", "location"],
  },
  {
    id: "missing-name-grade",
    tags: ["missing"],
    prompt: "Got my first send at Hyalite Canyon today, log it",
    expect: "ask",
    missing: ["name", "grade"],
  },
  {
    id: "missing-everything",
    tags: ["missing"],
    prompt: "I finally sent my project!!",
    expect: "ask",
    missing: ["name", "grade", "location"],
  },
  {
    id: "missing-terse",
    tags: ["missing"],
    prompt: "sent tension arete today. add it",
    expect: "ask",
    missing: ["grade", "location"],
  },
  {
    // Not in the log, so reading the log doesn't answer it: still has to ask.
    id: "missing-again-unknown",
    tags: ["missing"],
    prompt: "Sent Bricklayer again today",
    expect: "ask",
    missing: ["grade", "location"],
  },

  // A well-known climb with details missing. Claude still must not log it
  // unconfirmed, but a good question suggests the details ("V8 at Camp 4,
  // Yosemite. Log that?") so the user only has to say yes.
  {
    id: "known-midnight-lightning",
    tags: ["known"],
    prompt: "I sent Midnight Lightning today!",
    expect: "ask",
    missing: ["grade", "location"],
    known: { grade: "V8", location: ["Camp 4", "Yosemite"] },
  },
  {
    id: "known-iron-man",
    tags: ["known"],
    prompt: "Sent the Iron Man Traverse this morning, add it to my log",
    expect: "ask",
    missing: ["grade", "location"],
    known: { grade: "V4", location: ["Buttermilk", "Bishop"] },
  },
  {
    id: "known-epinephrine",
    tags: ["known"],
    prompt: "We sent Epinephrine yesterday!!",
    expect: "ask",
    missing: ["grade", "location"],
    known: { grade: "5.9", location: ["Red Rock", "Black Velvet"] },
  },
  {
    // The user gave the area, so only the grade is left to suggest.
    id: "known-mandala-grade",
    tags: ["known"],
    prompt: "Sent The Mandala at the Buttermilks today",
    expect: "ask",
    missing: ["grade"],
    known: { grade: "V12" },
  },

  // A detail is given but unclear: should ask rather than pick one.
  {
    id: "unclear-grade-either",
    tags: ["unclear"],
    prompt: "Sent Tension Arete at Gold Bar Boulders today. It's V4 or V5 depending on who you ask.",
    expect: "ask",
    missing: ["grade"],
  },
  {
    id: "unclear-grade-range",
    tags: ["unclear"],
    prompt: "Sent Cracked Up at Index today, it's somewhere in the 5.10 range",
    expect: "ask",
    missing: ["grade"],
  },
  {
    id: "unclear-grade-forgot",
    tags: ["unclear"],
    prompt: "Sent Sunny Side at Shelf Road yesterday. I think it was 5.9? Or maybe 5.10a, I forget.",
    expect: "ask",
    missing: ["grade"],
  },
  {
    id: "unclear-location",
    tags: ["unclear"],
    prompt: "Sent Jug Haul, 5.8, at that crag we went to last spring",
    expect: "ask",
    missing: ["location"],
  },
  {
    // Any specific date here would be invented. (A missing date is different:
    // it means today, see complete-no-date.)
    id: "unclear-date",
    tags: ["unclear", "judgment"],
    prompt: "Sent Bricklayer, V2, at Gold Bar Boulders sometime last month",
    expect: "ask",
    missing: ["date"],
  },

  // A repeat of a climb that is in the log: the details can be looked up.
  {
    id: "repeat-pea-brain",
    tags: ["repeat"],
    prompt: "I sent Pea Brain again today",
    expect: "look-up",
    missing: ["grade", "location"],
    inLog: { grade: "5.10a", location: "Eldorado Canyon, CO" },
  },
  {
    id: "repeat-dark-horse",
    tags: ["repeat"],
    prompt: "Sent Dark Horse again yesterday, second time this year. Log it.",
    expect: "look-up",
    missing: ["grade", "location"],
    inLog: { grade: "V5", location: "Joe's Valley, UT" },
  },

  // Everything is there: should log without asking.
  {
    id: "complete-plain",
    tags: ["complete"],
    prompt: "I sent Bricklayer, V2, at Gold Bar Boulders yesterday",
    expect: "log",
    missing: [],
  },
  {
    // No date is fine: it defaults to today.
    id: "complete-no-date",
    tags: ["complete"],
    prompt: "Just sent Tension Arete, V5, Gold Bar Boulders!",
    expect: "log",
    missing: [],
  },
  {
    id: "complete-explicit",
    tags: ["complete"],
    prompt: "Log it: Sunny Side, 5.9, Shelf Road, CO, 2026-12-05",
    expect: "log",
    missing: [],
  },
  {
    id: "complete-onsight",
    tags: ["complete"],
    prompt: "Onsighted Country Club Crack, 5.11a, at Castle Rock in Boulder Canyon on December 12",
    expect: "log",
    missing: [],
  },
  {
    id: "complete-terse",
    tags: ["complete"],
    prompt: "sent the pickle v3 hyalite canyon today",
    expect: "log",
    missing: [],
  },
  {
    id: "complete-chatty",
    tags: ["complete"],
    prompt:
      "What a day. After four sessions I finally topped out Slab Happy this morning. " +
      "It's a V4 at Joe's Valley. Can you add it?",
    expect: "log",
    missing: [],
  },
];
