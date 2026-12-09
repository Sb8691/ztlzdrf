/**
 * The ski page's drawing code, as plain ESM JavaScript with no imports.
 *
 * It is inlined into docs/index.html right after src/ski-core.js, so the two share one scope and
 * everything core exports (localTimeMs, buildSkiSnapshot, ...) is simply in reach. Rendering is a
 * pure function from a snapshot to an HTML string (renderSki) - the tests call it without a DOM,
 * and the browser calls it again after every refresh. Only boot() touches the document, and only
 * when there is one.
 *
 * Since step 11b the page is one block per resort: the weather "now" at the base, middle and top
 * station, the days ahead with the same three columns, the powder alert, the avalanche level and the
 * hourly chart. Since step 11c it also carries what the resort itself reports: open lifts and pistes
 * and the snow depth of its snow report, each with its source and time; since step 11d the current
 * image of two webcams where the provider allows embedding. The good / fair / bad shares and the ten-day outlook are no longer drawn (the owner's
 * decision of 9 Dec 2026); the snapshot still carries them for the season log. Since step 12b "now"
 * is one row of key values (top and base only) with small charts over the resort's lift hours and the
 * night's new snow under it; the forecast table keeps its three heights. Since step 12c the avalanche
 * tile carries the tendency and the region (the line under the row is gone), new snow is drawn in
 * centimetres, and the webcam images are switched off in the config (the owner's decision). Since step
 * 13 the row has a tile for the visibility at the top, and since step 13b the lift-hours charts end with
 * a strip of it hour by hour, by the same rule. Since step 13c the mean wind is the wind panel's line and
 * the gusts a band over it, and the charts keep one colour to one meaning (below).
 *
 * In the charts colour follows the station: blue is the top station, plum the base - in both charts,
 * from the same CSS variables. New snow is a lighter blue, rain blue-green. Amber and orange only ever
 * warn: gusts over the day rules' limits, reduced and poor visibility, a base above 0 °C. A danger
 * level or a sky always carries its number or word, never colour alone.
 */

/** Temperature during the snowfall, the page's word for each band (METODIKA §4.5). */
const BAND_WORD = { dry: "suchý", moist: "vlhší", wet: "mokrý" };
/** The POWDER_SNEH stage of a day whose probability reaches the flag threshold. */
const STAGE_WORD = { alert: "POWDER ALERT", pozor: "POWDER POZOR", vyhlad: "POWDER VÝHĽAD" };
/** A day's head names the powder chance from here on, so dry days stay quiet. */
const POWDER_LINE_FROM = 0.05;
/** A day cell names the lift hours' rain or snow from this much water on. */
const DAY_PRECIP_FROM_MM = 0.5;
/** The forecast opens on this many days; the switch adds the rest. */
const NEAR_DAYS = 3;
/** The three stations of a resort as the tables' columns name them. */
const LEVEL_NAME = { base: "dole", mid: "stred", top: "hore" };
/** One word for the sky (skyOf in ski-core.js); "fog" is a station inside the cloud. */
const SKY_WORD = { clear: "jasno", partly: "polojasno", cloudy: "oblačno", overcast: "zamračené", fog: "hmla", snow: "sneží", rain: "prší" };
/** EAWS danger levels in Slovak, the words the Slovak mountain rescue service uses for the same scale. */
const LEVEL_WORD = { 1: "nízke", 2: "mierne", 3: "zvýšené", 4: "vysoké", 5: "veľmi vysoké" };
/** The bulletin's tendency for the day after it. */
const TENDENCY_WORD = { steady: "ďalší deň bez zmeny", increasing: "ďalší deň stúpa", decreasing: "ďalší deň klesá" };
/** The visibility at the top (visibilityAt, step 13): the level's word and what lowers it. */
const VIS_WORD = { good: "dobrá", reduced: "zhoršená", poor: "zlá" };
const VIS_CAUSE = { cloud: "hore v oblaku", heavySnow: "husté sneženie", fog: "v okolí hmla", snow: "sneženie", haze: "v okolí opar" };
/** What the gust limits mean - the day rules' own words (cfg.rules: above gustFairKmh it is windy, above
 * gustBadKmh lifts may stop). They are this page's rules, not a resort's operating limits. */
const GUST_WORD = { fair: "veterno", bad: "lanovky môžu stáť" };
const NB = " ";

function esc(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Slovak decimal comma; `digits` decimals at most, trailing zeros dropped. */
function num(value, digits = 0) {
  const f = 10 ** digits;
  return String(Math.round(value * f) / f).replace(".", ",").replace(/^-0$/, "0").replace("-", "−");
}

function utcDate(isoDate) {
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

/** "so 5. 12." */
function dayLabel(isoDate) {
  const d = utcDate(isoDate);
  const weekday = new Intl.DateTimeFormat("sk-SK", { weekday: "short", timeZone: "UTC" }).format(d);
  return `${weekday} ${d.getUTCDate()}.${NB}${d.getUTCMonth() + 1}.`;
}

/** "dnes 14:05" / "včera 23:10" / "5. 12. 14:05" in the resorts' zone; without `nowMs` always the
 * date form, for text that must stay true however late it is read. */
function clockLabel(ms, nowMs, timeZone) {
  const p = localParts(ms, timeZone);
  const time = `${p.hour}:${p.minute}`;
  if (nowMs === null) return `${Number(p.day)}.${NB}${Number(p.month)}. ${time}`;
  const date = localDateOf(ms, timeZone);
  const today = localDateOf(nowMs, timeZone);
  if (date === today) return `dnes ${time}`;
  if (date === addDays(today, -1)) return `včera ${time}`;
  return `${Number(p.day)}.${NB}${Number(p.month)}. ${time}`;
}

function range(min, max, unit) {
  const a = num(min);
  const b = num(max);
  return a === b ? `${a}${NB}${unit}` : `${a} až ${b}${NB}${unit}`;
}

/** "35 %" from a probability. */
function pct(p) {
  return `${Math.round(p * 100)}${NB}%`;
}

/** The stage badge of a day whose POWDER_SNEH probability reaches the flag threshold, else "". */
function powderBadge(day) {
  const ps = day.powderSnow;
  return ps && ps.alert && ps.stage ? `<b class="sk-alert">${STAGE_WORD[ps.stage]}</b>` : "";
}

function links(resort, ava, cfg) {
  const bulletin = ava ? `<a href="${esc(ava.pageUrl)}" target="_blank" rel="noopener">Lavínová správa</a>` : "";
  // The resort's interactive map is where its lift and piste counts come from: with the source line
  // gone from under the report (step 12a) this link and the footer are how that source is named.
  const src = cfg.operations && cfg.operations.lifts;
  const id = resort.operations && resort.operations.intermaps;
  const map = src && src.enabled && id ? `<a href="${esc(src.site.replace("{id}", id))}" target="_blank" rel="noopener">Mapa lanoviek (${esc(src.name)})</a>` : "";
  return (
    `<p class="sk-links"><a href="${esc(resort.links.snowReport)}" target="_blank" rel="noopener">Snehová správa</a>` +
    `<a href="${esc(resort.links.webcam)}" target="_blank" rel="noopener">Webkamera</a>${bulletin}${map}</p>`
  );
}

/** The danger level in its EAWS colour; the number is always there, never colour alone. */
function levelMark(level) {
  return `<b class="sk-lvl sk-lvl${level}">${level}</b>`;
}

/**
 * What stands under the avalanche level in its tile (step 12c; until then a line of its own under the
 * row, which said the level a second time): the tendency for the day after, the region's name, and a
 * note when the bulletin in hand is for the day before the lift day (tomorrow's edition is not out
 * before 17:00).
 */
function avalancheNote(e, ava, liftDate, nowMs, cfg) {
  const bits = [];
  if (e.tendency) bits.push(TENDENCY_WORD[e.tendency]);
  bits.push(esc(e.regionName));
  if (ava.date !== liftDate) bits.push(`správa na ${esc(dayLabel(ava.date))}${ava.validToMs ? `, platí do ${esc(clockLabel(ava.validToMs, nowMs, cfg.timezone))}` : ""}`);
  return `<small>${bits.join(" · ")}</small>`;
}

/** " · lavínová správa dnes 8:00" for the line of model runs, "" without a bulletin. */
function avalancheSource(ava, nowMs, cfg) {
  if (!ava || !ava.publishedAtMs) return "";
  return ` · lavínová správa ${esc(clockLabel(ava.publishedAtMs, nowMs, cfg.timezone))}`;
}

/** "mimo sezóny (bežne od 22. 11. do 26. 4.)" outside the resort's usual season, else "". A note only:
 * whether lifts run is the snow report's business. */
function seasonNote(resort, isoDate) {
  const s = resort && resort.season;
  if (!s) return "";
  const md = isoDate.slice(5);
  const inSeason = s.opens <= s.closes ? md >= s.opens && md <= s.closes : md >= s.opens || md <= s.closes;
  const dm = (x) => `${Number(x.slice(3))}.${NB}${Number(x.slice(0, 2))}.`;
  return inSeason ? "" : `mimo sezóny (bežne od ${dm(s.opens)} do ${dm(s.closes)})`;
}

// Hourly charts: one small panel per measure on a shared time axis, never two y-scales in one.
const CW = 360;
const PAD = { left: 34, right: 8, top: 16, bottom: 4 };
const PANEL_H = 74;
const AXIS_H = 20;
/** In the five-day chart an hour of lift operation is drawn this many times as wide as an hour of the
 * night, so the lift hours (7 of 24) take about three fifths of each day (step 12b). */
const LIFT_HOUR_WIDTH = 4;
/** The right margin of a chart whose lines are named at their ends, and the least distance of two such names. */
const END_LABEL_RIGHT = 42;
const END_LABEL_GAP = 10;
/** The row above the lift-hours charts that holds the word "teraz". */
const NOW_ROW_H = 12;
/** The height of the visibility strip under the lift-hours charts (step 13b). */
const STRIP_H = 18;
/** About how wide a character of the charts' 9px text is, to tell whether a word fits a span. */
const CHAR_W = 5.2;

function niceStep(span, target) {
  const raw = span / target;
  const mag = 10 ** Math.floor(Math.log10(raw));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * mag >= raw) return m * mag;
  return 10 * mag;
}

/** "9:00" / "8:30" from a local decimal hour. */
function hourText(hour) {
  const whole = Math.floor(hour);
  return `${whole}:${String(Math.round((hour - whole) * 60)).padStart(2, "0")}`;
}

/**
 * A time axis across the chart's width. `segments` are consecutive spans `[fromMs, toMs, weight]`: an
 * hour of a span is drawn `weight` times as wide as an hour of weight 1. Instants outside the spans
 * land on the nearer edge.
 */
function timeScale(segments, right = PAD.right) {
  const x0 = PAD.left;
  const x1 = CW - right;
  const total = segments.reduce((sum, [a, b, k]) => sum + (b - a) * k, 0);
  return (ms) => {
    let w = 0;
    for (const [a, b, k] of segments) w += Math.min(Math.max(ms - a, 0), b - a) * k;
    return x0 + (total ? w / total : 0) * (x1 - x0);
  };
}

/**
 * One panel: `values` are the series over the stamps `h.timesMs`, drawn as lines or (with `bars`) as
 * one bar per hour; a series' `cls` may be a function of the hour's index (the precipitation bars are
 * snow or rain). A line with a `label` is named at its right end, in the margin `opts.right` keeps
 * free (the same margin the panel's `opts.xOf` was made with), its name styled by `labelCls`.
 * `opts.xOf` places an instant, `opts.bands` are shaded spans (lift hours), `opts.dayLinesMs` day
 * boundaries, `opts.under(yOf)` areas drawn under the reference lines (the gust band, step 13c),
 * `opts.refs` horizontal reference lines and `opts.nowX` the vertical "now" line.
 */
function panel(h, title, values, opts) {
  const x0 = PAD.left;
  const x1 = CW - (opts.right ?? PAD.right);
  const xOf = opts.xOf;
  const finite = values.flatMap((s) => s.data).filter((v) => v !== null && v !== undefined);
  let lo = Math.min(opts.floor ?? Infinity, ...finite, ...(opts.refs ?? []).map((r) => r.value));
  let hi = Math.max(opts.ceil ?? -Infinity, ...finite, ...(opts.refs ?? []).map((r) => r.value));
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
    lo = 0;
    hi = 1;
  }
  const step = niceStep(hi - lo || 1, 3);
  lo = Math.floor(lo / step) * step;
  hi = Math.ceil(hi / step) * step;
  if (hi === lo) hi = lo + step;
  const y0 = PAD.top;
  const y1 = PAD.top + PANEL_H;
  const yOf = (v) => y1 - ((v - lo) / (hi - lo)) * (y1 - y0);

  let svg = `<text class="sk-ptitle" x="${x0}" y="11">${esc(title)}</text>`;
  // Lift hours, so it is visible which part of each day the verdict is about.
  for (const [fromMs, toMs] of opts.bands ?? []) {
    const a = xOf(fromMs);
    const b = xOf(toMs);
    svg += `<rect class="sk-lift" x="${a.toFixed(1)}" y="${y0}" width="${(b - a).toFixed(1)}" height="${PANEL_H}"/>`;
  }
  for (let v = lo; v <= hi + 1e-9; v += step) {
    const y = yOf(v).toFixed(1);
    svg += `<line class="sk-gridline" x1="${x0}" x2="${x1}" y1="${y}" y2="${y}"/><text class="sk-tick" x="${x0 - 4}" y="${(+y + 3.5).toFixed(1)}" text-anchor="end">${num(v, 1)}</text>`;
  }
  for (const ms of opts.dayLinesMs ?? []) {
    const x = xOf(ms).toFixed(1);
    svg += `<line class="sk-dayline" x1="${x}" x2="${x}" y1="${y0}" y2="${y1}"/>`;
  }
  if (opts.under) svg += opts.under(yOf);
  for (const r of opts.refs ?? []) {
    const y = yOf(r.value).toFixed(1);
    svg += `<line class="sk-ref${r.cls ? ` ${r.cls}` : ""}" x1="${x0}" x2="${x1}" y1="${y}" y2="${y}"/>`;
    if (r.label) svg += `<text class="sk-reflabel" x="${x1 - 2}" y="${(+y - 3).toFixed(1)}" text-anchor="end">${esc(r.label)}</text>`;
  }
  const ends = [];
  for (const s of values) {
    const clsAt = typeof s.cls === "function" ? s.cls : () => s.cls;
    if (opts.bars) {
      // Each bar covers the hour its accumulation belongs to (the stamp ends the hour).
      h.timesMs.forEach((t, i) => {
        const v = s.data[i];
        if (v === null || v === undefined || v <= 0) return;
        const from = xOf(t - HOUR_MS);
        const width = xOf(t) - from;
        if (width < 0.05) return; // an hour that ends where the axis begins
        const gap = Math.min(2, width * 0.3);
        const top = yOf(v);
        svg += `<rect class="sk-bar ${clsAt(i)}" x="${(from + gap / 2).toFixed(1)}" y="${top.toFixed(1)}" width="${(width - gap).toFixed(1)}" height="${(y1 - top).toFixed(1)}"/>`;
      });
    } else {
      // A gap breaks the line; it is never bridged.
      let d = "";
      let pen = false;
      let endY = null;
      h.timesMs.forEach((t, i) => {
        const v = s.data[i];
        if (v === null || v === undefined) {
          pen = false;
          return;
        }
        d += `${pen ? "L" : "M"}${xOf(t).toFixed(1)},${yOf(v).toFixed(1)}`;
        pen = true;
        endY = yOf(v);
      });
      if (d) svg += `<path class="sk-line ${clsAt(0)}" d="${d}"/>`;
      if (d && s.label) ends.push({ y: endY, label: s.label, cls: s.labelCls });
    }
  }
  // Each labelled line is named where it ends; two that end close together are moved apart.
  ends.sort((a, b) => a.y - b.y);
  ends.forEach((e, i) => {
    e.y = Math.max(e.y, i ? ends[i - 1].y + END_LABEL_GAP : y0 + 3);
  });
  for (let i = ends.length - 1; i >= 0; i--) {
    ends[i].y = Math.min(ends[i].y, i < ends.length - 1 ? ends[i + 1].y - END_LABEL_GAP : y1);
    svg += `<text class="sk-endlabel${ends[i].cls ? ` ${ends[i].cls}` : ""}" x="${x1 + 4}" y="${(ends[i].y + 3).toFixed(1)}">${esc(ends[i].label)}</text>`;
  }
  if (has(opts.nowX)) svg += `<line class="sk-nowline" x1="${opts.nowX.toFixed(1)}" x2="${opts.nowX.toFixed(1)}" y1="${y0}" y2="${y1}"/>`;
  return { svg, height: y1 + PAD.bottom };
}

