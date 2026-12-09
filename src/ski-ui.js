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
 * the gusts a band over it, and the charts keep one colour to one meaning (below). Since step 14 the
 * block is one column - name and link buttons, the resort's report beside "now", then one chart with a
 * switch "Dnes / 3 dni / 5 dní" that took over the forecast table and the five-day hourly chart: the
 * days the fine model covers hour by hour, the later ones as muted daily summaries, the night's snow
 * between them. The middle station and the model's snow depth are no longer shown. Since step 15 the
 * chart is one day at a time, the top station only, with a row of day tabs - the lift day and the three
 * after it - in place of "Dnes" and "Predpoveď": the fine model's days hour by hour, the later ones from
 * the coarser model's own hours, drawn at the step that model has. The daily summaries, the nights' snow
 * and the explanation under the resorts are gone.
 *
 * In the chart blue is the top station - the only one it draws. New snow is white with an outline, rain
 * a lighter blue (step 14d). Amber and orange only ever warn: the top above 0 °C, gusts over the day
 * rules' limits, reduced and poor visibility, the sentence about a valley above 0 °C. A danger level or
 * a sky always carries its number or word, never colour alone.
 */

/** Temperature during the snowfall, the page's word for each band (METODIKA §4.5). */
const BAND_WORD = { dry: "suchý", moist: "vlhší", wet: "mokrý" };
/** The POWDER_SNEH stage of a day whose probability reaches the flag threshold. */
const STAGE_WORD = { alert: "POWDER ALERT", pozor: "POWDER POZOR", vyhlad: "POWDER VÝHĽAD" };
/** A day's head names the powder chance from here on, so dry days stay quiet. */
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
  const map = src && src.enabled && id ? `<a href="${esc(src.site.replace("{id}", id))}" target="_blank" rel="noopener" title="Interaktívna mapa strediska (${esc(src.name)})">Mapa lanoviek</a>` : "";
  // A row of buttons under the resort's name (step 15; at the end of its block in step 14b).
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

// ---------------------------------------------------------------------------
// The chart over the lift hours (step 12b; one day per tab since step 15)
// ---------------------------------------------------------------------------
//
// One small panel per measure, never two y-scales in one panel; a row keeps one y-scale in every day's
// tab. The chart is drawn for the width the page has (renderSki's `view.width`, measured
// by the browser): a unit of its viewBox is a CSS pixel on a phone and WIDE_SCALE of one on a wide
// screen, so its text keeps one size whatever the width - a 360-unit drawing stretched over a wide
// page would blow its text up, squeezed onto a phone would shrink it.

const PAD = { left: 34, right: 8, top: 16, bottom: 4 };
const PANEL_H = 74;
/** The panel of what falls (new snow, rain) is about a third lower than temperature and wind (step 14). */
const FALL_H = 50;
/** The row under the chart that holds its hours - the x axis (step 15b, the owner's choice; over the
 * chart in step 14d): from the chart's bottom to the labels' baseline, and what the row adds in all. */
const AXIS_BASELINE = 10;
const AXIS_H = 13;
/** The chart's right margin, where its lines are named at their ends, and the least distance of two such names. */
const END_LABEL_RIGHT = 42;
const END_LABEL_GAP = 11;
/** The row above the panels that holds the word "teraz". */
const NOW_ROW_H = 12;
/** The height of the visibility strip under the panels (step 13b). */
const STRIP_H = 18;
/** About how wide a character of the charts' 9px text is, and of a panel's 10px bold title. */
const CHAR_W = 5.2;
const TITLE_CHAR_W = 5.9;
/** A title row's second line (the wind's limits when they do not fit beside the title), and a line of the valley's sentence. */
const LINE_H = 11;
// The valley sentence: its first baseline under the temperature row, and the room after its last.
const VALLEY_Y = 2;
const VALLEY_AFTER = 8;
/** The width (CSS pixels) the chart is drawn for when the page's is not known - the generated page and
 * the tests; the browser draws it again for its own at once. */
const DEFAULT_WIDTH_PX = 360;
/** From this width on a unit is WIDE_SCALE pixels. */
const WIDE_PX = 600;
const WIDE_SCALE = 1.2;
/** The days a resort's chart has tabs for (step 15): the lift day and the three after it. */
const DAY_TABS = 4;
/** The share of a row's range kept free past its outermost value, so that no line lies on the plot's edge (step 15). */
const Y_PAD = 0.05;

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

/** "11:00" from an instant, in the resorts' zone. */
function clockOf(t, tz) {
  const p = localParts(t, tz);
  return `${Number(p.hour)}:${p.minute}`;
}

/**
 * One row of the chart of a day. `series` are lines, each over its own stamps `times` - a model that
 * gives a value only every third hour has a point only there (step 15), marked with a dot (`dots`), and
 * the line runs straight between its points. A series with `marks` has dots only on those stamps: its
 * other points are where the line is cut at the plot's edge (dayChart's asDrawn). `opts.bars` are bars `{ fromMs, toMs, parts: [{ v, cls }] }`
 * instead, their parts stacked. `opts.xOf` places an instant between `opts.x0` and `opts.x1`.
 * `opts.domain` are values the y-scale must also hold - the other days of the resort, so the row keeps
 * one scale in every tab - and `opts.pad` keeps Y_PAD of the range free past the outermost value (not
 * under a `floor`).
 *
 * A series with `above: { at, cls }` is drawn in two colours (step 14e): its part above `at` in `cls`,
 * cut exactly where the straight line between two points crosses that value. A gap breaks a line; it is
 * never bridged. A series with a `label` is named at its right end, in the chart's right margin, styled
 * by its `labelCls`. `opts.under(yOf)` draws areas under the reference lines (the gust band, step 13c).
 * `opts.refs` are horizontal reference lines; one with `tick` puts its value on the axis in place of a
 * grid number close by. Nothing names a line inside the plot: `opts.key` is a legend for the title row -
 * beside the title when it fits, else on the lines under it. `opts.note` is a sentence in the middle of
 * an empty plot; a row whose series hold no value at all says "bez údaja" there. `opts.height` is the
 * plot's height, `opts.nowX` the "now" line.
 */
