# Survey answers (Cuelay half) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A tag can carry an answer link; when a viewer answers a question card, the ad loads it once, filled in. `<cuelay-video>` sends its view beacon to the link Endcapt gives it.

**Architecture:** The link travels in the tag's AdParameters JSON (`answers`), next to `skipOffset` and `vars`. One module (`src/creative/ad-parameters.ts`) owns the link's rule and its filling; the tag parser, the export, the runtime and the editor all use it. The overlay requests the filled link through an injectable `send`, which the editor preview replaces with a log line.

**Tech Stack:** TypeScript, lit-html, vitest (happy-dom).

**Spec:** `docs/superpowers/specs/2026-11-18-survey-answers-design.md`. The Endcapt half has its own plan: `~/endcapt/docs/superpowers/plans/2026-11-18-survey-answers.md`.

## Global Constraints

- Placeholders: `{card}` (the card layer's id) and `{choice}` (the choice's number counted from 1, or `skip`), both URL-encoded when filled.
- The link: `https`, or `http` only for `localhost`/`127.0.0.1`; must contain `{choice}`; `{card}` optional.
- The request: `fetch(url, { mode: 'no-cors', credentials: 'omit', keepalive: true })`; a failure is logged, never shown, never stops the ad.
- One request per card per play. An unanswered card sends nothing.
- The editor preview never requests the link; it logs it.
- The log line `answer <card> <choice>` stays exactly as today (0-based choice): existing tests and players read it.
- Nothing about the viewer is added to the request.

## Review Focus

- A link whose filled value contains `&`, `#`, spaces or non-ASCII in the card id: the value must be URL-encoded, never break the query (Task 1 test).
- A failed or hanging request: the thank-you still shows for 2 s and the pause still ends (Task 3 test).
- A double click on a choice before the card goes: one request, not two (Task 3 test).
- AdParameters from a player that holds `answers` as a non-string or a `javascript:` URL: dropped, nothing requested (Task 1 test).
- An ad played in a store screen's loop: no view beacon goes to Endcapt's views link (Task 4 test).

---

### Task 1: The answer link contract

**Files:**
- Modify: `src/creative/ad-parameters.ts`, `src/vast/tag.ts` (Tag type + `parseTag`), `src/vast/write.ts` (`tagAdParameters`), `src/export/export.ts` (tag checks)
- Test: `src/creative/ad-parameters.test.ts`, `src/vast/tag.test.ts`, `src/vast/write.test.ts`, `src/export/export.test.ts`

**Interfaces:**
- Produces:
  - `AdParameters.answers?: string`
  - `answerLinkProblem(s: string): string | undefined` — `undefined` when usable; else a short reason: `'must be an http(s) URL'` (http only for localhost) or `'must contain {choice}'`.
  - `fillAnswerLink(link: string, a: Answer): string` where `Answer` = `{ card: string; choice: number | 'skip' }` (move the type here from `overlay.ts`, re-exported there). `choice` stays 0-based in `Answer`; the link gets `choice + 1`.
  - `Tag.answers?: string`, validated by `parseTag` with `answerLinkProblem`.

- [ ] **Step 1: Write the failing tests**

