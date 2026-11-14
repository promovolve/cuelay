# Cuelay Protocol Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the hardened SIMID protocol library (creative side) and a fake player, then use them to find out which SIMID requests the IMA HTML5 SDK actually honours.

**Architecture:** A single Vite + TypeScript package. `src/protocol/` holds the transport-agnostic `SimidSession` (an explicit state machine that answers every inbound request exactly once), a typed message map with validators, and a `FakePlayer` that drives a session in tests and, later, in the editor preview. `probe/` is a manual test page: a real IMA HTML5 player loads a SIMID creative built on `SimidSession`, and the creative tries each request and reports what happened.

**Tech Stack:** TypeScript (strict), Vite, Vitest, `@vitejs/plugin-basic-ssl` (dev only, for HTTPS on the probe). The protocol code has zero runtime dependencies.

**Spec:** `docs/superpowers/specs/2026-11-14-cuelay-design.md` (§4 Constraints, §6.3 Protocol library, §6.5 Stack)

This is plan 1 of 4. Later plans, each written after the previous one ships: **2. runtime** (renderer, `start ≤ t < end` visibility, Player-track events + fallbacks, question card with a stub send), **3. VAST** (snapshot/unwrap, static Inline export, bundle), **4. editor**. Plan 2's Player track depends on the gate in Task 5.

## Global Constraints

- Runtime + protocol: plain TS, **zero dependencies**, one small bundle, no lazy-loaded chunks.
- Target player: **Google IMA HTML5 SDK, desktop and mobile web**. Other players are out of scope.
- **Static only:** nothing here needs a Cuelay server.
- Wire format (SIMID 1.x, matches `~/pj-simid-client` and the IAB reference `simid_protocol.js`): envelope `{ sessionId: string, messageId: number, timestamp: number, type: string, args: object }`, posted as a `JSON.stringify` string. The first message is `createSession` from the creative. Replies are `type: 'resolve'` with `args: { messageId: <id being answered>, value }` or `type: 'reject'` with `args: { messageId, value: { errorCode, message } }`. Every other type carries the prefix `SIMID:` (`SIMID:Player:init`, `SIMID:Creative:requestPause`, …). `messageId` is a counter per sender, starting at 0.
- The spec's §6.3 list of five failures in the old `SimidClient.ts` must not happen again. Each one is tied to a test below.
- Error codes: the creative rejects with `1100` (unspecified creative error) and the fake player refuses with `1200` (unspecified player error). Check both against the SIMID spec's error-code table in Task 1 and fix the constants there if they differ.

## Review Focus

1. **Foreign `postMessage` traffic** (IMA and other page scripts post non-SIMID objects and strings into the same window): ignored silently, never thrown. Covered in Task 2 (`ignores garbage`).
2. **A player sends `init` with missing or wrongly typed fields** (for example `navigationSupport: true` as the old typings had it, or `adParameters` as an object): normalized to conservative defaults, and init is still resolved. Covered in Task 1 (`normalizeInit`) and Task 4 (`odd init still resolves`).
3. **The player never answers a creative request:** the result is `{ ok: false, message: 'timeout' }` and no timer is left behind. Covered in Task 3.
4. **The ad stops while requests are pending:** pending requests settle, no timers or listeners remain, and nothing is posted after the stop. Covered in Task 3 (`stop settles pending`) and Task 4.
5. **A user callback throws** (an init handler parsing non-JSON AdParameters, or an event listener with a bug): the player still gets exactly one answer, and the session keeps working. Covered in Task 2.

---

### Task 1: Scaffold + message map and validators

**Files:**
- Create: `package.json`, `tsconfig.json`, `vite.config.ts`, `.gitignore`
- Create: `src/protocol/messages.ts`
- Test: `src/protocol/messages.test.ts`

