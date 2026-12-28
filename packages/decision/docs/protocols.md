# Protocol notes for contributors

Each provider preset names one protocol adapter in `protocols/`:

- **System One** (`system-one.ts`): TypeSafe Jev, OpenCode Go/Zen, Vercel AI Gateway, Baseten and custom endpoints.
  `POST <base>/systemone` with `{ model, state, questions }`, our `bool` sent as `noul`. Images ride as `assets`
  referenced from the state (with TypeSafe's `TypeSafe-Danger-Zone-Images: true` opt-in header where the preset sets
  `sendImageOptInHeader`). TypeSafe lists its models at `GET <base>/models`.
- **OpenRouter Decisions** (`openrouter.ts`): `POST <base>/decisions` with the System One shape; images ride as
  `image_url` parts before the state; a `refusal` answer fails the call as `refused`; `usage.cost` is kept as
  `costUsd`; the catalog is `GET <base>/models?output_modalities=decisions` (modalities, context, price).
- **OpenAI Decisions** (`openai-decisions.ts`): `POST <base>/decisions` with `{ model, input, questions }`;
  questions are an array of `predicate` (our `bool`, gloss appended to instructions), `choice` (`choices` as
  value/description objects) and `score` (`levels` as label/description objects); answers come as an array keyed by
  `name`; images are `input_image` parts; 504 is not retried. Only `gpt-6-luna` is supported.
- **Gemini Decisions** (`gemini-decisions.ts`): `POST <base>/decisions` with `x-goog-api-key`; the input is text or
  text plus `image`/`audio`/`video`/`document` blocks (`data`, `mime_type`, optional `resolution`); our `bool`
  goes as `noul` with `true_description`/`false_description`; question keys must be 1–64 letters, digits, `_` or
  `-`; choices and scores need at least 2 options/levels; usage counts `total_input_tokens`.
- **Cloudflare Workers AI** (`cloudflare-system-one.ts`): `POST <base>/accounts/<accountId>/ai/run` with
  `{ model, input: { state, questions } }`; Clef models take images as data URLs in `images`, other models take
  System One `assets`; the response is Workers AI's `{ success, result }` envelope (third-party models add a
  `state: "Completed"` run record).

Request, retry, timeout and error-kind rules live in `protocols/http.ts`; shared answer/probability validation,
System One question/answer translation, usage parsing and bundled model helpers live in `protocols/shared.ts`.
Provider presets, default endpoints and bundled classifier catalogs are in `protocols/presets.ts` and
`protocols/models.ts`. Model catalogs are classifier-only by construction; bundled catalogs come from provider docs
and the installed pi-ai 1.12 provider data (December 2026).