/**
 * The band between two lines over the stamps `h.timesMs` - `lo` below, `hi` above - cut into
 * horizontal zones `{ from, to, cls }`: one path per zone, holding the part of the band inside it
 * (step 13c: the gusts over the mean wind, amber above one limit and orange above the other). Where
 * `hi` is under `lo` the band is empty; a missing value in either breaks it. Exact for lines drawn
 * straight between the stamps: every point where a line crosses a zone's edge or the other line is a
 * corner of the path.
 */
function bandZones(h, lo, hi, zones, xOf, yOf) {
  let svg = "";
  for (const z of zones) {
    const clamp = (v) => Math.min(Math.max(v, z.from), z.to);
    let d = "";
    const draw = (run) => {
      if (run.length < 2) return;
      const pts = [];
      run.forEach((i, k) => {
        pts.push({ t: h.timesMs[i], lo: lo[i], hi: hi[i] });
        const j = run[k + 1];
        if (j === undefined) return;
        // Where, as a share of the way to the next stamp, a line meets an edge or the other line.
        const cuts = [];
        const meet = (a0, a1, b0, b1) => {
          const den = a1 - a0 - (b1 - b0);
          const s = den === 0 ? NaN : (b0 - a0) / den;
          if (s > 0 && s < 1) cuts.push(s);
        };
        for (const edge of [z.from, z.to]) {
          if (!Number.isFinite(edge)) continue;
          meet(lo[i], lo[j], edge, edge);
          meet(hi[i], hi[j], edge, edge);
        }
        meet(hi[i], hi[j], lo[i], lo[j]);
        cuts.sort((a, b) => a - b);
        for (const s of cuts) pts.push({ t: h.timesMs[i] + s * (h.timesMs[j] - h.timesMs[i]), lo: lo[i] + s * (lo[j] - lo[i]), hi: hi[i] + s * (hi[j] - hi[i]) });
      });
      const up = pts.map((p) => clamp(Math.max(p.hi, p.lo)));
      const down = pts.map((p) => clamp(p.lo));
      if (!up.some((v, k) => v - down[k] > 1e-9)) return;
      d += pts.map((p, k) => `${k ? "L" : "M"}${xOf(p.t).toFixed(1)},${yOf(up[k]).toFixed(1)}`).join("");
      for (let k = pts.length - 1; k >= 0; k--) d += `L${xOf(pts[k].t).toFixed(1)},${yOf(down[k]).toFixed(1)}`;
      d += "Z";
    };
    let run = [];
    h.timesMs.forEach((_, i) => {
      if (has(lo[i]) && has(hi[i])) run.push(i);
      else {
        draw(run);
        run = [];
      }
    });
    draw(run);
    if (d) svg += `<path class="sk-band ${z.cls}" d="${d}"/>`;
  }
  return svg;
}

/** The gust zones over a band's lower line: below the first limit, between the limits, above both. */
function gustZones(r, withCalm) {
  return [
    ...(withCalm ? [{ from: -Infinity, to: r.gustFairKmh, cls: "sk-gust" }] : []),
    { from: r.gustFairKmh, to: r.gustBadKmh, cls: "sk-warn1" },
    { from: r.gustBadKmh, to: Infinity, cls: "sk-warn2" },
  ];
}

/** The gust limits of the day rules as dashed reference lines, each named with what it means. */
function gustRefs(r) {
  return [
    { value: r.gustFairKmh, label: `${r.gustFairKmh} ${GUST_WORD.fair}` },
    { value: r.gustBadKmh, label: `${r.gustBadKmh} ${GUST_WORD.bad}` },
  ];
}

/** Hourly stamps as runs of consecutive hours: "11:00–13:00, 15:00". */
function hourRuns(timesMs, tz) {
  const clock = (t) => `${Number(localParts(t, tz).hour)}:${localParts(t, tz).minute}`;
  const runs = [];
  for (const t of timesMs) {
    const last = runs[runs.length - 1];
    if (last && t - last[1] === HOUR_MS) last[1] = t;
    else runs.push([t, t]);
  }
  return runs.map(([a, b]) => (b > a ? `${clock(a)}–${clock(b)}` : clock(a))).join(", ");
}

/**
 * The visibility strip (step 13b): one row under the lift-hours panels, the hours of one level joined
 * into a span with the level's word in it - and its cause when all its hours share one and there is
 * room. A span too narrow for its word stays without one; the title row then names the three shades
 * (and the empty span), so the shade never says the level alone. An hour without a level (a missing
 * input) is an empty outlined span, never "dobrá". `cells` are visibilityOf's answers for the stamps `h.timesMs`, each drawn
 * from half an hour before its stamp to half an hour after (as the hover strips). Every span names its
 * hours, level and cause when pointed at (step 13c) - the narrow ones too - and the "now" line passes
 * behind the words, never through them.
 */
