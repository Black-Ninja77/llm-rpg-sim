# `@rpg-sim/app`

Desktop & browser UI shell (React + Vite + TypeScript + Electron wrapper).
- **Owns:** Play screen, abstracted top-down scene view, left-click info panels, right-click context menus, inline decision cards, editable drafts, World Graph & Observer Mode, Card Library, Saves branch tree, World Builder, Settings, Prompt Inspector & Debug tools, OS keychain bridge, Electron Windows packaging.
- **May depend on:** all other `@rpg-sim/*` workspace packages.
- **Must NOT:** mutate world state outside `sim-core` commands/transactions.
