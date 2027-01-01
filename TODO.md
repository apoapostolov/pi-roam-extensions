# Todos (11/12)

- [x] Scaffold packages/humanizer (package.json, plugin.json, plugin.ts, tsconfig, biome)
- [x] Read the voice-gate Python engine in full (sanitize, mechanics, rules, context/exception policy)
- [x] Port engine to TS: sanitize.ts, mechanics.ts, words.ts, rules.ts + rules tests
- [x] contract.ts, messages.ts, tool-copy.ts: tools kind + settings kind
- [x] tools.ts: check + plan
- [x] worker.ts (switchedTools + standing section), server.ts (switches + settings), web.tsx (settings page)
- [x] Tests: worker (testHarness), server (kindServer), settings page (componentPage), parity goldens
- [x] README.md, CHANGELOG.md, docs/patterns.md; AGENTS.md ingest row; root README row
- [x] Run format, check, test, test:page
- [x] Hemmingway rewrite tool with the Hemmingway key in global settings (Pi vault), consent before spending
  - Description: A `rewrite` tool over the Hemmingway writing model (hemmingway-1, thinking off, one call per text). The API key is a secret in Pi's vault (pi.secrets), never a file; the settings face records it as a vault reference like GenUI's Unsplash key. A paid network call: the kind declares policy.restrict.runs and the tool asks a person for consent before each run, and reports its cost. From Apo, 2026-12-30.
- [ ] Vale tool over the session's vale (policy.restrict.runs + approval per call)
  - Description: Decided in the 0.1.0 grill: a `vale` tool that runs the session's own Vale through api.env. Needs: which style pack (the repo's .vale.ini, or the VoiceGate pack written to a temp folder on the session's machine), an approval per call (or a recorded yes for the same vale binary), and a kind declaring policy.restrict.runs so an admin can allow/deny vale.
- [x] 0.2.0: em dash default off; settings v2 (families off + file exceptions) with migrate; cap 20 findings with total; generator/sync; AGENTS.md checklist line