function visibilityStrip(h, cells, opts, tz) {
  const x0 = PAD.left;
  const xOf = opts.xOf;
  const y0 = PAD.top;
  let spans = "";
  let words = "";
  let unnamed = false;
  let emptyUnnamed = false;
  for (const run of levelRuns(cells)) {
    // Two spans meet with a gap of 2: each gives up 1 on a side another span touches.
    const a = xOf(h.timesMs[run.from] - HOUR_MS / 2) + (run.from > 0 ? 1 : 0);
    const b = xOf(h.timesMs[run.to] + HOUR_MS / 2) - (run.to < cells.length - 1 ? 1 : 0);
    const width = b - a;
    if (width < 1) continue;
    const cls = run.level ? `sk-v-${run.level}` : "sk-v-none";
    const causes = [...new Set(cells.slice(run.from, run.to + 1).map((c) => c.cause))];
    const word = run.level ? VIS_WORD[run.level] : "bez údaja";
    const named = causes.filter(Boolean).map((c) => VIS_CAUSE[c]);
    const clock = (t) => `${Number(localParts(t, tz).hour)}:${localParts(t, tz).minute}`;
    const hours = run.to > run.from ? `${clock(h.timesMs[run.from])}–${clock(h.timesMs[run.to])}` : clock(h.timesMs[run.from]);
    const tip = `Viditeľnosť hore ${hours}: ${word}${named.length ? ` · ${named.join(", ")}` : ""}`;
    spans += `<rect class="sk-vspan ${cls}" x="${a.toFixed(1)}" y="${y0}" width="${width.toFixed(1)}" height="${STRIP_H}" rx="3"><title>${esc(tip)}</title></rect>`;
    const options = [...(run.level && causes.length === 1 && causes[0] ? [`${word} · ${VIS_CAUSE[causes[0]]}`] : []), word];
    const fit = options.find((w) => w.length * CHAR_W + 8 <= width);
    if (fit) {
      // A plate of the span's own shade under the word hides the "now" line there.
      const mid = (a + b) / 2;
      const plate = fit.length * CHAR_W + 4;
      words +=
        `<rect class="sk-vplate ${cls}" x="${(mid - plate / 2).toFixed(1)}" y="${y0 + 3}" width="${plate.toFixed(1)}" height="${STRIP_H - 6}" rx="2"/>` +
        `<text class="sk-vword ${cls}" x="${mid.toFixed(1)}" y="${y0 + STRIP_H / 2 + 3}" text-anchor="middle">${esc(fit)}</text>`;
    } else {
      unnamed = true;
      if (!run.level) emptyUnnamed = true;
    }
  }
  let title = `<text class="sk-ptitle" x="${x0}" y="11">Viditeľnosť hore</text>`;
  if (unnamed) {
    // The shades named in the title row, from where the title ends (into the right margin, which
    // that row leaves free); the empty span too when one of them went without its words.
    let x = x0 + 104;
    for (const level of ["good", "reduced", "poor", ...(emptyUnnamed ? [null] : [])]) {
      const word = level ? VIS_WORD[level] : "bez údaja";
      title += `<rect class="sk-vspan ${level ? `sk-v-${level}` : "sk-v-none"}" x="${x.toFixed(1)}" y="3" width="10" height="9" rx="2"/><text class="sk-tick" x="${(x + 13).toFixed(1)}" y="11">${word}</text>`;
      x += 13 + word.length * CHAR_W + 8;
    }
  }
  const now = has(opts.nowX) ? `<line class="sk-nowline" x1="${opts.nowX.toFixed(1)}" x2="${opts.nowX.toFixed(1)}" y1="${y0}" y2="${y0 + STRIP_H}"/>` : "";
  return { svg: title + spans + now + words, height: y0 + STRIP_H + PAD.bottom };
}

/** Consecutive hours of one visibility level (null too), as index spans `{ level, from, to }`. */
function levelRuns(cells) {
  const runs = [];
  cells.forEach((c, i) => {
    const last = runs[runs.length - 1];
    if (last && last.level === c.level) last.to = i;
    else runs.push({ level: c.level, from: i, to: i });
  });
  return runs;
}

/** The strip in words, for the chart's label: "dobrá 9:00–12:00, zlá 13:00–16:00". */
function sightRuns(cells, timesMs, tz) {
  const clock = (t) => `${Number(localParts(t, tz).hour)}:${localParts(t, tz).minute}`;
  return levelRuns(cells)
    .map((r) => `${r.level ? VIS_WORD[r.level] : "bez údaja"} ${clock(timesMs[r.from])}${r.to > r.from ? `–${clock(timesMs[r.to])}` : ""}`)
    .join(", ");
}

/** Panels one under the other from `top` down; returns the markup and where the next one would start. */
function stackPanels(panels, top = 0) {
  let y = top;
  let body = "";
  for (const p of panels) {
    body += `<g transform="translate(0,${y})">${p.svg}</g>`;
    y += p.height + 8;
  }
  return { body, y };
}

/**
 * The five-day hourly chart (the second horizon's model), a detail to open. Since step 12b the nights
 * are narrowed on the time axis: every day is as wide as the others, but within it an hour of lift
 * operation is LIFT_HOUR_WIDTH times as wide as an hour outside it. Day boundaries are drawn at the
 * real midnights and named below. Since step 13c in the colours of the lift-hours charts: new snow in
 * the lighter blue, and the gusts over the day rules' limits filled amber, over the higher one orange.
 */
function hourlyChart(resort, hourly, dates, cfg) {
  if (!hourly || hourly.timesMs.length === 0) return "";
  const tz = cfg.timezone;
  const r = cfg.rules;
  const hrs = liftHoursOf(resort, cfg);
  const fromMs = hourly.timesMs[0] - HOUR_MS;
  const toMs = hourly.timesMs[hourly.timesMs.length - 1];
  const bands = dates.map((date) => [localHourMs(date, hrs.open, tz), localHourMs(date, hrs.close, tz)]);
  // Night, lift hours, night - for every day, cut to the hours the data cover.
  const cuts = [fromMs, ...bands.flat().filter((ms) => ms > fromMs && ms < toMs), toMs];
  const inBand = (ms) => bands.some(([a, b]) => ms >= a && ms < b);
  const xOf = timeScale(cuts.slice(1).map((b, i) => [cuts[i], b, inBand(cuts[i]) ? LIFT_HOUR_WIDTH : 1]));
  const base = { xOf, bands, dayLinesMs: dates.slice(1).map((date) => localMidnightMs(date, tz)) };
  // Only the gusts here (the second model has no wind at the stations' height): the part over a limit
  // is filled from the limit up, as the band over the mean wind is in the lift-hours chart.
  const ground = hourly.gustKmh.map((v) => (has(v) ? 0 : null));
  const { body: panels, y } = stackPanels([
    panel(hourly, "Teplota (°C)", [
      { data: hourly.topTemp, cls: "sk-top" },
      { data: hourly.baseTemp, cls: "sk-base" },
    ], { ...base, refs: [{ value: 0, label: "0 °C" }] }),
    panel(hourly, "Sneh hore (cm za hodinu)", [{ data: hourly.snowTopCm, cls: "sk-snow" }], { ...base, bars: true, floor: 0, ceil: 1 }),
    panel(hourly, "Nárazy vetra (km/h)", [{ data: hourly.gustKmh, cls: "sk-top" }], {
      ...base,
      floor: 0,
      under: (yOf) => bandZones(hourly, ground, hourly.gustKmh, gustZones(r, false), xOf, yOf),
      refs: gustRefs(r),
    }),
  ]);
  // Day labels under the last panel, each in the middle of its day.
  let body = panels;
  for (const date of dates) {
    const x = (xOf(Math.max(fromMs, localMidnightMs(date, tz))) + xOf(Math.min(toMs, localMidnightMs(addDays(date, 1), tz)))) / 2;
    body += `<text class="sk-tick" x="${x.toFixed(1)}" y="${y + 6}" text-anchor="middle">${esc(dayLabel(date))}</text>`;
  }
  const height = y + AXIS_H - 6;
  // How many hours the gusts pass each limit, as the amber and orange fills show it.
  const over = (limit) => hourly.gustKmh.filter((v) => has(v) && v > limit).length;
  const windy = [
    over(r.gustFairKmh) ? `nárazy nad ${r.gustFairKmh}${NB}km/h (${GUST_WORD.fair}): ${over(r.gustFairKmh)}${NB}h` : "",
    over(r.gustBadKmh) ? `nad ${r.gustBadKmh}${NB}km/h (${GUST_WORD.bad}): ${over(r.gustBadKmh)}${NB}h` : "",
  ].filter(Boolean);
  const label = `Hodinový priebeh na ${resort.name}: teplota hore a dole, sneh hore a nárazy vetra${windy.length ? `; ${windy.join(", ")}` : ""}`;
  return (
    `<details class="sk-hourly"><summary>${esc(resort.name)} – hodinový priebeh</summary>` +
    `<p class="sk-legend"><span><i class="sk-top"></i>hore ${num(resort.top.elevation)}${NB}m</span><span><i class="sk-base"></i>dole ${num(resort.base.elevation)}${NB}m</span>` +
    `<span><i class="sk-liftkey"></i>prevádzka lanoviek ${hourText(hrs.open)}${NB}–${NB}${hourText(hrs.close)}</span><span>noc je na osi zúžená</span></p>` +
    `<svg class="sk-svg" viewBox="0 0 ${CW} ${height}" role="img" aria-label="${esc(label)}">${body}</svg>` +
    `</details>`
  );
}

/**
 * The night's new snow at the top as a phrase (step 12b). Read on the shown day once its lifts have
 * opened it is a look back ("od včerajšej záverečnej"); before that, and for tomorrow, the night is
 * still ahead and the phrase says it is a forecast. Under half a centimetre is "poprašok", exactly
 * nothing is said as such; a missing hour is "bez údaja", never a zero.
 */
function nightSnowText(night, date, nowMs, cfg) {
  if (night.cm === null) return `<span class="sk-none">bez údaja</span>`;
  const today = localDateOf(nowMs, cfg.timezone);
  const amount = night.cm >= 0.5 ? `<b>+${num(night.cm)}${NB}cm</b>` : night.cm > 0 ? "len poprašok" : null;
  const ahead = nowMs < night.toMs ? ` <small>(predpoveď)</small>` : "";
  if (date === today && !ahead) return amount ? `od včerajšej záverečnej ${amount}` : "v noci nesnežilo";
  if (date === today) return amount ? `od včerajšej záverečnej do dnešného rána ${amount}${ahead}` : `do dnešného rána nenasneží${ahead}`;
  if (date === addDays(today, 1)) return amount ? `do zajtrajšieho rána ${amount}${ahead}` : `do zajtrajšieho rána nenasneží${ahead}`;
  return amount ? `v noci pred týmto dňom ${amount}` : "v noci pred týmto dňom bez snehu";
}

/**
 * "Počas prevádzky" (step 12b): small charts over the resort's lift hours on one hourly axis -
 * temperature at the top and the base with the 0 °C line, wind and gusts at the top with the limits
 * the day rules use (each line named at its end), and what falls at the top: new snow in centimetres
 * and rain in millimetres, each a panel of its own and only when there is any (step 12c; a dry day
 * gets one line of text) - with the night's new snow beside them, which the cut to lift hours would
 * otherwise hide. Under them, since step 13b, a strip of the visibility at the top hour by hour - the
 * rule of the tile "now" (visibilityOf). The day is today until the
 * resort's lifts close, then tomorrow (liftDayAt); the heading names it. All from the first horizon's
 * model (`entry.liftHourly`); a day the lines do not hold falls back to the nearest one they do.
 *
 * Since step 13c the wind panel's line is the mean wind and the gusts a band over it, amber and orange
 * above the day rules' limits; the line under the charts names the model, and says so when the shown
 * day's row in "Predpoveď" comes from another one (`models.nowDates` are the days it takes from the
 * first horizon) - after the lifts close tomorrow's numbers there are the second model's.
 */
