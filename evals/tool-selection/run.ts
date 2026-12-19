// Runner for the tool-selection eval.
//
//   npm run eval:tools -- --dry-run          # list tools and cases, no API calls
//   npm run eval:tools -- --limit 3          # a small paid pilot
//   npm run eval:tools -- --reps 3           # the full set, 3 times each
//
// For each case it sends one user message to Claude with the Climbing Log
// server's real tool definitions, and records which tool Claude calls first.
// No tool is ever executed, so nothing is read from or written to sends.json.
//
// Output goes to .claude/hillclimb/tool-selection/<variant>/:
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
import { createServer } from "../../server.ts";
import { CASES, TODAY, type Case } from "./cases.ts";
import { gradeCase, summarize, toChoices, type Grade } from "./grade.ts";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const FLOW = path.join(REPO, ".claude/hillclimb/tool-selection");

// Deliberately bare: it must not coach the model on which tool to pick.
// Claude Desktop's own system prompt is different and not reproducible here,
// so this measures the tool descriptions, not Claude Desktop end to end.
const SYSTEM =
  "You are a helpful assistant in a chat app. The user has connected their " +
  `Climbing Log tools. Today's date is ${TODAY}.`;

const { values: args } = parseArgs({
  options: {
    variant: { type: "string", default: "baseline" },
    model: { type: "string", default: "claude-opus-5-5" },
    reps: { type: "string", default: "1" },
    limit: { type: "string" }, // only the first N cases
    concurrency: { type: "string", default: "4" },
    "timeout-s": { type: "string", default: "120" },
    "dry-run": { type: "boolean", default: false },
  },
});

/** The tool definitions exactly as the real server advertises them. */
async function loadTools(): Promise<Anthropic.Tool[]> {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const server = createServer();
  await server.connect(serverSide);
  const client = new Client({ name: "tool-selection-eval", version: "1.0.0" });
  await client.connect(clientSide);
  const { tools } = await client.listTools();
  await client.close();
  return tools.map((tool) => ({
    name: tool.name,
    description: tool.description,
    input_schema: tool.inputSchema as Anthropic.Tool.InputSchema,
  }));
}

type Row = {
  prompt_id: string;
  rep: number;
  prompt: string;
  tags: string[];
  status: "ok" | "truncated";
  stop_reason: string | null;
  model: string;
  usage: Anthropic.Usage;
  latency_s: number;
  tool_calls: number;
  grade: Grade;
  meta: { allowed: string[]; called: string[]; refused: boolean };
};

/** True if `served` is the requested model or a dated snapshot of it. */
const sameModel = (requested: string, served: string) =>
  served === requested || served.startsWith(`${requested}-`);

async function runCase(
  anthropic: Anthropic,
  tools: Anthropic.Tool[],
  c: Case,
  rep: number,
  dir: string,
): Promise<Row> {
  const started = Date.now();
  const response = await anthropic.messages.create(
    {
      model: args.model,
      max_tokens: 4000,
      output_config: { effort: "medium" },
      system: SYSTEM,
      tools,
      messages: [{ role: "user", content: c.prompt }],
    },
    // A hard ceiling on the whole attempt, retries included.
    { signal: AbortSignal.timeout(Number(args["timeout-s"]) * 1000) },
  );
  if (!sameModel(args.model, response.model)) {
    throw new Error(`model mismatch: asked for ${args.model}, served ${response.model}`);
  }

  const toolUses = response.content.filter((b) => b.type === "tool_use");
  const text = response.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n");
  const called = toChoices(toolUses.map((b) => b.name));
  const refused = response.stop_reason === "refusal";
  // A refusal isn't a tool decision, so it never counts as correct.
  const grade: Grade = refused ? { correct: 0, false_write: 0 } : gradeCase(c.allowed, called);

  const trace = [
    { role: "system", content: SYSTEM },
    { role: "user", content: c.prompt },
    ...toolUses.map((b) => ({
      role: "tool_call",
      name: b.name,
      content: JSON.stringify(b.input, null, 2),
    })),
    ...(text ? [{ role: "assistant", content: text }] : []),
  ];
  await fs.writeFile(
    path.join(dir, "traces", `${c.id}_rep${rep}.json`),
    JSON.stringify(trace, null, 2),
  );

  return {
    prompt_id: c.id,
    rep,
    prompt: c.prompt,
    tags: c.tags,
    status: response.stop_reason === "max_tokens" ? "truncated" : "ok",
    stop_reason: response.stop_reason,
    model: response.model,
    usage: response.usage,
    latency_s: (Date.now() - started) / 1000,
    tool_calls: toolUses.length,
    grade,
    meta: { allowed: c.allowed, called, refused },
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
  const tools = await loadTools();
  const cases = args.limit ? CASES.slice(0, Number(args.limit)) : CASES;
  const reps = Number(args.reps);

  if (args["dry-run"]) {
    console.log(`Tools from the server (${tools.length}):`);
    for (const tool of tools) console.log(`  ${tool.name}: ${tool.description}`);
    console.log(`\nCases (${cases.length}), ${reps} rep(s) on ${args.model}:`);
    for (const c of cases) console.log(`  ${c.id.padEnd(22)} [${c.allowed.join(" | ")}]  ${c.prompt}`);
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
        const row = await runCase(anthropic, tools, c, rep, dir);
        await fs.appendFile(resultsFile, JSON.stringify(row) + "\n");
        const mark = row.grade.correct ? "pass" : "FAIL";
        console.log(`${mark}  ${c.id} rep${rep}  called ${row.meta.called.join(", ")}`);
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
  const s = summarize(rows.map((r) => ({ allowed: r.meta.allowed as Case["allowed"], grade: r.grade })));
  console.log(
    `\n${args.variant}: ${pct(s.accuracy)} correct (95% CI ${pct(s.ci[0])}–${pct(s.ci[1])}, n=${s.n})` +
      ` · log recall ${pct(s.logRecall)} · false writes ${pct(s.falseWriteRate)}` +
      (failed ? ` · ${failed} attempt(s) failed, see errors.jsonl` : ""),
  );
}

await main();