**Interfaces:**
- Produces (all in `src/protocol/messages.ts`):
  - `PREFIX = 'SIMID:'`, `CREATIVE_ERROR = 1100`, `PLAYER_ERROR = 1200`
  - `type Envelope = { sessionId: string; messageId: number; timestamp: number; type: string; args: Record<string, unknown> }`
  - `parseEnvelope(data: unknown): Envelope | undefined`: accepts a JSON string **or** a plain object. Requires a string `sessionId`, a finite number `messageId` and a string `type`; `args` defaults to `{}`. Returns undefined for anything else and never throws.
  - `type Dimensions = { x: number; y: number; width: number; height: number }`
  - `type EnvironmentData = { videoDimensions: Dimensions; creativeDimensions: Dimensions; fullscreen: boolean; fullscreenAllowed: boolean; variableDurationAllowed: boolean; skippableState: 'playerHandles' | 'adHandles' | 'notSkippable'; navigationSupport: 'playerHandles' | 'adHandles' | 'notSupported'; version: string; muted: boolean; volume: number }`
  - `type InitArgs = { environmentData: EnvironmentData; creativeData: { adParameters: string; clickThruUrl?: string } }`
  - `type MediaState = { currentSrc: string; currentTime: number; duration: number; muted: boolean; paused: boolean; volume: number; fullscreen: boolean }`
  - `normalizeInit(args: unknown): InitArgs`: never fails. Missing or wrongly typed fields fall back to: dimensions `{0,0,0,0}`, booleans `false`, `volume 1`, `version ''`, `skippableState 'notSkippable'`, `navigationSupport 'notSupported'`. `adParameters` stays as given if it is a string, is `JSON.stringify`'d if it is another non-null value, and is `''` if missing. `clickThruUrl` is kept only if `isHttpUrl`.
  - `type PlayerRequest = 'Player:init' | 'Player:startCreative' | 'Player:adSkipped' | 'Player:adStopped' | 'Player:fatalError' | 'Player:resize'` (the player expects an answer to each)
  - `type PlayerNotification = 'Player:log' | 'Player:appBackgrounded' | 'Player:appForegrounded' | 'Media:timeupdate' | 'Media:durationchange' | 'Media:ended' | 'Media:error' | 'Media:pause' | 'Media:play' | 'Media:playing' | 'Media:seeked' | 'Media:seeking' | 'Media:stalled' | 'Media:volumechange'`
  - `type InboundPayload`: maps every `PlayerRequest | PlayerNotification` to its payload: `'Media:timeupdate': { currentTime: number }`, `'Media:durationchange': { duration: number }`, `'Media:volumechange': { volume: number; muted: boolean }`, `'Media:error': { error: number; message: string }`, `'Player:log': { message: string }`, `'Player:resize': { videoDimensions: Dimensions; creativeDimensions: Dimensions; fullscreen: boolean }`, `'Player:adStopped': { code: number }`, `'Player:fatalError': { errorCode: number; errorMessage: string }`, `'Player:init': InitArgs`, others `{}`.
  - `inbound: { [K in keyof InboundPayload]: (args: Record<string, unknown>) => InboundPayload[K] | undefined }`: undefined means the payload is invalid. `'Player:init'` is `normalizeInit` and never returns undefined.
  - `type CreativeRequestArgs`: `'Creative:clickThru': { x: number; y: number; playerHandles: boolean; url?: string }`, `'Creative:getMediaState': {}`, `'Creative:requestChangeAdDuration': { duration: number }`, `'Creative:requestChangeVolume': { volume: number; muted: boolean }`, `'Creative:requestFullscreen' | 'Creative:requestExitFullscreen' | 'Creative:requestPause' | 'Creative:requestPlay' | 'Creative:requestSkip' | 'Creative:requestStop': {}`, `'Creative:requestNavigation': { uri: string }`, `'Creative:requestResize': { videoDimensions: Dimensions; creativeDimensions: Dimensions; fullscreen: boolean }`, `'Creative:reportTracking': { trackingUrls: string[] }`, `'Creative:fatalError': { errorCode: number; errorMessage: string }`
  - `type CreativeRequest = keyof CreativeRequestArgs`
  - `isHttpUrl(s: unknown): s is string`: true only for strings that `new URL()` parses with protocol `http:` or `https:`.

