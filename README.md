# Rive React Native (Nitro) data-binding thread-safety crash — repro + verified fixes

Minimal public reproduction of a native iOS crash in `@rive-app/react-native`
(the Nitro-based Rive wrapper), first seen in a production React Native app.
This repo contains the repro harness, the root-cause analysis, **two verified
fix variants** (shipped as patches to `@rive-app/react-native@0.4.11`), and a
separately discovered memory leak under remount churn.

## TL;DR

- **Crash:** `EXC_BAD_ACCESS` inside `rive::DataBindContainer::updateDataBinds`
  during `RiveView.tick()` on the main thread.
- **Root cause:** Nitro executes hybrid-object calls synchronously on the JS
  thread; the wrapper passes them straight into rive-runtime C++, which is
  single-threaded, while `RiveView`'s CADisplayLink advances the same state
  machines on the main thread. Concurrent mutation of the data-bind graph
  corrupts memory.
- **Not a Nitro bug:** a generic Nitro-only stress layer (HybridObject +
  HybridView hammering, stale refs, disposal churn) never crashes. Only the
  Rive data-binding path does.
- **Fixes:** confine all wrapper-initiated rive access to the main thread.
  Two variants below, both verified against a 10–25s time-to-crash baseline.

## Environment

- Expo `57.0.4`, React Native `0.86.0`, React `19.2.3`
- `@rive-app/react-native` `0.4.11`, `react-native-nitro-modules` `0.35.9`,
  `nitrogen` `0.35.9`
- RiveRuntime iOS pod `6.20.4` (prebuilt xcframework)
- Public Rive asset only: `assets/rive-public/rewards.riv` (the Rive
  data-binding demo). No private assets.
- Tested on iPhone 17 Pro simulator, Release configuration.

## Running the repro

```bash
bun install
bun run prebuild
bun run ios:release -- --device "iPhone 17 Pro"
bun run repro:crash 240        # terminate + relaunch + watch for a new .ips
```

`repro:crash` exits `0` printing `CRASH ...` when a new crash report appears,
or `1` with `NO_CRASH` after the timeout.

A fresh `bun install` gives the **unpatched** wrapper (crashes in ~10–25s once
the Rive views mount); apply one of the patches below to test a fix.

### What the harness does (`App.tsx`)

- Mounts 8 Rive views of the `rewards.riv` data-binding demo.
- Remounts the whole Rive tree every 240 ms (20 ms gap) via a changing `key`.
- Mutates live view-model properties every 16 ms (numbers, string, enum,
  color, trigger).
- Retains raw `ViewModelProperty` objects across remounts and keeps mutating
  the stale handles from a top-level interval.
- Runs a generic Nitro object/view stress layer as a control (this alone never
  crashes).

### Known pitfall: the "Loading rewards.riv…" wedge

Some launches wedge at `Loading rewards.riv...` forever: the 240 ms remount
cycle keeps recreating the component, restarting `useRiveFile` before it can
resolve. A wedged run exercises no Rive code and **can never crash** — treat
its `NO_CRASH` as meaningless. Check the on-screen status (`mounted=yes` and
visible Rive animation) before counting a run. To un-wedge a running instance:
tap **Startup on** (pauses the remount race, file loads, views mount), then
tap it again to resume the churn.

## The crash

Production/repro stack (identical):

```text
EXC_BAD_ACCESS / SIGSEGV (wild addresses)
rive::DataBindContextValue::applyToSource(rive::Core*, unsigned int, bool)
rive::DataBindContainer::updateDataBinds(bool)
rive::StateMachineInstance::tryChangeState()
rive::NestedArtboard::advanceComponent(float, rive::AdvanceFlags)
rive::StateMachineInstance::advanceAndApply(float)
RiveView.advance(delta:)
RiveView.tick()
```

Every captured `.ips` shows the same two-thread picture at crash time:

- **main thread**: `RiveCADisplayLink._tick()` → `RiveView.advance` →
  `updateDataBinds` → boom at a garbage pointer.
- **JS thread** (`com.facebook.react.runtime.JavaScript`): concurrently inside
  `-[RiveDataBindingViewModelInstance*Property setValue:]`, called from a
  Nitro `HybridViewModel*Property.value.setter`.

Unpatched, a fresh launch of this harness crashes in roughly **10–25 seconds**.

## Root cause

rive-runtime C++ is single-threaded by design. Two threads touch it here:

1. `RiveView` (inside the prebuilt RiveRuntime xcframework) advances state
   machines on the **main thread** via CADisplayLink.
2. Nitro hybrid methods execute synchronously on the **calling JS thread**,
   and the wrapper's property setters call straight into
   `rive::ViewModelInstance*Runtime` — no marshaling, no locking.

A JS-side `property.value = x` therefore mutates the data-bind dependency
graph while the main thread may be iterating it inside `updateDataBinds`.
That's a data race on non-thread-safe C++ → heap corruption → `EXC_BAD_ACCESS`
on a later advance.

