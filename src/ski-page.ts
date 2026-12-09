import { readFileSync } from "node:fs";
import vm from "node:vm";

/**
 * docs/index.html for the ski page: one self-contained file carrying a snapshot of the data, the
 * code that computed it (src/ski-core.js) and the code that draws it (src/ski-ui.js). That is what
 * lets the refresh button do a real fetch on a static host.
 *
 * The content is also rendered here, at build time, by running that very same client code in a vm
 * context - so the page reads fine before (or without) JavaScript, and a generated page and a
 * refreshed one cannot differ. Both scripts are read from disk next to this module (src/ under tsx,
 * dist/ under node); their `export` keywords are stripped because they share one inline scope.
 */

const CLIENT_FILES = ["ski-core.js", "ski-ui.js"];

export function clientBundle(): string {
  const bundle = CLIENT_FILES.map((name) => readFileSync(new URL(`./${name}`, import.meta.url), "utf8").replace(/^export\s+/gm, "")).join("\n");
  if (/^\s*import\s/m.test(bundle)) throw new Error("Klientsky kód nesmie obsahovať import - vkladá sa do jedného rozsahu.");
  if (/<\/script/i.test(bundle)) throw new Error("Klientsky kód obsahuje </script a rozbil by stránku.");
  return bundle;
}

export interface ClientRender {
  renderSki(snapshot: unknown, nowMs: number, view?: { days?: number }): string;
  renderMetaText(snapshot: unknown, nowMs: number | null): string;
}

/** The client's pure render functions, evaluated without a DOM (boot() only runs with a document). */
export function clientRender(): ClientRender {
  return vm.runInNewContext(`${clientBundle()}\n;({ renderSki, renderMetaText })`, {}) as ClientRender;
}

