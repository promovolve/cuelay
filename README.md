# Cuelay

Cuelay (cue + overlay) is an open-source design tool for interactive overlays on video ads. You design on a canvas over the real ad video, time layers on a timeline, script player events (shrink into an L-band, pause for a question, mute, fullscreen, extend), and export static files that any [SIMID](https://iabtechlab.com/simid/)-capable VAST player plays, Google IMA among them.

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
4. **Export** with Base URL `http://127.0.0.1:5173/export/`, unzip into `dist/export/`.
5. Play it in the probe: `http://127.0.0.1:5173/probe/index.html?tag=/export/vast/<tag>.xml`.

Without `HTTP=1` the dev server uses a self-signed https certificate, so phones on your network can load the probe. A phone warns about that certificate and won't use it for an ad's https links; set `TLS_CERT` and `TLS_KEY` to the PEM paths of a certificate they do trust, such as one from [mkcert](https://github.com/FiloSottile/mkcert) for your Wi-Fi address: `TLS_CERT=cert.pem TLS_KEY=key.pem npm run dev -- --host 0.0.0.0`.

## Scripts

| Command | Does |
| --- | --- |
| `npm run dev` | Editor at `/editor/`, IMA probe at `/probe/` |
| `npm test` | All tests (Vitest) |
| `npm run typecheck` | TypeScript, no output |
| `npm run build` | Static site in `dist/`: upload it anywhere |

## Documentation

- [How Cuelay works](docs/how-it-works.md): the build, the export, SIMID wiring, how layers are drawn, and how to add a layer kind or a player event.
- [IMA capabilities](docs/ima-capabilities.md): what Google IMA allows a SIMID creative to do.

## Contributing

Issues and pull requests are welcome. Before a pull request, run `npm run typecheck` and `npm test`; for anything the player sees, play a tag in the probe too.

## Licence

[Apache License 2.0](LICENSE). Third-party code and fonts keep their own licences; see [NOTICE](NOTICE). The licence grants no rights to the "Cuelay" name.