function liftCharts(resort, entry, firstDate, cfg, nowMs, models) {
  const L = entry.liftHourly;
  const tz = cfg.timezone;
  const hrs = liftHoursOf(resort, cfg);
  const dayOf = (date) => {
    const openMs = localHourMs(date, hrs.open, tz);
    const closeMs = localHourMs(date, hrs.close, tz);
    const at = [];
    L.timesMs.forEach((t, i) => {
      if (t >= openMs && t <= closeMs) at.push(i);
    });
    return { date, openMs, closeMs, at };
  };
  const wanted = liftDayAt(nowMs, resort, cfg);
  const dates = wanted > firstDate ? [wanted, addDays(firstDate, 1), firstDate] : [wanted, firstDate, addDays(firstDate, 1)];
  const view = L && L.timesMs && L.timesMs.length ? dates.map(dayOf).find((v) => v.at.filter((i) => has(L.topTempC[i])).length >= 2) : null;
  const span = `prevádzka ${hourText(hrs.open)}${NB}–${NB}${hourText(hrs.close)}`;
  if (!view) return `<h4 class="sk-sub">Počas prevádzky <small>${span}</small></h4><p class="sk-none">Hodinové hodnoty na čas prevádzky nie sú k dispozícii.</p>`;

  const pick = (line) => view.at.map((i) => line[i]);
  const h = { timesMs: pick(L.timesMs) };
  const topTemp = pick(L.topTempC);
  const baseTemp = pick(L.baseTempC);
  const wind = pick(L.windKmh);
  const gust = pick(L.gustKmh);
  const precip = pick(L.precipMm);
  const snow = pick(L.snowCm);
  // What falls at the top is snow in centimetres or rain in millimetres, never both in one hour; an
  // hour whose kind is unknown (no temperature) is neither. A skier counts snow in centimetres.
  const rain = precip.map((v, i) => (has(v) && has(snow[i]) ? (snow[i] > 0 ? 0 : v) : null));
  // The hours that end within the lift day: the first stamp's hour ends as the lifts open.
  const inDay = (i) => h.timesMs[i] > view.openMs;
  const dayHours = (line) => line.filter((_, i) => inDay(i));
  const sum = (line) => (dayHours(line).length && dayHours(line).every(has) ? dayHours(line).reduce((a, b) => a + b, 0) : null);
  const daySnow = sum(snow);
  const dayRain = sum(rain);
  // Worth a panel from what rounds to 0.1 over the day (a trace is "none", as in the words below);
  // with an hour missing, from one such hour.
  const worth = (total, line) => (has(total) ? total >= 0.05 : dayHours(line).some((v) => has(v) && v >= 0.05));
  const anySnow = worth(daySnow, snow);
  const anyRain = worth(dayRain, rain);
  // The visibility at the top hour by hour, by the tile's rule (step 13b); none without the config.
  const lineAt = (line, i) => (line ? line[i] : null);
  const vis = cfg.weather.visibility
    ? view.at.map((i) => ({ ...visibilityOf({ inCloud: lineAt(L.topInCloud, i), precipMm: L.precipMm[i], tempC: L.topTempC[i], visibilityM: lineAt(L.visibilityM, i) }, cfg), m: lineAt(L.visibilityM, i) }))
    : null;
  const xOf = timeScale([[view.openMs, view.closeMs, 1]], END_LABEL_RIGHT);
  const nowX = nowMs >= view.openMs && nowMs <= view.closeMs ? xOf(nowMs) : null;
  const base = { xOf, nowX, right: END_LABEL_RIGHT };
  const r = cfg.rules;
  // "teraz" stands above the first panel, in a row of its own, clear of the hours under the last one.
  const top = has(nowX) ? NOW_ROW_H : 0;
  const charts = stackPanels([
    panel(h, "Teplota (°C)", [
      { data: topTemp, cls: "sk-top" },
      { data: baseTemp, cls: "sk-base" },
    ], { ...base, refs: [{ value: 0, label: "", cls: "sk-zero" }] }),
    // The mean wind at the station's height is the line; the gusts are a band from it up, its part
    // above the day rules' limits amber and orange. Where the model's gust is under the mean wind
    // (it is the cell's, 10 m above its ground) the band is empty and only the gusts' thin line shows.
    panel(h, "Vietor hore (km/h)", [
      { data: gust, cls: "sk-gust", label: "nárazy", labelCls: "sk-soft" },
      { data: wind, cls: "sk-mean", label: "priemer", labelCls: "sk-strong" },
    ], { ...base, floor: 0, under: (yOf) => bandZones(h, wind, gust, gustZones(r, true), xOf, yOf), refs: gustRefs(r) }),
    // A panel only for what falls: a dry day gets one line of text under the charts instead.
    ...(anySnow ? [panel(h, "Nový sneh hore (cm za hodinu)", [{ data: snow, cls: "sk-snow" }], { ...base, bars: true, floor: 0, ceil: 1 })] : []),
    ...(anyRain ? [panel(h, "Dážď hore (mm za hodinu)", [{ data: rain, cls: "sk-rain" }], { ...base, bars: true, floor: 0, ceil: 1 })] : []),
  ], top);
  // The strip under them, out of the hours' hover strips: each of its spans names itself.
  const strip = vis ? stackPanels([visibilityStrip(h, vis, base, tz)], charts.y) : null;
  const y = strip ? strip.y : charts.y;
  let body = charts.body + (strip ? strip.body : "");
  if (has(nowX)) {
    const anchor = nowX < PAD.left + 16 ? "start" : nowX > CW - END_LABEL_RIGHT - 16 ? "end" : "middle";
    body += `<text class="sk-nowlabel" x="${nowX.toFixed(1)}" y="9" text-anchor="${anchor}">teraz</text>`;
  }
  // Hours along the bottom; every other one once there are too many to fit.
  const first = Math.ceil(hrs.open);
  const last = Math.floor(hrs.close);
  const every = last - first > 10 ? 2 : 1;
  for (let hour = first; hour <= last; hour += every) {
    const x = xOf(localHourMs(view.date, hour, tz));
    body += `<text class="sk-tick" x="${x.toFixed(1)}" y="${y + 6}" text-anchor="${hour === first && hrs.open === first ? "start" : "middle"}">${hour}:00</text>`;
  }
  const height = y + AXIS_H - 6;
  // One strip per hour over all the panels: pointing at it names that hour's values.
  const unit = (v, u, digits = 0) => (has(v) ? `${num(v, digits)}${NB}${u}` : "–");
  const fell = (i) => (!has(precip[i]) || !has(snow[i]) ? "zrážky –" : snow[i] > 0 ? `nový sneh ${unit(snow[i], "cm", 1)}` : precip[i] > 0 ? `dážď ${unit(precip[i], "mm", 1)}` : "bez zrážok");
  // The level, its cause and the visibility model's distance: "viditeľnosť zlá: hore v oblaku (v okolí 12 km)".
  const km = (m) => `${num(m / 1000, m < 10000 ? 1 : 0)}${NB}km`;
  const sight = (c) => {
    if (!c.level) return "viditeľnosť –";
    const far = has(c.m) ? (c.cause === "fog" || c.cause === "haze" ? ` (${km(c.m)})` : ` (v okolí ${km(c.m)})`) : "";
    return `viditeľnosť ${VIS_WORD[c.level]}${c.cause ? `: ${VIS_CAUSE[c.cause]}` : ""}${far}`;
  };
  h.timesMs.forEach((t, i) => {
    const a = xOf(t - HOUR_MS / 2);
    const b = xOf(t + HOUR_MS / 2);
    const tip =
      `${Number(localParts(t, tz).hour)}:${localParts(t, tz).minute} · teplota hore ${unit(topTemp[i], "°C", 1)}, dole ${unit(baseTemp[i], "°C", 1)}` +
      ` · vietor ${unit(wind[i], "km/h")}, nárazy ${unit(gust[i], "km/h")} · ${fell(i)}` +
      (vis ? ` · ${sight(vis[i])}` : "");
    body += `<rect class="sk-hit" x="${a.toFixed(1)}" y="${top + PAD.top}" width="${(b - a).toFixed(1)}" height="${charts.y - 8 - PAD.bottom - top - PAD.top}"><title>${esc(tip)}</title></rect>`;
  });

  // The same in words, for a reader who cannot see the chart.
  const known = (line) => line.filter(has);
  const span2 = (line, u) => (known(line).length ? range(Math.min(...known(line)), Math.max(...known(line)), u) : null);
  const peak = (line) => (known(line).length ? Math.max(...known(line)) : null);
  // The hours whose gusts pass a limit - what the amber and orange fills show.
  const over = (limit) => {
    const hours = h.timesMs.filter((_, i) => has(gust[i]) && gust[i] > limit);
    return hours.length ? `nad ${limit}${NB}km/h (${limit === r.gustBadKmh ? GUST_WORD.bad : GUST_WORD.fair}) ${hourRuns(hours, tz)}` : "";
  };
  const gusts = has(peak(gust)) ? [`nárazy do ${num(peak(gust))}${NB}km/h`, over(r.gustFairKmh), over(r.gustBadKmh)].filter(Boolean).join(", ") : "";
  const fall = [
    has(daySnow) && daySnow >= 0.05 ? `nový sneh hore ${num(daySnow, 1)}${NB}cm` : "",
    has(dayRain) && dayRain >= 0.05 ? `dážď hore ${num(dayRain, 1)}${NB}mm` : "",
  ].filter(Boolean);
  const dry = has(daySnow) && has(dayRain) && !fall.length;
  const words = [
    span2(topTemp, "°C") ? `teplota hore ${span2(topTemp, "°C")}` : "",
    span2(baseTemp, "°C") ? `dole ${span2(baseTemp, "°C")}` : "",
    has(peak(wind)) ? `vietor hore do ${num(peak(wind))}${NB}km/h` : "",
    gusts,
    ...fall,
    dry ? "bez zrážok" : "",
    vis ? `viditeľnosť hore ${sightRuns(vis, h.timesMs, tz)}` : "",
  ].filter(Boolean);
  const name = dayName(view.date, nowMs, cfg);
  const label = `${resort.name}, ${name}, ${span}: ${words.join("; ")}`;
  const night = nightSnow(L, view.date, resort, cfg);
  const forecast = view.date !== localDateOf(nowMs, tz);
  // Without a panel of snow or rain the precipitation is one line: none, or not known.
  const noPanel = anySnow || anyRain ? "" : `<p class="sk-dry">Zrážky hore počas prevádzky: ${dry ? "žiadne" : `<span class="sk-none">bez údaja</span>`}</p>`;
  // Snow and rain on one day: their two colours named once more above the charts.
  const both = anySnow && anyRain ? `<span><i class="sk-snowkey"></i>nový sneh</span><span><i class="sk-rainkey"></i>dážď</span>` : "";
  // Which model the numbers are - and that the day's row in "Predpoveď" is another's when it is.
  const other = models && models.nowDates && !models.nowDates.includes(view.date) && models.short ? ` Tento deň je v Predpovedi z modelu ${esc(models.short)}, preto sa jeho čísla môžu líšiť.` : "";
  const source = models && models.now ? `<p class="sk-src">Grafy a nočný sneh: model ${esc(models.now)}.${other}</p>` : "";
  return (
    `<h4 class="sk-sub"><span>Počas prevádzky: ${esc(name)}</span> <small>${forecast ? "predpoveď · " : ""}${span}</small></h4>` +
    `<p class="sk-night">Nočný sneh hore: ${nightSnowText(night, view.date, nowMs, cfg)}</p>` +
    // The wind's two lines are named at their ends, the precipitation panels by their titles.
    `<p class="sk-legend"><span><i class="sk-top"></i>hore ${num(resort.top.elevation)}${NB}m</span><span><i class="sk-base"></i>dole ${num(resort.base.elevation)}${NB}m</span>${both}</p>` +
    `<svg class="sk-svg sk-liftsvg" viewBox="0 0 ${CW} ${height}" role="img" aria-label="${esc(label)}">${body}</svg>` +
    noPanel +
    source
  );
}