```ts
// ad-parameters.test.ts
test('answers: kept when it is a usable link, dropped otherwise', () => {
  const ok = 'https://a.example/a?card={card}&choice={choice}';
  expect(parseAdParameters(JSON.stringify({ answers: ok })).answers).toBe(ok);
  for (const bad of [3, 'javascript:alert(1)//{choice}', 'https://a.example/a', 'http://a.example/{choice}'])
    expect(parseAdParameters(JSON.stringify({ answers: bad })).answers).toBeUndefined();
  expect(parseAdParameters(JSON.stringify({ answers: 'http://localhost:8142/a?c={choice}' })).answers).toBeDefined();
});
test('fillAnswerLink: the choice counted from 1, skip as is, both encoded', () => {
  const link = 'https://a.example/a?card={card}&choice={choice}';
  expect(fillAnswerLink(link, { card: 'card-3', choice: 0 })).toBe('https://a.example/a?card=card-3&choice=1');
  expect(fillAnswerLink(link, { card: 'a&b #ü', choice: 'skip' })).toBe('https://a.example/a?card=a%26b%20%23%C3%BC&choice=skip');
});
test('answerLinkProblem says why', () => {
  expect(answerLinkProblem('ftp://x/{choice}')).toBe('must be an http(s) URL');
  expect(answerLinkProblem('https://x/a')).toBe('must contain {choice}');
  expect(answerLinkProblem('https://x/a?c={choice}')).toBeUndefined();
});
// tag.test.ts: parseTag keeps a good `answers`, throws `tags…answers: must contain {choice}` on a bad one.
// write.test.ts: tagAdParameters({...tag, answers: link}) has `answers: link`; without it, no key.
// export.test.ts: a tag with `answers: 'https://x/a'` → ExportError `tags[0].answers: must contain {choice}`.
```

- [ ] **Step 2: Run them to fail**

Run: `npx vitest run src/creative/ad-parameters.test.ts src/vast src/export`
Expected: FAIL (`fillAnswerLink`/`answerLinkProblem` not exported; `answers` undefined)

- [ ] **Step 3: Implement** the three functions in `ad-parameters.ts`; `parseAdParameters` keeps `answers` when `typeof === 'string' && !answerLinkProblem(v)`; `parseTag` uses `optional(t, 'answers', …)` failing with the problem; `tagAdParameters` adds `answers` when set; export checks `tags[n].answers` the same way as `clickThrough`.

- [ ] **Step 4: Run them to pass**, then `npm run -s typecheck`
Expected: PASS, no type errors

- [ ] **Step 5: Commit** — `feat(tags): an answer link in the tag's AdParameters, with {card} and {choice}`

### Task 2: The editor's Answer link field

**Files:**
- Modify: `src/editor/tags.ts` (the Tag section, after Text variables)
- Test: `src/editor/tags.test.ts`

**Interfaces:**
- Consumes: `Tag.answers`, and the refusal `parseTag` gives (Task 1) through the panel's existing `set`.

- [ ] **Step 1: Write the failing test** `'the answer link: committed, refused with the reason, cleared'`:

```ts
change('tag-answers', 'https://x/a');
expect(errorOf('tag-answers')).toBe('must contain {choice}');
change('tag-answers', ' https://x/a?card={card}&choice={choice} ');
expect(tag().answers).toBe('https://x/a?card={card}&choice={choice}');
change('tag-answers', '');
expect('answers' in tag()).toBe(false);
expect(text('[data-field="tag-answers-hint"]')).toContain('the card and the choice');
```

- [ ] **Step 2: Run it to fail** — `npx vitest run src/editor/tags.test.ts` → FAIL (no field)