- [ ] **Step 1: Scaffold.** `npm init -y`, set `"type": "module"`, `"private": true`, scripts `"dev": "vite"`, `"test": "vitest run"`, `"typecheck": "tsc --noEmit"`. `npm i -D typescript vite vitest @vitejs/plugin-basic-ssl` (current versions). `tsconfig.json`: `strict`, `target ES2022`, `module ESNext`, `moduleResolution bundler`, `lib ["ES2022","DOM"]`, `noEmit`, include `src`, `probe`. `vite.config.ts`: `plugins: [basicSsl()]`, `server: { cors: true }`, `test: { environment: 'node' }`. `.gitignore`: `node_modules`, `dist`, `.DS_Store`, `.idea`.

- [ ] **Step 2: Write the failing tests** in `src/protocol/messages.test.ts`:

```ts
const env = { sessionId: 's', messageId: 3, timestamp: 1, type: 'SIMID:Player:log', args: { message: 'x' } };
test('parseEnvelope', () => {
  expect(parseEnvelope(JSON.stringify(env))).toEqual(env);
  expect(parseEnvelope(env)).toEqual(env);
  expect(parseEnvelope({ ...env, args: undefined })?.args).toEqual({});
  for (const bad of ['not json', '{', 42, null, {}, { ...env, messageId: '3' }, { ...env, sessionId: 1 }])
    expect(parseEnvelope(bad)).toBeUndefined();
});
test('normalizeInit defaults', () => {
  const i = normalizeInit({});
  expect(i.creativeData.adParameters).toBe('');
  expect(i.environmentData.videoDimensions).toEqual({ x: 0, y: 0, width: 0, height: 0 });
  expect(i.environmentData).toMatchObject({ fullscreenAllowed: false, variableDurationAllowed: false,
    navigationSupport: 'notSupported', skippableState: 'notSkippable', volume: 1, muted: false });
});
test('normalizeInit odd input', () => {
  const i = normalizeInit({ environmentData: { navigationSupport: true, volume: 'loud' },
    creativeData: { adParameters: { a: 1 }, clickThruUrl: 'javascript:alert(1)' } });
  expect(i.environmentData.navigationSupport).toBe('notSupported');
  expect(i.environmentData.volume).toBe(1);
  expect(i.creativeData.adParameters).toBe('{"a":1}');
  expect(i.creativeData.clickThruUrl).toBeUndefined();
});
test('timeupdate is exact, not rounded', () => {
  expect(inbound['Media:timeupdate']({ currentTime: 12.34 })).toEqual({ currentTime: 12.34 });
  expect(inbound['Media:timeupdate']({ currentTime: 'x' })).toBeUndefined();
});
test('isHttpUrl', () => {
  expect(isHttpUrl('https://a.b/c')).toBe(true);
  expect(isHttpUrl('http://x')).toBe(true);
  for (const bad of ['javascript:alert(1)', 'data:text/html,x', '', 'nope', 42]) expect(isHttpUrl(bad)).toBe(false);
});
```