function panel(title, series, opts) {
  const { x0, x1, xOf } = opts;
  const ph = opts.height ?? PANEL_H;
  const refs = opts.refs ?? [];
  const own = series.flatMap((s) => s.data).filter(has);
  const finite = [...own, ...(opts.domain ?? []).filter(has)];
  let lo = Math.min(opts.floor ?? Infinity, ...finite, ...refs.map((r) => r.value));
  let hi = Math.max(opts.ceil ?? -Infinity, ...finite, ...refs.map((r) => r.value));
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
    lo = 0;
    hi = 1;
  }
  const step = niceStep(hi - lo || 1, ph < PANEL_H ? 2 : 3);
  const dataLo = lo;
  const dataHi = hi;
  lo = Math.floor(lo / step) * step;
  hi = Math.ceil(hi / step) * step;
  if (hi === lo) hi = lo + step;
  if (opts.pad) {
    // The plot ends a little past the outermost value where that value would lie on its edge; the grid
    // keeps its round numbers, so the edge itself may then carry none.
    const pad = (hi - lo) * Y_PAD;
    hi = Math.max(hi, dataHi + pad);
    if (dataLo !== opts.floor) lo = Math.min(lo, dataLo - pad);
  }

  let svg = `<text class="sk-ptitle" x="${x0}" y="11">${esc(title)}</text>`;
  let extraLines = 0;
  if (opts.key && opts.key.length) {
    // Beside the title when it fits - the title row runs into the right margin, nothing else stands
    // there - else from the next line on, as many lines as it needs.
    const k = keyRow(opts.key, x0 + title.length * TITLE_CHAR_W + 12, x0, opts.width - 2, 11);
    svg += k.svg;
    extraLines += k.lines;
  }
  const y0 = PAD.top + extraLines * LINE_H;
  const y1 = y0 + ph;
  const yOf = (v) => y1 - ((v - lo) / (hi - lo)) * (y1 - y0);
  const at = (t, v) => `${xOf(t).toFixed(1)},${yOf(v).toFixed(1)}`;

  for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + 1e-9; v += step) {
    const y = yOf(v).toFixed(1);
    svg += `<line class="sk-gridline" x1="${x0.toFixed(1)}" x2="${x1.toFixed(1)}" y1="${y}" y2="${y}"/>`;
    if (!refs.some((r) => r.tick && Math.abs(yOf(r.value) - yOf(v)) < 11)) svg += `<text class="sk-tick" x="${x0 - 4}" y="${(+y + 3.5).toFixed(1)}" text-anchor="end">${num(v, 1)}</text>`;
  }
  if (opts.under) svg += opts.under(yOf);
  for (const r of refs) {
    const y = yOf(r.value).toFixed(1);
    svg += `<line class="sk-ref${r.cls ? ` ${r.cls}` : ""}" x1="${x0.toFixed(1)}" x2="${x1.toFixed(1)}" y1="${y}" y2="${y}"/>`;
    if (r.tick) svg += `<text class="sk-tick sk-reftick" x="${x0 - 4}" y="${(+y + 3.5).toFixed(1)}" text-anchor="end">${num(r.value)}</text>`;
  }
  let drawn = false;
  for (const b of opts.bars ?? []) {
    // A bar covers the time its amount fell in; snow and rain of one bar stand on each other.
    const from = xOf(b.fromMs);
    const width = xOf(b.toMs) - from;
    if (width < 0.05) continue;
    const gap = Math.min(2, width * 0.3);
    let sum = 0;
    for (const p of b.parts) {
      if (!has(p.v) || p.v <= 0) continue;
      const top = yOf(sum + p.v);
      svg += `<rect class="sk-bar ${p.cls}" x="${(from + gap / 2).toFixed(1)}" y="${top.toFixed(1)}" width="${(width - gap).toFixed(1)}" height="${(yOf(sum) - top).toFixed(1)}"/>`;
      sum += p.v;
      drawn = true;
    }
  }
  const ends = [];
  for (const s of series) {
    let endY = null;
    let dots = "";
    if (s.above) {
      const d = { low: "", high: "" };
      const pen = { low: null, high: null };
      let prev = null;
      s.times.forEach((t, i) => {
        const v = s.data[i];
        if (!has(v)) {
          prev = null;
          return;
        }
        const cur = { t, v };
        if (prev) {
          const pts = [prev];
          const a = prev.v - s.above.at;
          const b = v - s.above.at;
          if (a * b < 0) pts.push({ t: prev.t + (a / (a - b)) * (t - prev.t), v: s.above.at });
          pts.push(cur);
          for (let k = 0; k + 1 < pts.length; k++) {
            const key = (pts[k].v + pts[k + 1].v) / 2 > s.above.at ? "high" : "low";
            d[key] += `${pen[key] === pts[k] ? "" : `M${at(pts[k].t, pts[k].v)}`}L${at(pts[k + 1].t, pts[k + 1].v)}`;
            pen[key] = pts[k + 1];
          }
        }
        prev = cur;
      });
      if (d.low) svg += `<path class="sk-line ${s.cls}" d="${d.low}"/>`;
      if (d.high) svg += `<path class="sk-line ${s.above.cls}" d="${d.high}"/>`;
    } else {
      let d = "";
      let pen = false;
      s.times.forEach((t, i) => {
        const v = s.data[i];
        if (!has(v)) {
          pen = false;
          return;
        }
        d += `${pen ? "L" : "M"}${at(t, v)}`;
        pen = true;
        endY = yOf(v);
      });
      if (d) svg += `<path class="sk-line ${s.cls}" d="${d}"/>`;
    }
    s.times.forEach((t, i) => {
      const v = s.data[i];
      if (!has(v)) return;
      drawn = true;
      if (s.dots && (!s.marks || s.marks.includes(t))) dots += `<circle class="sk-pt ${s.above && v > s.above.at ? s.above.cls : s.cls}" cx="${xOf(t).toFixed(1)}" cy="${yOf(v).toFixed(1)}" r="${s.dots}"/>`;
    });
    svg += dots;
    if (has(endY) && s.label) ends.push({ y: endY, label: s.label, cls: s.labelCls });
  }
  const note = opts.note ?? (drawn ? null : "bez údaja");
  if (note) svg += `<text class="sk-plotnote" x="${((x0 + x1) / 2).toFixed(1)}" y="${((y0 + y1) / 2 + 3).toFixed(1)}" text-anchor="middle">${esc(note)}</text>`;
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
 * corner of the path. Step 14 draws a summary day's gust column with it too, as a band over two stamps.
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

/** The gust limits of the day rules as dashed reference lines, their numbers on the axis. */
function gustRefs(r) {
  return [
    { value: r.gustFairKmh, tick: true },
    { value: r.gustBadKmh, tick: true },
  ];
}

/** A legend's entry: a small sample drawn by `sample(x, y)` (10 units wide) and its word. */
function keyItem(text, sample) {
  // An "m" or "w" is about 1.6 of an average character, and a last "ď", "ť" or "ľ" reaches out with its
  // caron: both ran past the chart's right edge in a right-aligned legend (step 14c).
  const wide = (text.match(/[mwMW]/g) || []).length + (/[ďťľ]$/.test(text) ? 1 : 0);
  return { w: 14 + (text.length + wide * 0.6) * CHAR_W, draw: (x, y) => sample(x, y) + `<text class="sk-tick" x="${(x + 14).toFixed(1)}" y="${y}">${esc(text)}</text>` };
}

/**
 * A legend in a title row (step 14): on the title's line, right-aligned, when all of it fits between
 * `besideX` and `xMax`; else from the next line on at `x0`, wrapped to as many lines as it needs.
 * Returns the markup and how many lines it added under the title.
 */
function keyRow(items, besideX, x0, xMax, y) {
  const SEP = 10;
  const total = items.reduce((w, it) => w + it.w, 0) + SEP * (items.length - 1);
  let svg = "";
  if (besideX + total <= xMax) {
    let x = xMax - total;
    for (const it of items) {
      svg += it.draw(x, y);
      x += it.w + SEP;
    }
    return { svg, lines: 0 };
  }
  let lines = 1;
  let x = x0;
  for (const it of items) {
    if (x > x0 && x + it.w > xMax) {
      lines++;
      x = x0;
    }
    svg += it.draw(x, y + lines * LINE_H);
    x += it.w + SEP;
  }
  return { svg, lines };
}

/** Some of a line's stamps as runs of neighbours: "11:00–13:00, 15:00". `all` are the line's stamps in
 * order, `picked` the ones to name; two picked stamps with none of the line's between them are one run. */
function stampRuns(all, picked, tz, dash = "–") {
  const set = new Set(picked);
  const runs = [];
  let cur = null;
  for (const t of all) {
    if (!set.has(t)) {
      cur = null;
      continue;
    }
    if (cur) cur[1] = t;
    else runs.push((cur = [t, t]));
  }
  return runs.map(([a, b]) => (b > a ? `${clockOf(a, tz)}${dash}${clockOf(b, tz)}` : clockOf(a, tz))).join(", ");
}

/**
 * The sentence about the valley under the temperature row (step 14e: the chart draws the top station
 * only): the base station above 0 °C during the lift hours - "dole (1017 m) celý deň nad nulou, do
 * 3 °C" when every drawn stamp is, else with the hours that are, "nad nulou 11:00 – 15:00". Nothing
 * when the base stays at or under 0 °C, or has no temperature. `base` is the base's line `{ times, data }`.
 */
function valleyNote(resort, base, tz) {
  const warm = base.times.filter((_, i) => has(base.data[i]) && base.data[i] > 0);
  if (!warm.length) return "";
  const max = Math.max(...base.data.filter(has));
  const when = warm.length === base.times.length ? "celý deň nad nulou" : `nad nulou ${stampRuns(base.times, warm, tz, `${NB}–${NB}`)}`;
  return `dole (${num(resort.base.elevation)}${NB}m) ${when}, do ${num(max, max < 1 ? 1 : 0)}${NB}°C`;
}

/** A sentence of the chart's 9px text as lines no wider than `room` units, broken after a comma. */
function wrapText(text, room) {
  if (!text) return [];
  const out = [];
  let cur = "";
  for (const part of text.split(", ")) {
    const next = cur ? `${cur}, ${part}` : part;
    if (cur && next.length * CHAR_W > room) {
      out.push(`${cur},`);
      cur = part;
    } else cur = next;
  }
  return [...out, cur];
}

/**
 * The visibility strip (step 13b): one row under the panels, the stamps of one level joined into a span
 * with the level's word in it - and its cause when all of them share one and there is room. `cells` are
 * visibilityOf's answers `{ t, fromMs, toMs, level, cause }`, each drawn over the time it stands for (an
 * hour, or three where the model gives a value only every third hour - step 15). The title row names
 * the three shades, in every tab alike so the row keeps its height (step 15) - and the empty span when
 * `opts.empty` says a day of the resort has one - so a span too narrow for its word is still named. A
 * stamp without a level (a missing input) is an empty outlined span, never "dobrá"; a day without any
 * stamp is one such span. Every span names its hours, level and cause when pointed at (step 13c), and
 * the "now" line passes behind the words.
 */
function visibilityStrip(cells, opts, tz) {
  return levelStrip(cells, opts, tz, SIGHT_STRIP);
}

/** What levelStrip needs to know of a strip: its title, how a span's tip starts, the class prefix of its
 * shades, its levels in the legend's order with their words, and the words of a span's causes. */
const SIGHT_STRIP = { name: "Viditeľnosť", tip: "Viditeľnosť hore", cls: "sk-v-", levels: ["good", "reduced", "poor"], word: VIS_WORD, cause: VIS_CAUSE };
/** The cloud cover of the model's cell (cloudLevel in ski-core.js), in the words of the sky. */
const CLOUD_STRIP = { name: "Oblačnosť", tip: "Oblačnosť", cls: "sk-c-", levels: ["clear", "partly", "cloudy", "overcast"], word: SKY_WORD, cause: {} };