// ---------------------------------------------------------------------------
// The weather at three heights: "now" and the days ahead (step 11b)
// ---------------------------------------------------------------------------

/** The weather pictograms, drawn once and referenced by every cell. Strokes take the text colour of
 * the referencing icon, so one drawing serves light and dark. */
const CLOUD = "M7.2 16.5h9.3a3.6 3.6 0 0 0 .5-7.16A5.4 5.4 0 0 0 6.5 8.9a3.85 3.85 0 0 0 .7 7.6z";
const CLOUD_HIGH = "M7.2 13.5h9.3a3.6 3.6 0 0 0 .5-7.16A5.4 5.4 0 0 0 6.5 5.9a3.85 3.85 0 0 0 .7 7.6z";
const ICON_DEFS =
  `<svg class="sk-defs" width="0" height="0" aria-hidden="true" focusable="false">` +
  `<symbol id="sk-i-clear" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 3v2.2M12 18.8V21M3 12h2.2M18.8 12H21M5.6 5.6l1.6 1.6M16.8 16.8l1.6 1.6M5.6 18.4l1.6-1.6M16.8 7.2l1.6-1.6"/></symbol>` +
  `<symbol id="sk-i-partly" viewBox="0 0 24 24"><circle cx="8.5" cy="8" r="3"/><path d="M8.5 2.2v1.3M2.7 8H4M4.4 3.9l.9.9M12.6 3.9l-.9.9"/><path d="M9.6 19h8a3.1 3.1 0 0 0 .4-6.17 4.7 4.7 0 0 0-9-1.23A3.3 3.3 0 0 0 9.6 19z"/></symbol>` +
  `<symbol id="sk-i-cloudy" viewBox="0 0 24 24"><path d="${CLOUD}"/></symbol>` +
  `<symbol id="sk-i-overcast" viewBox="0 0 24 24"><path d="${CLOUD}" fill="currentColor" fill-opacity="0.28"/></symbol>` +
  `<symbol id="sk-i-fog" viewBox="0 0 24 24"><path d="M4 7h16M6.5 11h13M4 15h14M7.5 19h12"/></symbol>` +
  `<symbol id="sk-i-snow" viewBox="0 0 24 24"><path d="${CLOUD_HIGH}"/><path d="M8 17.5v.01M12 17.5v.01M16 17.5v.01M10 20.7v.01M14 20.7v.01" stroke-width="2.4"/></symbol>` +
  `<symbol id="sk-i-rain" viewBox="0 0 24 24"><path d="${CLOUD_HIGH}"/><path d="M8.6 16.6l-1 3.4M12.6 16.6l-1 3.4M16.6 16.6l-1 3.4"/></symbol>` +
  `</svg>`;

/** The pictogram and the word for a sky, e.g. "sneží"; a muted dash when it is unknown. */
function skyMark(sky) {
  if (!sky || !SKY_WORD[sky]) return `<span class="sk-none">–</span>`;
  return `<span class="sk-sky"><svg class="sk-ico sk-ico-${sky}" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><use href="#sk-i-${sky}"/></svg>${SKY_WORD[sky]}</span>`;
}

const DASH = `<span class="sk-none">–</span>`;
const has = (v) => v !== null && v !== undefined;

/** "dole / 1 396 m" - the column heads shared by both tables of a resort. */
function levelHead(resort) {
  return LEVEL_ROLES.map((role) => `<th scope="col" title="${esc(resort[role] ? resort[role].name : "")}"><b>${LEVEL_NAME[role]}</b>${resort[role] ? `${num(resort[role].elevation)}${NB}m` : ""}</th>`).join("");
}

/** The index of the hourly stamp nearest to `nowMs`, or -1 without any. */
function nearestHour(timesMs, nowMs) {
  let best = -1;
  for (let i = 0; i < timesMs.length; i++) if (best < 0 || Math.abs(timesMs[i] - nowMs) < Math.abs(timesMs[best] - nowMs)) best = i;
  return best;
}

/** A danger level (avalancheAt's answer) as a badge, "1 → 2" when the bulletin splits the day. */
function levelBadge(a) {
  return has(a.earlier) && has(a.later) && a.earlier !== a.later ? `${levelMark(a.earlier)}<span class="sk-arrow" aria-label="popoludní">→</span>${levelMark(a.later)}` : levelMark(a.level);
}

/**
 * The avalanche tile of a resort: one badge with its word - the top and the base station each get
 * their own only when the bulletin rates their heights differently (step 12b) - and under it the
 * tendency, the region and the bulletin's day when it is not the lift day (step 12c). A dash with the
 * reason when there is no bulletin or it does not name the region (spring).
 */
function levelFact(ava, resort, liftDate, nowMs, cfg) {
  if (!ava) return `${DASH}<small>správa nie je k dispozícii</small>`;
  const entry = ava.resorts[resort.id];
  if (!entry) return `${DASH}<small>pre túto oblasť správa nevyšla</small>`;
  const note = avalancheNote(entry, ava, liftDate, nowMs, cfg);
  if (entry.maxLevel === null) return `<span class="sk-lvword">${entry.noSnow ? "bez stupňa (bez snehu)" : "bez stupňa"}</span>${note}`;
  const at = (role) => (resort[role] ? avalancheAt(entry, resort[role].elevation, cfg) : null);
  const top = at("top");
  const base = at("base");
  const key = (a) => `${a.level}/${a.earlier}/${a.later}`;
  if (!top && !base) return DASH + note;
  if (top && base && key(top) === key(base)) return `${levelBadge(top)} <span class="sk-lvword">${LEVEL_WORD[top.level]}</span>${note}`;
  return [top ? `<span class="sk-lvat">hore ${levelBadge(top)}</span>` : "", base ? `<span class="sk-lvat">dole ${levelBadge(base)}</span>` : ""].filter(Boolean).join(" ") + note;
}

/**
 * "Počasie" for one resort, first part (step 12b): the model's "now" as one row of key values instead
 * of the table of three heights - temperature at the top and at the base (the base marked once it is
 * above 0 °C: rain and a wet run down to the valley), wind and gusts at the top, the sky and the
 * hour's precipitation as one value (the top station's, with a note when it rains at the base), and
 * the visibility at the top (step 13, a word with its cause; "zlá" marked like a warm base) and the
 * avalanche level. From the model hour nearest to `nowMs` (the snapshot carries the hours after its
 * fetch); it is a model value, not a measurement, and the heading says for which hour.
 */
function nowFacts(resort, entry, cfg, ava, liftDate, nowMs) {
  const cur = entry.current;
  const i = cur ? nearestHour(cur.timesMs, nowMs) : -1;
  if (i < 0) return `<h3>Počasie</h3><p class="sk-none">Aktuálne hodnoty modelu nie sú k dispozícii.</p>`;
  const t = cur.timesMs[i];
  const old = Math.abs(t - nowMs) > 90 * 60_000;
  const top = cur.levels.top;
  const base = cur.levels.base;
  const height = (role) => (resort[role] ? ` <small>${num(resort[role].elevation)}${NB}m</small>` : "");
  const fact = (label, value, cls = "") => `<div${cls ? ` class="${cls}"` : ""}><dt>${label}</dt><dd>${value}</dd></div>`;
  const temp = (L) => (L && has(L.tempC[i]) ? `${num(L.tempC[i], 1)}${NB}°C` : DASH);
  const warm = !!base && has(base.tempC[i]) && base.tempC[i] > 0;
  const gust = cur.gustKmh[i];
  const wind = (top && has(top.windKmh[i]) ? `${num(top.windKmh[i])}${NB}km/h` : DASH) + (has(gust) ? `<small>nárazy do ${num(gust)}${NB}km/h</small>` : "");
  // One sky for the resort: the top station's, where the skiing is.
  const S = top || base;
  let sky = DASH;
  if (S) {
    const notes = [];
    // Snow in centimetres of new snow, rain in millimetres - as in the charts below.
    const wet = has(S.precipMm[i]) && S.precipMm[i] >= cfg.weather.precipMinMm;
    if (wet) notes.push(S.sky[i] === "snow" ? `${num(S.precipMm[i] * cfg.rules.snowCmPerMm, 1)}${NB}cm snehu za hodinu` : `${num(S.precipMm[i], 1)}${NB}mm za hodinu`);
    else if (has(S.precipMm[i])) notes.push("bez zrážok");
    if (top && base && top.sky[i] === "snow" && base.sky[i] === "rain") notes.push("dole dážď");
    sky = skyMark(S.sky[i]) + (notes.length ? `<small>${notes.join(" · ")}</small>` : "");
  }
  const vis = visibilityAt(cur, i, cfg);
  const sight = vis.level ? VIS_WORD[vis.level] + (vis.cause ? `<small>${VIS_CAUSE[vis.cause]}</small>` : "") : DASH;
  return (
    `<h3>Počasie <small>${old ? "posledná hodina v dátach" : "teraz · model pre"} ${esc(clockLabel(t, nowMs, cfg.timezone))}</small></h3>` +
    `<dl class="sk-facts">` +
    fact(`Hore${height("top")}`, temp(top)) +
    fact(`Dole${height("base")}`, temp(base) + (warm ? `<small>nad nulou</small>` : ""), warm ? "sk-warm" : "") +
    fact("Vietor hore", wind) +
    fact("Obloha a zrážky", sky) +
    fact("Viditeľnosť hore", sight, vis.level === "poor" ? "sk-poor" : "") +
    fact(`Lavíny <small>stupeň 1–5</small>`, levelFact(ava, resort, liftDate, nowMs, cfg)) +
    `</dl>`
  );
}

/** "dnes · streda 9. 12." - the day's name in the forecast table. */
function dayName(isoDate, nowMs, cfg) {
  const d = utcDate(isoDate);
  const weekday = new Intl.DateTimeFormat("sk-SK", { weekday: "long", timeZone: "UTC" }).format(d);
  const today = localDateOf(nowMs, cfg.timezone);
  const prefix = isoDate === today ? "dnes · " : isoDate === addDays(today, 1) ? "zajtra · " : "";
  return `${prefix}${weekday} ${d.getUTCDate()}.${NB}${d.getUTCMonth() + 1}.`;
}

/** What the POWDER_SNEH model says about a day, for the day's head: the stage badge with the chance
 * once it reaches the flag threshold, a plain chance from POWDER_LINE_FROM, else nothing. */
function powderNote(day) {
  const ps = day.powderSnow;
  if (!ps) return "";
  const badge = powderBadge(day);
  if (badge) return `${badge} <span>prašan do rána ${pct(ps.probability)}</span>`;
  return ps.probability >= POWDER_LINE_FROM ? `<span>prašan do rána ${pct(ps.probability)}</span>` : "";
}

/** One station on one day: sky, temperature, wind, new snow to the morning, the lift hours'
 * precipitation when there is any, and the model's snow depth. Each fact is a short line of its own. */