- [ ] **Step 3: Run** `npx vitest run src/protocol/messages.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 4: Implement `src/protocol/messages.ts`** with the Interfaces above. Read the SIMID 1.x spec's message and error-code tables once and correct any name or code above that disagrees. Record each correction in the commit message.
- [ ] **Step 5: Run** `npm test && npm run typecheck`. Expected: PASS, no type errors.
- [ ] **Step 6: Commit.** First commit of the repo, so include the spec: `git add .gitignore package.json package-lock.json tsconfig.json vite.config.ts src docs && git commit -m "feat(protocol): message map and validators"`

---

### Task 2: `SimidSession`: handshake, state machine, answering player requests

**Files:**
- Create: `src/protocol/session.ts`
- Test: `src/protocol/session.test.ts`

**Interfaces:**
- Consumes: everything from Task 1.
- Produces (in `src/protocol/session.ts`):
  - `type SessionState = 'idle' | 'session' | 'initialized' | 'started' | 'stopped'`
  - `type SessionOptions = { post: (data: string) => void; expectedSource?: unknown; requestTimeoutMs?: number /* 5000 */; handlerTimeoutMs?: number /* 1000 */; onDispose?: () => void }`
  - `type SessionHandlers = { init?: (args: InitArgs) => void | Promise<void>; startCreative?: () => void | Promise<void> }`
  - `class SimidSession { constructor(opts: SessionOptions, handlers?: SessionHandlers); readonly state: SessionState; readonly env: InitArgs | undefined; start(): Promise<RequestResult>; handle(event: { data: unknown; source?: unknown }): void; on<K extends keyof InboundPayload>(type: K, fn: (p: InboundPayload[K]) => void): () => void; dispose(): void }` (Task 3 adds `request` and `log`)
  - `type RequestResult<V = unknown> = { ok: true; value: V } | { ok: false; errorCode: number | undefined; message: string }`

Behaviour (the state machine):
- `start()`: `crypto.randomUUID()` session id; posts `createSession` (messageId 0); state `idle → session`. It resolves on the player's resolve or after `requestTimeoutMs`. Init is accepted in `session` either way.
- `handle()` ignores (no post, no throw): anything `parseEnvelope` rejects; a `sessionId` that is not ours; `expectedSource` set and `!== event.source`; anything while `idle` or `stopped`.
- Player requests:
  - `Player:init` is valid only in `session` and goes to `initialized`.
  - `Player:startCreative` is valid only in `initialized` and goes to `started`.
  - `Player:resize` is valid in `initialized | started`. It updates `env` dimensions and is resolved.
  - `adSkipped | adStopped | fatalError` are valid in any live state. Resolve first, then emit to listeners, then **stop**: state `stopped`, settle pending, clear timers, drop listeners, call `onDispose`.
  - A request in the wrong state, an invalid payload, or an unknown `SIMID:` type with a messageId gets `reject { errorCode: CREATIVE_ERROR, message }`.
- Handlers: a sync throw, an async reject, or no settle within `handlerTimeoutMs` all lead to reject `CREATIVE_ERROR`. **Exactly one reply** per inbound request: a late settle posts nothing. A failed init leaves the state at `session`.
- Notifications are emitted only in `initialized | started` and dropped otherwise. They are never replied to. A listener that throws is caught, and the others still run.
- `dispose()` = the stop path without a message.

- [ ] **Step 1: Write the failing tests.** Use `vi.useFakeTimers()`. Helper: `posts: Envelope[]` captured via `post: d => posts.push(parseEnvelope(d)!)`, and `send(type, args, id)` builds a raw JSON string with the session's id from `posts[0].sessionId` and passes it to `session.handle({ data })`. Tests:
  - `start posts createSession`: `posts[0]` matches `{ type: 'createSession', messageId: 0 }`, and `state === 'session'`.
  - `ignores before start`: `handle` of a valid-looking init gives `posts.length === 0`.
  - `ignores garbage`: after start, `handle({data: 42})`, `handle({data: '{'})`, `handle({data: {type: 'x'}})`, wrong sessionId, and (with `expectedSource: parentA`) `source: parentB` give no throw and `posts.length === 1`.
  - `init resolves`: the handler receives normalized args. The reply is `{ type: 'resolve', args: { messageId: <init id> } }`. State is `initialized`.
  - `init handler throws`: the handler is `({ creativeData }) => { JSON.parse(creativeData.adParameters) }` with `adParameters: 'not json'`. Exactly one reply, of type `reject` with `args.value.errorCode === 1100`. State is `session`.
  - `init handler hangs`: the handler is `() => new Promise(() => {})`. After `advanceTimersByTimeAsync(1000)` there is one reject. A further 10 s gives no extra posts.
  - `late settle ignored`: a handler that resolves after 1500 ms gives one reject at 1000 and nothing at 1500.
  - `startCreative before init rejected`, `init twice: second rejected`: the handler is not called again.
  - `resize`: resolved, the `on('Player:resize')` listener gets the payload, and `session.env.environmentData.videoDimensions` is updated.
  - `notifications`: `Media:timeupdate {currentTime: 7.25}` before init is dropped. After init the listener gets exactly `7.25`, and no reply is posted. A throwing listener plus a second listener: the second still runs.
  - `unknown type rejected`: `SIMID:Player:fooBar` gets a reject with 1100.
  - `adStopped`: resolve posted, the listener fires once, state is `stopped`, `onDispose` is called once, and later messages cause no posts.
- [ ] **Step 2: Run** `npx vitest run src/protocol/session.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the class per the behaviour above. Keep one `Map<number, …>` of pending outbound replies and one `Set` of live timers so stop can clear both.
- [ ] **Step 4: Run** `npm test && npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(protocol): SimidSession state machine and inbound answers`