const STYLES = `
:root {
  color-scheme: light;
  --page: #f7f7f5; --surface: #ffffff; --text: #1d2125; --muted: #5e6871;
  --hairline: #e3e5e4; --grid: #ebedec; --accent: #2f6fb0;
  --top: #2a78d6; --base: #eb6834; --lift: rgba(42, 120, 214, 0.07); --ref: #8a949c;
  --sun: #c98a00; --on-accent: #ffffff; --band: #f1f3f2;
  --warn-bg: #fdf3e7; --warn-text: #7a4a12;
}
@media (prefers-color-scheme: dark) {
  :root {
    color-scheme: dark;
    --page: #14171a; --surface: #1c2024; --text: #e8eaec; --muted: #9aa4ad;
    --hairline: #2b3137; --grid: #272d33; --accent: #6fb1e8;
    --top: #3987e5; --base: #d95926; --lift: rgba(57, 135, 229, 0.10); --ref: #7d8790;
    --sun: #e8b33a; --on-accent: #10151a; --band: #23282d;
    --warn-bg: #33291a; --warn-text: #e8c489;
  }
}
* { box-sizing: border-box; }
body {
  margin: 0; padding: 0 16px 56px; background: var(--page); color: var(--text);
  font: 16px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
  -webkit-text-size-adjust: 100%;
}
.sk-wrap { max-width: 1000px; margin: 0 auto; }
a { color: var(--accent); }
header.sk-head { padding: 32px 0 4px; }
h1 { font-size: 1.6rem; line-height: 1.25; margin: 0 0 6px; font-weight: 650; letter-spacing: -0.01em; }
.sk-meta { margin: 0; font-size: 0.82rem; color: var(--muted); }
.sk-warn, #sk-status {
  margin: 12px 0 0; padding: 10px 12px; border-radius: 8px;
  background: var(--warn-bg); color: var(--warn-text); font-size: 0.88rem;
}
button {
  font: inherit; color: inherit; cursor: pointer;
  background: var(--surface); border: 1px solid var(--hairline); border-radius: 8px;
}
button:focus-visible, summary:focus-visible, a:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
html { scroll-behavior: smooth; }
#sk-refresh { margin-top: 14px; padding: 10px 16px; min-height: 44px; font-weight: 550; }
#sk-refresh[disabled] { opacity: 0.6; cursor: progress; }

.sk-src { margin: 14px 0 4px; font-size: 0.82rem; color: var(--muted); }
.sk-note { margin: 0; font-size: 0.82rem; color: var(--muted); }
.sk-none { font-weight: 400; font-style: italic; color: var(--muted); }

/* The 3 / 5 day switch: two radio buttons ahead of the resorts, their labels inside each of them. */
.sk-daysw { position: absolute; width: 1px; height: 1px; margin: 0; opacity: 0; pointer-events: none; }
.sk-defs { position: absolute; }
.sk-nav { display: flex; flex-wrap: wrap; gap: 8px; margin: 20px 0 0; }
.sk-nav a { padding: 7px 13px; border: 1px solid var(--hairline); border-radius: 999px; background: var(--surface); color: var(--text); font-size: 0.86rem; font-weight: 550; text-decoration: none; }

.sk-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 400px), 1fr)); gap: 18px; align-items: start; margin: 20px 0 0; }
.sk-resort { min-width: 0; padding: 16px 14px 8px; background: var(--surface); border: 1px solid var(--hairline); border-radius: 12px; scroll-margin-top: 12px; }
.sk-resort h2 { margin: 0; font-size: 1.22rem; font-weight: 640; }
.sk-resort h3 { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 6px 10px; margin: 18px 0 4px; font-size: 0.98rem; font-weight: 620; }
.sk-resort h3 small { font-size: 0.78rem; font-weight: 400; color: var(--muted); }
.sk-season { margin: 2px 0 0; font-size: 0.82rem; color: var(--muted); }
.sk-flag { margin: 10px 0 0; padding: 8px 10px; border-radius: 8px; background: var(--lift); font-size: 0.88rem; }
.sk-links { display: flex; flex-wrap: wrap; gap: 0 18px; margin: 6px 0 0; font-size: 0.88rem; }
.sk-links a { display: inline-block; padding: 6px 0; }

.sk-lv { width: 100%; table-layout: fixed; border-collapse: collapse; font-size: 0.88rem; }
.sk-lv caption { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
.sk-lv th, .sk-lv td { padding: 7px 6px; text-align: left; vertical-align: top; border-top: 1px solid var(--grid); overflow-wrap: anywhere; }
.sk-lv thead th, .sk-lv thead td { border-top: 0; padding-top: 2px; font-size: 0.78rem; font-weight: 400; color: var(--muted); font-variant-numeric: tabular-nums; }
.sk-lv thead th b { display: block; font-size: 0.86rem; font-weight: 650; color: var(--text); }
.sk-now thead td { width: 28%; }
.sk-now .sk-sky { flex-direction: column; align-items: flex-start; gap: 0; }
.sk-now tbody th { font-weight: 400; color: var(--muted); }
.sk-now td { font-variant-numeric: tabular-nums; font-weight: 550; }
.sk-now td .sk-none { font-weight: 400; }
.sk-sky { display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }
.sk-ico { flex: none; width: 20px; height: 20px; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; color: var(--muted); }
.sk-ico-clear, .sk-ico-partly { color: var(--sun); }
.sk-ico-snow, .sk-ico-rain { color: var(--top); }
.sk-arrow { margin: 0 3px; color: var(--muted); }

.sk-days tbody.sk-day .sk-dayhead th { padding: 7px 8px; background: var(--band); border-top: 0; font-weight: 400; }
.sk-days tbody.sk-day td { border-top: 0; padding-bottom: 12px; }
.sk-dayname { font-weight: 650; }
.sk-dayname::first-letter { text-transform: uppercase; }
.sk-dayhead th div { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 10px; }
.sk-daymeta { flex-basis: 100%; font-size: 0.78rem; color: var(--muted); }
.sk-powder { margin-left: auto; font-size: 0.8rem; white-space: nowrap; }
.sk-temp { display: block; margin-top: 2px; font-weight: 620; font-variant-numeric: tabular-nums; }
.sk-days small { display: block; margin-top: 1px; color: var(--muted); font-size: 0.78rem; line-height: 1.35; }
.sk-days small b { color: var(--text); font-weight: 600; }

.sk-switch { display: inline-flex; border: 1px solid var(--hairline); border-radius: 8px; overflow: hidden; font-size: 0.8rem; font-weight: 550; }
.sk-switch label { padding: 6px 12px; cursor: pointer; user-select: none; }
.sk-switch label + label { border-left: 1px solid var(--hairline); }
#sk-d3:checked ~ .sk-grid label[for="sk-d3"], #sk-d5:checked ~ .sk-grid label[for="sk-d5"] { background: var(--accent); color: var(--on-accent); }
#sk-d3:checked ~ .sk-grid .sk-far { display: none; }
#sk-d3:focus-visible ~ .sk-grid label[for="sk-d3"], #sk-d5:focus-visible ~ .sk-grid label[for="sk-d5"] { outline: 2px solid var(--accent); outline-offset: 2px; }

.sk-alert { display: inline-block; padding: 1px 6px; border-radius: 4px; background: var(--top); color: #fff; font-size: 0.7rem; font-weight: 700; letter-spacing: 0.03em; vertical-align: 1px; white-space: nowrap; }
.sk-ava { margin: 8px 0 0; font-size: 0.84rem; color: var(--muted); }
.sk-rep th { width: 46%; font-weight: 400; color: var(--muted); }
.sk-rep tr:first-child th, .sk-rep tr:first-child td { border-top: 0; }
.sk-rep td { font-variant-numeric: tabular-nums; }
.sk-rep td small { display: block; font-size: 0.78rem; color: var(--muted); }
.sk-src { margin: 4px 0 0; font-size: 0.78rem; color: var(--muted); }
.sk-cams { display: grid; grid-template-columns: 1fr; gap: 10px; margin: 6px 0 0; }
.sk-cam { margin: 0; min-width: 0; }
.sk-cam a { display: block; }
.sk-cam img { display: block; width: 100%; height: auto; aspect-ratio: 16 / 9; border-radius: 6px; background: var(--band); }
.sk-cam figcaption { margin: 3px 0 0; font-size: 0.8rem; color: var(--muted); }
.sk-camsrc { margin: 6px 0 0; font-size: 0.84rem; color: var(--muted); }
@media (min-width: 520px) { .sk-cams { grid-template-columns: 1fr 1fr; } }
/* EAWS danger-scale colours; the number is always in the badge, never colour alone. */
.sk-lvl { display: inline-block; min-width: 1.5em; padding: 0 5px; border-radius: 4px; text-align: center; font-weight: 700; line-height: 1.35; color: #1d2125; }
.sk-lvl1 { background: #ccff66; }
.sk-lvl2 { background: #ffff00; }
.sk-lvl3 { background: #ff9900; }
.sk-lvl4 { background: #ff0000; color: #fff; }
.sk-lvl5 { background: #800000; color: #fff; }

.sk-legend { display: flex; flex-wrap: wrap; gap: 6px 16px; margin: 0 0 8px; font-size: 0.8rem; color: var(--muted); }
.sk-legend i { display: inline-block; width: 14px; height: 10px; margin-right: 6px; vertical-align: -1px; border-radius: 2px; }
.sk-legend i.sk-top { height: 3px; vertical-align: middle; background: var(--top); }
.sk-legend i.sk-base { height: 3px; vertical-align: middle; background: var(--base); }
.sk-legend i.sk-liftkey { background: var(--lift); border: 1px solid var(--hairline); }

details { margin: 10px 0 0; }
summary { cursor: pointer; padding: 8px 0; font-weight: 550; }
.sk-hourly { border-top: 1px solid var(--hairline); }
.sk-svg { display: block; width: 100%; max-width: 560px; height: auto; }
.sk-ptitle { fill: var(--text); font-size: 10px; font-weight: 600; }
.sk-tick, .sk-reflabel { fill: var(--muted); font-size: 9px; }
.sk-grid { stroke: var(--grid); stroke-width: 1; }
.sk-dayline { stroke: var(--hairline); stroke-width: 1; }
.sk-lift { fill: var(--lift); }
.sk-ref { stroke: var(--ref); stroke-width: 1; stroke-dasharray: 4 3; }
.sk-line { fill: none; stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; }
.sk-line.sk-top { stroke: var(--top); }
.sk-line.sk-base { stroke: var(--base); }
.sk-bar.sk-top { fill: var(--top); }

.sk-method { margin-top: 30px; padding: 4px 16px 8px; background: var(--surface); border: 1px solid var(--hairline); border-radius: 10px; font-size: 0.88rem; }
.sk-method p, .sk-method ul { margin: 0 0 8px; }
footer { margin: 30px 0 0; padding-top: 18px; border-top: 1px solid var(--hairline); font-size: 0.82rem; color: var(--muted); }
footer p { margin: 0 0 6px; }

@media (max-width: 560px) {
  h1 { font-size: 1.35rem; }
  .sk-resort { padding: 14px 10px 6px; }
  .sk-lv { font-size: 0.84rem; }
  .sk-lv th, .sk-lv td { padding: 6px 4px; }
  .sk-now thead td { width: 29%; }
  .sk-ico { width: 18px; height: 18px; }
}
`;

