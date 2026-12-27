# node-red-contrib-popnow

Official [Node-RED](https://nodered.org) nodes for the [PopNow API](https://popnow.ai) — generate AI video, images, music, speech, and chat in your Node-RED flows with direct pay-as-you-go USD API balance billing (failed tasks are refunded automatically).

## Installation

Install from the Node-RED Palette Manager or via npm in your Node-RED user directory (`~/.node-red`):

```bash
npm install node-red-contrib-popnow
```

## Nodes Included

- **PopNow Config (`popnow-config`)**: Stores your encrypted `POPNOW_API_KEY` (or falls back to the `POPNOW_API_KEY` environment variable) and API base URL (`https://api.popnow.ai`).
- **PopNow (`popnow`)**: Executes PopNow API operations:
  - `generate`: Creates an async task (`POST /api/v1/jobs/createTask`) with optional `Idempotency-Key` and polls `GET /api/v1/jobs/recordInfo` until completion (`succeeded`, `failed`, or `expired`).
  - `quote`: Requests an exact USD cost quote via `POST /api/v1/jobs/quote`.
  - `createTask`: Submits a task without waiting.
  - `getTask`: Fetches task status and output via `GET /api/v1/jobs/recordInfo`.
  - `listModels`: Lists catalog models via `GET /api/v1/models`.
  - `getUsage`: Checks USD API usage and remaining balance via `GET /api/v1/usage`.
  - `chat`: Runs OpenAI-compatible chat completions via `POST /v1/chat/completions`.

## Message Overrides

| Field | Purpose |
| --- | --- |
| `msg.operation` | Override configured operation (`generate`, `quote`, `createTask`, `getTask`, `listModels`, `getUsage`, `chat`) |
| `msg.model` | Model ID (e.g., `alibaba/z-image-turbo/text-to-image`, `kling/3.0/text-to-video`, `anthropic/claude-haiku-5.5/chat`) |
| `msg.input` | Model input object (falls back to `msg.payload` if object, or `{ prompt: msg.payload }` if string) |
| `msg.taskId` | Task ID for `getTask` |
| `msg.idempotencyKey` | Optional `Idempotency-Key` header for `createTask` / `generate` |
| `msg.maxChargeUsd` | Optional exact decimal USD cap for `quote` |
| `msg.messages` | Chat messages array for `chat` |

## Documentation & License

- API Docs: https://popnow.ai/docs
- Support: support@popnow.ai
- License: MIT (`PopNow AI, LLC`)