---

### Task 3: `SimidSession`: creative requests

**Files:**
- Modify: `src/protocol/session.ts`
- Test: `src/protocol/session.test.ts` (new `describe('requests')`)

**Interfaces:**
- Produces:
  - `request<K extends CreativeRequest>(type: K, args: CreativeRequestArgs[K]): Promise<RequestResult<K extends 'Creative:getMediaState' ? MediaState : unknown>>`: **never rejects**.
  - `log(message: string): void`: posts `SIMID:Creative:log`, waits for no reply, starts no timer.

Behaviour:
- Allowed in `initialized | started`. Otherwise `{ ok: false, errorCode: undefined, message: 'not ready' }` (or `'session stopped'` once stopped), and nothing is posted.
- `requestNavigation` with a non-http(s) `uri`, or `clickThru` with a non-http(s) `url`, gives `{ ok: false, errorCode: undefined, message: 'invalid url' }`, and nothing is posted.
- Resolve gives `{ ok: true, value: args.value ?? {} }`. For `getMediaState` the value must pass a `MediaState` shape check, else `{ ok: false, message: 'bad response' }`.
- Reject gives `{ ok: false, errorCode: value?.errorCode if number, message: value?.message ?? value?.reason ?? '' }`. A reject without a `value` must not throw (spec §6.3 item 2).
- No reply within `requestTimeoutMs` gives `{ ok: false, errorCode: undefined, message: 'timeout' }`, and the timer is cleared. A reply for an unknown or already-settled `messageId` is ignored.
- `Creative:fatalError` and a resolved `Creative:requestStop` both trigger the stop path after posting.

- [ ] **Step 1: Write the failing tests** (session initialized via `send` as in Task 2):
  - `resolve`: `request('Creative:requestPause', {})` posts `SIMID:Creative:requestPause` with a messageId greater than the previous one. Feeding a resolve gives `{ ok: true, value: {} }`.
  - `reject with value`: `{ errorCode: 1200, message: 'no' }` gives `{ ok: false, errorCode: 1200, message: 'no' }`. A reject with `args: { messageId }` only gives `{ ok: false, errorCode: undefined, message: '' }`.
  - `timeout`: no reply, then `advanceTimersByTimeAsync(5000)` gives `message: 'timeout'` and `vi.getTimerCount() === 0`.
  - `duplicate and stray replies ignored`: a second resolve for the same id, and a resolve for id 999, give no throw and the first result stands.
  - `invalid urls`: `requestNavigation { uri: 'javascript:x' }` and `clickThru { x: 0, y: 0, playerHandles: false, url: 'data:x' }` give `'invalid url'` and nothing posted. `clickThru` without `url` is posted.
  - `getMediaState`: garbage value gives `'bad response'`. A full `MediaState` gives `ok: true` with the same object.
  - `not ready`: before init gives `'not ready'` and nothing posted.
  - `stop settles pending`: two pending requests, then an inbound `Player:adStopped`. Both give `'session stopped'`, `vi.getTimerCount() === 0`, and a later request gives `'session stopped'` with nothing posted.
  - `log`: one post of `SIMID:Creative:log { message: 'hi' }` and `vi.getTimerCount() === 0`.
- [ ] **Step 2: Run** `npx vitest run src/protocol/session.test.ts`. Expected: new tests FAIL.
- [ ] **Step 3: Implement** `request` and `log`.
- [ ] **Step 4: Run** `npm test && npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(protocol): creative requests that never throw`

---

### Task 4: `FakePlayer` + conformance tests

**Files:**
- Create: `src/protocol/fake-player.ts`
- Test: `src/protocol/conformance.test.ts`