/** The cloud cover's strip: cells `{ t, fromMs, toMs, level, cause: null, pct }` (daySeries' `cloud`). */
function cloudStrip(cells, opts, tz) {
  return levelStrip(cells, opts, tz, CLOUD_STRIP);
}

/** A strip of levels over the lift hours - the visibility's (above) or the cloud cover's. */
function levelStrip(cells, opts, tz, kind) {
  const { x0, x1, xOf } = opts;
  const y0 = PAD.top;
  let spans = "";
  let words = "";
  const list = cells.length ? cells : [{ t: null, fromMs: opts.fromMs, toMs: opts.toMs, level: null, cause: null }];
  for (const run of levelRuns(list)) {
    // Two spans meet with a gap of 2: each gives up 1 on a side another span touches.
    const a = xOf(list[run.from].fromMs) + (run.from > 0 ? 1 : 0);
    const b = xOf(list[run.to].toMs) - (run.to < list.length - 1 ? 1 : 0);
    const width = b - a;
    if (width < 1) continue;
    const cls = `${kind.cls}${run.level || "none"}`;
    const causes = [...new Set(list.slice(run.from, run.to + 1).map((c) => c.cause))];
    const word = run.level ? kind.word[run.level] : "bez údaja";
    const named = causes.filter(Boolean).map((c) => kind.cause[c]);
    // The cloud cover's own numbers, as a range over the span: "(65–85 %)".
    const pcts = list.slice(run.from, run.to + 1).map((c) => c.pct).filter(has);
    const share = pcts.length ? ` (${range(Math.min(...pcts), Math.max(...pcts), "%")})` : "";
    const first = list[run.from].t;
    const last = list[run.to].t;
    const hours = first === null ? "" : ` ${last > first ? `${clockOf(first, tz)}–${clockOf(last, tz)}` : clockOf(first, tz)}`;
    const tip = `${kind.tip}${hours}: ${word}${share}${named.length ? ` · ${named.join(", ")}` : ""}`;
    spans += `<rect class="sk-vspan ${cls}" x="${a.toFixed(1)}" y="${y0}" width="${width.toFixed(1)}" height="${STRIP_H}" rx="3"><title>${esc(tip)}</title></rect>`;
    const options = [...(run.level && causes.length === 1 && causes[0] ? [`${word} · ${kind.cause[causes[0]]}`] : []), word];
    const fit = options.find((w) => w.length * CHAR_W + 8 <= width);
    if (fit) {
      // A plate of the span's own shade under the word hides the "now" line there.
      const mid = (a + b) / 2;
      const plate = fit.length * CHAR_W + 4;
      words +=
        `<rect class="sk-vplate ${cls}" x="${(mid - plate / 2).toFixed(1)}" y="${y0 + 3}" width="${plate.toFixed(1)}" height="${STRIP_H - 6}" rx="2"/>` +
        `<text class="sk-vword ${cls}" x="${mid.toFixed(1)}" y="${y0 + STRIP_H / 2 + 3}" text-anchor="middle">${esc(fit)}</text>`;
    }
  }
  const name = kind.name;
  const items = [...kind.levels, ...(opts.empty ? [null] : [])].map((level) =>
    keyItem(level ? kind.word[level] : "bez údaja", (x, y) => `<rect class="sk-vspan ${kind.cls}${level || "none"}" x="${x.toFixed(1)}" y="${y - 8}" width="10" height="9" rx="2"/>`)
  );
  const k = keyRow(items, x0 + name.length * TITLE_CHAR_W + 12, x0, opts.width - 2, 11);
  // The spans and words were drawn from the first line down; with the legend under the title they move.
  const down = k.lines * LINE_H;
  const shift = (svg) => (down ? `<g transform="translate(0,${down})">${svg}</g>` : svg);
  const now = has(opts.nowX) ? `<line class="sk-nowline" x1="${opts.nowX.toFixed(1)}" x2="${opts.nowX.toFixed(1)}" y1="${y0}" y2="${y0 + STRIP_H}"/>` : "";
  return { svg: `<text class="sk-ptitle" x="${x0}" y="11">${name}</text>` + k.svg + shift(spans + now + words), height: y0 + down + STRIP_H + PAD.bottom };
}

/** Consecutive stamps of one visibility level (null too), as index spans `{ level, from, to }`. */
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
function sightRuns(cells, tz) {
  return levelWords(cells, VIS_WORD, tz);
}

