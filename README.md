# Cuelay

Cuelay (cue + overlay) is an open-source design tool for interactive overlays on video ads. You design on a canvas over the real ad video, time layers on a timeline, script player events (shrink into an L-band, pause for a question, mute, fullscreen, extend), and export static files that any [SIMID](https://iabtechlab.com/simid/)-capable VAST player plays, Google IMA among them.

![Building an interactive overlay in the Cuelay editor](docs/cuelay-teaser.gif)

- **No server.** The editor runs in the browser; a project is a `.cuelay` JSON file. The export is one `overlay.html` plus one VAST 4.2 tag per placement, servable from any static host.
- **What you see is what plays.** The editor's canvas and the exported overlay use the same renderer.
- **Players that refuse still work.** Every player event has a fallback, so an overlay degrades instead of breaking.

Layers: text, box, image, QR code, marquee, question card (brand-lift poll), and L-band panels around a shrunk video.

## Quick start

Needs Node 22 or later.

```sh
npm install
HTTP=1 npm run dev -- --host 127.0.0.1
```

1. Open `http://127.0.0.1:5173/editor/`.
2. **Add tag** with `http://127.0.0.1:5173/probe/agency-inline.xml`, a sample agency VAST that plays Google's demo video.
3. Add a layer, move it on the timeline, preview.
4. Open `http://127.0.0.1:5173/demo/` and follow it: **Export** with the Base URL it shows, unzip into `export/` (at the top of the project; a build never touches it), reload.
5. Play each tag in IMA (a news article) or in Cuelay's player (Fake Mart, sticky).

Without `HTTP=1` the dev server uses a self-signed https certificate, so phones on your network can load the probe. A phone warns about that certificate and won't use it for an ad's https links; set `TLS_CERT` and `TLS_KEY` to the PEM paths of a certificate they do trust, such as one from [mkcert](https://github.com/FiloSottile/mkcert) for your Wi-Fi address: `TLS_CERT=cert.pem TLS_KEY=key.pem npm run dev -- --host 0.0.0.0`.

## Scripts

| Command | Does |
| --- | --- |
| `npm run dev` | Editor at `/editor/`, IMA probe at `/probe/` |
| `npm test` | All tests (Vitest) |
| `npm run typecheck` | TypeScript, no output |
| `npm run build` | Static site in `dist/`, and the player `dist/cuelay-video.js`: upload them anywhere |

## Playing an exported ad

The export's `ad.json` plays in Cuelay's own player, no IMA needed: load `dist/cuelay-video.js` (one script) and write `<cuelay-video src="https://…/ad.json"></cuelay-video>`. The video and any image or font in `ad.json` may be relative to it, so copy a local video next to `ad.json`. Add `sticky` (`<cuelay-video sticky src=…>`) to keep a started ad playing in a small box in the bottom-right corner while the page is scrolled past it; ✕ or scrolling back returns it.

## Embedding the editor

Another page can host the editor: import `mountApp` from `src/editor/app.ts` and `src/editor/editor.css`, and add `...cuelayPlugins()` (from `vite.plugins.ts`) to that page's Vite config. All of these `mountApp(root, deps)` hooks are optional; with none, the editor is as it is standalone. `mountApp` returns `{ store, ui, destroy }`.

- `project`: a project file's text to open at mount, as the designer's own (cleaned, not reviewed). Text that doesn't parse shows the error and starts empty.
- `save(name, text)`: where Save puts the project instead of a download. It is awaited; on rejection the project stays unsaved and the error is shown.
- `fileMenu: false`: hides New and Open….
- `exportTo { label, baseUrl, run(files) }`: replaces the zip download. The Export menu is titled `label` and has no Base URL field; the files are built for `baseUrl` and handed to `run` as a `Map` of path to text or bytes. The Export button is disabled and reads `Exporting…` while `run` is pending. A rejection is shown as `Export failed: <message>`.
- `chooseFile(kind)`: the host's own file chooser, `'video'` or `'image'`, resolving `{ url, name, width, height, duration? }` or `null` for no choice. With it, `Pick a video file…`, the add-image button and an image layer's Replace call it instead of the file dialog, and the video and image are kept by `url` (the project holds no image bytes); the paste-a-URL fields are gone and a dropped image or video is refused. A video needs a `duration`. A rejection is shown as its message.
- `tags: false`: hides the Tags list and panel. The preview and the export act as if the project had no tags (the file keeps any it has).

## Documentation

- [How Cuelay works](docs/how-it-works.md): the build, the export, SIMID wiring, how layers are drawn, and how to add a layer kind or a player event.
- [IMA capabilities](docs/ima-capabilities.md): what Google IMA allows a SIMID creative to do.

## Contributing

Issues and pull requests are welcome. Before a pull request, run `npm run typecheck` and `npm test`; for anything the player sees, play a tag in the probe too.

## Licence

[Apache License 2.0](LICENSE). Third-party code and fonts keep their own licences; see [NOTICE](NOTICE). The licence grants no rights to the "Cuelay" name.