**Interfaces:**
- Consumes: `SimidSession`, `SessionOptions`, `SessionHandlers`, and the Task 1 types.
- Produces (in `src/protocol/fake-player.ts`), used later by the editor preview:
  - `type Policy = 'resolve' | 'reject' | 'ignore' | { delayMs: number }` (`delayMs`: resolve after that delay)
  - `type Reply = { type: 'resolve' | 'reject' | 'timeout'; value?: unknown }`
  - `class FakePlayer { constructor(opts: { post: (data: string) => void; env?: Partial<EnvironmentData>; mediaState?: Partial<MediaState>; policy?: Partial<Record<CreativeRequest, Policy>>; replyTimeoutMs?: number /* 2000 */ }); refuseAll: boolean; readonly received: Envelope[]; handle(event: { data: unknown }): void; init(adParameters: string, clickThruUrl?: string): Promise<Reply>; startCreative(): Promise<Reply>; timeupdate(currentTime: number): void; resize(video: Dimensions, creative: Dimensions, fullscreen?: boolean): Promise<Reply>; stop(code?: number): Promise<Reply>; sendRaw(data: unknown): void }`
  - The player resolves `createSession` and adopts its sessionId. Requests are handled per `policy` (default `'resolve'`). `refuseAll` rejects every request with `{ errorCode: PLAYER_ERROR, message: 'refused' }`. A resolved `requestResize` is followed by a `Player:resize` carrying the requested dimensions. `getMediaState` resolves with `mediaState` (defaults filled in).
  - `pair(sessionOpts?: Partial<SessionOptions>, handlers?: SessionHandlers, playerOpts?: Partial<ConstructorParameters<typeof FakePlayer>[0]>): { session: SimidSession; player: FakePlayer }`: wires both sides with `queueMicrotask` delivery so ordering is async, as with real `postMessage`.

- [ ] **Step 1: Write the failing tests** in `src/protocol/conformance.test.ts` (fake timers, `advanceTimersByTimeAsync`):
  - `happy path`: `start()`, `player.init('{}')`, `player.startCreative()`. Both replies are `resolve`, `session.state === 'started'`, and `player.received.map(m => m.type)` equals `['createSession', 'resolve', 'resolve']`.
  - `non-JSON AdParameters never leaves the player waiting`: handler `JSON.parse`, then `player.init('not json')` gives `type: 'reject'` (**not** `'timeout'`).
  - `odd init still resolves`: `player.sendRaw` an init whose `environmentData` is `{ navigationSupport: true }` and with no `creativeData` gives exactly one `resolve` in `received`.
  - `refusing player`: `refuseAll = true`, then each `CreativeRequest` except `fatalError`/`requestStop` gives `{ ok: false, errorCode: 1200 }`.
  - `late reply`: policy `requestResize: { delayMs: 6000 }`. The result is `'timeout'` at 5000. At 6000 there is no throw, and the resize that follows the late resolve still updates `session.env`, because a player resize is always truth.
  - `resize round trip`: `requestResize` resolves, then `session.env.environmentData.videoDimensions` equals the requested ones.
  - `timeupdate before init dropped, after start delivered`.
  - `stop cleans up`: one pending request, then `player.stop()` gives `resolve`, `session.state === 'stopped'`, the pending result is `'session stopped'`, and `vi.getTimerCount() === 0`.
