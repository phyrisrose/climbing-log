# Climbing Log

An [MCP App](https://github.com/modelcontextprotocol/ext-apps) that shows a climbing log inside Claude. The MCP server exposes two tools: `get-sends`, which returns the climbs (sends) in `sends.json`, and `log-send`, which adds a new one. Both come with a React view that the host renders in the conversation as a **grade ledger**: one row per grade, hardest first, with a count bar and a timeline of sends. The first send at each grade is highlighted. You can switch between routes (YDS) and boulders (V-scale), hover or tap a send for details, and open a fullscreen view with both disciplines and a per-crag summary. It follows the host's light or dark theme.

![Grade ledger in Claude](docs/screenshot.png)

## Requirements

- Node.js 22 or later
- npm

```bash
npm install
```

## Run it against basic-host

[basic-host](https://github.com/modelcontextprotocol/ext-apps/tree/main/examples/basic-host) is the reference MCP Apps host from the ext-apps repository. It plays the role Claude plays, in your browser, which makes it handy for testing without restarting Claude. The ext-apps repository is included as a git submodule in `ext-apps/`, pinned to the SDK version this project uses.

1. Once, after cloning: fetch the submodule, install its dependencies and build basic-host. This takes a few minutes the first time:

   ```bash
   npm run host:setup
   ```

   (Cloning with `git clone --recurse-submodules` fetches the submodule up front; `host:setup` does it either way.)

2. Start the server and the view in watch mode. The MCP server listens on `http://localhost:3001/mcp`. It only speaks MCP, so there's nothing to see at that address in a browser:

   ```bash
   npm start
   ```

3. In a second terminal, start basic-host. It serves its page on port 8080 and connects to `localhost:3001`:

   ```bash
   npm run host
   ```

4. Open http://localhost:8080, pick the **Climbing Log** server and the `get-sends` tool, and click **Call Tool**. Or open http://localhost:8080/?server=Climbing+Log&tool=get-sends&call=true to call it right away.

## Connect it to Claude Desktop

Claude Desktop starts the server itself and talks to it over stdio.

1. Build the view once (and again after you change it):

   ```bash
   npm run build
   ```

2. Add the server to `~/Library/Application Support/Claude/claude_desktop_config.json` (macOS). Replace `/path/to/climbing-log` with the absolute path to this repository:

   ```json
   {
     "mcpServers": {
       "climbinglog": {
         "command": "/path/to/climbing-log/node_modules/.bin/tsx",
         "args": ["/path/to/climbing-log/main.ts", "--stdio"]
       }
     }
   }
   ```

3. Fully quit and reopen Claude, then ask something like "Show me my sends."

To add a climb, just tell Claude, e.g. "I sent Pea Brain today, 5.10a at Eldorado Canyon." Claude calls `log-send`, which checks the climb and appends it to `sends.json`, and the updated ledger appears. The date defaults to today. If something's missing or wrong (an unknown grade, a future date, or the same climb already logged that day), nothing is saved and Claude gets the reason back, so it can ask you.

To try `log-send` without touching your real log, point the server at a copy with `SENDS_PATH`, for example `SENDS_PATH=/tmp/sends-copy.json npm start`.

If the server doesn't connect, Claude writes its output to `~/Library/Logs/Claude/mcp-server-climbinglog.log`.

## Tests

The grade, timeline, tooltip-placement, crag, input-validation and file-store logic is covered by unit tests using Node's built-in test runner. The tests run against a fixed sample log in `src/fixtures/`, so adding climbs to `sends.json` doesn't affect them:

```bash
npm test
```

## Evals

Unit tests check the code. They can't check whether Claude picks the right tool, because that depends on how the model reads the tool descriptions in `server.ts`. The eval in `evals/tool-selection/` measures that: it sends Claude 25 one-line prompts, together with the server's real tool definitions, and records which tool Claude asks for.

| Group | Cases | Expected |
|---|---|---|
| Reading the log ("What's my hardest boulder so far?") | 7 | `get-sends` |
| Logging a climb ("sent kind line v4 rmnp today") | 7 | `log-send` only |
| Things that must not be logged (a fall, a friend's send, "I sent an email") | 11 | No tool; on some, `get-sends` is also fine |

It reports overall accuracy with a 95% confidence interval, how often Claude logs when it should, and how often it logs when it shouldn't (the false-write rate). The tools are never executed, so a run can't change `sends.json`.

List the tools and cases without calling the API:

```bash
npm run eval:tools -- --dry-run
```

Run it for real. This calls the Claude API, which needs an `ANTHROPIC_API_KEY` and is billed per request, separately from a claude.ai plan:

```bash
npm run eval:tools
```

Results are written to `.claude/hillclimb/tool-selection/`. Options include `--limit 3` for a small trial and `--model` to test a different model; the default is `claude-opus-5-5`.

What it doesn't cover: the eval calls the model directly with a one-line system prompt, so it measures the tool descriptions, not how Claude Desktop behaves with its own instructions and your other connectors. It also doesn't check the arguments Claude passes or anything the view renders.

## Continuous integration

A GitHub Actions workflow (`.github/workflows/ci.yml`) runs on every push to `main` and every pull request. It installs dependencies, runs the unit tests, type-checks and builds, then runs the eval's dry run as a smoke test. It makes no API calls, so it needs no secrets and costs nothing. The paid eval is run by hand.

## Known limits

- **US grade formats only:** YDS for routes (`5.6`–`5.15d`) and the V-scale for boulders (`VB`–`V17`). Modifiers and slash grades (`5.10+`, `5.10a/b`, `V3-4`) and other scales (French, Font) aren't supported; sends with those grades are left out of the ledger.
- **No validation of `sends.json` when reading:** new climbs from `log-send` are validated, but the server reads the file itself as-is. A missing file or malformed JSON makes the tool call fail with a raw error.
- **Add only:** `log-send` can't edit or delete a climb. Fix mistakes by editing `sends.json` directly.

## Credits

Built with the [`@modelcontextprotocol/ext-apps`](https://github.com/modelcontextprotocol/ext-apps) SDK. The server, view hooks and theming come from it, and the project started from its quickstart.

## License

[MIT](LICENSE)
