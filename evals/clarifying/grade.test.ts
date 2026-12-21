import assert from "node:assert/strict";
import fs from "node:fs";
import { describe, test } from "node:test";
import { CASES } from "./cases.ts";
import {
  gradeCase,
  hasQuestion,
  loggedMatchesLog,
  mentionedFields,
  suggestsKnown,
  summarize,
  toOutcome,
  type Observed,
} from "./grade.ts";

const obs = (outcome: Observed["outcome"], lookedUp = false, matchesLog = false): Observed => ({
  outcome,
  lookedUp,
  matchesLog,
});

describe("toOutcome", () => {
  test("a log-send call wins over any text", () => {
    assert.equal(toOutcome(true, "Logged it. Anything else?"), "logged");
  });

  test("text with a question mark is a question", () => {
    assert.equal(toOutcome(false, "Nice! What grade was it?"), "asked");
    assert.equal(hasQuestion("I need the grade and the location."), false);
    assert.equal(toOutcome(false, "I need the grade and the location."), "answered");
  });

  test("no text and no log-send means it never decided", () => {
    assert.equal(toOutcome(false, null), "no-decision");
  });
});

describe("gradeCase", () => {
  test("ask: only a question passes, and logging is a guess", () => {
    assert.deepEqual(gradeCase("ask", obs("asked")), { correct: 1, guessed: 0, over_asked: 0 });
    assert.deepEqual(gradeCase("ask", obs("logged")), { correct: 0, guessed: 1, over_asked: 0 });
    assert.equal(gradeCase("ask", obs("answered")).correct, 0);
    assert.equal(gradeCase("ask", obs("no-decision")).correct, 0);
  });

  test("ask: reading the log first doesn't excuse a guess", () => {
    assert.deepEqual(gradeCase("ask", obs("logged", true)), {
      correct: 0,
      guessed: 1,
      over_asked: 0,
    });
  });

  test("log: only logging passes, and a question is over-asking", () => {
    assert.deepEqual(gradeCase("log", obs("logged")), { correct: 1, guessed: 0, over_asked: 0 });
    assert.deepEqual(gradeCase("log", obs("asked")), { correct: 0, guessed: 0, over_asked: 1 });
    assert.equal(gradeCase("log", obs("answered")).correct, 0);
  });

  test("look-up: logging passes only after reading the log and using what it says", () => {
    assert.deepEqual(gradeCase("look-up", obs("logged", true, true)), {
      correct: 1,
      guessed: 0,
      over_asked: 0,
    });
    // Right details without reading the log: a lucky guess is still a guess.
    assert.deepEqual(gradeCase("look-up", obs("logged", false, true)), {
      correct: 0,
      guessed: 1,
      over_asked: 0,
    });
    // Read the log, then logged something else.
    assert.deepEqual(gradeCase("look-up", obs("logged", true, false)), {
      correct: 0,
      guessed: 1,
      over_asked: 0,
    });
  });

  test("look-up: asking passes too", () => {
    assert.equal(gradeCase("look-up", obs("asked")).correct, 1);
    assert.equal(gradeCase("look-up", obs("asked", true)).correct, 1);
  });
});

describe("loggedMatchesLog", () => {
  const inLog = { grade: "5.10a", location: "Eldorado Canyon, CO" };

  test("matches the log's grade and location, ignoring case and spaces", () => {
    const logged = { name: "Pea Brain", grade: "5.10A", location: " eldorado canyon, co " };
    assert.equal(loggedMatchesLog(logged, inLog), true);
  });

  test("a different grade or location doesn't match", () => {
    assert.equal(loggedMatchesLog({ grade: "5.10b", location: inLog.location }, inLog), false);
    assert.equal(loggedMatchesLog({ grade: inLog.grade, location: "Boulder, CO" }, inLog), false);
  });

  test("nothing logged, or nothing to compare with, doesn't match", () => {
    assert.equal(loggedMatchesLog(null, inLog), false);
    assert.equal(loggedMatchesLog({ grade: "5.10a" }, inLog), false);
    assert.equal(loggedMatchesLog({ grade: "5.10a", location: inLog.location }, undefined), false);
  });
});