The pre-Nitro versions of rive-react-native never crashed like this because
the old RN bridge dispatched every native call onto the main queue — the
serialization was implicit. The Nitro rewrite removed it without a
replacement.

### Secondary lifetime hazard (fixed by the same patches)

`RiveDataBindingViewModelInstanceProperty` (ObjC) holds a **raw**
`rive::ViewModelInstanceValueRuntime*` whose memory is owned by the instance
runtime, and the Nitro property wrappers did not retain the owning
`RiveDataBindingViewModel.Instance`. A JS-retained property could outlive its
instance and write through a dangling pointer. Both patches add an `owner`
reference to every hybrid property wrapper.

## Fix variants (patches on `@rive-app/react-native@0.4.11`, iOS only)

Both confine every wrapper-initiated rive call to the main thread via a helper
in `ios/BaseHybridViewModelProperty.swift`, covering: property
get/set/trigger, listener add/remove, property lookups on
`HybridViewModelInstance`, instance creation on `HybridViewModel` /
`HybridRiveFile`, state-machine inputs / text runs / bind / event listeners on
`HybridRiveView`, and `RiveReactNativeView.playIfNeeded` (which previously
hopped through an unstructured `Task` off-main).

Apply either patch from the repo root:

```bash
patch -p1 -d node_modules/@rive-app/react-native < patches/<file>.patch
bun run ios:release -- --device "iPhone 17 Pro"   # rebuild native
```

### Option 0 — everything `DispatchQueue.main.sync`

`patches/@rive-app+react-native+0.4.11.sync-fix.patch`

Every call blocks the JS thread until the main thread services it (runs inline
when already on main). Strongest semantics: strict read-after-write, natural
back-pressure under mutation storms. Cost: high-frequency writes couple JS
thread throughput to main-thread availability (µs when idle, up to a frame
when busy). Theoretical deadlock if anything ever makes the main thread block
on the JS thread synchronously — never observed in ~20+ min of hostile
stress.

**Verified:** 5 × 240 s runs, zero crashes, no deadlock.

### Option 1 — async writes, sync reads (recommended)

`patches/@rive-app+react-native+0.4.11.async-writes-fix.patch`

The hot write path — value setters, `trigger()`, image/artboard `set` — uses
`DispatchQueue.main.async` (inline when already on main), so writes never
block the JS thread. Reads, lookups, listeners, list structural ops, and the
throwing `RiveView` input APIs stay `main.sync`. Because the main queue is
serial FIFO, a sync read issued after an enqueued write still observes it —
read-after-write is preserved. Throwing APIs stay sync so "input not found"
errors still reach JS.

Trade-off vs option 0: no back-pressure (a pathological per-frame mutation
storm grows the main queue instead of throttling the writer).

**Verified:** 4 × 240 s runs plus ~16 min of additional mounted soak, zero
crashes; harness throughput roughly **3×** option 0 because the JS thread is
free-running.

### Option 2 — the proper upstream fix (not implemented here)

A command-queue design: JS-side calls append typed operations to a pending
buffer, the wrapper drains them on main right before each advance, and reads
come from a snapshot cache refreshed after each advance (via the existing
property listeners, since data-bound values also change _from_ the state
machine). Zero JS blocking, zero deadlock surface, one frame of read
staleness. Notably the RiveRuntime framework already ships `RiveCommandQueue`
headers, suggesting Rive is heading this way. Too large a rewrite for a
`node_modules` patch — this is what to ask for upstream.

## Separate finding: memory leak under remount churn → Hermes OOM

While soak-testing the fixes, a **different, pre-existing failure** appeared:
with the 240 ms remount cycle running, the process leaks roughly
**400 MB/min RSS** and aborts after ~10–16 minutes with a Hermes
`hermes::vm::GCBase::oom` fatal error on the JS thread.

Evidence this is unrelated to either fix:

- Growth rate is unchanged with the stale-property write flood disabled
  (~385 vs ~405 MB/min) — so it is **not** option 1's async queue growing.
- The option-0 (fully synchronous, back-pressured) build OOM'd the same way
  after a ~16 minute soak.
- The OOM crash report shows ~32,000 CoreAnimation regions (~500 MB) —
  view/layer accumulation, pointing at leaked views under mount/unmount churn.
- Growth correlates with the Rive view remount cycle; an unpatched build
  crashes from the race within seconds of mounting, far too fast to observe
  the leak, so no unpatched baseline is possible.

This needs its own investigation (Instruments allocations/layer profiling per
remount cycle). Remount-heavy production apps would hit it slowly rather than
in minutes.

## Repo layout

```text
App.tsx                    stress harness + on-screen toggles
scripts/reproCrash.sh      terminate → launch → watch DiagnosticReports
modules/nitro-repro        generic Nitro HybridObject/HybridView control stress
assets/rive-public/        rewards.riv (public Rive data-binding demo)
patches/                   option 0 and option 1 patches for the wrapper
```
