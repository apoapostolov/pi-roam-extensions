# Decision API

Decision API adds classifier (decision) providers to Pi, selects the classifier model other plugins use, and gives plugins one API
to call it — classifier models only, never chat models. Decision models answer typed questions about a state with
calibrated probabilities instead of text: a yes/no probability (`bool`, wire `noul` or `predicate`), a choice among
labelled options, or a score on a rubric. Add a provider with its key and endpoint, pick its classifier model on the
Decision API Settings page, and call `Classifiers.classify` from a server facet or a session's worker.

## Screenshots

![The Decision API Settings page in Global Settings: the Classifier model row noting there is no classifier model yet, Request timeout 10000 ms with Save, and the Providers list with Add provider](docs/screenshot-settings.png)

![The Add provider sheet: TypeSafe Jev with its description, the Provider dropdown, a masked API key, the endpoint https://api.typesafe.ai/v1/ and the Add button](docs/screenshot-add-provider.png)

## What it adds

- **Classifier providers** (kind `apo.decision.provider`): one configuration thing per provider — its preset, endpoint,
  API key in Pi's vault (Secrets, bound to the thing), classifier model catalog and last error. Made by a person from
  **+ New → Decision provider**, with a built-in preset or a custom System One endpoint. Keys and endpoint methods are
  people-only: agents never receive them. Changing the endpoint removes the saved key. The kind declares device-policy
  runs (`allow`/`deny` by URL), so an admin can restrict the endpoints providers call.
- **The Decision settings** (kind `apo.decision.settings`, seeded in Pi as **Decision API**): the selected classifier
  model and the request timeout. Only classifier models of providers that have their key are offered; the selected
  choice is validated on the server against the provider's classifier catalog. Read shows it to anyone, Edit changes
  it (people Editor, agents Admin).
- **The `Classifiers` API** (`apo.decision.classifiers`, exported as `Classifiers` from the package's contract):
  `models()` lists every configured provider's classifier models, `selected()` answers the selected model, and
  `classify()` asks the selected model — or the `model` named in the call — typed questions about a state, with
  optional images and media. Served on the server with keys read there only; callable from server facets and from
  session workers through Chord.

## Provider presets

| Preset | Protocol | Default endpoint | Authentication | Classifier models |
| --- | --- | --- | --- | --- |
| TypeSafe Jev | System One | `https://api.typesafe.ai/v1/` | Bearer key | Jev 1.16, 1.14, 1.13, `jev-latest`, `jev-preview` (live `GET /v1/models`) |
| OpenRouter | OpenRouter Decisions | `https://openrouter.ai/api/v1` | Bearer key | every Decisions model OpenRouter serves (live `GET /models?output_modalities=decisions`) |
| OpenCode Go | System One | `https://opencode.ai/inference/go/systemone/v1` | Bearer key | `jev-1.16`, `jev-1.14`, `gemini-decision-2`, `gemini-decision-1`, `gpt-6-luna-decision` |
| OpenCode Zen | System One | `https://opencode.ai/inference/systemone/v1` | Bearer key | the OpenCode Go list plus `jev-1.13` and `jev-1.13-free` |
| Gemini Decisions | Gemini Decisions | `https://generativelanguage.googleapis.com/v1beta` | `x-goog-api-key` | `gemini-decision-2`, `gemini-decision-1` (text, images, audio, video, PDF) |
| OpenAI Decisions | OpenAI Decisions | `https://api.openai.com/v1` | Bearer key | `gpt-6-luna` (up to 400 questions, images, prompt caching) |
| Cloudflare Workers AI | Workers AI System One | `https://api.cloudflare.com/client/v4` + account id | Bearer token | Clef, Clef 2, Clef Flash, Clef Omni, Jev, Jev 1.14 |
| Vercel AI Gateway | System One | `https://ai-gateway.vercel.sh/typesafe/v1` | Bearer key | 30 bundled decision models |
| Baseten | System One | `https://inference.baseten.co/v1` | Bearer key | 5 bundled decision models |
| Custom System One | System One | your http(s) base URL + `/systemone` | optional Bearer key | model ids you add yourself (Laya, Kev, simple-jev, a gateway) |

Every provider refreshes its classifier catalog: where it has a live catalog (OpenRouter, TypeSafe, Gemini) that
answers, else the preset's bundled classifier list stays. The provider's Settings page lists the classifier models and
can test one against the provider's endpoint.

## Install and set up

```sh
pi-roam plugin install npm:@apoapostolov/pi-roam-decision
```

Or install from a checkout of this repository (see the root README). After updating the source, run Apply on the
Plugins page (or call `pi__control__plugins__apply({})`).

Requires Pi Roam `^1.12.0` (1.12.0 or newer).

1. Open **Settings → Things → Decision API** (or Settings → + New → Decision provider).
2. Press **Add provider** (also under Settings → + New → Decision API provider): pick a preset, paste its **API key**,
   and confirm or change its endpoint (and Cloudflare's account id). The sheet's title is the provider's name and its
   button reads **Add**; the key goes straight into Pi's vault and the provider opens its Settings page, where the key
   can be changed or removed, the endpoint saved, the catalog refreshed and a classifier model tested. A provider row's
   **Edit** action reopens the connection and key in an **Edit** sheet.
3. Back on the **Decision API** Settings page, pick the **Provider** and then its **Classifier model** in the two
   dropdowns, and optionally change the request timeout (default 10 000 ms, 500–120 000 ms).
4. Other plugins call `Classifiers.classify`.

## Calling classifiers from another plugin

Import the remote contract from `@apoapostolov/pi-roam-decision/contract` (add the package as a dependency pinned to a
version; the Decision plugin must also be installed in the Pi):

```ts
import { Classifiers } from "@apoapostolov/pi-roam-decision/contract";

// In a worker tool (inside a Chord scope, as GenUI's photo search does):
const result = await chord(async (ctx) => {
  const api = await ctx.get(Classifiers, {});
  return await api.classify(
    {
      state: { title: "Checkout returns HTTP 500", body: "It happens in every region." },
      questions: {
        urgent: { type: "bool", instructions: "Is this urgent?", criteria: { true: "Needs action today.", false: "Can wait." } },
        team: { type: "choice", instructions: "Which team owns it?", criteria: { billing: "Payments.", tech: "Product." } },
        severity: { type: "score", instructions: "How severe?", criteria: ["Low", "Medium", "High"] },
      },
    },
    ctx,
  );
}, context);

if (result.stopReason !== "stop") return result.errorMessage; // a provider's error is no throw
const urgent = result.answers.urgent; // { type: "bool", probability }
```

In a server facet: `const api = await ctx.get(Classifiers, {}); const result = await api.classify(input, ctx);`.

- **Questions** (`questions`, by id): `{ type: "choice", instructions, criteria: { [label]: meaning } }`,
  `{ type: "score", instructions, criteria: [lowest, …, highest] }` or
  `{ type: "bool", instructions, criteria: { true: meaning, false: meaning } }`. One call answers every question
  against the same state; a question never sees another's answer.
- **Input**: `state` is a string or any JSON value; `images` are `{ type: "image", data: base64, mimeType }` blocks
  (up to 16); `media` are `{ type: "document" | "audio" | "video", data, mimeType, resolution? }` blocks (up to 8, read
  by Gemini Decision models and models whose catalog lists that input). `model` names an explicit provider and model;
  without it the selected model is used; `timeoutMs` overrides the setting for one call.
- **Answer** (`ClassifierResult`): `provider`, `providerName`, `protocol`, `model` (the model that answered),
  `answers` (by id: a choice with `probabilities` and `confidence`, a score with `confidence`, a bool with
  `probability`), `usage` (`inputTokens`, `outputTokens`, `costUsd` when known), `latencyMs`, `stopReason`
  (`"stop"`, `"error"` or `"aborted"`), `errorKind`, `errorMessage`, `responseId`, `timestamp`.
- **Errors** are results: check `stopReason`. `errorKind` is one of `no-model-selected`, `selection-invalid`,
  `unknown-model`, `provider-not-ready`, `invalid-request`, `unauthorized`, `out-of-credits`, `rate-limited`,
  `timeout`, `aborted`, `request-too-large`, `media-unsupported`, `refused`, `unreadable-response`,
  `answer-mismatch` or `request-failed`.
- **`models()`** lists classifier models of every configured provider: `{ provider, providerName, protocol, model,
  name, input, contextWindow, maxQuestions, maxChoices, maxLevels, pricePerMTok, free, ready }`; `query` filters by
  provider or model (words as prefixes), `input` keeps models that read that kind. **`selected()`** answers
  `{ provider, model, timeoutMs }` (empty strings when nothing is selected).
- **Limits and retries**: question counts, choice counts and score levels are checked against the model's catalog
  before sending; one retry on 429/5xx while the deadline allows (OpenAI's 504 is not retried); aborts from the call's
  context end the request. Cost is computed from the model's price per million input tokens, or taken from the
  provider's own reported cost (OpenRouter).

## What it connects to

Each provider talks only to the endpoint you give it, with the key saved for that provider:

- TypeSafe: `POST https://api.typesafe.ai/v1/systemone`, `GET https://api.typesafe.ai/v1/models`
- OpenRouter: `POST https://openrouter.ai/api/v1/decisions`, `GET https://openrouter.ai/api/v1/models?output_modalities=decisions`
- OpenCode Go: `POST https://opencode.ai/inference/go/systemone/v1/systemone`
- OpenCode Zen: `POST https://opencode.ai/inference/systemone/v1/systemone`
- Gemini: `POST https://generativelanguage.googleapis.com/v1beta/decisions`, `GET https://generativelanguage.googleapis.com/v1beta/models`
- OpenAI: `POST https://api.openai.com/v1/decisions`
- Cloudflare Workers AI: `POST https://api.cloudflare.com/client/v4/accounts/<accountId>/ai/run`
- Vercel AI Gateway: `POST https://ai-gateway.vercel.sh/typesafe/v1/systemone`
- Baseten: `POST https://inference.baseten.co/v1/systemone`
- Custom System One: `POST <your base URL>/systemone`

The state, questions, images and media of a call are sent to the chosen provider; only send what you may share with
it. Calls may be billed to your account with that provider — prices shown in Settings come from the provider's
catalog or docs and can change; check the provider's pricing. Keys live in Pi's vault and are resolved on the server
for each request: they never appear in results, state, logs or the page. No telemetry is sent anywhere else.

## Development

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
npm run test:page
```

`npm run test:page` runs the component tests in Chromium and needs `CHROMIUM_BIN` when the browser is not found by
itself. Provider protocol notes for contributors live in `docs/protocols.md`.
