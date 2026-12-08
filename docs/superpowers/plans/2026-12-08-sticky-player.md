# Sticky player Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `<cuelay-video sticky>` moves a started web ad into a small fixed box in the bottom-right corner when it scrolls out of view, and moves it back.

**Architecture:** Everything lives inside `run()` in `src/player/cuelay-video.ts`. The `IntersectionObserver` already there decides when to float. The shadow DOM gets a `.floating` class on `.box`, a hidden `.spacer` that keeps the element's height, and a `.close` button.

**Tech Stack:** TypeScript, Vitest + happy-dom.

**Spec:** `docs/superpowers/specs/2026-12-08-sticky-player-design.md`

## Global Constraints

- Only a single play (`src`, `tag` or `slot`): a playlist (`loop` set) ignores `sticky`.
- Float threshold is the existing `VIEW_RATIO` (0.5). No new threshold.
- A floating view counts like any other (decision A): while floating, the player is in view.
- Corner box: `position: fixed; right: 16px; bottom: 16px; width: min(320px, 45vw)`, the frame's aspect ratio (already on `.box`), rounded, shadowed, `z-index: 2147483000`.
- No Endcapt change, no new attribute besides `sticky`, no layer hiding.

## Review Focus

- Removed while floating: the spacer and the fixed box must go, so nothing stays stuck on the page. Tested in Task 1 (`removed while floating`).
- Replay after floating: the new mount starts docked, with ✕ reset. The state is per mount; tested in Task 1 (`replay starts docked`).
- Scrolled past before it started: an ad the viewer never saw play must not pop up in the corner. Tested in Task 1 (`not before it started`).
- ✕ must not count as a click-through: it is a sibling of the overlay, not inside it. Check in the browser (see Step 6).
- A narrow phone: 45vw keeps the corner box from covering the page. Check in the browser (see Step 6).

---

### Task 1: `sticky` on `<cuelay-video>`

**Files:**
- Modify: `src/player/cuelay-video.ts` (CSS const; `run()`: box setup, `finish`, the `IntersectionObserver`, `this.stop`)
- Test: `src/player/cuelay-video.test.ts` (new `describe('sticky', …)` at the end)
- Modify: `README.md` ("Playing an exported ad": one sentence)

**Interfaces:**
- Produces: attribute `sticky` (boolean). Shadow DOM: `.box.floating` while floating; `.spacer` (`hidden` unless floating); `button.close` (inside `.box`, shown only while floating, `aria-label="Close"`, text `✕`).

- [ ] **Step 1: Write the failing tests**

Add at the end of `src/player/cuelay-video.test.ts`:

```ts
describe('sticky', () => {
  /** The viewport, by hand: see(r) tells the player r of it is in view. */
  let see: (ratio: number) => void = () => {};
  class Viewport {
    constructor(private cb: (e: { intersectionRatio: number }[]) => void) {}
    observe(): void { see = r => this.cb([{ intersectionRatio: r }]); queueMicrotask(() => see(1)); }
    disconnect(): void {}
  }
  const q = (sel: string) => el.shadowRoot!.querySelector<HTMLElement>(sel);
  const floating = () => !!q('.box')?.classList.contains('floating');
  const start = async () => { document.body.append(el); await flush(); await vi.advanceTimersByTimeAsync(200); };
  beforeEach(() => {
    vi.stubGlobal('IntersectionObserver', Viewport);
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ video: 'cafe.mp4', creative: fixture(), adParameters: '{}' }))));
    el.setAttribute('src', 'https://cdn.example/ads/x/ad.json');
    el.setAttribute('sticky', '');
  });

  test('a started ad scrolled out of view floats, keeps its place and keeps playing', async () => {
    await start();
    see(0);
    expect(floating()).toBe(true);
    expect(q('.spacer')!.hidden).toBe(false);
    expect(video().paused).toBe(false);
  });
  test('not before it started', async () => {
    document.body.append(el);
    await flush();
    see(0);
    expect(floating()).toBe(false);
  });
  test('it docks when its place is half in view again', async () => {
    await start();
    see(0);
    see(0.6);
    expect(floating()).toBe(false);
    expect(q('.spacer')!.hidden).toBe(true);
  });
  test('✕ docks it for the rest of the play; out of view it pauses', async () => {
    await start();
    see(0);
    q('.close')!.click();
    expect(floating()).toBe(false);
    expect(video().paused).toBe(true);
    see(0.6);
    see(0);
    expect(floating()).toBe(false);
  });
  test('it docks at the end, Replay in its place; replay starts docked', async () => {
    await start();
    see(0);
    video().dispatchEvent(new Event('ended'));
    expect(floating()).toBe(false);
    q('.replay')!.click();
    await flush();
    expect(floating()).toBe(false);
    expect(q('.spacer')?.hidden ?? true).toBe(true);
  });
  test('a floating view counts', async () => {
    await start();
    see(0);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(lines).toContain('view');
  });
  test('removed while floating leaves nothing behind', async () => {
    await start();
    see(0);
    el.remove();
    expect(q('.box')).toBeNull();
    expect(q('.spacer')).toBeNull();
  });
  test('without sticky, out of view pauses as before', async () => {
    el.removeAttribute('sticky');
    await start();
    see(0);
    expect(floating()).toBe(false);
    expect(video().paused).toBe(true);
  });
  test('a playlist ignores sticky', async () => {
    el.removeAttribute('src');
    el.playlist = [ad('a')];
    await start();
    see(0);
    expect(floating()).toBe(false);
  });
});
```