- [ ] **Step 3: Implement** an `<input type="url" data-field="tag-answers">` labelled "Answer link", with the `click` field's pattern (trim, empty removes the key), and under it `<p class="props-hint" data-field="tag-answers-hint">When a viewer answers a question card, the ad loads this link once. {choice} becomes the choice's number (or skip), {card} the card. Nothing about the viewer is sent.</p>`

- [ ] **Step 4: Run it to pass** — same command → PASS

- [ ] **Step 5: Commit** — `feat(editor): an Answer link field on the tag`

### Task 3: The runtime loads the link; the preview logs it

**Files:**
- Modify: `src/runtime/overlay.ts`, `src/editor/preview.ts` (its `mountOverlay` call)
- Test: `src/runtime/overlay.test.ts`, `src/editor/preview.test.ts`

**Interfaces:**
- Consumes: `parseAdParameters(...).answers`, `fillAnswerLink` (Task 1).
- Produces: `OverlayOptions.send?: (url: string) => Promise<unknown> | void` — default `url => fetch(url, { mode: 'no-cors', credentials: 'omit', keepalive: true })`; a rejection becomes `session.log('answer link failed: <message>')`.

- [ ] **Step 1: Write the failing tests** (overlay.test.ts, with the existing card fixture and FakePlayer; pass AdParameters `{"answers":"https://x/a?card={card}&choice={choice}"}` to `init`, and a `send` spy):

```ts
test('an answer loads the filled link once; the log line stays', async () => { /* click choice 0 twice */
  expect(sent).toEqual(['https://x/a?card=c1&choice=1']);
  expect(logs).toEqual(['answer c1 0']);
});
test('a skip loads the link with skip', ...);   // ['https://x/a?card=c1&choice=skip']
test('no answer link: nothing is loaded', ...); // AdParameters '{}' → send never called
test('a failed request is logged, and the thank-you and the pause carry on', async () => {
  // send: () => Promise.reject(new Error('offline')); after 2 s the card goes and Creative:requestPlay is sent
  expect(logs).toContain('answer link failed: offline');
});
test('without send, the default request carries no credentials', ...); // stub global fetch; expect(init).toMatchObject({ mode: 'no-cors', credentials: 'omit', keepalive: true })
```

and in `preview.test.ts`: `'the preview logs the answer link and does not load it'` — a tag in view with an answer link, answer the card; the preview log contains `answer link: https://x/a?card=…&choice=1`, and a stubbed `fetch` was not called.

- [ ] **Step 2: Run them to fail** — `npx vitest run src/runtime/overlay.test.ts src/editor/preview.test.ts` → FAIL

- [ ] **Step 3: Implement**: read `answers` at `init` (next to `skipOffset`); in `answer()`, after `onAnswer`, if the card id is not yet in an `answered` set and a link exists, add it and `send(fillAnswerLink(...))`, catching rejections into the log. The second click is otherwise unchanged (the card's own handling). In `preview.ts`, pass `send: url => log(\`answer link: ${url}\`)`.

- [ ] **Step 4: Run them to pass**, then `npm test` and `npm run -s typecheck` → all green

- [ ] **Step 5: Commit** — `feat(runtime): an answer loads the tag's answer link once; the preview only logs it`

### Task 4: `<cuelay-video>` sends views to Endcapt

**Files:**
- Modify: `probe/slot.ts` (`Ad`, `checkAd`), `probe/cuelay-video.ts` (the `view` beacon)
- Test: `probe/slot.test.ts`, `probe/cuelay-video.test.ts`

**Interfaces:**
- Produces: `Ad.views?: string` — `checkAd` keeps the slot JSON's `views` when `isHttpUrl`, else drops it. The Endcapt plan's `ads_today` writes it.

- [ ] **Step 1: Write the failing tests**
  - slot.test.ts `'an ad keeps its views link only if it is an http(s) URL'`: `checkAd({...ad, views: 'https://e.test/v/b1'}).views` is that; `'javascript:x'` → `undefined`.
  - cuelay-video.test.ts `'a page slot sends its view to the ad's views link; a screen loop does not'`: stub `navigator.sendBeacon`; a slot ad with `views` reaching the view bar (the existing view-test setup) → `sendBeacon` called with `'https://e.test/v/b1'`; the same ad in `playlist` → not called with it.

- [ ] **Step 2: Run them to fail** — `npx vitest run probe` → FAIL

- [ ] **Step 3: Implement**: on the `view` beacon, outside a loop, when `ad.views` is set, `navigator.sendBeacon?.(ad.views)`; the dev `px/v-view` beacon stays (local testing).

- [ ] **Step 4: Run them to pass**, then `npm test`, `npm run -s typecheck` → green

- [ ] **Step 5: Commit** — `feat(cuelay-video): a page slot's view goes to the views link Endcapt gives`

Then a browser check: export a project with a card and an answer link, play its tag in the probe (`/probe/index.html?tag=/export/vast/<tag>.xml`), answer, and see the request in the network log.