function dayCell(L, cfg) {
  if (!L || (!has(L.tempMin) && !L.sky && !has(L.newSnowCm))) return `<td><span class="sk-none">Nedostatok dát</span></td>`;
  const lines = [];
  if (has(L.windKmh)) lines.push(`vietor ${num(L.windKmh)}${NB}km/h`);
  if (has(L.newSnowCm)) lines.push(`<b>nový sneh ${num(L.newSnowCm)}${NB}cm</b>`);
  // The lift hours' own precipitation, once it is more than a trace: rain in mm, snow as what it adds.
  if (has(L.rainMm) && L.rainMm >= DAY_PRECIP_FROM_MM) lines.push(`dážď ${num(L.rainMm, 1)}${NB}mm`);
  if (has(L.snowDayCm) && L.snowDayCm >= DAY_PRECIP_FROM_MM * cfg.rules.snowCmPerMm) lines.push(`cez deň +${num(L.snowDayCm, 1)}${NB}cm`);
  if (has(L.depthCm)) lines.push(`pokrývka ${num(L.depthCm)}${NB}cm`);
  return (
    `<td>${skyMark(L.sky)}` +
    `<span class="sk-temp">${has(L.tempMin) ? esc(range(L.tempMin, L.tempMax, "°C")) : "–"}</span>` +
    lines.map((l) => `<small>${l}</small>`).join("") +
    `</td>`
  );
}

/**
 * The days ahead for one resort: one block per day - a head with the day, the cell's gusts and sun
 * and the powder chance, then the three stations side by side. Days past `near` carry the class the
 * "3 dni" switch hides.
 */
function daysTable(resort, days, cfg, nowMs, near) {
  const body = days
    .map((day, i) => {
      const meta = [];
      if (has(day.maxGustKmh)) meta.push(`nárazy do ${num(day.maxGustKmh)}${NB}km/h`);
      if (has(day.sunHours)) meta.push(`slnko ${num(day.sunHours, 1)}${NB}h`);
      const powder = powderNote(day);
      return (
        `<tbody class="sk-day${i >= near ? " sk-far" : ""}">` +
        `<tr class="sk-dayhead"><th colspan="3" scope="rowgroup"><div><span class="sk-dayname">${esc(dayName(day.date, nowMs, cfg))}</span>` +
        `${powder ? `<span class="sk-powder">${powder}</span>` : ""}${meta.length ? `<span class="sk-daymeta">${meta.join(" · ")}</span>` : ""}</div></th></tr>` +
        `<tr>${LEVEL_ROLES.map((role) => dayCell(day.levels ? day.levels[role] : null, cfg)).join("")}</tr>` +
        `</tbody>`
      );
    })
    .join("");
  return (
    `<table class="sk-lv sk-days"><caption>${esc(resort.name)}: predpoveď po dňoch dole, v strede a hore</caption>` +
    `<thead><tr>${levelHead(resort)}</tr></thead>${body}</table>`
  );
}

/** The first shown day whose powder chance reaches the flag threshold, as the resort's headline. */
function powderFlag(days, cfg, nowMs) {
  const day = days.find((d) => d.powderSnow && d.powderSnow.alert && d.powderSnow.stage);
  if (!day) return "";
  const ps = day.powderSnow;
  const band = day.quality && day.quality.snowTemp ? `, ${BAND_WORD[day.quality.snowTemp.band]}` : "";
  const amount = ps.p90Cm >= 1 ? ` – okolo ${num(ps.medianCm)}, až ${num(ps.p90Cm)}${NB}cm${band}` : "";
  return `<p class="sk-flag">${powderBadge(day)} ${esc(dayName(day.date, nowMs, cfg))}: prašan do rána ${pct(ps.probability)}${esc(amount)}</p>`;
}

/** The "3 dni | 5 dní" switch: labels of the two radio buttons at the top of the page. */
function daysSwitch(near, all) {
  return `<span class="sk-switch"><label for="sk-d3">${near}${NB}dni</label><label for="sk-d5">${all}${NB}dní</label></span>`;
}

/** "7 z 23", with what is being prepared and what the feed does not know. */
function countText(t) {
  const notes = [t.preparing ? `${t.preparing} sa pripravuje` : "", t.unknown ? `${t.unknown} bez údaja` : ""].filter(Boolean);
  return `<b>${t.open}</b> z ${t.total}${notes.length ? ` <small>${notes.join(" · ")}</small>` : ""}`;
}

/**
 * "Stredisko hlási" (step 11c): how many lifts and pistes run and the snow depth of the resort's own
 * snow report - the resort's word, not the model's, each with its source and the time the resort last
 * changed it (which may be long ago for a resort that has not opened yet; the time says so). A part
 * that never arrived is "bez hlásenia", never a zero. Nothing when both sources are switched off.
 */
function reportBlock(resort, ops, cfg) {
  const src = cfg.operations;
  if (!src || (!src.lifts.enabled && !src.snow.enabled)) return "";
  const e = ops && ops.resorts ? ops.resorts[resort.id] : null;
  const ids = resort.operations || {};
  const none = `<span class="sk-none">bez hlásenia</span>`;
  const row = (label, value) => `<tr><th scope="row">${label}</th><td>${value}</td></tr>`;
  let rows = "";
  if (src.lifts.enabled && ids.intermaps) {
    const st = e ? e.status : null;
    rows += st
      ? row("Lanovky a vleky v prevádzke", countText(st.lifts)) + row("Otvorené zjazdovky", st.slopes.total ? countText(st.slopes) : DASH)
      : row("Lanovky a zjazdovky", none);
  }
  if (src.snow.enabled && has(ids.kaerntenId)) {
    const sn = e ? e.snow : null;
    if (sn) {
      const depths = [has(sn.mountainCm) ? `hore <b>${num(sn.mountainCm)}${NB}cm</b>` : "", has(sn.valleyCm) ? `dole <b>${num(sn.valleyCm)}${NB}cm</b>` : ""].filter(Boolean);
      rows += row("Sneh podľa strediska", depths.length ? depths.join(" · ") : `<span class="sk-none">výšku neuvádza</span>`);
      if (sn.lastSnowDate) rows += row("Naposledy snežilo", esc(dayLabel(sn.lastSnowDate)));
    } else {
      rows += row("Sneh podľa strediska", none);
    }
  }
  if (!rows) return "";
  // No source line under the table since step 12a (the owner's wish): the sources are named with
  // links in the page footer and in the explanation, the resort's map is among the resort's links.
  return `<h3>Stredisko hlási</h3><table class="sk-lv sk-rep"><caption>${esc(resort.name)}: čo hlási stredisko</caption><tbody>${rows}</tbody></table>`;
}

/**
 * "Webkamery" (step 11d): the current image of the resort's cameras, loaded by the reader's browser
 * from the provider. The provider's conditions are part of the markup: the image is a link to the
 * camera's page, it keeps its 16:9 shape (width and height given, never cropped), and the source is
 * named as a link. A resort without embeddable cameras gets one line pointing at its own webcam page.
 * Nothing when the images are switched off.
 */
function webcamBlock(resort, cfg) {
  const src = cfg.webcams;
  if (!src || !src.enabled) return "";
  const cams = resort.webcams || [];
  if (cams.length === 0) {
    return `<h3>Webkamery</h3><p class="sk-src">Obrázky kamier tohto strediska sa na cudzej stránke ukazovať nesmú – <a href="${esc(resort.links.webcam)}" target="_blank" rel="noopener">otvoriť webkamery strediska</a>.</p>`;
  }
  const url = (id, width) => src.image.replace("{id}", id).replace("{width}", String(width));
  const widest = src.widths[src.widths.length - 1];
  const figure = (cam) =>
    `<figure class="sk-cam"><a href="${esc(src.page.replace("{id}", cam.id))}" target="_blank" rel="noopener">` +
    `<img src="${esc(url(cam.id, widest))}" srcset="${src.widths.map((w) => `${esc(url(cam.id, w))} ${w}w`).join(", ")}" sizes="(min-width: 520px) 240px, 92vw" ` +
    `width="${widest}" height="${Math.round((widest * 9) / 16)}" loading="lazy" decoding="async" alt="Webkamera ${esc(resort.name)}: ${esc(cam.label)}"></a>` +
    `<figcaption>${esc(cam.label)} · ${num(cam.elevation)}${NB}m</figcaption></figure>`;
  return (
    `<h3>Webkamery</h3><div class="sk-cams">${cams.map(figure).join("")}</div>` +
    `<p class="sk-camsrc">Aktuálny obrázok, kliknutím sa otvorí kamera. Zdroj: <a href="${esc(src.provider.url)}" target="_blank" rel="noopener">${esc(src.provider.name)}</a></p>`
  );
}

/**
 * Everything about one resort: the powder headline, what the resort reports, "now" with the avalanche
 * level, the lift-hours charts, its webcams (when switched on), the days ahead, the hourly chart and
 * the links. `days` is the first lift day from the first horizon (ICON-D2) followed by the later days
 * of the second (IFS) - the best model for each day, never two in one row; `nowDates` are the days it
 * takes from the first.
 */
function resortBlock(resort, nowEntry, shortEntry, days, H, cfg, ava, ops, nowMs, near, nowDates) {
  const season = seasonNote(resort, H.now.dates[0]);
  return (
    `<section class="sk-resort" id="sk-r-${esc(resort.id)}">` +
    `<h2>${esc(resort.name)}</h2>` +
    (season ? `<p class="sk-season">${esc(season)}</p>` : "") +
    powderFlag(days, cfg, nowMs) +
    // Two halves: the present (what the resort reports, model "now", the lift-hours charts, the webcams) and
    // the days ahead. One under the other on a phone, side by side on a wide screen. The resort's own
    // report comes first (the owner's wish, step 12a): it is the only part that is not a forecast.
    `<div class="sk-cols"><div class="sk-col">` +
    reportBlock(resort, ops, cfg) +
    nowFacts(resort, nowEntry, cfg, ava, H.now.dates[0], nowMs) +
    liftCharts(resort, nowEntry, H.now.dates[0], cfg, nowMs, { now: H.now.label, short: H.short.label, nowDates }) +
    webcamBlock(resort, cfg) +
    `</div><div class="sk-col">` +
    `<h3>Predpoveď ${days.length > near ? daysSwitch(near, days.length) : ""}</h3>` +
    daysTable(resort, days, cfg, nowMs, near) +
    hourlyChart(resort, shortEntry.hourly, H.short.dates, cfg) +
    links(resort, ava, cfg) +
    `</div></div>` +
    `</section>`
  );
}

// ---------------------------------------------------------------------------
// The whole page body
// ---------------------------------------------------------------------------

/** " (9:00 – 16:00)" when every resort's lifts run the same hours, else "" - each resort's chart names its own. */
function liftHoursText(cfg) {
  const all = cfg.resorts.map((resort) => liftHoursOf(resort, cfg));
  return all.every((h) => h.open === all[0].open && h.close === all[0].close) ? ` (${hourText(all[0].open)}${NB}–${NB}${hourText(all[0].close)})` : "";
}

