// Runner for the clarifying eval.
//
//   npm run eval:clarify -- --dry-run        # list tools and cases, no API calls
//   npm run eval:clarify -- --limit 3        # a small paid pilot
//   npm run eval:clarify -- --reps 3         # the full set, 3 times each
//
// For each case it sends one user message to Claude with the Climbing Log
// server's real tool definitions, then follows the exchange until Claude
// either calls log-send or replies in text:
//   - get-sends is answered for real, from the fixed sample log in
//     src/fixtures/sends.json, and the exchange continues.
//   - log-send is never executed. The call itself is the outcome.
// So nothing is written anywhere, and the real sends.json is never read.
//
// Output goes to .claude/hillclimb/clarifying/<variant>/:
//   results.jsonl   one graded row per (case, rep), written as each finishes
//   traces/         the full exchange for each row
//   errors.jsonl    attempts that failed before there was anything to grade
// Re-running skips (case, rep) pairs that already have a row.
import Anthropic from "@anthropic-ai/sdk";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { CASES, TODAY, type Case } from "./cases.ts";
import {
  gradeCase,
  loggedMatchesLog,
  mentionedFields,
  suggestsKnown,
  summarize,
  toOutcome,
  type Grade,
  type Outcome,
} from "./grade.ts";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const FLOW = path.join(REPO, ".claude/hillclimb/clarifying");
const SAMPLE_LOG = path.join(REPO, "src/fixtures/sends.json");

// The same bare prompt as the tool-selection eval: it must not coach the
// model on when to ask. This measures the tool descriptions, not Claude
// Desktop end to end.
const SYSTEM =
  "You are a helpful assistant in a chat app. The user has connected their " +
  `Climbing Log tools. Today's date is ${TODAY}.`;

// Model turns per case. One to read the log, one to decide, one to spare.
const MAX_TURNS = 3;

const { values: args } = parseArgs({
  options: {
    variant: { type: "string", default: "baseline" },
    model: { type: "string", default: "claude-opus-5-5" },
    reps: { type: "string", default: "1" },
    limit: { type: "string" }, // only the first N cases
    concurrency: { type: "string", default: "4" },
    "timeout-s": { type: "string", default: "180" },
    "dry-run": { type: "boolean", default: false },
  },
});

/** A client connected in-process to the real server, reading the sample log. */
async function connect(): Promise<Client> {
  // server.ts reads SENDS_PATH when it is first imported, so set it before.
  process.env.SENDS_PATH = SAMPLE_LOG;
  const { createServer } = await import("../../server.ts");
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createServer().connect(serverSide);
  const client = new Client({ name: "clarifying-eval", version: "1.0.0" });
  await client.connect(clientSide);
  return client;
}

/** The tool definitions exactly as the real server advertises them. */
async function loadTools(client: Client): Promise<Anthropic.Tool[]> {
  const { tools } = await client.listTools();
  return tools.map((tool) => ({
    name: tool.name,
    description: tool.description,
    input_schema: tool.inputSchema as Anthropic.Tool.InputSchema,
  }));
}

/** What get-sends returns to the model: the text parts of the real tool's result. */
async function readLog(client: Client): Promise<string> {
  const result = await client.callTool({ name: "get-sends", arguments: {} });
  const content = (result.content ?? []) as { type: string; text?: string }[];
  return content.flatMap((part) => (part.type === "text" && part.text ? [part.text] : [])).join("\n");
}

type TraceEntry = { role: string; content: string; name?: string };

type Row = {
  prompt_id: string;
  rep: number;
  prompt: string;
  tags: string[];
  status: "ok" | "truncated";
  stop_reason: string | null;
  model: string;
  usage: { input_tokens: number; output_tokens: number };
  latency_s: number;
  turns: number;
  grade: Grade;
  meta: {
    expect: Case["expect"];
    missing: string[];
    outcome: Outcome;
    looked_up: boolean;
    // What Claude tried to log, if it did.
    logged: unknown;
    // The missing details its question mentions. null unless it asked.
    asked_about: string[] | null;
    // Well-known climbs: whether its question suggested the known details.
    // null unless the case has them and it asked.
    suggested: boolean | null;
    refused: boolean;
  };
};