- [ ] **Step 2: Run the tests; they fail**

Run: `npx vitest run src/player/cuelay-video.test.ts -t sticky`
Expected: FAIL. The floating tests fail because `.floating` and `.spacer` don't exist yet. The `without sticky` and `playlist` tests may already pass.

- [ ] **Step 3: Implement in `src/player/cuelay-video.ts`**

- CSS: add `.box.floating` with the Global Constraints values, plus `border-radius: 8px; box-shadow: 0 4px 16px rgba(0,0,0,.4)`. Add `.close { right: 8px; top: 8px; }` and `.box:not(.floating) > .close { display: none; }`. The existing `.box > button` rule already gives the button its position and look.
- In `run()`, after the box:
  - `const sticky = !loop && this.hasAttribute('sticky')`.
  - A `.spacer` div is appended to `shadow` after `box`, with `hidden = true` and `style.aspectRatio = \`${W} / ${H}\``.
  - When `sticky`, a `button.close` (`✕`, `aria-label="Close"`) is appended to `box`.
  - State: `let floating = false, closed = false, ratio = 0`.
  - `const float = (on: boolean) => { floating = on; box.classList.toggle('floating', on); spacer.hidden = !on; }`.
- Close click: `closed = true; float(false); inView = ratio >= VIEW_RATIO; if (!inView) video.pause()`.
- `finish()`: call `float(false)` right after `over = true`.
- `IntersectionObserver` callback, in this order:
  1. `ratio = e.intersectionRatio`.
  2. If `sticky && !closed && !over && started`, call `float(ratio < VIEW_RATIO)`.
  3. `inView = ratio >= VIEW_RATIO || floating`.
  4. Play or pause as today.
- `this.stop`: also `spacer.remove()`.

- [ ] **Step 4: Run the tests; they pass**

Run: `npx vitest run src/player/cuelay-video.test.ts`
Expected: all pass, including the new `sticky` ones.

- [ ] **Step 5: README, typecheck, full suite**

Under "Playing an exported ad" in `README.md`, add: "Add `sticky` (`<cuelay-video sticky src=…>`) to keep a started ad playing in a small box in the bottom-right corner while the page is scrolled past it; ✕ or scrolling back returns it."
Run: `npm run typecheck && npm test`
Expected: no type errors; all tests pass.

- [ ] **Step 6: Browser check**

Run `npm run build`. Put a page with `<cuelay-video sticky src="ad.json">` in a tall page (about 3000 px of filler under the player) and serve it, for example from `dist/export/` with `HTTP=1 npm run dev -- --host 127.0.0.1`. Then check:
- Scrolling down floats the ad into the corner, and the text above doesn't jump.
- Scrolling back docks it.
- ✕ docks it and opens no link.
- At a 375 px wide window, the box is about 170 px wide.

- [ ] **Step 7: Commit**

`README.md` also has the owner's own uncommitted, unrelated change on line 1. Commit only the sticky hunk: stage it non-interactively, for example by writing just that hunk to a patch and running `git apply --cached`. Never commit the line-1 change. Then:

```bash
git add src/player/cuelay-video.ts src/player/cuelay-video.test.ts docs/superpowers/specs/2026-12-08-sticky-player-design.md docs/superpowers/plans/2026-12-08-sticky-player.md
git commit -m "feat: <cuelay-video sticky> keeps a started web ad playing in a corner box while the page is scrolled past it"
```