- [ ] **Step 2: Run** `npx vitest run src/protocol/conformance.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `FakePlayer` and `pair`.
- [ ] **Step 4: Run** `npm test && npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(protocol): fake player and conformance tests`

---

### Task 5: IMA HTML5 capability probe (gate for the Player track)

**Files:**
- Modify: `src/protocol/session.ts`: add `connectToParent(handlers?: SessionHandlers, opts?: Partial<SessionOptions>): SimidSession`. It adds a `message` listener on `window`, sets `expectedSource: window.parent` and `post: d => window.parent.postMessage(d, '*')`, uses `onDispose` to remove the listener, and calls `start()`. No unit test: it is only wiring, and the probe exercises it.
- Create: `probe/index.html`, `probe/host.ts`: the IMA page.
- Create: `probe/vast.xml`: the template.
- Create: `probe/creative.html`, `probe/creative.ts`: the SIMID creative.
- Create: `docs/ima-capabilities.md`: the results.

**Interfaces:**
- Consumes: `connectToParent`, `SimidSession.request/on/env`.

- [ ] **Step 1: `probe/vast.xml`.** Copy the shape of `~/pj-simid-client/examples/ima-sdk-preview/vast.xml`: VAST 4.2 Inline, MediaFile `https://storage.googleapis.com/interactive-media-ads/media/android.mp4`, `<AdParameters><![CDATA[not json]]></AdParameters>` (to test spec §6.3 item 1 for real), and `<InteractiveCreativeFile type="text/html" apiFramework="SIMID" variableDuration="true"><![CDATA[{{ORIGIN}}/probe/creative.html]]></InteractiveCreativeFile>`. Drop the tracking URLs.
- [ ] **Step 2: `probe/index.html` + `host.ts`.** Load `https://imasdk.googleapis.com/js/sdkloader/ima3.js`. Copy the AdDisplayContainer / AdsLoader / AdsManager flow from `~/pj-simid-client/examples/ima-sdk-preview/ima-sdk-simple/ads.js`. A **Play** button (a user gesture is required) calls `adDisplayContainer.initialize()`. Fetch `vast.xml`, replace `{{ORIGIN}}` with `location.origin`, and pass the result as `adsRequest.adsResponse`, so the same page works on `localhost` and over the LAN. Size 640×360, `ViewMode.NORMAL`. Append every AdEvent and AdError (with its code) to a `<pre id="log">`.
- [ ] **Step 3: `probe/creative.ts`.** `connectToParent({ init: a => { report.env = a.environmentData; report.adParameters = a.creativeData.adParameters } })`. Wait for `startCreative`, then wait 1 s, then run these steps in order, recording `{ step, ok, errorCode, message, ms }` for each, with 1.5 s between steps:
  1. `requestResize` to 60 % of the current video size, anchored top-right (record also whether `Player:resize` arrived within 1 s and its dimensions)
  2. `requestPause`
  3. `requestPlay`
  4. `requestChangeVolume { volume: 0, muted: true }`
  5. `requestChangeVolume { volume: 1, muted: false }`
  6. `requestFullscreen`
  7. `requestExitFullscreen`
  8. `requestChangeAdDuration { duration: <current duration + 10> }` (read via `getMediaState`)
  9. `getMediaState`
  10. `clickThru { x: 0, y: 0, playerHandles: true }`
  11. `requestNavigation { uri: 'https://example.com/' }`
  12. `requestSkip`

  Also record the count and mean interval of the first 20 `Media:timeupdate` events. The runtime plan's visibility updates depend on this rate. Show the report on the creative page and emit `console.log('CUELAY_PROBE ' + JSON.stringify(report))` plus `session.log(...)`.
- [ ] **Step 4: Run** `npm run dev -- --host` and open `https://localhost:5173/probe/` (accept the self-signed certificate). Click Play. Expected: the ad plays, the creative report lists all 12 steps, and the host log shows no AdError 1212/1213 (init/start not answered). If IMA never loads the creative, compare the request setup with the reference `ads.js` before changing anything else.
- [ ] **Step 5: Run the matrix:** Chrome desktop, Safari desktop, Chrome on a real Android phone, Safari on a real iPhone (LAN URL from `--host`). Write `docs/ima-capabilities.md`: one table per browser with the `init` environment flags (`fullscreenAllowed`, `variableDurationAllowed`, `navigationSupport`, `skippableState`, `version`), each step's result, whether `Player:resize` followed, the timeupdate interval, and the IMA SDK version (`google.ima.VERSION`).
- [ ] **Step 6: Gate.** If `requestResize` is refused or has no visible effect on **every** target, stop and report to the owner with the table before plan 2 (spec §4). Otherwise note which events are usable per platform. Plan 2's Player-track event types and default fallbacks come from this table.
- [ ] **Step 7: Commit** `feat(probe): IMA HTML5 SIMID capability probe and results`
