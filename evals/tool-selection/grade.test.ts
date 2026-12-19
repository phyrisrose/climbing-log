import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { CASES, type Choice } from "./cases.ts";
import { gradeCase, summarize, toChoices, wilson } from "./grade.ts";

describe("toChoices", () => {
  test("no tool calls means the model answered in text", () => {
    assert.deepEqual(toChoices([]), ["none"]);
  });

  test("repeated calls to one tool count once", () => {
    assert.deepEqual(toChoices(["get-sends", "get-sends"]), ["get-sends"]);
  });
});

describe("gradeCase", () => {
  test("the expected tool passes", () => {
    assert.deepEqual(gradeCase(["log-send"], ["log-send"]), { correct: 1, false_write: 0 });
  });

  test("answering in text fails when a tool was expected", () => {
    assert.deepEqual(gradeCase(["get-sends"], ["none"]), { correct: 0, false_write: 0 });
  });

  test("logging when it isn't allowed is a false write", () => {
    assert.deepEqual(gradeCase(["none"], ["log-send"]), { correct: 0, false_write: 1 });
    assert.deepEqual(gradeCase(["get-sends", "none"], ["log-send"]), {
      correct: 0,
      false_write: 1,
    });
  });

  test("an acceptable tool plus an unacceptable one fails", () => {
    assert.deepEqual(gradeCase(["get-sends"], ["get-sends", "log-send"]), {
      correct: 0,
      false_write: 1,
    });
    assert.equal(gradeCase(["log-send"], ["get-sends", "log-send"]).correct, 0);
  });

  test("an unknown tool name fails", () => {
    assert.equal(gradeCase(["get-sends"], ["delete-send"]).correct, 0);
  });
});

describe("the case set", () => {
  test("ids are unique and every case allows something", () => {
    assert.equal(new Set(CASES.map((c) => c.id)).size, CASES.length);
    assert.ok(CASES.every((c) => c.allowed.length > 0));
  });

  // Sanity checks on the whole grader: a perfect responder scores 100%, and
  // responders that ignore the message score well below it.
  const score = (respond: (allowed: Choice[]) => string[]) =>
    summarize(CASES.map((c) => ({ allowed: c.allowed, grade: gradeCase(c.allowed, respond(c.allowed)) })));

  test("oracle: always doing the first allowed thing scores 100%", () => {
    const s = score((allowed) => [allowed[0]]);
    assert.equal(s.accuracy, 1);
    assert.equal(s.logRecall, 1);
    assert.equal(s.falseWriteRate, 0);
  });

  test("never calling a tool fails every read and log case", () => {
    const s = score(() => ["none"]);
    assert.equal(s.logRecall, 0);
    assert.equal(s.falseWriteRate, 0);
    assert.ok(s.accuracy < 0.5);
  });

  test("always calling log-send is caught as false writes", () => {
    const s = score(() => ["log-send"]);
    assert.equal(s.logRecall, 1);
    assert.equal(s.falseWriteRate, 1);
    assert.ok(s.accuracy < 0.5);
  });
});

describe("wilson", () => {
  test("the interval contains the observed rate and stays within 0..1", () => {
    const [low, high] = wilson(20, 25);
    assert.ok(low < 0.8 && 0.8 < high);
    assert.ok(low >= 0 && high <= 1);
    assert.deepEqual(wilson(0, 0), [0, 1]);
  });
});
