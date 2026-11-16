// overlay.html for the export: the creative JSON and the runtime inlined (§6.2), so nothing is fetched
// before init is answered. `<` in the JSON is written as <, so creative strings cannot end or
// comment out the JSON block; "</script" in the runtime is written as "<\/script" (same JS meaning).
import type { Creative } from '../creative/creative';

export function overlayHtml(creative: Creative, runtimeJs: string, qrJs?: string): string {
  const json = JSON.stringify(creative).replaceAll('<', '\\u003c');
  const esc = (s: string) => s.replace(/<\/(script)/gi, '<\\/$1');
  const js = esc(runtimeJs);
  const qr = qrJs === undefined ? '' : `<script>${esc(qrJs)}</script>\n`;
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Cuelay overlay</title>
<style>html, body { margin: 0; height: 100%; background: transparent; overflow: hidden; }</style>
</head>
<body>
<script type="application/json" id="cuelay-creative">${json}</script>
${qr}<script>${js}</script>
</body>
</html>
`;
}
