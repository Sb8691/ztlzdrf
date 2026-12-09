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
  renderSki(snapshot: unknown, nowMs: number, view?: { day?: string; resort?: string; width?: number }): string;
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
  --lift: rgba(42, 120, 214, 0.07); --ref: #8a949c;
  --sun: #c98a00; --on-accent: #ffffff; --band: #f1f3f2;
  /* One colour, one meaning in the chart (step 13c): blue is the top station - the only one it draws
     since step 15 - the gusts a see-through blue over the mean wind. In "Zrážky" (step 14d, the owner's
     choice) new snow is white with an outline - a neutral, told from rain by the hollow bar as well -
     and rain a lighter blue. */
  --top: #2a78d6; --snow: #ffffff; --snow-edge: #5f6b75; --rain: #6aabf1; --gust: rgba(42, 120, 214, 0.16);
  /* Warning only: amber for "watch out", the darker orange for "bad" - gusts over the day rules'
     limits, reduced and poor visibility; the tiles' warning background and text. */
  --warn-1: #f3d9a8; --warn-2: #dc8f2e; --warn-2-text: #1d2125;
  --warn-bg: #fdf3e7; --warn-text: #7a4a12;
  --vis-good: #e8ecea;
  /* The cloud cover's strip: one blue-grey darkening with the cover. */
  --cloud-1: #e3e9ee; --cloud-2: #c9d3dc; --cloud-3: #a5b1bd; --cloud-4: #84919d;
}
@media (prefers-color-scheme: dark) {
  :root {
    color-scheme: dark;
    --page: #14171a; --surface: #1c2024; --text: #e8eaec; --muted: #9aa4ad;
    --hairline: #2b3137; --grid: #272d33; --accent: #6fb1e8;
    --lift: rgba(57, 135, 229, 0.10); --ref: #7d8790;
    --sun: #e8b33a; --on-accent: #10151a; --band: #23282d;
    --top: #3987e5; --snow: #e6ebef; --snow-edge: #e6ebef; --rain: #5a9ff0; --gust: rgba(57, 135, 229, 0.24);
    --warn-1: #5a4626; --warn-2: #c98330; --warn-2-text: #14171a;
    --warn-bg: #33291a; --warn-text: #e8c489;
    --vis-good: #2a3036;
    --cloud-1: #2a3037; --cloud-2: #39424b; --cloud-3: #4c5762; --cloud-4: #616d79;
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
button:focus-visible, a:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
#sk-refresh { margin-top: 14px; padding: 10px 16px; min-height: 44px; font-weight: 550; }
#sk-refresh[disabled] { opacity: 0.6; cursor: progress; }

.sk-none { font-weight: 400; font-style: italic; color: var(--muted); }

/* The days of the chart and the resort tabs: radio buttons ahead of the resorts. The labels of the
   first are the day tabs in each resort, the labels of the second are the resort tabs; dayStyles() and
   tabStyles() add the rules that show the day and the resort of the checked ones. A click on a label
   focuses its button, and the browser scrolls to whatever it focuses: fixed to the corner of the window
   the button is always in view, so the page stays where the reader was. */
.sk-daysw, .sk-tabsw { position: fixed; top: 0; left: 0; width: 1px; height: 1px; margin: 0; opacity: 0; pointer-events: none; }
.sk-defs { position: absolute; }
.sk-tabs { display: flex; flex-wrap: wrap; gap: 8px; margin: 18px 0 0; }
.sk-tabs label { display: inline-flex; align-items: center; min-height: 40px; padding: 0 15px; border: 1px solid var(--hairline); border-radius: 999px; background: var(--surface); color: var(--text); font-size: 0.9rem; font-weight: 550; cursor: pointer; user-select: none; }

.sk-grid { margin: 12px 0 0; }
.sk-resort { min-width: 0; padding: 16px 14px 8px; background: var(--surface); border: 1px solid var(--hairline); border-radius: 12px; }
/* One column (step 14): what the resort reports beside "now" on a wide screen, under it on a phone. */
.sk-pair > div { min-width: 0; }
@media (min-width: 860px) {
  .sk-resort { padding: 20px 22px 12px; }
  .sk-pair { display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 3fr); gap: 0 30px; align-items: start; }
  .sk-pair.sk-solo { display: block; }
}
.sk-resort h2 { margin: 0; font-size: 1.22rem; font-weight: 640; }
.sk-resort h3 { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 6px 10px; margin: 18px 0 4px; font-size: 0.98rem; font-weight: 620; }
.sk-resort h3 small { font-size: 0.78rem; font-weight: 400; color: var(--muted); }
/* A heading only a screen reader meets: the day tabs stand where the chart's heading was (step 15). */
.sk-resort h3.sk-vh { position: absolute; width: 1px; height: 1px; margin: 0; overflow: hidden; clip: rect(0 0 0 0); }
.sk-season { margin: 2px 0 0; font-size: 0.82rem; color: var(--muted); }
.sk-flag { margin: 10px 0 0; padding: 8px 10px; border-radius: 8px; background: var(--lift); font-size: 0.88rem; }
/* The resort's links as a row of buttons under its name (step 15; at the end of its block in step 14b). */
.sk-links { display: flex; flex-wrap: wrap; gap: 6px 8px; margin: 10px 0 0; font-size: 0.86rem; }
.sk-links a { display: inline-flex; align-items: center; min-height: 36px; padding: 0 13px; border: 1px solid var(--hairline); border-radius: 999px; background: var(--surface); text-decoration: none; font-weight: 550; }
.sk-links a:hover { border-color: var(--accent); }

.sk-lv { width: 100%; table-layout: fixed; border-collapse: collapse; font-size: 0.88rem; }
.sk-lv caption { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
.sk-lv th, .sk-lv td { padding: 7px 6px; text-align: left; vertical-align: top; border-top: 1px solid var(--grid); overflow-wrap: anywhere; }
/* "Now" as a row of key values (step 12b): two to a row on a phone, three from a little wider. An odd
   one out takes the rest of its row. */
/* Values, not buttons (step 15c, the owner): flat cells divided by hairlines like the rows of the
   resort's report beside them - outlined rounded boxes are what the page's tabs and links look like. */
.sk-facts { display: grid; grid-template-columns: 1fr 1fr; gap: 0; margin: 6px 0 0; border-bottom: 1px solid var(--grid); }
.sk-facts > div { min-width: 0; padding: 7px 8px 8px; border-top: 1px solid var(--grid); }
.sk-facts > div:last-child:nth-child(odd) { grid-column: 1 / -1; }
.sk-facts dt { font-size: 0.78rem; color: var(--muted); }
.sk-facts dt small { font-size: inherit; font-variant-numeric: tabular-nums; }
.sk-facts dd { margin: 1px 0 0; font-size: 1.02rem; font-weight: 620; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.sk-facts dd small { display: block; font-size: 0.78rem; font-weight: 400; color: var(--muted); }
.sk-facts dd .sk-none { font-weight: 400; }
/* A value past a limit (step 14: every tile that has one, with its words). */
.sk-facts .sk-over { background: var(--warn-bg); }
.sk-facts .sk-over dt, .sk-facts .sk-over dd, .sk-facts .sk-over dd small { color: var(--warn-text); }
.sk-lvword { font-size: 0.9rem; font-weight: 550; }
.sk-lvat { display: inline-block; margin-right: 8px; font-size: 0.86rem; font-weight: 400; white-space: nowrap; }
@media (min-width: 440px) {
  .sk-facts { grid-template-columns: repeat(3, 1fr); }
  .sk-facts > div:last-child:nth-child(odd) { grid-column: auto; }
  .sk-facts > div:last-child:nth-child(3n + 2) { grid-column: span 2; }
  .sk-facts > div:last-child:nth-child(3n + 1) { grid-column: 1 / -1; }
}
.sk-dry { margin: 6px 0 0; font-size: 0.86rem; }
.sk-sky { display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }
.sk-ico { flex: none; width: 20px; height: 20px; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; color: var(--muted); }
.sk-ico-clear, .sk-ico-partly { color: var(--sun); }
.sk-ico-snow, .sk-ico-rain { color: var(--top); }
.sk-arrow { margin: 0 3px; color: var(--muted); }

/* The day tabs of the chart (step 15): four to a row at every width - a narrow tab shortens its
   summary, never its name. The open day's tab is drawn as pressed (dayStyles). */
.sk-dtabs { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 4px; margin: 20px 0 0; }
.sk-dt { position: relative; display: flex; flex-direction: column; align-items: center; gap: 1px; min-width: 0; min-height: 50px; padding: 6px 2px 5px; border: 1px solid var(--hairline); border-radius: 10px; background: var(--surface); text-align: center; cursor: pointer; user-select: none; }
.sk-dtn { font-size: 0.8rem; font-weight: 620; white-space: nowrap; }
.sk-dts { display: inline-flex; align-items: center; gap: 3px; font-size: 0.76rem; color: var(--muted); white-space: nowrap; font-variant-numeric: tabular-nums; }
.sk-dts .sk-ico { width: 16px; height: 16px; }
/* Gusts over the upper limit or rain at the top that day; the tab's title says which. */
.sk-dot { position: absolute; top: -3px; right: -3px; width: 8px; height: 8px; border-radius: 50%; background: var(--warn-2); box-shadow: 0 0 0 1.5px var(--surface); }
.sk-ds-long { display: none; }
@media (max-width: 370px) {
  .sk-dtn { font-size: 0.76rem; }
  .sk-dts { gap: 2px; font-size: 0.7rem; }
  .sk-dts .sk-ico { width: 14px; height: 14px; }
}
@media (min-width: 560px) {
  .sk-dtabs { gap: 8px; }
  .sk-dt { padding: 7px 6px 6px; }
  .sk-dtn { font-size: 0.88rem; }
  .sk-dts { font-size: 0.8rem; }
  .sk-ds-long { display: inline; }
  .sk-ds-short { display: none; }
  .sk-dot { top: 7px; right: 8px; }
}
/* Every day's chart lies in the same cell, only the open one is seen: the section is as high as its
   highest day whichever tab is open, so a tab never moves the page. */
.sk-days { display: grid; }
.sk-day { grid-area: 1 / 1; min-width: 0; visibility: hidden; }
.sk-dayinfo { margin: 10px 0 2px; font-size: 0.8rem; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sk-dayinfo b { font-weight: 600; color: var(--text); }

/* The chart (step 14): drawn for the room it has. */
.sk-wx { min-width: 0; }
.sk-plot { max-width: 100%; }

.sk-alert { display: inline-block; padding: 1px 6px; border-radius: 4px; background: var(--top); color: #fff; font-size: 0.7rem; font-weight: 700; letter-spacing: 0.03em; vertical-align: 1px; white-space: nowrap; }
.sk-rep { margin: 6px 0 0; }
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

.sk-svg { display: block; width: 100%; height: auto; }
.sk-ptitle { fill: var(--text); font-size: 10px; font-weight: 600; }
.sk-tick { fill: var(--muted); font-size: 9px; }
/* Not "sk-grid": that is the element around the resorts, and a stroke set there is inherited by
   every text and shape of every chart inside it. */
.sk-gridline { stroke: var(--grid); stroke-width: 1; }
.sk-ref { stroke: var(--ref); stroke-width: 1; stroke-dasharray: 4 3; }
.sk-reftick { font-weight: 600; }
.sk-line { fill: none; stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; }
.sk-line.sk-top { stroke: var(--top); }
/* The top's temperature above 0 °C (step 14e): the warning colour of the other rows - the stronger one,
   the pale amber fill would not carry a 2px line. The valley's sentence under that row. */
.sk-line.sk-warm { stroke: var(--warn-2); }
.sk-valley { fill: var(--warn-text); font-size: 9px; font-weight: 600; }
/* A point of a line whose model gives a value only every third hour (step 15), in the line's colour. */
.sk-pt.sk-top, .sk-pt.sk-mean, .sk-pt.sk-gust { fill: var(--top); }
.sk-pt.sk-warm { fill: var(--warn-2); }
/* A sentence in an empty plot: nothing falls that day, or the model has no value. */
/* "výhľad" in the chart of a day from the coarser model. */
.sk-plotnote { fill: var(--muted); font-size: 9px; font-style: italic; paint-order: stroke; stroke: var(--surface); stroke-width: 5px; stroke-linejoin: round; }
.sk-bar.sk-snow { fill: var(--snow); stroke: var(--snow-edge); stroke-width: 1; }
.sk-bar.sk-rain { fill: var(--rain); }
/* Wind (step 13c): the mean wind the main line, the gusts a band over it with a thin top edge. */
.sk-line.sk-mean { stroke: var(--top); }
.sk-line.sk-gust { stroke: var(--top); stroke-width: 1; }
.sk-band.sk-gust { fill: var(--gust); }
.sk-band.sk-warn1 { fill: var(--warn-1); }
.sk-band.sk-warn2 { fill: var(--warn-2); }
.sk-ref.sk-zero { stroke: var(--text); stroke-opacity: 0.6; stroke-dasharray: none; }
.sk-nowline { stroke: var(--text); stroke-width: 1; }
.sk-nowlabel { fill: var(--text); font-size: 9px; font-weight: 600; }
.sk-endlabel { fill: var(--text); font-size: 9px; }
.sk-endlabel.sk-strong { font-weight: 650; }
.sk-endlabel.sk-soft { fill: var(--muted); font-size: 8px; }
/* The visibility strip (step 13b): one hue darkening with the level, the word always in the span or named in the title row.
   The cloud cover's strip over it (step 17) is drawn the same way in its own blue-grey. */
.sk-vspan.sk-v-good, .sk-vplate.sk-v-good { fill: var(--vis-good); }
.sk-vspan.sk-v-reduced, .sk-vplate.sk-v-reduced { fill: var(--warn-1); }
.sk-vspan.sk-v-poor, .sk-vplate.sk-v-poor { fill: var(--warn-2); }
.sk-vspan.sk-c-clear, .sk-vplate.sk-c-clear { fill: var(--cloud-1); }
.sk-vspan.sk-c-partly, .sk-vplate.sk-c-partly { fill: var(--cloud-2); }
.sk-vspan.sk-c-cloudy, .sk-vplate.sk-c-cloudy { fill: var(--cloud-3); }
.sk-vspan.sk-c-overcast, .sk-vplate.sk-c-overcast { fill: var(--cloud-4); }
.sk-vspan.sk-v-none, .sk-vspan.sk-c-none { fill: transparent; stroke: var(--hairline); stroke-dasharray: 3 2; }
.sk-vplate.sk-v-none, .sk-vplate.sk-c-none { fill: var(--surface); }
.sk-vword { fill: var(--text); font-size: 9px; }
.sk-vword.sk-v-poor { fill: var(--warn-2-text); font-weight: 600; }
/* Pointing at a word or the "now" line in the strip reaches the span under it, which names itself. */
.sk-vplate, .sk-vword, .sk-nowline { pointer-events: none; }
.sk-vword.sk-v-none, .sk-vword.sk-c-none { fill: var(--muted); font-style: italic; }
.sk-hit { fill: transparent; }
.sk-hit:hover { fill: var(--lift); }

/* The footer is one line (step 15c): "Použité dáta" opens a dialog with the sources and their licences. */
footer { margin: 30px 0 0; padding-top: 10px; border-top: 1px solid var(--hairline); font-size: 0.82rem; color: var(--muted); }
footer p { margin: 0 0 6px; }
#sk-about-open { min-height: 40px; padding: 0; border: 0; background: none; color: var(--accent); text-decoration: underline; }
.sk-about { width: min(560px, calc(100vw - 28px)); max-height: calc(100vh - 40px); padding: 0; border: 1px solid var(--hairline); border-radius: 12px; background: var(--surface); color: var(--text); }
.sk-about::backdrop { background: rgba(0, 0, 0, 0.5); }
.sk-about-box { padding: 16px 16px 14px; font-size: 0.86rem; }
.sk-about h2 { margin: 0 0 10px; font-size: 1.05rem; }
.sk-about p { margin: 0 0 8px; }
.sk-about form { margin: 14px 0 0; text-align: right; }
.sk-about form button { min-height: 40px; padding: 0 16px; font-weight: 550; }

@media (max-width: 560px) {
  h1 { font-size: 1.35rem; }
  .sk-resort { padding: 14px 10px 6px; }
  .sk-lv { font-size: 0.84rem; }
  .sk-lv th, .sk-lv td { padding: 6px 4px; }
  .sk-resort h3 { margin-top: 16px; }
  .sk-ico { width: 18px; height: 18px; }
}
`;

/**
 * The rules behind the resort tabs: a resort whose radio button is not checked is hidden and the label
 * of the checked one is drawn as the open tab. One set per resort, because CSS cannot pair the n-th
 * button with the n-th resort by itself. Written as "hide the others", so a resort without a rule
 * stays visible.
 */
/**
 * The rules behind the day tabs of the chart (step 15): the tab of the checked day button is drawn as
 * pressed and only that day's chart is seen. The buttons are counted from the page's first day (renderSki
 * in ski-ui.js), one more than a resort has tabs for.
 */
function dayStyles(): string {
  let css = "";
  for (let i = 0; i <= 4; i++) {
    const on = `#sk-d${i}:checked ~ .sk-grid`;
    css +=
      `${on} .sk-dt${i} { background: var(--accent); border-color: var(--accent); color: var(--on-accent); }\n` +
      `${on} .sk-dt${i} .sk-dts, ${on} .sk-dt${i} .sk-ico { color: inherit; }\n` +
      `${on} .sk-dt${i} .sk-dot { box-shadow: 0 0 0 1.5px var(--accent); }\n` +
      `#sk-d${i}:focus-visible ~ .sk-grid .sk-dt${i} { outline: 2px solid var(--accent); outline-offset: 2px; }\n` +
      `${on} .sk-day${i} { visibility: visible; }\n`;
  }
  return css;
}

function tabStyles(resorts: { id: string }[]): string {
  return resorts
    .map(({ id }) => {
      const tab = `input[id="sk-t-${id}"]`;
      const label = `.sk-tabs label[for="sk-t-${id}"]`;
      return (
        `${tab}:not(:checked) ~ .sk-grid [id="sk-r-${id}"] { display: none; }\n` +
        `${tab}:checked ~ ${label} { background: var(--accent); border-color: var(--accent); color: var(--on-accent); }\n` +
        `${tab}:focus-visible ~ ${label} { outline: 2px solid var(--accent); outline-offset: 2px; }\n`
      );
    })
    .join("");
}

interface SnapshotLike {
  fetchedAtMs: number;
  config: {
    resorts: { id: string; name: string }[];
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
  // The sources and their licences: the text of the "Použité dáta" dialog (step 15c; the footer's
  // paragraphs until then), repeated in the footer itself for a reader without JavaScript.
  const credits =
    `\n  <p>Predpoveď nevie, či je stredisko otvorené ani aký je sneh na zjazdovke. Pred cestou pozrite snehovú správu a webkameru.</p>` +
    `\n  <p>Dáta: <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo</a> (DWD ICON-D2 a ECMWF IFS).</p>` +
    `\n  <p>Pravdepodobnosť prašanu je kalibrovaná na meraniach <a href="https://data.hub.geosphere.at/" target="_blank" rel="noopener">GeoSphere Austria</a> (CC BY 4.0) a <a href="https://ehyd.gv.at/" target="_blank" rel="noopener">eHYD</a> (Datenquelle: ehyd.gv.at).</p>` +
    avalancheCredit +
    operationsCredit +
    webcamCredit;
  // Escaping "<" keeps any string value from ending the JSON block early.
  const json = JSON.stringify(snapshot).replace(/</g, "\\u003c");

  return `<!doctype html>
<html lang="sk">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Lyžiarske podmienky</title>
<meta name="description" content="Počasie hore a dole, nový sneh a lavínový stupeň: ${names}. Teraz a na štyri dni." />
<style>${STYLES}${dayStyles()}${tabStyles(snapshot.config.resorts)}</style>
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
  <button type="button" id="sk-about-open" commandfor="sk-about" command="show-modal" aria-haspopup="dialog">Použité dáta</button>
  <noscript>${credits}
  </noscript>
</footer>
<dialog id="sk-about" class="sk-about" aria-labelledby="sk-about-title" closedby="any">
<div class="sk-about-box">
  <h2 id="sk-about-title">Použité dáta</h2>${credits}
  <form method="dialog"><button>Zavrieť</button></form>
</div>
</dialog>
</div>
<script type="application/json" id="sk-snapshot">${json}</script>
<script type="module">
${clientBundle()}
</script>
</body>
</html>
`;
}