interface SnapshotLike {
  fetchedAtMs: number;
  config: {
    resorts: { name: string }[];
    avalanche?: { provider: { name: string; url: string }; site: { name: string; url: string }; licence: string };
    webcams?: { enabled: boolean; provider: { name: string; url: string } };
    operations?: { lifts: { enabled: boolean; name: string; home: string }; snow: { enabled: boolean; name: string; url: string } };
  };
}

const esc = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
const link = (url: string, text: string): string => `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(text)}</a>`;

export function renderSkiPage(snapshot: SnapshotLike): string {
  const client = clientRender();
  // Rendered as of the fetch, so an unchanged snapshot gives a byte-identical page; the browser
  // re-renders against its own clock straight away.
  const main = client.renderSki(snapshot, snapshot.fetchedAtMs);
  const meta = client.renderMetaText(snapshot, null);
  const names = snapshot.config.resorts.map((r) => r.name).join(", ");
  const ava = snapshot.config.avalanche;
  const avalancheCredit = ava ? `\n  <p>Lavínové nebezpečenstvo: ${link(ava.provider.url, ava.provider.name)} v spoločnej správe ${link(ava.site.url, ava.site.name)} (${esc(ava.licence)}).</p>` : "";
  const ops = snapshot.config.operations;
  const opsParts = ops
    ? [
        ops.lifts.enabled ? `lanovky a zjazdovky z interaktívnych máp stredísk (${link(ops.lifts.home, ops.lifts.name)})` : "",
        ops.snow.enabled ? `výška snehu zo snehových správ stredísk (${link(ops.snow.url, ops.snow.name)})` : "",
      ].filter(Boolean)
    : [];
  const operationsCredit = opsParts.length ? `\n  <p>Hlásenia stredísk: ${opsParts.join("; ")}. Údaje patria strediskám a týmto zdrojom.</p>` : "";
  const cams = snapshot.config.webcams;
  const webcamCredit = cams && cams.enabled ? `\n  <p>Obrázky webkamier: ${link(cams.provider.url, cams.provider.name)}.</p>` : "";
  // Escaping "<" keeps any string value from ending the JSON block early.
  const json = JSON.stringify(snapshot).replace(/</g, "\\u003c");

  return `<!doctype html>
<html lang="sk">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Lyžiarske podmienky</title>
<meta name="description" content="Počasie dole, v strede a hore, nový sneh a lavínový stupeň: ${names}. Teraz a na 5 dní." />
<style>${STYLES}</style>
</head>
<body>
<div class="sk-wrap">
<header class="sk-head">
  <h1>Lyžiarske podmienky</h1>
  <p class="sk-meta" id="sk-meta">${meta}</p>
  <p id="sk-status" hidden></p>
  <button type="button" id="sk-refresh">Obnoviť predpoveď</button>
</header>
<main id="sk-main">${main}</main>
<footer>
  <p>Predpoveď nevie, či je stredisko otvorené ani aký je sneh na zjazdovke. Pred cestou pozrite snehovú správu a webkameru.</p>
  <p>Dáta: <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo</a> (DWD ICON-D2 a ECMWF IFS).</p>
  <p>Pravdepodobnosť prašanu je kalibrovaná na meraniach <a href="https://data.hub.geosphere.at/" target="_blank" rel="noopener">GeoSphere Austria</a> (CC BY 4.0) a <a href="https://ehyd.gv.at/" target="_blank" rel="noopener">eHYD</a> (Datenquelle: ehyd.gv.at).</p>${avalancheCredit}${operationsCredit}${webcamCredit}
</footer>
</div>
<script type="application/json" id="sk-snapshot">${json}</script>
<script type="module">
${clientBundle()}
</script>
</body>
</html>
`;
}