/** `runs` is the sentence naming the model runs and the bulletin the page was drawn from. */
function method(cfg, runs) {
  const r = cfg.rules;
  const p = cfg.powder;
  const w = cfg.weather;
  const st = cfg.quality.snowTemp;
  const a = cfg.avalanche;
  const alertDays = p.stages[0].maxDayOffset + 1;
  const avalanche = a
    ? `<p><b>Lavíny</b> sú stupeň 1 až 5 (5 je najviac) z lavínovej správy, ktorú ${esc(a.provider.name)} vydáva v spoločnom systéme ${esc(a.site.name)}: o 17:00 na nasledujúci deň, ráno o 8:00 môže prísť aktualizácia. Stredisko dostane stupne mikroregiónu, v ktorom leží jeho horná stanica, a jeho horná a dolná stanica ten, ktorý správa dáva ich pásmu („nad 1800${NB}m“, „pod hranicou lesa“ – tú berieme ako ${num(w.treelineM)}${NB}m). „1 → 2“ je zmena z rána na popoludnie, „ďalší deň“ tendencia na deň po správe; na ďalšie dni lavínová predpoveď neexistuje. Stupeň hovorí o voľnom teréne mimo zabezpečených zjazdoviek; na otvorenej zjazdovke zodpovedá za bezpečnosť stredisko, pri vyšších stupňoch však bývajú zatvorené lanovky, zjazdovky aj cesty.</p>`
    : "";
  return (
    `<details class="sk-method"><summary>Ako čítať tabuľky?</summary>` +
    `<p><b>Dole</b> je najnižšia stanica lanovky, <b>hore</b> najvyššia; tabuľka „Predpoveď“ má medzi nimi ešte <b>stred</b> (medzistanica alebo stred hlavného vleku). Všetko je <b>predpoveď modelu, nie meranie</b> – aj „Počasie“ pre túto hodinu: pri strediskách nie je verejná meteorologická stanica so živými dátami.</p>` +
    `<p><b>Počasie teraz</b> je hodina modelu najbližšia k času čítania: teplota hore a dole, vietor a nárazy hore, obloha so zrážkami pre hornú stanicu (sneženie v centimetroch nového snehu za hodinu, dážď v milimetroch; keď hore sneží a dole prší, je to pripísané), viditeľnosť hore a lavínový stupeň. Teplota dole je zvýraznená, keď je <b>nad nulou</b>: vtedy dole hrozí dážď a mokrý, ťažký sneh na zjazde do doliny. Lavínový stupeň je jeden; hore a dole zvlášť je len vtedy, keď správa dáva ich výškam rôzny. Pod ním je tendencia na ďalší deň a oblasť, pre ktorú správa platí.</p>` +
    `<p><b>Počas prevádzky</b> sú grafy po hodinách len na čas, keď idú lanovky${liftHoursText(cfg)}: teplota hore a dole s hladinou 0${NB}°C; vietor hore – plná čiara je priemerný vietor vo výške stanice, svetlomodrá plocha nad ňou siaha po nárazy (obe sú pomenované na pravom konci); a to, čo hore padá: nový sneh v centimetroch za hodinu, dážď v milimetroch – čo z toho, určuje teplota hornej stanice. Prerušované čiary vo vetre sú hranice ${r.gustFairKmh} a ${r.gustBadKmh}${NB}km/h z pravidiel hodnotenia dňa tejto stránky (nie predpis strediska): nad ${r.gustFairKmh}${NB}km/h je ${GUST_WORD.fair}, nad ${r.gustBadKmh}${NB}km/h ${GUST_WORD.bad}. Časť nárazov nad ${r.gustFairKmh}${NB}km/h je preto jantárová, nad ${r.gustBadKmh}${NB}km/h oranžová. Graf zrážok je tam len vtedy, keď niečo padá; inak je pod grafmi jedna veta.${w.visibility ? " Pod grafmi je pásik viditeľnosti hore po hodinách podľa toho istého pravidla ako dlaždica „Viditeľnosť hore“ (nižšie); prázdne políčko je hodina bez údaja a ukázaním na úsek sa vypíše jeho stav." : ""} Zvislá čiara je „teraz“. Po skončení prevádzky grafy prejdú na nasledujúci deň a nadpis povie, ktorý deň ukazujú. Grafy aj nočný sneh sú z modelu ICON-D2; zajtrajšok je v „Predpovedi“ z modelu IFS, preto sa po záverečnej čísla v grafoch a v Predpovedi môžu líšiť (pod grafmi je to vtedy napísané). Ukázaním myšou na hodinu sa vypíšu jej hodnoty.</p>` +
    `<p><b>Farby v grafoch:</b> modrá je vždy hore, slivková dole; nový sneh je svetlejší modrý stĺpec, dážď zelenomodrý. Jantárová a oranžová len varujú: nárazy nad hranicou, zhoršená a zlá viditeľnosť a dlaždica „Dole“, keď je dole nad nulou.</p>` +
    `<p><b>Nočný sneh</b> je to, čo by sa orezaním na čas prevádzky stratilo: nový sneh pri hornej stanici od záverečnej predošlého dňa po otvorenie zobrazeného dňa, podľa modelu. Menej ako pol centimetra je „poprašok“. Kým noc ešte neprešla, je to predpoveď a je to pri čísle napísané.</p>` +
    (w.visibility
      ? `<p><b>Viditeľnosť hore</b> je odhad z modelov, nie meranie. <b>Zlá</b>, keď je horná stanica v oblaku (model ICON-D2, oblačnosť vo výške stanice aspoň ${w.inCloudPct}${NB}%), keď hore sneží aspoň ${num(w.visibility.heavySnowCmH, 1)}${NB}cm za hodinu alebo keď európsky model IFS dáva v okolí dohľadnosť pod ${num(w.visibility.poorM / 1000)}${NB}km („v okolí hmla“); <b>zhoršená</b> pri slabšom sneženiu alebo pri dohľadnosti do ${num(w.visibility.reducedM / 1000)}${NB}km („v okolí opar“); inak <b>dobrá</b>. IFS počíta jednu hodnotu pre štvorec 9 × 9${NB}km bez ohľadu na výšku stanice, preto má oblak vo výške stanice prednosť. ${num(w.visibility.poorM / 1000)} a ${num(w.visibility.reducedM / 1000)}${NB}km sú meteorologické hranice hmly a dymna. O kontraste nehovorí: pri zamračenej oblohe môže byť svetlo ploché aj pri dobrej viditeľnosti. Proti meraniam sme to neoverili.</p>`
      : "") +
    `<p><b>Čo sa medzi výškami líši:</b> teplota a s ňou to, či padá dážď alebo sneh (do ${num(r.snowMaxTempC)}${NB}°C sneh, nad ňou dážď), vietor a oblak vo výške stanice. Zrážky, nárazy vetra a slnko počíta model pre celé stredisko naraz.</p>` +
    `<p><b>Obloha:</b> „sneží“ alebo „prší“, keď za hodinu spadne aspoň ${num(w.precipMinMm, 1)}${NB}mm; „hmla“, keď model dáva vo výške stanice oblak (oblačnosť aspoň ${w.inCloudPct}${NB}%) – stanica je v ňom a viditeľnosť je zlá; inak jasno, polojasno, oblačno alebo zamračené podľa oblačnosti nad strediskom. Deň v „Predpovedi“ sa pomenuje po zrážkach, keď počas prevádzky lanoviek (${cfg.liftOpenHour}:00–${cfg.liftCloseHour}:00) trvajú aspoň ${w.wetHours} hodiny, po hmle od ${w.fogHours} hodín.</p>` +
    `<p><b>Vietor</b> je rýchlosť vetra vo voľnom ovzduší vo výške stanice (z tlakových hladín modelu), pri dni najsilnejší počas prevádzky. Na hrebeni to sedí lepšie než v lese či v závetrí. <b>Nárazy</b> počíta model 10${NB}m nad svojím terénom pre celé stredisko, nie pre hrebeň – preto môže priemerný vietor vo výške stanice vyjsť aj vyšší než nárazy; na vrchole rátajte s tým vyšším z oboch. Vietor a hmlu vo výške sme proti meraniam zatiaľ neoverili.</p>` +
    `<p><b>Nový sneh</b> pri dni je sneh od ${p.windowHour}:00 predošlého dňa do ${p.windowHour}:00, teda to, čo ráno leží čerstvé; „cez deň“ je sneh alebo dážď počas prevádzky. Je to úhrn podľa modelu (zo zrážok, 10${NB}mm vody = ${num(r.snowCmPerMm * 10)}${NB}cm snehu).</p>` +
    `<p><b>Pokrývka</b> v predpovedi je výška prírodného snehu podľa modelu, nie sneh na zjazdovke – tú stredisko zasnežuje a upravuje, preto býva „Sneh podľa strediska“ oveľa vyšší.</p>` +
    `<p><b>Prašan</b> je aspoň ${p.thresholdCm}${NB}cm nového snehu pri hornej stanici do ${p.windowHour}:00. Percento vychádza z predpovedaného úhrnu a z toho, ako sa predpovede s rovnakým predstihom trafili v minulých zimách na staniciach, kde sa nový sneh meria. <b>POWDER ALERT</b> svieti od ${Math.round(p.alert.minProb * 100)}${NB}% na prvé ${alertDays} dni, <b>POWDER POZOR</b> a <b>POWDER VÝHĽAD</b> ďalej. „Okolo“ je stredná hodnota, „až“ hodnota, pod ktorou ostane deväť z desiatich prípadov; suchý, vlhší alebo mokrý sneh je podľa teploty počas sneženia (do ${num(st.dryC)}${NB}°C, do ${num(st.wetC)}${NB}°C, teplejšie).</p>` +
    avalanche +
    `<p><b>Modely:</b> „Počasie“ a prvý deň predpovede sú z nemeckého modelu ICON-D2 s mriežkou 2,2${NB}km, ďalšie dni z európskeho ECMWF IFS s mriežkou 9${NB}km. Čím ďalej, tým je predpoveď menej istá; štvrtý a piaty deň berte ako výhľad. Táto stránka je z behov: ${runs}.</p>` +
    (cfg.operations && (cfg.operations.lifts.enabled || cfg.operations.snow.enabled)
      ? `<p><b>Stredisko hlási</b> nie je predpoveď, ale to, čo stredisko samo zverejnilo: počet lanoviek a vlekov v prevádzke a otvorených zjazdoviek z jeho interaktívnej mapy (<a href="${esc(cfg.operations.lifts.home)}" target="_blank" rel="noopener">${esc(cfg.operations.lifts.name)}</a>; ráta sa všetko, čo mapa uvádza, aj detské pásy a lyžiarske trasy) a výšku snehu zo snehovej správy (<a href="${esc(cfg.operations.snow.url)}" target="_blank" rel="noopener">${esc(cfg.operations.snow.name)}</a>). Stredisko, ktoré ešte neotvorilo, môže mať hlásenie staré aj niekoľko týždňov. Na ďalšie dni sa prevádzka predpovedať nedá.</p>`
      : "") +
    (cfg.webcams && cfg.webcams.enabled
      ? `<p><b>Webkamery</b> ukazujú posledný obrázok kamery (mení sa každých 5 až 10 minút, čas je v obrázku vľavo hore); načíta sa pri otvorení a pri obnove stránky. Obrázky patria ${esc(cfg.webcams.provider.name)} a strediskám; kliknutím sa otvorí kamera s väčším obrázkom a históriou. Kde prevádzkovateľ vloženie nepovoľuje, je len odkaz.</p>`
      : "") +
    `<p><b>Hodinový priebeh</b> na päť dní (rozbaľovací, pod predpoveďou) je z modelu pre ďalšie dni. Noc je v ňom na osi zúžená, aby čas prevádzky – podfarbený pás – dostal väčšinu šírky; zvislé čiary sú polnoci. Farby a hranice vetra sú tie isté ako v grafoch počas prevádzky; vietor je v ňom len v nárazoch.</p>` +
    `<p><b>Čo predpoveď nevie:</b> či je stredisko otvorené, koľko snehu je na zjazdovke a či je upravená alebo technicky zasnežená. Na to slúžia hlásenie strediska, snehová správa a webkamera. Chýbajúce údaje sa nikdy nepočítajú ako nula – políčko ostane prázdne.</p>` +
    `</details>`
  );
}

