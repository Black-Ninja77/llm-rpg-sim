# `@rpg-sim/card-importer`

SillyTavern PNG & JSON character card importer.
- **Owns:** PNG `tEXt` (`chara`) chunk reader, V2 JSON parser, hidden original copy preservation, `mes_example` & post-history instruction retention, lorebook extraction, `{{user}}`/`{{char}}` macro resolution, user-control instruction flagging, and Magic Wand diff helper.
- **May depend on:** `@rpg-sim/content-schemas`.
- **Must NOT depend on:** `@rpg-sim/app`, `react`, `electron`, `@rpg-sim/sim-core`, or `@rpg-sim/persistence`.
