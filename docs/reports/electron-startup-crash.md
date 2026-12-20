# Electron Startup Crash Report

## Summary

The Windows desktop executable terminates with `0xC0000005` (access violation) before the application's `app.whenReady()` callback. The user reported a dialog whose instruction address referenced `0x0000000000000008`, which is consistent with a null/near-null read. The changing instruction address is expected across builds and does not identify a module by itself.

## Reproduction

- OS: Windows 10 Pro, build 19045.6466 (environment report)
- Packaged launch: `packages/app/release/win-unpacked/LLM RPG Simulation.exe`
- Dev launch: `npm run desktop:run --workspace=@rpg-sim/app`
- Exit: `3221225477` / `0xC0000005`
- Electron 45.8.2 / Chromium 156: failed before `app.whenReady()`.
- Electron 42.11.18 / Chromium 148: same failure boundary.
- Electron 42.11.18 dev launch (`npm run desktop:run --workspace=@rpg-sim/app`): same `3221225477` exit before app startup.
- GPU acceleration, GPU compositing, Vulkan, and Skia renderer disabled: no change.

## Evidence

Startup instrumentation appends to `%TEMP%\llm-rpg-simulation-electron-startup.log`. On both packaged versions, the last entry was the initial runtime version line; no `app ready`, window creation, or renderer document entry was written. The dev executable reproduced the same exit. No matching Application Error event or app-specific crash dump was found by the available environment queries. Video controller inventory was denied, so graphics/driver details are unknown.

## Assessment

The failure occurs during native Electron/Chromium initialization, before application window, preload, or renderer code. It is not attributable to a specific DLL from available evidence. Since multiple Electron major versions fail identically, the host Windows runtime, injected security/overlay software, or driver/runtime state is more likely than a version-specific app bug, but this remains unproven.

## Next diagnostic step

On the user's Windows account, inspect Reliability Monitor or Event Viewer for the failing module and exception offset at the crash timestamp. If absent, configure Windows Error Reporting LocalDumps for `LLM RPG Simulation.exe` and reproduce once. The faulting module and stack are needed to distinguish Chromium, a graphics/runtime dependency, and third-party injection.

## Current mitigations

- GPU/Vulkan/Skia paths disabled.
- Startup log added for managed exceptions, renderer exits, and child-process exits (these cannot capture a crash before Electron reaches the JS entry point).
- Electron version comparison performed; both versions fail at the same pre-app boundary.
