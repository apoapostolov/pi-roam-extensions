# Changelog

## [1.0.0]

- First release of Decision API: classifier (decision) providers (TypeSafe Jev, OpenRouter, OpenCode Go, OpenCode Zen, Gemini
  Decisions, OpenAI Decisions, Cloudflare Workers AI, Vercel AI Gateway, Baseten, custom System One endpoints), provider
  presets with bundled classifier models and live catalog refresh where offered (TypeSafe, OpenRouter, Gemini).
- Provider things keep their keys in Pi's vault (write-only; only the ending is shown), declare device-policy runs by URL,
  clear the key when the endpoint changes, and are people-only for key and endpoint methods.
- Decision Settings: Provider and Classifier model dropdowns (only classifier models of keyed providers), request timeout
  with Jev response expectations, configured provider list with Open and Edit actions, and an Add provider sheet whose
  title is the provider's name and whose button reads Add/Edit as appropriate.
- Provider Settings: Preset, API key and endpoint rows, Save endpoint below the endpoint line, Refresh models on the
  Classifier models heading row, and Test model with a green success state showing its latency.
- The `Classifiers` API (`apo.decision.classifiers`, exported as `Classifiers` from `./contract`): `models()`,
  `selected()` and `classify()` for typed choice/score/bool questions with optional images and media, available to server
  facets and session workers.
