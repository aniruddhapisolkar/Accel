# Accel

A quiet, local-first AI learning workspace. Make your own curriculum, build understanding one step at a time, and keep control of everything you create.

Accel is derived from [LearnHarness](https://github.com/amosblomqvist/learnharness) by Amos Blomqvist. It retains the original project's pedagogical principles while replacing its desktop-oriented application with a clean browser/desktop interface and independent learning projects. LearnHarness and Accel are licensed under the [AGPL-3.0](LICENSE).

## Get started

Download the native macOS desktop app (macOS 11 or later, no terminal or Node.js required). Builds are published automatically whenever `main` passes its checks:

- **[Download for Mac — Apple Silicon (M1 / M2 / M3 / M4+)](https://github.com/aniruddhapisolkar/Accel/releases/latest/download/accel-mac-apple-silicon.dmg)**

1. Open the downloaded `.dmg` file.
2. Drag **Accel** into **Applications**.
3. Open **Accel** from Applications.

> **First-launch Gatekeeper note:** Because these open-source macOS releases are not notarized, macOS Gatekeeper blocks the first launch. Try to open **Accel** once, then go to **System Settings → Privacy & Security** and click **Open Anyway**; older macOS versions also accept Control-click (or right-click) **Accel** in Applications and **Open → Open**. If macOS instead says **Accel is damaged**, it is rejecting an unsigned build rather than an incomplete download: download the current release again, or run `xattr -dr com.apple.quarantine /Applications/Accel.app` once and open it. Later launches open normally.

Accel runs locally on your computer; no account or app subscription is required:

1. Click **Add a provider key** in the bottom dock, or open **Settings → Providers**. Choose OpenAI, Anthropic, Google Gemini, OpenCode, or an OpenAI-compatible endpoint. Paste a key if needed, find or enter a model, and test the connection. For local servers, Accel provides Ollama, LM Studio, llama.cpp, and oMLX presets.
2. Create a learning project from the sidebar, or type any topic directly into the bottom composer on the Knowledge map home screen. Add modules and lessons yourself, paste an outline, or use **Plan with AI** inside **Curriculum** and review proposed changes before applying them.
3. Click any lesson in the sidebar or Curriculum to open it. Switch seamlessly between **Teaching** and **Practice**, switch or start sessions, and mark lessons complete directly from the lesson header. The tutor adapts to your understanding and records demonstrated concepts in the project's knowledge map.

**OpenCode:** Select **OpenCode Go** for a Go subscription or **OpenCode (pay-as-you-go)** for workspace credits. Paste your Console API key and click **Find models**, then **Test & connect**. Accel uses the official [Console inference endpoints](https://opencode.ai/docs/console/api/inference/) and sends its own user agent and stable, opaque conversation routing IDs. No header or URL configuration is needed. Go is intended for [coding-agent workloads](https://opencode.ai/docs/console/go/#where-can-i-use-it); general tutoring may be restricted, and successful requests are subject to your plan and provider's terms. Free chat models available only in OpenCode are not unlocked by Accel.

### Run from source / other platforms

**[Download accel.zip](https://github.com/aniruddhapisolkar/Accel/releases/latest/download/accel.zip)** — the latest tested source archive, which extracts to a folder named `accel`.

Install [Node.js](https://nodejs.org/) 22 or later, open a terminal in the extracted `accel` folder, and run:

```sh
npm start
```

The first launch automatically installs the runtime dependencies (internet access is needed once). Later launches reuse them without downloading anything unless an update requires new dependencies. Open **http://127.0.0.1:3210** in your browser. The server listens on your computer only.

## Your workspace

- **Curriculum & AI planner:** Add, edit, reorder, move, click to open, or delete any topic within a module. Switch to **Plan with AI** right inside Curriculum to have AI propose precise edits anywhere in the existing curriculum without changing unrelated lessons. Existing lesson IDs carry their sessions and progress when moved.
### Lesson tools

- **Follow-ups and search.** Send a message while the tutor is replying to queue it. Remove a queued item individually or use Stop to clear the queue. Choose Find or press Cmd/Ctrl+F outside the editor to search the transcript.
- **Ask and Cite.** Select a passage to ask a side question or quote it in your answer. Side threads stay with the session and do not advance lesson progress.
- **Visuals and exercises.** Replies can include diagrams and sandboxed demos. Draw attaches a PNG to your answer. Python and JavaScript exercises require Python 3 or Node.js on your machine. Review the code and tests before choosing Run locally. **Both run with your full user permissions and can access your files and network.** Submitting an answer sends it to your model without running it.
- **Memory.** The tutor can request short excerpts from earlier sessions in this project. Long chats keep the complete transcript and use a summary for context. Lesson prose can add concepts to the map. Attempts determine demonstrated mastery. These features can make additional model requests. The context meter estimates text tokens. Reported usage can be incomplete.
- **Settings.** Prompts apply across projects. Use Subscriptions to sign in to ChatGPT, GitHub Copilot or Grok, then add the corresponding provider. Disconnect in Subscriptions to remove stored tokens. Antigravity and Claude Code use an installed, signed-in CLI and support text input. Model availability and usage limits depend on your account.
- **Local references.** Choose Add local path to link a file or folder. Selected files are read live and folders supply a listing. Removing the link keeps your original. Exports omit these links, though saved conversations can still contain source excerpts.

- **Learn and practice:** Learner-paced teaching, reasoning checks, problems, feedback, and hints. Predictions and checks appear in dedicated answer cards with choices, a confidence slider, and a thinking field. Switch between Teaching and Practice, jump across saved sessions, mark lessons complete, delete individual exchanges, and save useful replies as editable study notes. A rate limit, an overloaded provider, a dropped connection, or a model that answers with nothing is retried automatically before an error is shown, and one send is enough; a reply that never arrives reports a timeout after about three minutes.
- **Web search:** Turn on Web search beside the composer to let your connected model request a search during teaching, practice, or curriculum planning. Choose a separate Tavily, Brave, Exa, Firecrawl or hosted Ollama key under Settings → Web search to use that service exclusively. In keyless mode, Exa's [keyless MCP service](https://exa.ai/mcp) is used first; if unavailable, rate-limited, or empty, Accel tries [Purili's public search API](https://puri.li/developer). No separate account, search API key, dependency, or configuration is needed. Search is off by default, resets on reload, and sends a short model-generated query to these external services when enabled. Retrieved excerpts are sent to your connected AI model for the answer; its ordinary token charges still apply. Expand web sources to inspect clickable references or see any search failure. Query and source links are stored with that conversation and included in history exports; clearing the conversation also clears them locally. Search coverage and availability depend on the free services; results may be indexed rather than live page contents.
- **Study materials:** Upload local files; they are copied into the project. Select which files the tutor receives with the paperclip beside the composer, and the chosen files stay visible above it for the rest of the session. Text files are sent as reference text. Images are sent to the model directly. PDFs are sent as documents to OpenAI, Anthropic, and Google Gemini; every other provider receives the PDF's extracted text instead, so a document still reaches the model through OpenCode, an OpenAI-compatible server, or a local model. A scanned PDF with no text layer needs a provider that accepts PDFs directly.
- **Knowledge map:** Inspect claims and their dependencies using a calm, layered graph. Pan, zoom, fit, search, filter by lesson, switch to a list, and inspect or delete individual concepts.
- **Data & export:** Inside **Settings → Data & export**, see how much data is stored, manage past sessions, selectively clear four independent categories, export `.learn` files, and permanently delete projects.

## Data belongs to you

Where Accel stores your data depends on how you run it:

- **Mac desktop app:** Settings and projects are stored in `~/Library/Application Support/Accel/` by default, outside the `.app` bundle, so replacing `Accel` in Applications to update the app keeps all of your data intact. Set `ACCEL_DATA_DIR` before launching if you want a custom directory.
- **Source / Node.js install (`npm start`):** Data is portable inside `./data/` under the extracted `accel/` directory (`./data/.npm-cache/`, `settings.json`, and `projects/`). Set `ACCEL_DATA_DIR` to store data elsewhere, or `PORT` to change the local server port (`3210` by default).

```text
~/Library/Application Support/Accel/   # Mac desktop app default (or ./data/ for source installs)
├── prompts.json                       # optional shared prompt overrides
├── settings.json                      # model credentials and settings
└── projects/                          # independent learning projects
```

Each project is a local, human-readable directory:

```text
projects/<project-id>/
├── project.json
├── curriculum.json
├── materials/          # source files and their index
├── generated/          # saved study notes
├── learning-history/   # sessions, progress, map, planner conversation
└── cache/              # disposable local data
```

The application itself is shared, but no project depends on another project's data. The server sends only your current project's relevant context and explicitly selected source files to the configured model. API keys and subscription tokens are stored in local `settings.json`, outside every project, and never included in an export. Remove a connection to remove its stored key.

**Uninstalling cleanly:**
- **Mac desktop app:** Quit Accel and move **Accel** from Applications to Trash. To also erase all locally stored projects, caches, and model credentials, delete `~/Library/Application Support/Accel/`.
- **Source install:** Stop the server and delete the entire `accel/` folder (and any custom `ACCEL_DATA_DIR`, if set).

Node.js itself, browser history or caches from earlier browser sessions, shell history, manually exported `.learn` files, and data retained by AI providers remain outside Accel's folders.

Export a full project, or select just the categories you want to share. A `.learn` file is a versioned JSON container with embedded project files; it contains no executable application or external file references and can be imported as a new independent project. The current version supports projects up to 100 MB of data per export/import and individual uploads up to 20 MB.

Clearing data is permanent. Export a backup first if needed. Deleting a project removes its entire directory. There is no background sync or hidden trash. Clearing local data cannot erase information retained independently by your AI provider. Provider requests are billed and processed according to that provider's policies, including the small connection-test request. Local endpoints can be used without a cloud provider.

## Development

JavaScript / Node.js checks and source server:

```sh
npm ci          # install development dependencies
npm run dev     # watch Node server source
npm test        # storage, import/export, search, UI, and provider/tutor API tests
npm run check   # syntax checks
```

Mac desktop app (requires Rust stable via `rustup`, `tauri-cli` v2, and Node.js 22+):

```sh
node scripts/prepare-tauri-assets.mjs            # bundle frontend vendor assets into src-tauri/vendor/
cargo test --manifest-path src-tauri/Cargo.toml  # Rust storage, AI/search, and HTTP server tests
cargo tauri dev                                  # run the Mac desktop app in development mode
cargo tauri build                                # build Accel.app and .dmg bundle
```

For the Mac desktop app, a native Rust + Tauri v2 shell (`src-tauri/`) embeds a local Axum HTTP/AI engine alongside the bundled static UI (`web/` and prepared vendor assets) and opens it inside a native macOS window. For source and cross-platform installs, the Node HTTP server (`server/`) serves the same browser UI (`web/`) and `/vendor/*` assets.

The interface retains the quiet dark palette (`#141414` / `#1c1c1c`) and uses JetBrains Mono throughout the text interface, including titles, reading text, and controls. The font is bundled locally with its open font license in `web/fonts/`; no font service or additional runtime dependency is needed. Provider requests run server-side. Markdown is sanitized before rendering, and KaTeX renders mathematical notation locally with its mathematical fonts. The runtime has no Electron, plugin system, desktop subscription integration, or external frontend service.

The original LearnHarness teaching and practice doctrine files are retained in `src/agent/prompts/` and adapted to the Accel tutor's provider-neutral conversational contract.
