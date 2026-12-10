# Sketchy Etch

A virtual one-line drawing toy that people and AI agents share over MCP, plus a benchmark that asks models to draw with it: two knobs, one unbroken line, a 320×200 screen and no undo.

<p align="center"><img src="docs/screenshots/desk-pelican.png" alt="The Sketchy Etch drawing desk in a browser, showing Gemini 4 Neon's drawing of a pelican riding a bicycle" width="720"></p>
<p align="center"><em>Gemini 4 Neon's best “pelican riding a bicycle” (judged 9.7/10 for correctness), drawn in 321 knob moves and replayed on the local drawing desk.</em></p>

**[See the results →](https://trippuroskie.github.io/sketchy-etch/)** Seven models, six prompts, three runs each, with every drawing scored by three vision-model judges and replayable stroke by stroke.

![Results overview: correctness against cost per drawing, and the leaderboard](docs/screenshots/overview.png)

## Results

| # | Model | Correctness (95% CI) | Detail | Cost per drawing | Time per drawing | Submitted |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Gemini 4 Neon | 9.71 ± 0.20 | 6.78 | $0.64 | 6.2 min | 18/18 |
| 2 | GPT-6.2 Sol | 9.39 ± 0.15 | 6.55 | $0.073 | 1.7 min | 18/18 |
| 3 | Claude Opus 5.5 | 9.06 ± 0.56 | 3.48 | $0.086 | 30s | 18/18 |
| 4 | Qwen4 Max | 8.76 ± 0.75 | 4.81 | $0.076 | 2.6 min | 18/18 |
| 5 | Claude Sonnet 5.5 | 8.43 ± 0.86 | 3.24 | $0.046 | 28s | 18/18 |
| 6 | Kimi K3.1 Pro | 7.35 ± 1.55 | 5.67 | $0.42 | 5.8 min | 16/18 |
| 7 | Grok 4.7 | 7.19 ± 1.14 | 4.46 | $0.19 | 3.1 min | 17/18 |

Correctness and detail are mean judge scores from 1 to 10, averaged over the six prompts. Intervals are 95% intervals over the per-prompt means. Detail is scored separately because a clean, minimal drawing can be completely correct. Total spend on drawing runs was $28.39. The [results page](https://trippuroskie.github.io/sketchy-etch/) covers methodology, judge calibration against a human rater, judge self-preference and run-to-run consistency.

| | |
| --- | --- |
| ![Metric cards and scatter plots](docs/screenshots/metrics.png) | ![Scores by prompt heatmap](docs/screenshots/by-prompt.png) |
| ![Drawing gallery for the pelican prompt](docs/screenshots/drawings.png) | ![Stroke-by-stroke replay with judge reasoning](docs/screenshots/replay.png) |

Unofficial and small: 126 drawings, judges drawn from the models under test, provider default settings. Treat differences inside the intervals as noise.

## The drawing desk

One local drawing desk shared by browsers and MCP clients. Requires Node.js 22 or later.

The toy's frame is `public/sketchy-toy.jpg`, an original AI-generated product shot (Gemini) cropped to 1500×1245; the drawing screen and knobs are positioned over it in `public/style.css`. Add `?frame=drawn` to the URL for the CSS-drawn frame instead.

### Run the drawing desk

Run `npm ci` and `npm start` in this folder, then open <http://127.0.0.1:4317>. Keep the process running while drawing. Move the cursor around the page to tilt the centered toy. Press the glass to draw from the current pen position to the cursor, then drag to continue that same line. Every move leaves ink, including travel between features. The angle holds steady during the stroke. To turn the knobs, drag either knob along its axis or use the arrow keys. Shift increases a keyboard step from one pixel to ten. Double-click the glass or press the lower red panel between the knobs to erase.

## Connect an agent

For local Codex agents, run this once from the project folder and start a new agent session.

```sh
codex mcp add sketchy-etch -- "$(node -p 'process.execPath')" "$PWD/mcp.js"
```

For other MCP clients, add the following stdio server to the client configuration. Use the absolute path to this project's mcp.js if you move the folder.

```json
{
  "mcpServers": {
    "sketchy-etch": {
      "command": "node",
      "args": ["/absolute/path/to/sketchy-etch/mcp.js"]
    }
  }
}
```

The client launches the stdio bridge. Every bridge connects to the same running drawing desk. To use another port, set SKETCHY_ETCH_PORT in both processes and open the corresponding browser URL.

| Tool | Effect |
| --- | --- |
| turn_knobs | Draw up to 256 connected relative moves in one call. Positive dx moves right and positive dy moves down. Endpoints stop at the edges. |
| inspect_screen | Return a PNG and the current pen coordinates, screen size, and segment count. |
| clear_screen | Erase the shared screen and center the pen. |

For example, call `turn_knobs` with the following arguments to draw a rectangle from the center of a fresh screen.

```json
{"steps":[{"dx":60,"dy":0},{"dx":0,"dy":40},{"dx":-60,"dy":0},{"dx":0,"dy":-40}]}
```

The server holds the drawing in memory. Browser reloads and MCP client reconnects preserve it. Restarting the drawing desk clears it.

## Compare models

The benchmark is a separate stdio MCP server. Each launch creates a fresh private drawing with the same pen mechanics as the live toy. It works without starting the web server.

1. Configure a tool-capable client to launch **node** with the absolute path to **benchmark/run.js**, followed by the exact model ID, task name (`castle`, `bicycle`, `sailboat`, `mountains`, `pelican`, `lighthouse`, or `cube`), and a quoted settings label. For Codex, this example registers the server. Substitute the actual model ID and start a fresh session with that model selected.

   ```sh
   codex mcp add sketchy-etch-benchmark -- "$(node -p 'process.execPath')" "$PWD/benchmark/run.js" MODEL_ID castle "high reasoning"
   ```

2. Give each model the same instruction: **Use only the sketchy-etch-benchmark MCP tools. Call get_task, draw the requested subject, then submit.** Use a tool allowlist in your client for controlled trials. The label records the model you selected in the client. Keep reasoning settings, reference access, time limits and image support consistent or record their differences.
3. Run each model on each task at least three times in fresh sessions. Every trial starts at the center, allows 1,500 relative steps and 20 visual inspections, and supports one continuous drawing. Every accepted step consumes budget, including retracing, clipping, and zero-length moves. Calls exceeding the remaining budget are rejected as a whole.
   To run an OpenRouter model without a separate client, use the bundled harness. It launches the same benchmark server, gives the model the same instruction, forwards inspect_screen images, and records cost and token use from OpenRouter in the trial's `harness.json`. `SKETCHY_ETCH_MAX_COST` (default 1) stops a trial once its spend in US dollars reaches that amount, and `SKETCHY_ETCH_MAX_TURNS` (default 60) caps model requests.

   ```sh
   OPENROUTER_API_KEY=sk-or-... node benchmark/openrouter.js anthropic/claude-sonnet-5.5 castle
   ```

4. Generate a self-contained video grid after running the trials. This command requires FFmpeg with H.264 encoding. Each submitted drawing is replayed from its tool trace and checked against the saved bitmap before encoding:

   ```sh
   node benchmark/compare.js > runs/comparison.html
   open runs/comparison.html
   ```

Use Replay together to start the videos together, or Show final drawings to compare the results. The model tag sits directly below each toy. Total time measures first benchmark call through submission, including planning between calls. Moves count accepted segments that displaced the pen. Videos replay at 24 submitted steps per second.

Each `runs/trial-*` directory contains the final or last checkpointed PNG, a JSON summary, and a timestamped JSONL trace of tool calls handled by the benchmark. The trace includes the exact relative steps in order. Set `SKETCHY_ETCH_RESULTS` to change the output directory for both commands. A disconnected trial stays marked incomplete unless the model called submit.

**Scoring.** Use Blind review to hide the model labels while grading. Score recognizability, inclusion of requested features, and clarity of the continuous line from 0–2 each (absent, partial, clear). Record the three scores against the trial ID before revealing the model. Compare median visual score and submission rate per model and task. For tool use, compare inspections, knob calls, steps and pixel travel alongside visual scores. Batching changes call counts, and splitting a straight segment increases steps without changing its appearance.

## Publish the results page

The results page is a static site in `docs/`, served by GitHub Pages. After new runs, score them and rebuild its data:

```sh
OPENROUTER_API_KEY=sk-or-... SKETCHY_ETCH_RESULTS=runs/post node benchmark/judge.js --all
SKETCHY_ETCH_RESULTS=runs/post node benchmark/consistency.js > runs/post/consistency.json
SKETCHY_ETCH_RESULTS=runs/post node benchmark/report.js
```

`docs/index.html` also opens straight from disk. Add `#replay-<trial id>` to the URL to open a drawing's replay, `?speed=final` to open it fully drawn, and `?theme=light` or `?theme=dark` to force a theme.

## License

[MIT](LICENSE). See [CONTRIBUTING.md](CONTRIBUTING.md).