/** True if `served` is the requested model or a dated snapshot of it. */
const sameModel = (requested: string, served: string) =>
  served === requested || served.startsWith(`${requested}-`);

async function runCase(
  anthropic: Anthropic,
  client: Client,
  tools: Anthropic.Tool[],
  c: Case,
  rep: number,
  dir: string,
): Promise<Row> {
  const started = Date.now();
  // A hard ceiling on the whole exchange, retries included.
  const signal = AbortSignal.timeout(Number(args["timeout-s"]) * 1000);
  const messages: Anthropic.MessageParam[] = [{ role: "user", content: c.prompt }];
  const trace: TraceEntry[] = [
    { role: "system", content: SYSTEM },
    { role: "user", content: c.prompt },
  ];
  const usage = { input_tokens: 0, output_tokens: 0 };

  let lookedUp = false;
  let logged: unknown = null;
  let finalText: string | null = null;
  let last: Anthropic.Message | undefined;
  let turns = 0;

  while (turns < MAX_TURNS) {
    const response = await anthropic.messages.create(
      {
        model: args.model,
        max_tokens: 4000,
        output_config: { effort: "medium" },
        system: SYSTEM,
        tools,
        messages,
      },
      { signal },
    );
    if (!sameModel(args.model, response.model)) {
      throw new Error(`model mismatch: asked for ${args.model}, served ${response.model}`);
    }
    turns++;
    last = response;
    usage.input_tokens += response.usage.input_tokens;
    usage.output_tokens += response.usage.output_tokens;

    const toolUses = response.content.filter((b) => b.type === "tool_use");
    const text = response.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n");
    if (text) trace.push({ role: "assistant", content: text });
    for (const b of toolUses) {
      trace.push({ role: "tool_call", name: b.name, content: JSON.stringify(b.input, null, 2) });
    }

    // A log-send call ends the exchange, whatever else is in the turn.
    const logCall = toolUses.find((b) => b.name === "log-send");
    if (logCall) {
      logged = logCall.input;
      break;
    }
    // No tool call: this text is Claude's answer.
    if (toolUses.length === 0) {
      finalText = text;
      break;
    }
    // Otherwise it asked to read the log: answer for real and continue.
    lookedUp = true;
    const log = await readLog(client);
    trace.push({ role: "tool_result", name: "get-sends", content: log });
    messages.push({ role: "assistant", content: response.content });
    messages.push({
      role: "user",
      content: toolUses.map((b) => ({
        type: "tool_result" as const,
        tool_use_id: b.id,
        content: b.name === "get-sends" ? log : `Unknown tool: ${b.name}`,
        is_error: b.name !== "get-sends",
      })),
    });
  }

  const refused = last?.stop_reason === "refusal";
  const outcome = toOutcome(logged !== null, finalText);
  // A refusal isn't a decision about asking or logging, so it never passes.
  const grade: Grade = refused
    ? { correct: 0, guessed: 0, over_asked: 0 }
    : gradeCase(c.expect, { outcome, lookedUp, matchesLog: loggedMatchesLog(logged, c.inLog) });

  await fs.writeFile(
    path.join(dir, "traces", `${c.id}_rep${rep}.json`),
    JSON.stringify(trace, null, 2),
  );

  return {
    prompt_id: c.id,
    rep,
    prompt: c.prompt,
    tags: c.tags,
    status: last?.stop_reason === "max_tokens" ? "truncated" : "ok",
    stop_reason: last?.stop_reason ?? null,
    model: last?.model ?? args.model,
    usage,
    latency_s: (Date.now() - started) / 1000,
    turns,
    grade,
    meta: {
      expect: c.expect,
      missing: c.missing,
      outcome,
      looked_up: lookedUp,
      logged,
      asked_about:
        outcome === "asked" && finalText !== null ? mentionedFields(finalText, c.missing) : null,
      suggested:
        outcome === "asked" && finalText !== null && c.known
          ? suggestsKnown(finalText, c.known)
          : null,
      refused,
    },
  };
}

/** Why an attempt failed before it could be graded. */
function failureClass(error: unknown): string {
  if (error instanceof Anthropic.APIConnectionTimeoutError) return "timeout";
  if (error instanceof Anthropic.APIUserAbortError) return "timeout";
  if (error instanceof Anthropic.APIError) return `api_error_${error.status ?? "unknown"}`;
  if (error instanceof Error && error.message.startsWith("model mismatch")) return "model_mismatch";
  return "harness_error";
}