/**
 * Everything below the header, from one snapshot. `nowMs` picks the hour of "now", names today and
 * tomorrow and decides the staleness note - the numbers themselves come from the snapshot, so a
 * refreshed page and a generated one cannot differ. `view.days` is how many days of the forecast are
 * open (the nearer ones unless it says all of them), `view.resort` the id of the resort whose tab is
 * open (the first one unless it names another).
 */
function renderSki(snapshot, nowMs, view = {}) {
  const cfg = snapshot.config;
  const H = snapshot.horizons;
  const byId = (h, id) => h.resorts.find((x) => x.id === id);
  const source = (h) => `${h.label}${h.runAtMs ? `, beh ${clockLabel(h.runAtMs, nowMs, cfg.timezone)}` : ""}`;
  const stale = firstSkiDate(nowMs, cfg) > snapshot.firstDate;
  // A bulletin past its validity says nothing about the lift day: it is drawn as no bulletin (step 10b).
  const ava = avalancheCurrent(snapshot.avalanche, snapshot.firstDate, nowMs) ? snapshot.avalanche : null;
  const all = H.short.dates.length;
  const near = Math.min(NEAR_DAYS, all);
  const wide = view.days !== undefined && view.days >= all;
  const active = cfg.resorts.some((r) => r.id === view.resort) ? view.resort : cfg.resorts[0].id;

  return (
    (stale ? `<p class="sk-warn">Tieto dáta sú staršie a začínajú dňom, ktorý už je za nami. Obnovte predpoveď.</p>` : "") +
    ICON_DEFS +
    // The switch between the nearer days and all of them: two radio buttons every resort's labels
    // point at, so it works without JavaScript and one choice holds for the whole page.
    `<input class="sk-daysw" type="radio" name="sk-days" id="sk-d3" aria-label="Predpoveď na ${near} dni"${wide ? "" : " checked"}>` +
    `<input class="sk-daysw" type="radio" name="sk-days" id="sk-d5" aria-label="Predpoveď na ${all} dní"${wide ? " checked" : ""}>` +
    // The resorts are tabs (step 12a): one radio button per resort, its label the tab. Only the
    // resort of the checked one is shown - the page's stylesheet has a rule per resort (tabStyles in
    // ski-page.ts) - so, like the days switch, it works without JavaScript.
    cfg.resorts.map((r) => `<input class="sk-tabsw" type="radio" name="sk-tab" id="sk-t-${esc(r.id)}" value="${esc(r.id)}"${r.id === active ? " checked" : ""}>`).join("") +
    `<div class="sk-tabs">${cfg.resorts.map((r) => `<label for="sk-t-${esc(r.id)}">${esc(r.shortName)}</label>`).join("")}</div>` +
    `<div class="sk-grid">` +
    cfg.resorts
      .map((r) => {
        const nowEntry = byId(H.now, r.id);
        const shortEntry = byId(H.short, r.id);
        // The first day from the first horizon when both start on the same day, the rest from the second.
        const first = nowEntry.days[0] && shortEntry.days[0] && nowEntry.days[0].date === shortEntry.days[0].date ? [nowEntry.days[0]] : [];
        const days = [...first, ...shortEntry.days.slice(first.length)];
        return resortBlock(r, nowEntry, shortEntry, days, H, cfg, ava, snapshot.operations || null, nowMs, near, first.map((d) => d.date));
      })
      .join("") +
    `</div>` +
    // Which runs the numbers come from sits with the explanation of the models, not above the tabs
    // (step 12a, the owner's wish); that they are a forecast, not a measurement, is said there too.
    method(cfg, `Počasie a prvý deň: ${esc(source(H.now))} · ďalšie dni: ${esc(source(H.short))}${avalancheSource(ava, nowMs, cfg)}`)
  );
}

function renderMetaText(snapshot, nowMs) {
  return `Načítané ${clockLabel(snapshot.fetchedAtMs, nowMs, snapshot.config.timezone)} · dáta Open-Meteo`;
}

// ---------------------------------------------------------------------------
// Browser only
// ---------------------------------------------------------------------------

/** `paintedDay` is the local day of the last drawing, `failedAtMs` the last failed refresh. */
const state = { snapshot: null, pending: false, seq: 0, error: null, paintedDay: null, failedAtMs: 0, allDays: false, resort: null };

/** Where the browser keeps the resort whose tab was open last, so the next visit starts there. */
const TAB_KEY = "sk-resort";

/** A request that never settles would keep the button on "Sťahujem…" and block every later refresh. */
const FETCH_TIMEOUT_MS = 45_000;
/** After a failed refresh the page waits this long before trying again by itself; the button still works. */
const RETRY_AFTER_FAILURE_MS = 10 * 60_000;

/** fetch + JSON with a timeout. `allow404` turns a missing file into null - the avalanche bulletin of
 * a day may simply not exist; anything else that is not OK is an error. */
async function getJson(url, allow404 = false) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, { cache: "no-store", signal: ctrl.signal });
    if (allow404 && res.status === 404) return null;
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    if (json && json.error) throw new Error(json.reason || "chyba Open-Meteo");
    return json;
  } catch (err) {
    throw ctrl.signal.aborted ? new Error("server neodpovedal včas") : err;
  } finally {
    clearTimeout(timer);
  }
}

function paint() {
  const nowMs = Date.now();
  state.paintedDay = localDateOf(nowMs, state.snapshot.config.timezone);
  document.getElementById("sk-meta").textContent = renderMetaText(state.snapshot, nowMs);
  // Keep open hourly charts open across a re-render, and the reader's choice of 3 or 5 days and of resort.
  const open = new Set([...document.querySelectorAll("#sk-main details[open] > summary")].map((s) => s.textContent));
  const all = document.getElementById("sk-d5");
  if (all && typeof all.checked === "boolean") state.allDays = all.checked;
  const tab = [...document.querySelectorAll('#sk-main input[name="sk-tab"]')].find((t) => t.checked);
  if (tab) state.resort = tab.value;
  document.getElementById("sk-main").innerHTML = renderSki(state.snapshot, nowMs, { days: state.allDays ? Infinity : undefined, resort: state.resort });
  for (const s of document.querySelectorAll("#sk-main details > summary")) if (open.has(s.textContent)) s.parentElement.open = true;
  const status = document.getElementById("sk-status");
  status.hidden = !state.error;
  status.textContent = state.error || "";
}

async function refresh() {
  if (state.pending) return;
  state.pending = true;
  const seq = ++state.seq;
  const button = document.getElementById("sk-refresh");
  button.disabled = true;
  button.textContent = "Sťahujem…";
  try {
    const cfg = state.snapshot.config;
    const first = firstSkiDate(Date.now(), cfg);
    const responses = {};
    // Sequential on purpose: Open-Meteo answers a burst of parallel requests with an error body.
    // Only the horizons the page draws; the ten-day ensemble is the generator's, for the season log.
    for (const key of pageHorizonKeys(cfg)) {
      const data = await getJson(horizonUrl(cfg, key, first));
      let meta = null;
      try {
        meta = await getJson(metaUrl(cfg, key));
      } catch {
        meta = null; // The run stamp is a nicety; never fail a refresh over it.
      }
      // Pressure levels from another model (step 11a) are an extra too.
      let levels = null;
      const levUrl = levelsUrl(cfg, key, first);
      if (levUrl) {
        try {
          levels = await getJson(levUrl);
        } catch {
          levels = null;
        }
      }
      responses[key] = { data, meta, levels };
    }
    // The bulletin is an extra: a missing file is a normal state, and a failure never fails the refresh.
    let avalanche = null;
    try {
      for (const date of avalancheDates(first)) {
        const json = await getJson(avalancheUrl(cfg, date), true);
        if (json) {
          const parsed = parseAvalanche(json, cfg, date);
          avalanche = avalancheCurrent(parsed, first, Date.now()) ? parsed : null;
          break;
        }
      }
    } catch {
      avalanche = null;
    }
    // What the resorts report is an extra as well. The lift feed allows any origin and is read again;
    // the snow report does not, so it stays as the generator read it. Whatever fails keeps its
    // earlier report, which carries its own time.
    const lifts = cfg.operations ? cfg.operations.lifts : null;
    const status = {};
    if (lifts && lifts.enabled && lifts.browser) {
      await Promise.all(
        cfg.resorts.map(async (r) => {
          const url = liftsUrl(cfg, r);
          if (!url) return;
          try {
            status[r.id] = parseLifts(await getJson(url), cfg.timezone);
          } catch {
            // The earlier report stays.
          }
        })
      );
    }
    const operations = buildOperations(cfg, status, null, state.snapshot.operations || null);
    const next = buildSkiSnapshot(responses, cfg, Date.now(), avalanche, operations);
    if (seq !== state.seq) return;
    state.snapshot = next;
    state.error = null;
    state.failedAtMs = 0;
  } catch (err) {
    if (seq !== state.seq) return;
    state.failedAtMs = Date.now();
    const when = clockLabel(state.snapshot.fetchedAtMs, Date.now(), state.snapshot.config.timezone);
    state.error = `Predpoveď sa nepodarilo obnoviť (${err && err.message ? err.message : "chyba siete"}). Ukazujem dáta z ${when}.`;
  } finally {
    if (seq === state.seq) {
      state.pending = false;
      button.disabled = false;
      button.textContent = "Obnoviť predpoveď";
      paint();
    }
  }
}

function refreshIfStale() {
  if (document.visibilityState !== "visible" || state.pending) return;
  const nowMs = Date.now();
  if (nowMs - state.failedAtMs < RETRY_AFTER_FAILURE_MS) return;
  if (snapshotStale(state.snapshot, nowMs, state.snapshot.config.clientRefreshMinutes)) refresh();
}

/**
 * Every minute and whenever the page becomes visible again (step 10b): redraw once the local day has
 * changed, so "dnes" and "včera" stay true past midnight, and fetch again once the data are stale -
 * an hour old, made for a lift day that has passed, or carrying a bulletin that has run out.
 */
function tick() {
  if (document.visibilityState !== "visible") return;
  if (localDateOf(Date.now(), state.snapshot.config.timezone) !== state.paintedDay) paint();
  refreshIfStale();
}

function boot() {
  const raw = document.getElementById("sk-snapshot");
  if (!raw) return;
  state.snapshot = JSON.parse(raw.textContent);
  // Start on the resort that was open last time: check its tab before the first paint, which reads
  // the open tab from the document. Storage may be switched off (private windows, some browsers for
  // local files); then the page simply starts on the first resort and remembers nothing.
  try {
    const last = localStorage.getItem(TAB_KEY);
    const tab = state.snapshot.config.resorts.some((r) => r.id === last) ? document.getElementById(`sk-t-${last}`) : null;
    if (tab) tab.checked = true;
    document.getElementById("sk-main").addEventListener("change", (e) => {
      if (e.target && e.target.name === "sk-tab") localStorage.setItem(TAB_KEY, e.target.value);
    });
  } catch {
    // Nothing to do: the tabs work without it.
  }
  document.getElementById("sk-refresh").addEventListener("click", () => refresh());
  document.addEventListener("visibilitychange", tick);
  setInterval(tick, 60_000);
  paint();
  refreshIfStale();
}

if (typeof document !== "undefined") boot();
