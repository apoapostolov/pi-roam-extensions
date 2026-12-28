# Changelog

## [1.0.2]

- Fixes automatic idle compaction in conversations that already have a compaction summary in their history. Durable
  moves the post-compaction baseline system prompt to the front of the next request, while `beforeCompact`'s messages
  keep it at its transcript position; the warm-summary coverage check now accounts for that move instead of declining
  the compaction as having nothing to compact.

## [1.0.1]

- Fixes automatic idle compaction timing: a conversation whose context reaches the configured auto-compact percentage
  now starts compaction right after the answering run, while the prompt cache is still warm, instead of waiting for
  the timer's cache-expiry deadline. Below the threshold, the timer still waits until shortly before the cache expires.

## [1.0.0]

- First release: migrates Hermes idle-compact's cache-warm background compaction to Pi Roam.
- Arms a durable timer before the prompt cache expires, gates idle conversations at a configurable percentage of the
  model's context window (default 60%), and supplies warm summaries through Durable's `beforeCompact` hook; records
  spend and savings in the conversation's ledger and `apo.idle-compact.state` document.
- Adds a Settings page (`apo.idle-compact.settings`) for automatic idle compaction on/off and the auto-compact
  percentage.
- Adds compact status and savings rows plus a full-width outline **Compact now** button to the context figure's
  popover in the composer footer.