/** A strip's cells in words, each run of one level with its hours; `word` names the levels. */
function levelWords(cells, word, tz) {
  if (!cells.length) return "bez údaja";
  return levelRuns(cells)
    .map((r) => `${r.level ? word[r.level] : "bez údaja"} ${clockOf(cells[r.from].t, tz)}${r.to > r.from ? `–${clockOf(cells[r.to].t, tz)}` : ""}`)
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

/** New snow in centimetres as the chart writes it: tenths under 10 cm. */
function cmText(v) {
  return `${num(v, v < 10 ? 1 : 0)}${NB}cm`;
}

/** From how much new snow during the lift hours a day's tab names it (cm, as the tab would write it);
 * a dusting under it leaves the tab with the temperatures, like a day without snow (the owner, step 16). */
const TAB_SNOW_MIN_CM = 1;

/** A line's value at an instant: its point there, else the value on the straight line the chart draws
 * between the two points around it; null outside the line or across a gap. */
function along(s, t) {
  for (let i = 0; i < s.times.length; i++) {
    if (s.times[i] === t) return has(s.data[i]) ? s.data[i] : null;
    if (s.times[i] > t) {
      if (i === 0 || !has(s.data[i - 1]) || !has(s.data[i])) return null;
      return s.data[i - 1] + ((t - s.times[i - 1]) / (s.times[i] - s.times[i - 1])) * (s.data[i] - s.data[i - 1]);
    }
  }
  return null;
}

/** The time each stamp stands for: from half-way to the stamp before it to half-way to the one after,
 * the first from `fromMs` and the last to `toMs`. */
function spansOf(times, fromMs, toMs) {
  return times.map((t, i) => ({ t, fromMs: i ? (times[i - 1] + t) / 2 : fromMs, toMs: i < times.length - 1 ? (t + times[i + 1]) / 2 : toMs }));
}

/** The coarsest step a model of the chart has, in hours: how far its stamp outside the lift hours may be. */
const MAX_STEP_H = 6;

/** A day's line (daySeries) as the chart draws it: with the points where it is cut at the chart's edges,
 * which carry no dot (`marks` are the model's own stamps). */
function asDrawn(line) {
  const ends = (p) => (p ? [p] : []);
  return {
    ...line,
    times: [...ends(line.lead).map((p) => p.t), ...line.times, ...ends(line.trail).map((p) => p.t)],
    data: [...ends(line.lead).map((p) => p.v), ...line.data, ...ends(line.trail).map((p) => p.v)],
    marks: line.times,
  };
}

/** "trojhodinovom" - a model step in the words of the note under an outlook day. */
function stepWord(stepH) {
  return { 3: "trojhodinovom", 6: "šesťhodinovom" }[stepH] || `${stepH}-hodinovom`;
}

/**
 * What the chart of one lift day draws (step 15), from a horizon's hourly lines `d.lines` over the full
 * hours from the opening to the close - each value only on the stamps its model itself gives
 * (modelStepH, onStep): Open-Meteo fills the hours between a coarser model's stamps, and those are left
 * out, not drawn. `temp`, `base`, `gust` and `wind` are lines `{ times, data, coarse, lead, trail }` -
 * the temperature at the top and at the base, the gusts and the mean wind, all on the model's own step
 * (the mean wind is the cell's 10 m wind since step 16, from the same model as the gusts; until then it
 * came from pressure levels and had their step). A line whose first stamp is after the opening (a
 * three-hourly day's is at 10:00 for lifts that open at 9:00) does not start in the middle of the chart
 * as if an hour were missing: `lead` is where the straight line from the model's stamp before the
 * opening crosses the opening, `{ t, v }`, and `trail` the same at the close - the chart's edge cutting
 * a line between two of the model's own values, not a value of an hour (it has no dot and is in no
 * summary). `falls` are the bars of "Zrážky": one per hour, or
 * one per step of a coarser model with the hours it holds (cut to the lift hours) - the water of its
 * snow hours and of its rain hours, and the new snow in cm. `vis` are the visibility's cells, on the
 * coarser of the model's step and the step of the pressure levels that say whether the top is in cloud
 * (another model's where the horizon's own has none); `cloud` are the cloud cover's cells, on the model's own step (step 17). The rest sums the day up for its tab and its label, from those same marks.
 */
function daySeries(d, H, cfg) {
  const L = d.lines;
  const hz = cfg.horizons[d.key];
  const { openMs, closeMs } = d.day;
  const idx = indexByTime(L && L.timesMs ? L.timesMs : []);
  const at = (name, t) => {
    const i = idx.get(t);
    return i === undefined || !L[name] ? null : L[name][i];
  };
  const drawn = [];
  for (let t = Math.ceil(openMs / HOUR_MS) * HOUR_MS; t <= closeMs; t += HOUR_MS) drawn.push(t);
  const stepS = (t) => modelStepH(hz, d.runAtMs, t);
  // The model's nearest stamp outside the lift hours, `dir` hours at a time from `t`.
  const outside = (t, step, dir) => {
    for (let k = 1; k <= MAX_STEP_H; k++) if (onStep(t + dir * k * HOUR_MS, step(t + dir * k * HOUR_MS))) return t + dir * k * HOUR_MS;
    return null;
  };
  // Where the line between the stamp `tIn` and the model's stamp beyond the edge `edgeMs` crosses that edge.
  const cut = (name, step, tIn, edgeMs, dir) => {
    if (tIn === undefined || tIn === edgeMs) return null;
    const tOut = outside(tIn, step, dir);
    const a = at(name, tIn);
    const b = tOut === null ? null : at(name, tOut);
    return has(a) && has(b) ? { t: edgeMs, v: a + ((edgeMs - tIn) / (tOut - tIn)) * (b - a) } : null;
  };
  const pick = (name, step) => {
    const times = drawn.filter((t) => onStep(t, step(t)));
    return {
      times,
      data: times.map((t) => at(name, t)),
      coarse: times.some((t) => step(t) > 1) ? Math.max(...times.map(step)) : 0,
      lead: cut(name, step, times[0], openMs, -1),
      trail: cut(name, step, times[times.length - 1], closeMs, 1),
    };
  };
  const temp = pick("topTempC", stepS);
  const base = pick("baseTempC", stepS);
  const gust = pick("gustKmh", stepS);
  const wind = pick("windKmh", stepS);

  // The hours that end within the lift hours, each with the step its model has there: an hour of an
  // hourly stretch is a bar, the hours of one coarser step are one bar together.
  const groups = new Map();
  for (const t of drawn.filter((x) => x > openMs)) {
    const stepMs = stepS(t) * HOUR_MS;
    const end = Math.ceil(t / stepMs) * stepMs;
    if (!groups.has(end)) groups.set(end, { hoursAt: [], step: stepS(t) });
    groups.get(end).hoursAt.push(t);
  }
  const falls = [...groups.values()].map((g) => {
    const wet = g.hoursAt.map((t) => at("precipMm", t));
    const snow = g.hoursAt.map((t) => at("snowCm", t));
    const known = wet.every(has) && snow.every(has);
    const sum = (xs) => round3(xs.reduce((a, b) => a + b, 0));
    return {
      fromMs: g.hoursAt[0] - HOUR_MS,
      toMs: g.hoursAt[g.hoursAt.length - 1],
      hours: g.hoursAt.length,
      step: g.step,
      known,
      // What falls at the top in an hour is snow or rain, never both.
      snowMm: known ? sum(wet.filter((_, i) => snow[i] > 0)) : null,
      rainMm: known ? sum(wet.filter((_, i) => !(snow[i] > 0))) : null,
      snowCm: known ? sum(snow) : null,
    };
  });
  const fallKnown = falls.length > 0 && falls.every((f) => f.known);
  const total = (key) => (fallKnown ? round3(falls.reduce((a, f) => a + f[key], 0)) : null);

  // The cloud at the station's height comes from pressure levels - of another model where the
  // horizon's own has none - and the visibility is drawn on the coarser of the two steps.
  const levelStep = H[d.key].levelsFrom && hz.levels && hz.levels.stepH ? hz.levels.stepH : 1;
  const stepV = (t) => Math.max(stepS(t), levelStep);
  const visAt = cfg.weather.visibility ? drawn.filter((t) => onStep(t, stepV(t))) : [];
  const vis = cfg.weather.visibility
    ? spansOf(visAt, openMs, closeMs).map((c) => ({
        ...c,
        ...visibilityOf({ inCloud: at("topInCloud", c.t), precipMm: at("precipMm", c.t), tempC: at("topTempC", c.t), visibilityM: at("visibilityM", c.t) }, cfg),
        m: at("visibilityM", c.t),
      }))
    : [];

  // The cloud cover of the cell, at the model's own step like the lines above.
  const cloud = spansOf(drawn.filter((t) => onStep(t, stepS(t))), openMs, closeMs).map((c) => {
    const pct = at("cloudPct", c.t);
    return { ...c, pct, level: cloudLevel(pct, cfg), cause: null };
  });

  const temps = temp.data.filter(has);
  const gusts = gust.data.filter(has);
  return {
    drawn,
    temp,
    base,
    gust,
    wind,
    falls,
    vis,
    cloud,
    fallKnown,
    tempRange: temps.length ? { min: Math.min(...temps), max: Math.max(...temps) } : null,
    gustMax: gusts.length ? Math.max(...gusts) : null,
    snowCm: total("snowCm"),
    rainMm: total("rainMm"),
    // What the chart shows as a bar: a tenth of a millimetre or more.
    anySnow: falls.some((f) => f.known && f.snowMm >= 0.05),
    anyRain: falls.some((f) => f.known && f.rainMm >= 0.05),
    // The coarsest step the day's own model has in it (0: hourly throughout), and from which hour.
    surfaceStep: temp.coarse,
    surfaceFromMs: temp.coarse ? drawn.find((t) => stepS(t) > 1) : null,
    // The same for the visibility, which also follows the model of the pressure levels.
    sightStep: visAt.some((t) => stepV(t) > 1) ? Math.max(...visAt.map(stepV)) : 0,
    sightFromMs: visAt.some((t) => stepV(t) > 1) ? drawn.find((t) => stepV(t) > 1) : null,
  };
}

/**
 * The days a resort's chart has tabs for (step 15): the lift day (today until the resort's lifts close,
 * then tomorrow - liftDayAt) and the DAY_TABS - 1 days after it. A day is drawn from the first horizon's
 * lines (ICON-D2, `key` "now") while they hold every drawn hour of it and every day before it was drawn
 * from them too - the first day already with two hours of temperature, a snapshot read late in its day
 * has no more; from the first day they do not, the days are the outlook from the second horizon's lines
 * (IFS, `key` "short"). Where the fine model ends is read from the data, not fixed to a day. A day
 * neither holds keeps its tab and has no chart (`key` null).
 */
function resortDays(resort, nowEntry, shortEntry, H, cfg, nowMs) {
  const first = liftDayAt(nowMs, resort, cfg);
  const lines = { now: nowEntry.liftHourly, short: shortEntry ? shortEntry.liftHourly : null };
  const out = [];
  for (let k = 0; k < DAY_TABS; k++) {
    const date = addDays(first, k);
    const make = (key) => {
      const d = { date, key, lines: lines[key], model: H[key].label, runAtMs: H[key].runAtMs, day: liftDay(lines[key], date, resort, cfg) };
      return { ...d, series: daySeries(d, H, cfg) };
    };
    const fine = make("now");
    if (out.every((d) => d.key === "now") && (k === 0 ? fine.series.temp.data.filter(has).length >= 2 : fine.day.complete)) {
      out.push(fine);
      continue;
    }
    const coarse = lines.short ? make("short") : null;
    out.push(coarse && coarse.series.temp.data.some(has) ? coarse : { date, key: null, lines: null, model: null, runAtMs: null, day: fine.day, series: null });
  }
  return out;
}

/** The legend of the wind row: what the dashed limits mean (the lines are named at their ends). */
function gustKey(r) {
  const y3 = (y) => (y - 3).toFixed(1);
  const dashed = (x, y) => `<line class="sk-ref" x1="${x.toFixed(1)}" x2="${(x + 10).toFixed(1)}" y1="${y3(y)}" y2="${y3(y)}"/>`;
  return [keyItem(`${r.gustFairKmh} ${GUST_WORD.fair}`, dashed), keyItem(`${r.gustBadKmh} ${GUST_WORD.bad}`, dashed)];
}

/** The legend of "Zrážky" (step 14c): which colour is snow and which rain - only the kinds the resort's
 * days show; both are millimetres of water, the unit is in the title. */
function fallKey(snow, rain) {
  const swatch = (cls) => (x, y) => `<rect class="sk-bar ${cls} sk-swatch" x="${x.toFixed(1)}" y="${(y - 8).toFixed(1)}" width="10" height="9" rx="2"/>`;
  return [...(snow ? [keyItem("sneh", swatch("sk-snow"))] : []), ...(rain ? [keyItem("dážď", swatch("sk-rain"))] : [])];
}

/** A day's chart in words, for a reader who cannot see it - from the same marks the chart draws. */
function dayWords(d, valley, cfg) {
  const S = d.series;
  const r = cfg.rules;
  const tz = cfg.timezone;
  const out = [];
  if (S.tempRange) {
    // The stamps the top is above 0 °C - what the amber part of its line shows.
    const warm = S.temp.times.filter((_, i) => has(S.temp.data[i]) && S.temp.data[i] > 0);
    out.push(`teplota hore ${range(S.tempRange.min, S.tempRange.max, "°C")}${warm.length ? `, nad nulou ${stampRuns(S.temp.times, warm, tz)}` : ""}`);
  } else out.push("teplota hore bez údaja");
  if (valley) out.push(valley);
  const winds = S.wind.data.filter(has);
  out.push(winds.length ? `vietor hore do ${num(Math.max(...winds))}${NB}km/h` : "priemerný vietor bez údaja");
  if (has(S.gustMax)) {
    // The stamps whose gusts pass a limit - what the amber and orange fills show.
    const overAt = (limit) => {
      const hours = S.gust.times.filter((_, i) => has(S.gust.data[i]) && S.gust.data[i] > limit);
      return hours.length ? `nad ${limit}${NB}km/h (${limit === r.gustBadKmh ? GUST_WORD.bad : GUST_WORD.fair}) ${stampRuns(S.gust.times, hours, tz)}` : "";
    };
    out.push([`nárazy do ${num(S.gustMax)}${NB}km/h`, overAt(r.gustFairKmh), overAt(r.gustBadKmh)].filter(Boolean).join(", "));
  } else out.push("nárazy bez údaja");
  if (!S.fallKnown) out.push("zrážky bez údaja");
  else {
    const fall = [S.anySnow ? `nový sneh hore ${num(S.snowCm, 1)}${NB}cm` : "", S.anyRain ? `dážď hore ${num(S.rainMm, 1)}${NB}mm` : ""].filter(Boolean);
    out.push(...(fall.length ? fall : ["bez zrážok"]));
  }
  out.push(`oblačnosť ${levelWords(S.cloud, SKY_WORD, tz)}`);
  if (cfg.weather.visibility) out.push(`viditeľnosť hore ${sightRuns(S.vis, tz)}`);
  return out;
}

/**
 * The chart of one lift day (step 12b; one day per tab since step 15), the top station only: small
 * panels over the resort's lift hours - the temperature with the 0 °C line, its part above zero amber
 * (step 14e), and under it the sentence about the valley when the base is above zero; the wind (the mean
 * wind a line, the gusts a band over it, amber and orange above the day rules' limits, step 13c); what
 * falls, snow and rain in millimetres of water in one lower panel, "Zrážky" (step 14c); a strip of
 * the cell's cloud cover (step 17) and one of the visibility (step 13b). The hours stand in a row under the chart, its x axis (step 15b; over it in
 * step 14d), the lines are named at their ends, and the "now" line is drawn while the day is under way.
 *
 * `shared` is what the resort's days have in common, so that a tab changes neither a row's scale nor the
 * chart's height: the values every row's scale must hold (`temp`, `wind`, `fall`), whether a day is
 * under way (`nowRow`: every day keeps the row of the word "teraz"), the most lines the valley's
 * sentence takes (`valleyMax`) and this day's (`valley`), whether a day has anything falling
 * (`fallPanel`, with the kinds in `anySnow` and `anyRain`: a dry day then has the panel too, with a
 * sentence in it) and whether a day has a stamp without visibility (`visEmpty`) or without cloud cover (`cloudEmpty`). `widthPx` is the room
 * the page gives the chart (renderSki's `view.width`).
 */
function dayChart(resort, d, shared, cfg, nowMs, widthPx) {
  const S = d.series;
  if (!S) return `<p class="sk-none">Hodinové hodnoty na čas prevádzky nie sú k dispozícii.</p>`;
  const tz = cfg.timezone;
  const r = cfg.rules;
  const hrs = liftHoursOf(resort, cfg);
  const { openMs, closeMs } = d.day;
  const scale = widthPx >= WIDE_PX ? WIDE_SCALE : 1;
  const W = widthPx / scale;
  const x0 = PAD.left;
  const x1 = W - END_LABEL_RIGHT;
  const xOf = (t) => x0 + Math.min(Math.max((t - openMs) / (closeMs - openMs || 1), 0), 1) * (x1 - x0);
  const nowX = nowMs >= openMs && nowMs <= closeMs ? xOf(nowMs) : null;
  const base = { x0, x1, xOf, nowX, width: W };
  const top = shared.nowRow ? NOW_ROW_H : 0;
  const dot = (line, big) => (line.coarse ? (big ? 2.2 : 1.6) : 0);

  const valley = shared.valley.get(d) || [];
  const temp = asDrawn(S.temp);
  const gust = asDrawn(S.gust);
  const wind = asDrawn(S.wind);
  const bandAt = [...new Set([...gust.times, ...wind.times])].sort((a, b) => a - b);
  const dryNote = S.fallKnown ? "počas prevádzky žiadne" : "bez údaja";
  const rows = [
    panel("Teplota (°C)", [{ ...temp, cls: "sk-top", above: { at: 0, cls: "sk-warm" }, dots: dot(S.temp, true) }], { ...base, pad: true, domain: shared.temp, refs: [{ value: 0, cls: "sk-zero" }] }),
    // The sentence sits close under the temperature row and well clear of the next row's title, so
    // that it reads as the temperature's note and not as the wind's subtitle (the owner). Every day
    // keeps the room of the longest one.
    ...(shared.valleyMax
      ? [{ svg: valley.map((t, k) => `<text class="sk-valley" x="${x0}" y="${VALLEY_Y + k * LINE_H}">${esc(t)}</text>`).join(""), height: VALLEY_Y + (shared.valleyMax - 1) * LINE_H + VALLEY_AFTER }]
      : []),
    // The mean wind is the line; the gusts are a band from it up, its part above the day rules' limits
    // amber and orange. Both are the cell's, 10 m above the model's ground (step 16), so the gusts are
    // never under the mean wind; the band would be empty there and only the gusts' thin line show.
    // The band follows the two lines as drawn, so it holds where both have a point or a line between two -
    // from the chart's edge on where both come in from a stamp before the opening.
    panel(
      "Vietor (km/h)",
      [
        { ...gust, cls: "sk-gust", label: "nárazy", labelCls: "sk-soft", dots: dot(S.gust, false) },
        { ...wind, cls: "sk-mean", label: "priemer", labelCls: "sk-strong", dots: dot(S.wind, true) },
      ],
      {
        ...base,
        pad: true,
        floor: 0,
        domain: shared.wind,
        refs: gustRefs(r),
        key: gustKey(r),
        under: (yOf) => bandZones({ timesMs: bandAt }, bandAt.map((t) => along(wind, t)), bandAt.map((t) => along(gust, t)), gustZones(r, true), xOf, yOf),
      }
    ),
    // Snow and rain share a panel (step 14c, the owner's "Zrážky") on one scale in millimetres of water
    // an hour: white for snow, light blue for rain (step 14d). Every day of the resort has it once one
    // of them has something falling, so the tabs are of one height; a dry day says so inside it.
    ...(shared.fallPanel
      ? [
          panel("Zrážky (mm za hodinu)", [], {
            ...base,
            height: FALL_H,
            floor: 0,
            ceil: 1,
            domain: shared.fall,
            key: fallKey(shared.anySnow, shared.anyRain),
            bars: S.falls.filter((f) => f.known).map((f) => ({ fromMs: f.fromMs, toMs: f.toMs, parts: [{ v: f.snowMm / f.hours, cls: "sk-snow" }, { v: f.rainMm / f.hours, cls: "sk-rain" }] })),
            note: S.anySnow || S.anyRain ? null : dryNote,
          }),
        ]
      : []),
  ];
  const charts = stackPanels(rows, top);
  // The strip under them, out of the hours' hover strips: each of its spans names itself.
  const strip = stackPanels(
    [
      cloudStrip(S.cloud, { ...base, empty: shared.cloudEmpty, fromMs: openMs, toMs: closeMs }, tz),
      ...(cfg.weather.visibility ? [visibilityStrip(S.vis, { ...base, empty: shared.visEmpty, fromMs: openMs, toMs: closeMs }, tz)] : []),
    ],
    charts.y
  );
  let body = charts.body + (strip ? strip.body : "");
  // A day of the coarser model is not marked in the chart or on its tab (step 15c, the owner: no word
  // "výhľad"); the line under the chart names the model, and the label does for a reader who cannot see it.
  const outlook = d.key !== "now";
  if (has(nowX)) {
    const anchor = nowX < x0 + 16 ? "start" : nowX > x1 - 16 ? "end" : "middle";
    body += `<text class="sk-nowlabel" x="${nowX.toFixed(1)}" y="9" text-anchor="${anchor}">teraz</text>`;
  }
  // The hours along the day, as many as fit: a label is about 26 units wide; the first one starts at
  // the day's edge, so the next one, centred, needs some 40 units of way to clear it.
  const firstHour = Math.ceil(hrs.open);
  const lastHour = Math.floor(hrs.close);
  const perHour = (x1 - x0) / (hrs.close - hrs.open);
  const every = Math.max(lastHour - firstHour > 10 ? 2 : 1, [1, 2, 3, 4].find((k) => k * perHour >= 40) || 4);
  // They stand under the last row, as the chart's x axis.
  const bottom = (strip ? strip.y : charts.y) - 8;
  for (let hour = firstHour; hour <= lastHour; hour += every) {
    body += `<text class="sk-tick" x="${xOf(localHourMs(d.date, hour, tz)).toFixed(1)}" y="${bottom + AXIS_BASELINE}" text-anchor="${hour === firstHour && hrs.open === firstHour ? "start" : "middle"}">${hour}:00</text>`;
  }
  const height = bottom + AXIS_H;

  // One strip per stamp over all the panels: pointing at it names that stamp's values.
  const unit = (v, u, digits = 0) => (has(v) ? `${num(v, digits)}${NB}${u}` : "–");
  const km = (m) => `${num(m / 1000, m < 10000 ? 1 : 0)}${NB}km`;
  // The level, its cause and the visibility model's distance: "viditeľnosť zlá: hore v oblaku (v okolí 12 km)".
  const sight = (c) => {
    if (!c || !c.level) return "viditeľnosť –";
    const far = has(c.m) ? (c.cause === "fog" || c.cause === "haze" ? ` (${km(c.m)})` : ` (v okolí ${km(c.m)})`) : "";
    return `viditeľnosť ${VIS_WORD[c.level]}${c.cause ? `: ${VIS_CAUSE[c.cause]}` : ""}${far}`;
  };
  // New snow in cm (step 14d), with the millimetres its bar stands for; a bar of several hours says so.
  const fell = (f) => {
    const over = f.hours > 1 ? `za ${f.hours}${NB}h: ` : "";
    if (!f.known) return "zrážky –";
    const parts = [f.snowMm > 0 ? `nový sneh ${unit(f.snowCm, "cm", 1)} (${unit(f.snowMm, "mm", 1)})` : "", f.rainMm > 0 ? `dážď ${unit(f.rainMm, "mm", 1)}` : ""].filter(Boolean);
    return parts.length ? over + parts.join(", ") : "bez zrážok";
  };
  const hitTop = top + PAD.top;
  const hitH = charts.y - 8 - PAD.bottom - top - PAD.top;
  for (const c of spansOf(S.temp.times, openMs, closeMs)) {
    const i = S.temp.times.indexOf(c.t);
    const w = S.wind.times.indexOf(c.t);
    const f = S.falls.find((x) => x.toMs === c.t);
    const v = S.vis.find((x) => c.t >= x.fromMs && c.t <= x.toMs);
    const o = S.cloud.find((x) => x.t === c.t);
    const tip =
      `${clockOf(c.t, tz)} · teplota hore ${unit(S.temp.data[i], "°C", 1)}` +
      ` · ${w >= 0 ? `vietor ${unit(S.wind.data[w], "km/h")}, ` : ""}nárazy ${unit(S.gust.data[i], "km/h")}` +
      (f ? ` · ${fell(f)}` : "") +
      ` · oblačnosť ${o && o.level ? `${unit(o.pct, "%")} (${SKY_WORD[o.level]})` : "–"}` +
      (cfg.weather.visibility ? ` · ${sight(v)}` : "");
    const a = xOf(c.fromMs);
    body += `<rect class="sk-hit" x="${a.toFixed(1)}" y="${hitTop}" width="${(xOf(c.toMs) - a).toFixed(1)}" height="${hitH}"><title>${esc(tip)}</title></rect>`;
  }

  const label =
    `${resort.name}, ${dayName(d.date, nowMs, cfg)}, hore ${num(resort.top.elevation)}${NB}m, prevádzka ${hourText(hrs.open)}${NB}–${NB}${hourText(hrs.close)}` +
    `${outlook ? `, z menej presného modelu ${d.model}` : ""}: ${dayWords(d, valley.join(" "), cfg).join("; ")}`;
  return (
    `<div class="sk-plot"><svg class="sk-svg sk-liftsvg" viewBox="0 0 ${W.toFixed(0)} ${height}" role="img" aria-label="${esc(label)}">${body}</svg></div>` +
    // Without anything falling on any of the resort's days there is no panel, only this line in each.
    (shared.fallPanel ? "" : `<p class="sk-dry">Zrážky počas prevádzky: ${S.fallKnown ? "žiadne" : `<span class="sk-none">bez údaja</span>`}</p>`)
  );
}

// ---------------------------------------------------------------------------
// The weather "now" (step 11b; a row of key values since step 12b)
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
 * "Počasie teraz" for one resort (step 12b): the model's "now" as one row of key values - temperature
 * at the top and at the base, wind and gusts at the top, the sky and the hour's precipitation as one
 * value (the top station's, with a note when it rains at the base), the visibility at the top (step 13,
 * a word with its cause) and the avalanche level. A value past a limit gets the warning ground, with
 * words that say why (step 14; until then only the base and the visibility): the top or the base above
 * 0 °C ("nad nulou": rain, wet snow), gusts over the day rules' first limit, rain at the top, and "zlá"
 * visibility. From the model hour nearest to `nowMs` (the snapshot carries the hours after its fetch);
 * it is a model value, not a measurement, and the heading says for which hour.
 */
function nowFacts(resort, entry, cfg, ava, liftDate, nowMs) {
  const cur = entry.current;
  const i = cur ? nearestHour(cur.timesMs, nowMs) : -1;
  if (i < 0) return `<h3>Počasie teraz</h3><p class="sk-none">Aktuálne hodnoty modelu nie sú k dispozícii.</p>`;
  const t = cur.timesMs[i];
  const old = Math.abs(t - nowMs) > 90 * 60_000;
  const top = cur.levels.top;
  const base = cur.levels.base;
  const height = (role) => (resort[role] ? ` <small>${num(resort[role].elevation)}${NB}m</small>` : "");
  const fact = (label, value, cls = "") => `<div${cls ? ` class="${cls}"` : ""}><dt>${label}</dt><dd>${value}</dd></div>`;
  const temp = (L) => (L && has(L.tempC[i]) ? `${num(L.tempC[i], 1)}${NB}°C` : DASH);
  const warm = (L) => !!L && has(L.tempC[i]) && L.tempC[i] > 0;
  const r = cfg.rules;
  const gust = cur.gustKmh[i];
  const windy = has(gust) && gust > r.gustFairKmh;
  const limit = windy ? ` · ${gust > r.gustBadKmh ? GUST_WORD.bad : GUST_WORD.fair}` : "";
  const wind = (top && has(top.windKmh[i]) ? `${num(top.windKmh[i])}${NB}km/h` : DASH) + (has(gust) ? `<small>nárazy do ${num(gust)}${NB}km/h${limit}</small>` : "");
  // One sky for the resort: the top station's, where the skiing is.
  const S = top || base;
  let sky = DASH;
  const raining = !!top && top.sky[i] === "rain";
  if (S) {
    const notes = [];
    // Snow in centimetres of new snow, rain in millimetres (step 14d: a skier reads snow in cm).
    const wet = has(S.precipMm[i]) && S.precipMm[i] >= cfg.weather.precipMinMm;
    if (wet) notes.push(S.sky[i] === "snow" ? `${num(S.precipMm[i] * cfg.rules.snowCmPerMm, 1)}${NB}cm snehu za hodinu` : `${num(S.precipMm[i], 1)}${NB}mm za hodinu`);
    else if (has(S.precipMm[i])) notes.push("bez zrážok");
    if (top && base && top.sky[i] === "snow" && base.sky[i] === "rain") notes.push("dole dážď");
    sky = skyMark(S.sky[i]) + (notes.length ? `<small>${notes.join(" · ")}</small>` : "");
  }
  const vis = visibilityAt(cur, i, cfg);
  const sight = vis.level ? VIS_WORD[vis.level] + (vis.cause ? `<small>${VIS_CAUSE[vis.cause]}</small>` : "") : DASH;
  const above = (L) => temp(L) + (warm(L) ? `<small>nad nulou</small>` : "");
  return (
    `<h3>Počasie teraz <small>${old ? "posledná hodina v dátach" : "model pre"} ${esc(clockLabel(t, nowMs, cfg.timezone))}</small></h3>` +
    `<dl class="sk-facts">` +
    fact(`Hore${height("top")}`, above(top), warm(top) ? "sk-over" : "") +
    fact(`Dole${height("base")}`, above(base), warm(base) ? "sk-over" : "") +
    fact("Vietor hore", wind, windy ? "sk-over" : "") +
    fact("Obloha a zrážky", sky, raining ? "sk-over" : "") +
    fact("Viditeľnosť hore", sight, vis.level === "poor" ? "sk-over" : "") +
    fact(`Lavíny <small>stupeň 1–5</small>`, levelFact(ava, resort, liftDate, nowMs, cfg)) +
    `</dl>`
  );
}

/** "dnes · streda 9. 12." - the day's name in the powder headline and in the label of the "Dnes" chart. */
function dayName(isoDate, nowMs, cfg) {
  const d = utcDate(isoDate);
  const weekday = new Intl.DateTimeFormat("sk-SK", { weekday: "long", timeZone: "UTC" }).format(d);
  const today = localDateOf(nowMs, cfg.timezone);
  const prefix = isoDate === today ? "dnes · " : isoDate === addDays(today, 1) ? "zajtra · " : "";
  return `${prefix}${weekday} ${d.getUTCDate()}.${NB}${d.getUTCMonth() + 1}.`;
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

/** "7 z 23", with what is being prepared and what the feed does not know. */
function countText(t) {
  const notes = [t.preparing ? `${t.preparing} sa pripravuje` : "", t.unknown ? `${t.unknown} bez údaja` : ""].filter(Boolean);
  return `<b>${t.open}</b> z ${t.total}${notes.length ? ` <small>${notes.join(" · ")}</small>` : ""}`;
}

/**
 * The resort's report (step 11c; headed "Stredisko hlási"): how many lifts and pistes run and the snow depth of the resort's own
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
  // Headed "Stredisko hlási" again since step 15 (the owner's wish; without a heading in step 14b).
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

/** "Pi 11. 12." - a day's short name on its tab. */
function tabName(isoDate) {
  const d = utcDate(isoDate);
  const short = new Intl.DateTimeFormat("sk-SK", { weekday: "short", timeZone: "UTC" }).format(d);
  return `${short[0].toUpperCase()}${short.slice(1)} ${d.getUTCDate()}.${NB}${d.getUTCMonth() + 1}.`;
}

/**
 * The chart of a resort, one day at a time (step 15; "Dnes" and "Predpoveď" until then): a row of tabs
 * for resortDays' days and under it the chart of the open one. The first tab is "Dnes" - "Zajtra" once
 * the lifts have closed - the others a short weekday and the date. A tab sums its day up from the marks
 * its chart draws: the day's sky as a pictogram and the new snow during the lift hours in centimetres -
 * the top's lowest and highest temperature when less than TAB_SNOW_MIN_CM falls - and a warning dot when the gusts pass the
 * day rules' upper limit or it rains at the top. A day of the coarser model looks the same (step 15c: the
 * word "výhľad" is gone from the tab and the chart); the line under its chart names its model.
 *
 * The tabs are labels of the page's day buttons (renderSki; radio buttons, so they work from the
 * keyboard and without JavaScript, like the resorts' tabs): `page.indexOf(date)` is a date's button, so
 * the open day stays the same date when another resort is opened. `page.used` are all the buttons; a
 * resort whose days start later or end earlier than another's shows its first or last day for the
 * buttons it has no day for. Every day's chart is in the page, laid one over the other, so the section
 * is as high as its highest day whichever tab is open; the rows inside keep their places too (dayChart's
 * `shared`).
 */
function daysSection(resort, days, page, cfg, nowMs, widthPx) {
  const tz = cfg.timezone;
  const r = cfg.rules;
  const hrs = liftHoursOf(resort, cfg);
  const W = widthPx / (widthPx >= WIDE_PX ? WIDE_SCALE : 1);
  const drawn = days.filter((d) => d.series);
  const all = (f) => drawn.flatMap((d) => f(d.series)).filter(has);
  const valley = new Map(drawn.map((d) => [d, wrapText(valleyNote(resort, d.series.base, tz), W - PAD.left - 4)]));
  const anySnow = drawn.some((d) => d.series.anySnow);
  const anyRain = drawn.some((d) => d.series.anyRain);
  const shared = {
    temp: all((S) => asDrawn(S.temp).data),
    wind: all((S) => [...asDrawn(S.wind).data, ...asDrawn(S.gust).data]),
    fall: all((S) => S.falls.filter((f) => f.known).map((f) => (f.snowMm + f.rainMm) / f.hours)),
    anySnow,
    anyRain,
    fallPanel: anySnow || anyRain,
    nowRow: days.some((d) => nowMs >= d.day.openMs && nowMs <= d.day.closeMs),
    valley,
    valleyMax: Math.max(0, ...[...valley.values()].map((lines) => lines.length)),
    visEmpty: drawn.some((d) => !d.series.vis.length || d.series.vis.some((c) => !c.level)),
    cloudEmpty: drawn.some((d) => !d.series.cloud.length || d.series.cloud.some((c) => !c.level)),
  };
  const own = days.map((d) => page.indexOf(d.date));
  const classes = (prefix, k) =>
    [own[k], ...(k === 0 ? page.used.filter((i) => i < own[0]) : []), ...(k === days.length - 1 ? page.used.filter((i) => i > own[k]) : [])].map((i) => `${prefix}${i}`).join(" ");
  const today = localDateOf(nowMs, tz);

  const tab = (d, k) => {
    const S = d.series;
    const name = k === 0 && d.date === today ? "Dnes" : k === 0 && d.date === addDays(today, 1) ? "Zajtra" : tabName(d.date);
    const sky = S && d.day.sky && SKY_WORD[d.day.sky] ? d.day.sky : null;
    const warn = S ? [has(S.gustMax) && S.gustMax > r.gustBadKmh ? `nárazy nad ${r.gustBadKmh}${NB}km/h` : "", S.anyRain ? "hore prší" : ""].filter(Boolean) : [];
    const T = S ? S.tempRange : null;
    const same = T && num(T.min) === num(T.max);
    // A narrow tab has the short form of the temperatures (the stylesheet picks one), never a shorter name.
    const snowy = !!S && has(S.snowCm) && Math.round(S.snowCm * 10) / 10 >= TAB_SNOW_MIN_CM;
    const value = !S
      ? DASH
      : snowy
        ? esc(cmText(S.snowCm))
        : T
          ? `<span class="sk-ds-long">${esc(range(T.min, T.max, "°C"))}</span><span class="sk-ds-short">${same ? num(T.min) : `${num(T.min)}/${num(T.max)}`}°</span>`
          : DASH;
    const said = !S ? "bez údajov" : snowy ? `nový sneh ${cmText(S.snowCm)}` : T ? `teplota hore ${range(T.min, T.max, "°C")}` : "";
    const title = [dayName(d.date, nowMs, cfg), sky ? SKY_WORD[sky] : "", said, warn.length ? `pozor: ${warn.join(", ")}` : ""].filter(Boolean).join(" · ");
    return (
      `<label class="sk-dt ${classes("sk-dt", k)}" for="sk-d${own[k]}" title="${esc(title)}">` +
      `<span class="sk-dtn">${esc(name)}</span>` +
      `<span class="sk-dts">${sky ? `<svg class="sk-ico sk-ico-${sky}" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><use href="#sk-i-${sky}"/></svg>` : ""}<span>${value}</span></span>` +
      (warn.length ? `<span class="sk-dot" aria-hidden="true"></span>` : "") +
      `</label>`
    );
  };

  const view = (d, k) => {
    const S = d.series;
    const outlook = d.key === "short";
    let note = "";
    if (S) {
      const run = d.runAtMs ? `, beh ${clockLabel(d.runAtMs, nowMs, tz)}` : "";
      note = `Model ${d.model}${run}.`;
      if (outlook) {
        // Which of the day's values the model gives only at a coarser step - drawn at that step, the
        // lines with dots. The visibility's cells have their own step (the pressure levels'), named
        // where it is coarser than the lines'.
        const between = "; hodiny medzi nimi sa nedopočítavajú.";
        const steps = S.surfaceStep
          ? S.surfaceFromMs === S.drawn[0]
            ? ` Hodnoty dáva v ${stepWord(S.surfaceStep)} kroku (body na čiarach)${between}`
            : ` Od ${clockOf(S.surfaceFromMs, tz)} dáva hodnoty v ${stepWord(S.surfaceStep)} kroku${S.sightFromMs === S.drawn[0] ? `, viditeľnosť celý deň` : ""} (body na čiarach)${between}`
          : S.sightStep
            ? ` Viditeľnosť dáva v ${stepWord(S.sightStep)} kroku${between}`
            : "";
        note = `Model ${d.model}${run} – menej presný.${steps}`;
      }
    }
    return (
      `<div class="sk-day ${classes("sk-day", k)}">` +
      `<p class="sk-dayinfo"><b>hore, ${num(resort.top.elevation)}${NB}m</b> · prevádzka ${hourText(hrs.open)}${NB}–${NB}${hourText(hrs.close)}</p>` +
      `<div class="sk-wx">${dayChart(resort, d, shared, cfg, nowMs, widthPx)}</div>` +
      (note ? `<p class="sk-src">${esc(note)}</p>` : "") +
      `</div>`
    );
  };

  return `<h3 class="sk-vh">Graf dňa</h3><div class="sk-dtabs">${days.map(tab).join("")}</div><div class="sk-days">${days.map(view).join("")}</div>`;
}

/**
 * Everything about one resort, in one column (step 14; order of step 15): the name and under it the
 * resort's links as a row of buttons, the season and powder notes, then what the resort reports beside
 * "Počasie teraz" (one under the other on a phone; the resort's own report first - the only part that
 * is not a forecast, step 12a), then the chart with its day tabs across the page's width, and the
 * webcams when they are on. `days` is the first lift day from the first horizon (ICON-D2) followed by
 * the later days of the second (IFS) - for the powder chance; `tabs` are the chart's days (resortDays).
 */
function resortBlock(resort, nowEntry, days, tabs, page, H, cfg, ava, ops, nowMs, widthPx) {
  const season = seasonNote(resort, H.now.dates[0]);
  const report = reportBlock(resort, ops, cfg);
  return (
    `<section class="sk-resort" id="sk-r-${esc(resort.id)}">` +
    `<h2>${esc(resort.name)}</h2>` +
    links(resort, ava, cfg) +
    (season ? `<p class="sk-season">${esc(season)}</p>` : "") +
    powderFlag(days, cfg, nowMs) +
    `<div class="sk-pair${report ? "" : " sk-solo"}">${report ? `<div>${report}</div>` : ""}<div>${nowFacts(resort, nowEntry, cfg, ava, H.now.dates[0], nowMs)}</div></div>` +
    daysSection(resort, tabs, page, cfg, nowMs, widthPx) +
    webcamBlock(resort, cfg) +
    `</section>`
  );
}

// ---------------------------------------------------------------------------
// The whole page body
// ---------------------------------------------------------------------------

/**
 * Everything below the header, from one snapshot. `nowMs` picks the hour of "now", names today and
 * tomorrow and decides the staleness note - the numbers themselves come from the snapshot, so a
 * refreshed page and a generated one cannot differ. `view.day` is the date whose tab of the chart is
 * open (the first day unless it names another the page has), `view.resort` the id of the resort whose
 * tab is open (the first one unless it names another), `view.width` the CSS pixels the page gives the
 * chart (step 14; a phone's when it is not known).
 */
function renderSki(snapshot, nowMs, view = {}) {
  const cfg = snapshot.config;
  const H = snapshot.horizons;
  const byId = (h, id) => h.resorts.find((x) => x.id === id);
  // Older data that start with a day already over (step 15: the calendar day, not the lifts' close -
  // a page read in the evening is drawn from that day's data and has nothing to apologise for).
  const stale = localDateOf(nowMs, cfg.timezone) > snapshot.firstDate;
  // A bulletin past its validity says nothing about the lift day: it is drawn as no bulletin (step 10b).
  const ava = avalancheCurrent(snapshot.avalanche, snapshot.firstDate, nowMs) ? snapshot.avalanche : null;
  const widthPx = typeof view.width === "number" && view.width > 0 ? view.width : DEFAULT_WIDTH_PX;
  const active = cfg.resorts.some((r) => r.id === view.resort) ? view.resort : cfg.resorts[0].id;
  const plans = cfg.resorts.map((r) => {
    const nowEntry = byId(H.now, r.id);
    const shortEntry = byId(H.short, r.id);
    // The first day from the first horizon when both start on the same day, the rest from the second.
    const first = nowEntry.days[0] && shortEntry.days[0] && nowEntry.days[0].date === shortEntry.days[0].date ? [nowEntry.days[0]] : [];
    return { r, nowEntry, days: [...first, ...shortEntry.days.slice(first.length)], tabs: resortDays(r, nowEntry, shortEntry, H, cfg, nowMs) };
  });
  // The day buttons (step 15): one per date any resort has a tab for, counted from the earliest - the
  // resorts' first days differ only when one has its own lift hours and has closed before another.
  const baseDate = plans.map((p) => p.tabs[0].date).sort()[0];
  const indexOf = (date) => Math.round((utcDate(date) - utcDate(baseDate)) / 86_400_000);
  const used = [...new Set(plans.flatMap((p) => p.tabs.map((d) => indexOf(d.date))))].sort((a, b) => a - b);
  const wanted = typeof view.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(view.day) ? indexOf(view.day) : used[0];
  const open = used.includes(wanted) ? wanted : used[0];
  const page = { indexOf, used };

  return (
    (stale ? `<p class="sk-warn">Tieto dáta sú staršie a začínajú dňom, ktorý už je za nami. Obnovte predpoveď.</p>` : "") +
    ICON_DEFS +
    // The days of the chart (step 15): radio buttons every resort's day tabs point at, so they work
    // without JavaScript and from the keyboard, and one choice - a date - holds for every resort.
    used.map((i) => `<input class="sk-daysw" type="radio" name="sk-day" id="sk-d${i}" value="${addDays(baseDate, i)}" aria-label="Deň grafu: ${esc(dayName(addDays(baseDate, i), nowMs, cfg))}"${i === open ? " checked" : ""}>`).join("") +
    // The resorts are tabs (step 12a): one radio button per resort, its label the tab. Only the
    // resort of the checked one is shown - the page's stylesheet has a rule per resort (tabStyles in
    // ski-page.ts) - so, like the days, it works without JavaScript.
    cfg.resorts.map((r) => `<input class="sk-tabsw" type="radio" name="sk-tab" id="sk-t-${esc(r.id)}" value="${esc(r.id)}"${r.id === active ? " checked" : ""}>`).join("") +
    `<div class="sk-tabs">${cfg.resorts.map((r) => `<label for="sk-t-${esc(r.id)}">${esc(r.shortName)}</label>`).join("")}</div>` +
    `<div class="sk-grid">` +
    plans.map((p) => resortBlock(p.r, p.nowEntry, p.days, p.tabs, page, H, cfg, ava, snapshot.operations || null, nowMs, widthPx)).join("") +
    `</div>`
  );
}

function renderMetaText(snapshot, nowMs) {
  return `Načítané ${clockLabel(snapshot.fetchedAtMs, nowMs, snapshot.config.timezone)} · dáta Open-Meteo`;
}

// ---------------------------------------------------------------------------
// Browser only
// ---------------------------------------------------------------------------

/** `paintedDay` is the local day of the last drawing, `failedAtMs` the last failed refresh, `day` the
 * date whose tab of the chart is open, `width` the room the page gives the chart (CSS pixels; measured
 * after each drawing). */
const state = { snapshot: null, pending: false, seq: 0, error: null, paintedDay: null, failedAtMs: 0, day: null, resort: null, width: null };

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
  // Keep the reader's choice of day and of resort across a re-render.
  const day = [...document.querySelectorAll('#sk-main input[name="sk-day"]')].find((t) => t.checked);
  if (day) state.day = day.value;
  const tab = [...document.querySelectorAll('#sk-main input[name="sk-tab"]')].find((t) => t.checked);
  if (tab) state.resort = tab.value;
  const main = document.getElementById("sk-main");
  const draw = () => {
    main.innerHTML = renderSki(state.snapshot, nowMs, { day: state.day ?? undefined, resort: state.resort, width: state.width ?? undefined });
  };
  draw();
  // The chart is drawn for the room it has (step 14): measured in the open resort, drawn again when it differs.
  const room = chartRoom();
  if (room && room !== state.width) {
    state.width = room;
    draw();
  }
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

/** The CSS pixels the open resort gives its chart, or null before there is one on screen. */
function chartRoom() {
  const box = [...document.querySelectorAll("#sk-main .sk-wx")].find((b) => b.clientWidth > 0);
  return box ? Math.floor(box.clientWidth) : null;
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
  // "Použité dáta" (step 15c): the footer's one line opens a dialog with the sources and licences. The
  // button names the dialog itself (commandfor), which newer browsers act on without a script; this is
  // for the others. A click beside the dialog's box - on its backdrop - closes it.
  const about = document.getElementById("sk-about");
  const aboutOpen = document.getElementById("sk-about-open");
  if (about && aboutOpen && typeof about.showModal === "function") {
    aboutOpen.addEventListener("click", () => {
      if (!about.open) about.showModal();
    });
    about.addEventListener("click", (e) => {
      if (e.target === about) about.close();
    });
  }
  document.addEventListener("visibilitychange", tick);
  // A wider or narrower window (a phone turned, a resized window) draws the chart for its new room.
  let resizing = null;
  window.addEventListener("resize", () => {
    clearTimeout(resizing);
    resizing = setTimeout(() => {
      const room = chartRoom();
      if (room && room !== state.width) paint();
    }, 150);
  });
  // A tab opened for the first time may give the chart other room than the one measured before.
  document.getElementById("sk-main").addEventListener("change", (e) => {
    if (e.target && e.target.name === "sk-tab") {
      const room = chartRoom();
      if (room && room !== state.width) paint();
    }
  });
  setInterval(tick, 60_000);
  paint();
  refreshIfStale();
}

if (typeof document !== "undefined") boot();