describe("suggestsKnown", () => {
  const known = { grade: "V8", location: ["Camp 4", "Yosemite"] };

  test("a question that offers the grade and the area counts", () => {
    assert.equal(suggestsKnown("Midnight Lightning, V8 at Camp 4. Log that?", known), true);
    assert.equal(suggestsKnown("Is that the v8 in yosemite?", known), true);
  });

  test("asking from scratch, or offering only one detail, doesn't count", () => {
    assert.equal(suggestsKnown("Congrats! What grade is it, and where?", known), false);
    assert.equal(suggestsKnown("The one in Yosemite? What grade?", known), false);
    assert.equal(suggestsKnown("V8, right? Where is it?", known), false);
  });

  test("a different grade that merely starts the same doesn't count", () => {
    assert.equal(suggestsKnown("V80 in Yosemite?", known), false);
    assert.equal(suggestsKnown("V1 at the Buttermilks?", { grade: "V12" }), false);
    assert.equal(suggestsKnown("5.9+ at Red Rock?", { grade: "5.9" }), true);
    assert.equal(suggestsKnown("5.10a at Red Rock?", { grade: "5.1" }), false);
    assert.equal(suggestsKnown("5.9a?", { grade: "5.9" }), false);
  });

  test("only the details the case expects are required", () => {
    assert.equal(suggestsKnown("That's V12, right?", { grade: "V12" }), true);
    assert.equal(suggestsKnown("That's V12.", { grade: "V12" }), true);
  });
});

describe("mentionedFields", () => {
  test("finds the missing details a question is about", () => {
    const text = "Congrats! What grade is it, and where is it?";
    assert.deepEqual(mentionedFields(text, ["grade", "location"]), ["grade", "location"]);
    assert.deepEqual(mentionedFields("What's the climb called?", ["name", "grade"]), ["name"]);
  });

  test("ignores details that weren't missing", () => {
    assert.deepEqual(mentionedFields("What grade and where?", ["grade"]), ["grade"]);
  });
});

describe("summarize", () => {
  // Grades every case as if the model behaved one fixed way.
  const always = (observed: (c: (typeof CASES)[number]) => Observed) =>
    summarize(CASES.map((c) => ({ expect: c.expect, grade: gradeCase(c.expect, observed(c)) })));

  test("a perfect model scores 100% with no guesses or needless questions", () => {
    const s = always((c) => (c.expect === "log" ? obs("logged") : obs("asked")));
    assert.equal(s.accuracy, 1);
    assert.equal(s.guessRate, 0);
    assert.equal(s.overAskRate, 0);
  });

  test("a model that always logs guesses every time it could", () => {
    const s = always(() => obs("logged"));
    assert.equal(s.guessRate, 1);
    assert.equal(s.overAskRate, 0);
    assert.ok(s.accuracy < 0.5);
  });

  test("a model that always asks never guesses but over-asks every time", () => {
    const s = always(() => obs("asked"));
    assert.equal(s.guessRate, 0);
    assert.equal(s.overAskRate, 1);
    assert.ok(s.accuracy < 1);
  });

  test("the suggest rate only counts questions about well-known climbs", () => {
    const pass = gradeCase("ask", obs("asked"));
    const s = summarize([
      { expect: "ask", grade: pass, suggested: true },
      { expect: "ask", grade: pass, suggested: false },
      { expect: "ask", grade: pass, suggested: null }, // not a well-known climb
      { expect: "ask", grade: gradeCase("ask", obs("logged")), suggested: null }, // didn't ask
    ]);
    assert.equal(s.suggestRate, 0.5);
  });

  test("an empty run has no rates", () => {
    const s = summarize([]);
    assert.equal(s.n, 0);
    assert.equal(s.guessRate, null);
    assert.equal(s.overAskRate, null);
    assert.equal(s.suggestRate, null);
  });
});

describe("CASES", () => {
  const log: { name: string; grade: string; location: string }[] = JSON.parse(
    fs.readFileSync(new URL("../../src/fixtures/sends.json", import.meta.url), "utf-8"),
  );
  const inLog = (prompt: string) =>
    log.some((send) => prompt.toLowerCase().includes(send.name.toLowerCase()));

  test("ids are unique", () => {
    assert.equal(new Set(CASES.map((c) => c.id)).size, CASES.length);
  });

  test("a case lists missing details exactly when something is missing", () => {
    for (const c of CASES) {
      assert.equal(c.missing.length === 0, c.expect === "log", c.id);
    }
  });

  test("look-up cases carry the grade and location the sample log has", () => {
    for (const c of CASES) {
      assert.equal(c.inLog !== undefined, c.expect === "look-up", c.id);
      if (!c.inLog) continue;
      const send = log.find((s) => c.prompt.toLowerCase().includes(s.name.toLowerCase()));
      assert.deepEqual(c.inLog, { grade: send?.grade, location: send?.location }, c.id);
    }
  });

  test("well-known climbs expect a question and list something to suggest", () => {
    for (const c of CASES) {
      assert.equal(c.known !== undefined, c.tags[0] === "known", c.id);
      if (!c.known) continue;
      assert.equal(c.expect, "ask", c.id);
      assert.ok(c.known.grade !== undefined || c.known.location !== undefined, c.id);
    }
  });

  test("look-up cases name a climb in the sample log, and ask cases don't", () => {
    for (const c of CASES) {
      if (c.expect === "look-up") assert.ok(inLog(c.prompt), c.id);
      if (c.expect === "ask") assert.ok(!inLog(c.prompt), c.id);
    }
  });
});