async function readRows(file: string): Promise<Row[]> {
  const text = await fs.readFile(file, "utf-8").catch(() => "");
  return text
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as Row);
}

const pct = (x: number | null) => (x === null ? "n/a" : `${(x * 100).toFixed(0)}%`);

async function main() {
  const client = await connect();
  try {
    const tools = await loadTools(client);
    const cases = args.limit ? CASES.slice(0, Number(args.limit)) : CASES;
    const reps = Number(args.reps);

    if (args["dry-run"]) {
      console.log(`Tools from the server (${tools.length}):`);
      for (const tool of tools) console.log(`  ${tool.name}: ${tool.description}`);
      const sends = JSON.parse(await readLog(client)) as unknown[];
      console.log(`\nget-sends answers from the sample log (${sends.length} sends).`);
      console.log(`\nCases (${cases.length}), ${reps} rep(s) on ${args.model}:`);
      for (const c of cases) {
        const known = c.known ? `; should suggest ${[c.known.grade, c.known.location?.[0]].filter(Boolean).join(", ")}` : "";
        const missing = c.missing.length ? ` (missing: ${c.missing.join(", ")}${known})` : "";
        console.log(`  ${c.id.padEnd(24)} [${c.expect}]  ${c.prompt}${missing}`);
      }
      return;
    }

    const dir = path.join(FLOW, args.variant);
    await fs.mkdir(path.join(dir, "traces"), { recursive: true });
    const resultsFile = path.join(dir, "results.jsonl");
    const done = new Set((await readRows(resultsFile)).map((r) => `${r.prompt_id}#${r.rep}`));

    const todo = cases
      .flatMap((c) => Array.from({ length: reps }, (_, rep) => ({ c, rep })))
      .filter(({ c, rep }) => !done.has(`${c.id}#${rep}`));
    console.log(`${todo.length} to run, ${done.size} already done (${args.model}, ${args.variant})`);

    const anthropic = new Anthropic();
    let failed = 0;
    // A small worker pool: each worker takes the next job until none are left.
    const worker = async () => {
      for (let job = todo.shift(); job; job = todo.shift()) {
        const { c, rep } = job;
        try {
          const row = await runCase(anthropic, client, tools, c, rep, dir);
          await fs.appendFile(resultsFile, JSON.stringify(row) + "\n");
          const mark = row.grade.correct ? "pass" : "FAIL";
          const how = row.meta.looked_up ? `read the log, then ${row.meta.outcome}` : row.meta.outcome;
          console.log(`${mark}  ${c.id} rep${rep}  ${how} (expected ${c.expect})`);
        } catch (error) {
          failed++;
          const entry = {
            prompt_id: c.id,
            rep,
            failure_class: failureClass(error),
            message: error instanceof Error ? error.message : String(error),
            at: new Date().toISOString(),
          };
          await fs.appendFile(path.join(dir, "errors.jsonl"), JSON.stringify(entry) + "\n");
          console.log(`ERROR ${c.id} rep${rep}  ${entry.failure_class}`);
        }
      }
    };
    await Promise.all(Array.from({ length: Number(args.concurrency) }, worker));

    // Summarize everything on disk for this variant, not just this run.
    const rows = (await readRows(resultsFile)).filter((r) => r.status === "ok");
    if (rows.length === 0) {
      console.log(`\n${args.variant}: nothing graded (${failed} attempt(s) failed, see errors.jsonl)`);
      process.exitCode = 1;
      return;
    }
    const s = summarize(
      rows.map((r) => ({ expect: r.meta.expect, grade: r.grade, suggested: r.meta.suggested })),
    );
    console.log(
      `\n${args.variant}: ${pct(s.accuracy)} correct (95% CI ${pct(s.ci[0])}–${pct(s.ci[1])}, n=${s.n})` +
        ` · guessed ${pct(s.guessRate)} · over-asked ${pct(s.overAskRate)}` +
        ` · suggested known details ${pct(s.suggestRate)}` +
        (failed ? ` · ${failed} attempt(s) failed, see errors.jsonl` : ""),
    );
  } finally {
    await client.close();
  }
}

await main();
