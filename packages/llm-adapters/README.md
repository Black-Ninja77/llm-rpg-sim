# `@rpg-sim/llm-adapters`

Vendor-agnostic LLM integration & failsafe layer.
- **Owns:** OpenAI-compatible HTTP client (streaming & non-streaming), endpoint capability profiles, output normalizer, fallback protocols (`schema_json`, `delimited_text`), stable→volatile prompt builder, priority call queue, generation ID cancellation check, token estimator, Mock LLM for tests, and **no-LLM procedural generator**.
- **May depend on:** `@rpg-sim/content-schemas`.
- **Must NOT depend on:** `@rpg-sim/app`, `react`, `electron`, or `@rpg-sim/persistence`.
