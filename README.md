# FlowForge

**A visual workflow automation engine (a small Zapier you can host yourself).** Drag steps onto a canvas, connect them, and every run executes on a durable job queue with per-step retries, delays that survive restarts, and live logs streamed to the browser.

[![CI](https://github.com/PTKL/flowforge/actions/workflows/ci.yml/badge.svg)](https://github.com/PTKL/flowforge/actions/workflows/ci.yml)
![Node 22](https://img.shields.io/badge/node-22-339933?logo=node.js&logoColor=white)
![React 18](https://img.shields.io/badge/react-18-61DAFB?logo=react&logoColor=black)
![License MIT](https://img.shields.io/badge/license-MIT-blue)

![FlowForge editor showing a finished run](docs/editor.png)

_A webhook run took the "false" branch: green nodes ran, the email step was skipped, and the panel shows the If/Else step's real output._

---

## Features

- **Drag-and-drop builder.** React Flow canvas, a palette of node types, and settings forms generated from the server's node definitions
- **Triggers:** unique webhook URL per workflow, or a cron schedule
- **Steps:** HTTP request, send email, If/Else branching, delay, set data, log
- **Data between steps.** Any field can use `{{trigger.body.email}}` or `{{steps.httpRequest_1.data.id}}`
- **Durable execution.** Each step is its own BullMQ job, with exponential-backoff retries that run only the failed step
- **Durable delays.** A 3-day wait holds no worker and survives deploys and restarts
- **Live run view.** Socket.IO streams step events, and nodes light up on the canvas as they run
- **Multi-user.** JWT auth, every query scoped to its owner, rate-limited public webhooks
- **Scales horizontally.** API and workers are separate processes, so you add workers with `--scale worker=N`
- **Tested.** Unit tests plus integration tests that drive the real API → Postgres → Redis → worker path in CI

## Architecture

```mermaid
flowchart LR
    subgraph Browser
      UI[React + React Flow]
    end

    subgraph API["API process (Express + Socket.IO)"]
      REST[REST API]
      HOOK["/hooks/:token"]
      WS[Socket.IO]
    end

    subgraph Workers["Worker processes (scale out)"]
      W1[BullMQ worker]
      W2[BullMQ worker]
    end

    PG[("PostgreSQL<br/>workflows, runs, steps")]
    RQ[("Redis<br/>job queue + pub/sub")]

    UI -- JWT --> REST
    UI <-- live events --> WS
    EXT[External app] -- POST --> HOOK
    REST --> PG
    HOOK -- start run --> PG
    HOOK -- enqueue first steps --> RQ
    RQ --> W1 & W2
    W1 & W2 -- step results --> PG
    W1 & W2 -- enqueue next steps --> RQ
    W1 & W2 -- publish events --> RQ
    RQ -- subscribe --> WS
```

### How a run executes

```mermaid
sequenceDiagram
    participant C as Caller
    participant A as API
    participant P as Postgres
    participant Q as Redis (BullMQ)
    participant W as Worker

    C->>A: POST /hooks/:token {plan: "free"}
    A->>P: create run (graph snapshot) + trigger step
    A->>Q: enqueue step(setData_1)
    A-->>C: 202 {runId}
    Q->>W: step(setData_1)
    W->>P: save output, insert next step rows
    W->>Q: enqueue step(condition_1)
    Q->>W: step(condition_1) → branch "false"
    W->>Q: enqueue step(delay_1)
    Q->>W: step(delay_1) → delayMs = 5000
    W->>Q: enqueue step(log_1) with delay 5s
    Note over Q: no worker is busy while waiting
    Q->>W: step(log_1)
    W->>P: last pending step done → run = success
```

### Design decisions

| Decision | Why |
| --- | --- |
| **One queue job per step, not per run** | A failing API call is retried on its own, without re-running the steps before it. Parallel branches spread across workers. A delay is just a delayed job. |
| **Runs snapshot the graph** | Editing a workflow never changes runs that are already in flight. |
| **Postgres is the source of truth, Redis is the work queue** | Run history is queryable and durable. Redis only holds what still has to happen. |
| **Idempotent steps** | Job IDs are `runId__nodeId` and step rows are `UNIQUE(run_id, node_id)`. If a worker crashes after finishing a step, the redelivered job sees the step is done, re-queues its children (deduplicated) and exits. |
| **Run completion is one atomic `UPDATE … WHERE NOT EXISTS (pending steps)`** | Two workers finishing the last two branches at once cannot both mark the run done, and neither can miss it. Child rows are inserted in the same transaction that completes their parent, so a run never looks finished while work remains. |
| **Retry only what can succeed** | Network errors, timeouts, 5xx and 429 retry with exponential backoff. Other 4xx throw BullMQ's `UnrecoverableError` and fail fast. |
| **Workers publish events to Redis pub/sub** | Workers can run on any machine. Every API instance relays events to the browsers watching that workflow. |
| **Node types are plain objects** (`fields`, `validate`, `execute`) | Adding an integration is one file on the server. The UI builds its palette and forms from `GET /api/node-types`. |
| **Workflows are trees** (one trigger, one parent per node) | Execution stays easy to reason about: a node runs once, after its parent succeeds. Merge/join nodes are on the roadmap. |

## Tech stack

| Layer | Tools |
| --- | --- |
| Frontend | React 18, React Flow (`@xyflow/react`), React Router, Socket.IO client, Vite |
| API | Node.js 22, Express 5, Zod validation, JWT auth, express-rate-limit |
| Jobs | BullMQ on Redis: retries, backoff, delayed jobs, cron job schedulers |
| Data | PostgreSQL (JSONB for graphs and step output) |
| Realtime | Socket.IO + Redis pub/sub |
| Ops | Docker, docker compose, GitHub Actions CI with Postgres + Redis services |

## Run it

### With Docker (easiest)

```bash
git clone https://github.com/PTKL/flowforge.git
cd flowforge
docker compose up --build
```

Open **http://localhost:4000**, create an account, and click **Start from "Lead qualification"**.

Scale workers: `docker compose up --scale worker=4`

### Without Docker

You need Node 22+, PostgreSQL 14+ and Redis 6+ running locally.

```bash
npm install
cp server/.env.example server/.env      # edit DATABASE_URL / REDIS_URL if needed
createdb flowforge                      # tables are created on first boot
npm run dev                             # API on :4000, React dev server on :5173
```

Open **http://localhost:5173**.

### Try the webhook

Activate a workflow, copy its URL from the side panel, then:

```bash
curl -X POST http://localhost:4000/hooks/<token> \
  -H "content-type: application/json" \
  -d '{"firstName":"Jane","lastName":"Doe","email":"jane@example.com","plan":"pro"}'
# → 202 {"runId":"..."}
```

Watch the run appear live in the editor's **Runs** tab.

## Using data between steps

| Expression | Value |
| --- | --- |
| `{{trigger.body.email}}` | Field from the webhook body (or test-run payload) |
| `{{trigger.query.ref}}` | Query-string value on the webhook call |
| `{{trigger.firedAt}}` | When a schedule fired |
| `{{steps.httpRequest_1.status}}` | HTTP status from an earlier step |
| `{{steps.httpRequest_1.data.items[0].id}}` | Nested JSON, array indexes included |
| `{{steps.setData_1.name}}` | Value built in a Set Data step |

A field that is only one expression keeps its type (numbers stay numbers, objects stay objects). Expressions inside text are interpolated.

## API

All `/api` routes except auth need `Authorization: Bearer <token>`.

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/api/auth/register` · `/api/auth/login` | Get a JWT |
| `GET` | `/api/node-types` | Node definitions (drive the UI) |
| `GET` / `POST` | `/api/workflows` | List / create (optionally from a template) |
| `GET` / `PUT` / `DELETE` | `/api/workflows/:id` | Read (with validation problems) / save / delete |
| `POST` | `/api/workflows/:id/activate` | `{ "active": true }`, validated first |
| `POST` | `/api/workflows/:id/run` | Test run with `{ "payload": {...} }` |
| `GET` | `/api/workflows/:id/runs` | Recent runs |
| `GET` | `/api/runs/:runId` | Run with every step's status, attempts, output and error |
| `ANY` | `/hooks/:token` | Public webhook trigger (rate limited) |

## Tests

```bash
npm test                                   # unit tests
DATABASE_URL=postgres://… REDIS_URL=redis://… npm test   # + integration tests
```

- **Unit:** template engine, graph validation and traversal, every node type (including retryable vs. fail-fast HTTP errors against a local server)
- **Integration:** register → create → activate → webhook → worker → assert each step's output; delayed branch resumes; a failing step fails the run; users can't read each other's workflows

CI runs both on every push, with real Postgres and Redis containers.

## Project structure

```
server/
  src/
    engine/
      runner.js        start runs, process steps, retries, completion, schedules
      graph.js         validation + traversal (one trigger, tree shape)
      template.js      {{ }} expressions
      nodes/           one file per node type: fields, validate(), execute()
    routes/            auth, workflows, public webhooks
    store.js           all SQL
    worker.js          BullMQ worker
    realtime.js        Socket.IO rooms fed by Redis pub/sub
    index.js           boots as api | worker | all (PROCESS_ROLE)
  test/
client/
  src/
    pages/Editor.jsx   canvas, saving, test runs, live run view
    components/        FlowNode, Palette, SettingsPanel, RunsPanel
```

## Roadmap

- Merge/join nodes (wait for several branches)
- Encrypted credentials store for API keys used in HTTP steps
- Block private network targets in HTTP steps (SSRF protection) for multi-tenant hosting
- Per-workflow concurrency limits and run cancellation
- Loop over arrays ("for each" node)

## License

MIT
## Author

Built by **Prateek Haldar** · [GitHub](https://github.com/PTKL)
