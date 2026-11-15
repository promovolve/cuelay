// overlay.html for the export: the creative JSON and the runtime inlined (§6.2), so nothing is fetched
// before init is answered. `<` in the JSON is written as <, so creative strings cannot end or
// comment out the JSON block; "</script" in the runtime is written as "<\/script" (same JS meaning).
import type { Creative } from '../creative/creative';

export function overlayHtml(creative: Creative, runtimeJs: string): string {
  const json = JSON.stringify(creative).replaceAll('<', '\\u003c');
  const js = runtimeJs.replace(/<\/(script)/gi, '<\\/$1');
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
<script>${js}</script>
</body>
</html>
`;
}
