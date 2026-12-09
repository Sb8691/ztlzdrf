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
 * between them. The middle station and the model's snow depth are no longer shown.
 *
 * In the charts colour follows the station: blue is the top station, plum the base - in both charts,
 * from the same CSS variables. New snow is white with an outline, rain a lighter blue (step 14d). Amber and orange only ever
 * warn: gusts over the day rules' limits, reduced and poor visibility, a base above 0 °C. A danger
 * level or a sky always carries its number or word, never colour alone.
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
  // A row of buttons at the end of the resort's block (step 14b; in step 14 under its name, before that small links at the end).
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

// ---------------------------------------------------------------------------
// The chart over the lift hours (step 12b; since step 14 with the days ahead)
// ---------------------------------------------------------------------------
//
// One small panel per measure, never two y-scales in one panel; the days stand side by side and share
// each row's y-scale. The chart is drawn for the width the page has (renderSki's `view.width`, measured
// by the browser): a unit of its viewBox is a CSS pixel on a phone and WIDE_SCALE of one on a wide
// screen, so its text keeps one size whatever the width - a 360-unit drawing stretched over a wide
// page would blow its text up, squeezed onto a phone would shrink it.

const PAD = { left: 34, right: 8, top: 16, bottom: 4 };
const PANEL_H = 74;
/** The panels of what falls (new snow, rain) are about a third lower than temperature and wind (step 14). */
const FALL_H = 50;
/** The row over "Dnes" that holds its hours (step 14d: the time axis on top, the owner's choice). */
const HOURS_ROW_H = 14;
/** The right margin of "Dnes", whose lines are named at their ends, and the least distance of two such names. */
const END_LABEL_RIGHT = 42;
const END_LABEL_GAP = 10;
/** The row above the panels that holds the word "teraz". */
const NOW_ROW_H = 12;
/** The height of the visibility strip under the panels (step 13b). */
const STRIP_H = 18;
/** About how wide a character of the charts' 9px text is, and of a panel's 10px bold title. */
const CHAR_W = 5.2;
const TITLE_CHAR_W = 5.9;
/** A title row's second line: the wind's limits when they do not fit beside the title, the nights' snow. */
const LINE_H = 11;
/** The room between two days' panels (step 14). */
const DAY_GAP = 10;
/** An hourly day narrower than this many units has no words in its visibility strip and only its first
 * and last hour on the axis (step 14: three days on a phone). */
const NARROW_DAY = 150;
/** The least width of an hourly day before the chart scrolls instead (five days on a phone), and the
 * width it then gets; a summary day's width is a share of the room within SUMMARY_MIN..SUMMARY_MAX. */
const MIN_HOURLY = 64;
const SCROLL_HOURLY = 110;
const SUMMARY_MIN = 64;
const SUMMARY_MAX = 88;
/** The width (CSS pixels) the chart is drawn for when the page's is not known - the generated page and
 * the tests; the browser draws it again for its own at once. */
const DEFAULT_WIDTH_PX = 360;
/** From this width on a unit is WIDE_SCALE pixels. "Dnes" takes the whole width too (step 14d). */
const WIDE_PX = 600;
const WIDE_SCALE = 1.2;
/** The views of "Predpoveď" (step 14b): 3 and 5 days after the day of "Dnes"; the first one opens. */
const VIEWS = [3, 5];
const DEFAULT_VIEW = 3;
/** The axis under each row of "Predpoveď" (step 14b, laid out like a meteogram): the hours' baseline
 * and the days' baseline under a row's plot, and the height the axis takes. */
const DAYS_AXIS = { hours: -2, days: 9, height: 12 };
/** About how wide a character of a day's name under that axis is (9px, semi-bold). */
const DAY_CHAR_W = 5.6;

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
 * Where the days stand across the chart (step 14): side by side from PAD.left to `width - right`, with
 * DAY_GAP between them - an hourly day as wide as the room allows, a summary day narrower (a share of
 * the room within SUMMARY_MIN..SUMMARY_MAX; when every day is a summary, an even share of the whole room - step 14d).
 * When an hourly day would get under MIN_HOURLY (five days on a phone), or a day of an all-summary chart
 * under SUMMARY_MIN (step 14b: "Predpoveď" after the close), the hourly days get SCROLL_HOURLY and the
 * summaries SUMMARY_MIN, and the chart is wider than the page: it scrolls by itself, the page does not. Returns the columns `{ x0, x1, summary }`,
 * the width in units and whether it scrolls.
 */
function chartColumns(kinds, width, right) {
  const nH = kinds.filter((k) => k === "hourly").length;
  const nS = kinds.length - nH;
  const gaps = DAY_GAP * (kinds.length - 1);
  const room = width - PAD.left - right - gaps;
  let sw = nH ? Math.min(Math.max(room * 0.16, SUMMARY_MIN), SUMMARY_MAX) : room / Math.max(nS, 1);
  let hw = nH ? (room - nS * sw) / nH : 0;
  let scroll = false;
  if (nH ? hw < MIN_HOURLY : sw < SUMMARY_MIN) {
    hw = SCROLL_HOURLY;
    sw = SUMMARY_MIN;
    scroll = true;
    width = PAD.left + right + gaps + nH * hw + nS * sw;
  }
  let x = PAD.left;
  const cols = kinds.map((k) => {
    const w = k === "hourly" ? hw : sw;
    const col = { x0: x, x1: x + w, summary: k !== "hourly" };
    x += w + DAY_GAP;
    return col;
  });
  return { cols, width, scroll };
}

/**
 * Time to x across the days' columns: within a day's lift hours straight across its column; the night
 * before a day lands on that day's left edge, the time after the last day's close on its right edge.
 * So an hour that ends as the lifts open has no width, and nothing is drawn in the gap between days.
 */
function dayAxis(days, cols) {
  return (ms) => {
    for (let k = 0; k < days.length; k++) {
      const d = days[k].day;
      const c = cols[k];
      if (ms < d.openMs) return c.x0;
      if (ms <= d.closeMs) return c.x0 + ((ms - d.openMs) / (d.closeMs - d.openMs || 1)) * (c.x1 - c.x0);
    }
    return cols[cols.length - 1].x1;
  };
}

/**
 * One row of the chart: `values` are series over the stamps `h.timesMs` - lines, or (with `bars`) one
 * bar per hour; a series' `cls` may be a function of the hour's index. `opts.cols` are the days'
 * columns (one for "Dnes"): the grid and the reference lines are drawn in each, a summary day's column
 * on a muted ground; the series run across all of them (`opts.xOf` places an instant; a null stamp
 * between two days breaks every line). `opts.extra` are values the y-scale must also hold (the summary
 * days'), so every day of the row shares it.
 *
 * `opts.ends` names each labelled line at its right end, in the margin `opts.right` keeps free, styled
 * by its `labelCls`. `opts.under(yOf)` draws areas under the reference lines (the gust band, step
 * 13c), `opts.over(yOf)` marks over the series (the summary days, step 14). `opts.refs` are horizontal
 * reference lines; one with `tick` puts its value on the axis in place of a grid number close by.
 * Nothing names a line inside the plot (step 14: a fill's edge crossed the names): `opts.key` is a
 * legend `{ width, draw(x, y) }` for the title row - beside the title when it fits, else on a second
 * line - and `opts.marks` are `{ x, svg(y, y0) }` on a line of their own under the title, `y0` the top
 * of the plot (the nights' snow).
 * `opts.room` leaves room above the values ("up") or on both sides ("both") for the numbers of the
 * summary days; `opts.height` is the plot's height, `opts.nowX` the "now" line.
 */
function panel(h, title, values, opts) {
  const cols = opts.cols;
  const x0 = cols[0].x0;
  const x1 = cols[cols.length - 1].x1;
  const xOf = opts.xOf;
  const ph = opts.height ?? PANEL_H;
  const refs = opts.refs ?? [];
  const finite = [...values.flatMap((s) => s.data), ...(opts.extra ?? [])].filter(has);
  let lo = Math.min(opts.floor ?? Infinity, ...finite, ...refs.map((r) => r.value));
  let hi = Math.max(opts.ceil ?? -Infinity, ...finite, ...refs.map((r) => r.value));
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
    lo = 0;
    hi = 1;
  }
  // Room for the numbers a summary day writes over (and, for the temperature, under) its marks.
  if (opts.room) {
    const pad = (hi - lo || 1) * 0.12;
    hi += pad;
    if (opts.room === "both" && lo !== opts.floor) lo -= pad;
  }
  const step = niceStep(hi - lo || 1, ph < PANEL_H ? 2 : 3);
  lo = Math.floor(lo / step) * step;
  hi = Math.ceil(hi / step) * step;
  if (hi === lo) hi = lo + step;

  let svg = `<text class="sk-ptitle" x="${x0}" y="11">${esc(title)}</text>`;
  let extraLines = 0;
  if (opts.key) {
    // Beside the title when it fits - the title row runs into the right margin, nothing else stands
    // there - else from the next line on, as many lines as it needs.
    const k = keyRow(opts.key, x0 + title.length * TITLE_CHAR_W + 12, x0, (opts.width ?? x1 + PAD.right) - 2, 11);
    svg += k.svg;
    extraLines += k.lines;
  }
  if (opts.marks && opts.marks.length) {
    extraLines++;
  }
  const y0 = PAD.top + extraLines * LINE_H;
  if (opts.marks) svg += opts.marks.map((m) => m.svg(11 + extraLines * LINE_H, y0)).join("");
  const y1 = y0 + ph;
  const yOf = (v) => y1 - ((v - lo) / (hi - lo)) * (y1 - y0);

  for (const c of cols) if (c.summary) svg += `<rect class="sk-sumbg" x="${c.x0.toFixed(1)}" y="${y0}" width="${(c.x1 - c.x0).toFixed(1)}" height="${ph}" rx="3"/>`;
  for (let v = lo; v <= hi + 1e-9; v += step) {
    const y = yOf(v).toFixed(1);
    for (const c of cols) svg += `<line class="sk-gridline" x1="${c.x0.toFixed(1)}" x2="${c.x1.toFixed(1)}" y1="${y}" y2="${y}"/>`;
    if (!refs.some((r) => r.tick && Math.abs(yOf(r.value) - yOf(v)) < 11)) svg += `<text class="sk-tick" x="${x0 - 4}" y="${(+y + 3.5).toFixed(1)}" text-anchor="end">${num(v, 1)}</text>`;
  }
  if (opts.under) svg += opts.under(yOf);
  for (const r of refs) {
    const y = yOf(r.value).toFixed(1);
    for (const c of cols) svg += `<line class="sk-ref${r.cls ? ` ${r.cls}` : ""}" x1="${c.x0.toFixed(1)}" x2="${c.x1.toFixed(1)}" y1="${y}" y2="${y}"/>`;
    if (r.tick) svg += `<text class="sk-tick sk-reftick" x="${x0 - 4}" y="${(+y + 3.5).toFixed(1)}" text-anchor="end">${num(r.value)}</text>`;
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
        if (width < 0.05) return; // an hour that ends where its day begins
        const gap = Math.min(2, width * 0.3);
        const top = yOf(v);
        svg += `<rect class="sk-bar ${clsAt(i)}" x="${(from + gap / 2).toFixed(1)}" y="${top.toFixed(1)}" width="${(width - gap).toFixed(1)}" height="${(y1 - top).toFixed(1)}"/>`;
      });
    } else if (s.above) {
      // A line in two colours (step 14e): its part above `s.above.at` in `s.above.cls`, cut exactly where
      // the straight line between two stamps crosses that value - not at the next stamp. A gap breaks it.
      const d = { low: "", high: "" };
      const pen = { low: null, high: null };
      let prev = null;
      h.timesMs.forEach((t, i) => {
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
            const at = (p) => `${xOf(p.t).toFixed(1)},${yOf(p.v).toFixed(1)}`;
            d[key] += `${pen[key] === pts[k] ? "" : `M${at(pts[k])}`}L${at(pts[k + 1])}`;
            pen[key] = pts[k + 1];
          }
        }
        prev = cur;
      });
      if (d.low) svg += `<path class="sk-line ${clsAt(0)}" d="${d.low}"/>`;
      if (d.high) svg += `<path class="sk-line ${s.above.cls}" d="${d.high}"/>`;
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
      if (d && s.label && opts.ends) ends.push({ y: endY, label: s.label, cls: s.labelCls });
    }
  }
  if (opts.over) svg += opts.over(yOf);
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

/**
 * The wind row's legend (step 14: nothing names a line inside the plot any more): what the dashed
 * limits mean, and - where the lines are not named at their ends - which is the mean wind and which
 * the gusts.
 */
function gustKey(r, named) {
  const y3 = (y) => (y - 3).toFixed(1);
  const dashed = (x, y) => `<line class="sk-ref" x1="${x.toFixed(1)}" x2="${(x + 10).toFixed(1)}" y1="${y3(y)}" y2="${y3(y)}"/>`;
  return [
    ...(named
      ? []
      : [
          keyItem("priemer", (x, y) => `<line class="sk-line sk-mean" x1="${x.toFixed(1)}" x2="${(x + 10).toFixed(1)}" y1="${y3(y)}" y2="${y3(y)}"/>`),
          keyItem("nárazy", (x, y) => `<rect class="sk-band sk-gust" x="${x.toFixed(1)}" y="${(y - 7).toFixed(1)}" width="10" height="7"/><line class="sk-line sk-gust" x1="${x.toFixed(1)}" x2="${(x + 10).toFixed(1)}" y1="${(y - 7).toFixed(1)}" y2="${(y - 7).toFixed(1)}"/>`),
        ]),
    keyItem(`${r.gustFairKmh} ${GUST_WORD.fair}`, dashed),
    keyItem(`${r.gustBadKmh} ${GUST_WORD.bad}`, dashed),
  ];
}

/** The legend of the temperature row (step 14e, the owner: beside the row's title, no longer a line under
 * the section's heading): which line is the top station and which the base, with their heights. */
function stationKey(resort) {
  const line = (cls) => (x, y) => `<line class="sk-line ${cls}" x1="${x.toFixed(1)}" x2="${(x + 10).toFixed(1)}" y1="${(y - 3).toFixed(1)}" y2="${(y - 3).toFixed(1)}"/>`;
  return [keyItem(`hore ${num(resort.top.elevation)}${NB}m`, line("sk-top")), keyItem(`dole ${num(resort.base.elevation)}${NB}m`, line("sk-base"))];
}

/** The legend of "Zrážky" (step 14c): which colour is snow and which rain - only the kinds the chart
 * shows; both are millimetres of water, the unit is in the title. */
function fallKey(snow, rain) {
  const swatch = (cls) => (x, y) => `<rect class="sk-bar ${cls} sk-swatch" x="${x.toFixed(1)}" y="${(y - 8).toFixed(1)}" width="10" height="9" rx="2"/>`;
  return [...(snow ? [keyItem("sneh", swatch("sk-snow"))] : []), ...(rain ? [keyItem("dážď", swatch("sk-rain"))] : [])];
}

/** Hourly stamps as runs of consecutive hours: "11:00–13:00, 15:00". */
function hourRuns(timesMs, tz, dash = "–") {
  const runs = [];
  for (const t of timesMs) {
    const last = runs[runs.length - 1];
    if (last && t - last[1] === HOUR_MS) last[1] = t;
    else runs.push([t, t]);
  }
  return runs.map(([a, b]) => (b > a ? `${clockOf(a, tz)}${dash}${clockOf(b, tz)}` : clockOf(a, tz))).join(", ");
}

/**
 * The sentence about the valley under the temperature row of "Dnes" (step 14e: the chart draws the top
 * station only): the base station above 0 °C during the lift hours - "dole (1017 m) celý deň nad nulou,
 * do 3 °C" when every drawn hour is, else with the hours that are, "nad nulou 11:00 – 15:00". Nothing
 * when the base stays at or under 0 °C, or has no temperature.
 */
function valleyNote(resort, temps, timesMs, tz) {
  const warm = timesMs.filter((_, i) => has(temps[i]) && temps[i] > 0);
  if (!warm.length) return "";
  const max = Math.max(...temps.filter(has));
  const when = warm.length === timesMs.length ? "celý deň nad nulou" : `nad nulou ${hourRuns(warm, tz, `${NB}–${NB}`)}`;
  return `dole (${num(resort.base.elevation)}${NB}m) ${when}, do ${num(max, max < 1 ? 1 : 0)}${NB}°C`;
}

/**
 * The visibility strip (step 13b): one row under the panels, the hours of one level joined into a span
 * with the level's word in it - and its cause when all its hours share one and there is room. A span too
 * narrow for its word stays without one, and so does every span of a narrow day (step 14); the title
 * row then names the three shades (and the empty span), so the shade never says the level alone. An
 * hour without a level (a missing input) is an empty outlined span, never "dobrá". `parts` are the
 * hourly days `{ timesMs, cells, x0, x1, words }`: visibilityOf's answers for their stamps, each drawn
 * from half an hour before its stamp to half an hour after, inside its day's column. Every span names
 * its hours, level and cause when pointed at (step 13c), and the "now" line passes behind the words.
 */
function visibilityStrip(parts, opts, tz) {
  const x0 = opts.cols[0].x0;
  const xOf = opts.xOf;
  const y0 = PAD.top;
  let spans = "";
  let words = "";
  let unnamed = false;
  let emptyUnnamed = false;
  for (const part of parts) {
    const clamp = (x) => Math.min(Math.max(x, part.x0), part.x1);
    const cells = part.cells;
    for (const run of levelRuns(cells)) {
      // Two spans meet with a gap of 2: each gives up 1 on a side another span touches.
      const a = clamp(xOf(part.timesMs[run.from] - HOUR_MS / 2)) + (run.from > 0 ? 1 : 0);
      const b = clamp(xOf(part.timesMs[run.to] + HOUR_MS / 2)) - (run.to < cells.length - 1 ? 1 : 0);
      const width = b - a;
      if (width < 1) continue;
      const cls = run.level ? `sk-v-${run.level}` : "sk-v-none";
      const causes = [...new Set(cells.slice(run.from, run.to + 1).map((c) => c.cause))];
      const word = run.level ? VIS_WORD[run.level] : "bez údaja";
      const named = causes.filter(Boolean).map((c) => VIS_CAUSE[c]);
      const hours = run.to > run.from ? `${clockOf(part.timesMs[run.from], tz)}–${clockOf(part.timesMs[run.to], tz)}` : clockOf(part.timesMs[run.from], tz);
      const tip = `Viditeľnosť hore${part.name ? ` ${part.name}` : ""} ${hours}: ${word}${named.length ? ` · ${named.join(", ")}` : ""}`;
      spans += `<rect class="sk-vspan ${cls}" x="${a.toFixed(1)}" y="${y0}" width="${width.toFixed(1)}" height="${STRIP_H}" rx="3"><title>${esc(tip)}</title></rect>`;
      const options = [...(run.level && causes.length === 1 && causes[0] ? [`${word} · ${VIS_CAUSE[causes[0]]}`] : []), word];
      const fit = part.words ? options.find((w) => w.length * CHAR_W + 8 <= width) : null;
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
  }
  const name = opts.title ?? "Viditeľnosť hore";
  let title = `<text class="sk-ptitle" x="${x0}" y="11">${name}</text>`;
  let lines = 0;
  if (unnamed) {
    // The shades named in the title row, beside the title (into the right margin, which that row
    // leaves free) or under it when there is no room; the empty span too when one of them went
    // without its words.
    const items = ["good", "reduced", "poor", ...(emptyUnnamed ? [null] : [])].map((level) =>
      keyItem(level ? VIS_WORD[level] : "bez údaja", (x, y) => `<rect class="sk-vspan ${level ? `sk-v-${level}` : "sk-v-none"}" x="${x.toFixed(1)}" y="${y - 8}" width="10" height="9" rx="2"/>`)
    );
    const k = keyRow(items, opts.title ? x0 + name.length * TITLE_CHAR_W + 12 : x0 + 104, x0, (opts.width ?? opts.cols[opts.cols.length - 1].x1 + PAD.right) - 2, 11);
    title += k.svg;
    lines = k.lines;
  }
  // The spans and words were drawn from the first line down; with the legend under the title they move.
  const down = lines * LINE_H;
  const shift = (svg) => (down ? `<g transform="translate(0,${down})">${svg}</g>` : svg);
  const now = has(opts.nowX) ? `<line class="sk-nowline" x1="${opts.nowX.toFixed(1)}" x2="${opts.nowX.toFixed(1)}" y1="${y0}" y2="${y0 + STRIP_H}"/>` : "";
  return { svg: title + shift(spans + now + words), height: y0 + down + STRIP_H + PAD.bottom };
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
  return levelRuns(cells)
    .map((r) => `${r.level ? VIS_WORD[r.level] : "bez údaja"} ${clockOf(timesMs[r.from], tz)}${r.to > r.from ? `–${clockOf(timesMs[r.to], tz)}` : ""}`)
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

/** The indices of the lines' stamps the chart draws for a day: its full hours from opening to close. */
function drawnAt(lines, day) {
  const at = [];
  if (!lines || !lines.timesMs) return at;
  lines.timesMs.forEach((t, i) => {
    if (t >= day.openMs && t <= day.closeMs) at.push(i);
  });
  return at;
}

/**
 * The days a chart shows. `count` 1 is "Dnes" (step 12b's rule): the lift day (today until the resort's
 * lifts close, then tomorrow - liftDayAt), else the nearest day the first lines hold at least two hours
 * of. Otherwise "Predpoveď" (step 14b): `count` days from the day after the lift day, so it never shows
 * the day "Dnes" shows. A day is hourly while the first horizon's lines (ICON-D2) hold every drawn hour
 * of it and every day before it was hourly; from the first day they do not, the days are summaries from
 * the second horizon's lines (IFS). Where the fine model ends is read from the data, not fixed to a day.
 * A day neither holds ends the list.
 */
function chartDays(resort, nowEntry, shortEntry, firstDate, cfg, nowMs, count, models) {
  const fine = nowEntry.liftHourly;
  const coarse = shortEntry ? shortEntry.liftHourly : null;
  const wanted = liftDayAt(nowMs, resort, cfg);
  const hourly = (date) => ({ date, kind: "hourly", lines: fine, model: models.now, day: liftDay(fine, date, resort, cfg) });
  if (count === 1) {
    const dates = wanted > firstDate ? [wanted, addDays(firstDate, 1), firstDate] : [wanted, firstDate, addDays(firstDate, 1)];
    const found = dates.map(hourly).find((d) => drawnAt(fine, d.day).filter((i) => has(fine.topTempC[i])).length >= 2);
    return found ? [found] : [];
  }
  const out = [];
  for (let k = 1; k <= count; k++) {
    const date = addDays(wanted, k);
    const h = hourly(date);
    if (h.day.complete && out.every((d) => d.kind === "hourly")) {
      out.push(h);
      continue;
    }
    const sum = coarse ? liftDay(coarse, date, resort, cfg) : null;
    if (!sum || !sum.topTemp) break;
    out.push({ date, kind: "summary", lines: coarse, model: models.short, day: sum });
  }
  return out;
}

/** "dnes 9. 12." / "zajtra 10. 12." / "piatok 11. 12." - a day's name in the chart's words. */
function headName(isoDate, nowMs, cfg) {
  const d = utcDate(isoDate);
  const today = localDateOf(nowMs, cfg.timezone);
  const word = isoDate === today ? "dnes" : isoDate === addDays(today, 1) ? "zajtra" : new Intl.DateTimeFormat("sk-SK", { weekday: "long", timeZone: "UTC" }).format(d);
  return `${word} ${d.getUTCDate()}.${NB}${d.getUTCMonth() + 1}.`;
}

/** A day's name under the axis of "Predpoveď" (step 14b), the longest that fits `room` units:
 * "Zajtra 10. 12." / "Piatok 11. 12.", "Pi 11. 12.", "11. 12.". */
function axisDayName(isoDate, nowMs, cfg, room) {
  const d = utcDate(isoDate);
  const date = `${d.getUTCDate()}.${NB}${d.getUTCMonth() + 1}.`;
  const full = headName(isoDate, nowMs, cfg);
  const short = new Intl.DateTimeFormat("sk-SK", { weekday: "short", timeZone: "UTC" }).format(d);
  const cap = (t) => `${t[0].toUpperCase()}${t.slice(1)}`;
  return [cap(full), `${cap(short)} ${date}`, date].find((t) => t.length * DAY_CHAR_W <= room) || date;
}

/** New snow in centimetres as the chart writes it: tenths under 10 cm. */
function cmText(v) {
  return `${num(v, v < 10 ? 1 : 0)}${NB}cm`;
}

/** Snow as the water it came from (step 14c: "Zrážky" has one scale, in millimetres) - the inverse of
 * ski-core's snowCm, which makes centimetres of the precipitation with the same ratio. */
function snowMm(cm, r) {
  return has(cm) ? cm / r.snowCmPerMm : null;
}

/** Millimetres as the chart writes them: tenths under 10 mm. */
function mmText(v) {
  return `${num(v, v < 10 ? 1 : 0)}${NB}mm`;
}

/** A day's summary in words, for a tooltip and the chart's label. */
function summaryWords(L, r) {
  const u = (v, unit, digits = 0) => (has(v) ? `${num(v, digits)}${NB}${unit}` : "–");
  const span = (t) => (t ? range(t.min, t.max, "°C") : "–");
  const limit = has(L.gustKmh) && L.gustKmh > r.gustFairKmh ? ` (${L.gustKmh > r.gustBadKmh ? GUST_WORD.bad : GUST_WORD.fair})` : "";
  // Only what is known of the wind: a missing mean wind is left out, not written as a dash.
  const wind = [has(L.windKmh) ? `vietor hore do ${u(L.windKmh, "km/h")}` : "", has(L.gustKmh) ? `nárazy do ${u(L.gustKmh, "km/h")}${limit}` : ""].filter(Boolean);
  return [
    `teplota hore ${span(L.topTemp)}, dole ${span(L.baseTemp)}`,
    wind.length ? wind.join(", ") : "vietor –",
    `nový sneh ${has(L.snowCm) ? cmText(L.snowCm) : "–"}`,
    ...(has(L.rainMm) && L.rainMm >= 0.05 ? [`dážď ${u(L.rainMm, "mm", 1)}`] : []),
    `slnko ${u(L.sunHours, "h", 1)}`,
  ];
}

/**
 * A summary day's marks in a row (step 14), muted and narrower than an hourly day: the temperature as
 * two upright bars from the lowest to the highest value - the top's and the base's - with the numbers
 * at their ends; the wind as a column of the strongest mean wind with a lighter top up to the strongest
 * gust, its part over the limits amber and orange as in the hourly band (the same bandZones); what
 * falls ("fall", step 14c) as a column of the lift hours' mean per hour - the row's unit - with the
 * day's total over it, one for new snow and one for rain: the column in millimetres of water, the
 * snow's total in centimetres of new snow (step 14d, the owner: a skier reads snow in cm). Nothing
 * for the visibility.
 */
function summaryMarks(what, L, col, yOf, r) {
  const mid = (col.x0 + col.x1) / 2;
  const n = (x, y, text, cls = "") => `<text class="sk-snum${cls ? ` ${cls}` : ""}" x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="middle">${esc(text)}</text>`;
  const column = (cls, x, w, from, to) => {
    const a = yOf(Math.max(from, to));
    const b = yOf(Math.min(from, to));
    return `<rect class="sk-sbar ${cls}" x="${(x - w / 2).toFixed(1)}" y="${a.toFixed(1)}" width="${w}" height="${Math.max(b - a, 2).toFixed(1)}" rx="2"/>`;
  };
  let svg = "";
  if (what === "temp") {
    for (const [t, cls, dx] of [[L.topTemp, "sk-top", -9], [L.baseTemp, "sk-base", 9]]) {
      if (!t) continue;
      const x = mid + dx;
      // One number when the day's range is one value as written.
      svg += column(cls, x, 6, t.min, t.max) + n(x, yOf(t.max) - 3, num(t.max)) + (num(t.min) !== num(t.max) ? n(x, yOf(t.min) + 9, num(t.min)) : "");
    }
  } else if (what === "wind") {
    const xa = mid - 7;
    const xb = mid + 7;
    const mean = has(L.windKmh) ? L.windKmh : 0;
    if (has(L.windKmh)) svg += column("sk-mean", mid, 14, 0, L.windKmh);
    if (has(L.gustKmh)) {
      const h = { timesMs: [0, 1] };
      svg += bandZones(h, [mean, mean], [L.gustKmh, L.gustKmh], gustZones(r, true), (t) => xa + t * (xb - xa), yOf);
      svg += `<line class="sk-line sk-gust" x1="${xa}" x2="${xb}" y1="${yOf(Math.max(L.gustKmh, mean)).toFixed(1)}" y2="${yOf(Math.max(L.gustKmh, mean)).toFixed(1)}"/>`;
      svg += n(mid, yOf(Math.max(L.gustKmh, mean)) - 3, num(L.gustKmh));
    }
  } else {
    // "Zrážky" (step 14c): snow and rain of the day in millimetres of water on the row's one scale, each
    // a column of its mean per lift hour with its total over it - the snow's in cm (step 14d). Alone a
    // column stands in the middle; when the day has both, snow on the left and rain on the right, each
    // total written outward from its column so the two never meet.
    const falls = [
      { shown: L.snowCm, total: snowMm(L.snowCm, r), text: cmText, cls: "sk-snow" },
      { shown: L.rainMm, total: L.rainMm, text: mmText, cls: "sk-rain" },
    ].filter((f) => has(f.shown) && f.shown >= 0.05 && L.hours);
    const both = falls.length === 2;
    falls.forEach((f, k) => {
      const w = both ? 10 : 14;
      const x = both ? (k ? mid + 3 : mid - 13) : mid - 7;
      const y = yOf(f.total / L.hours);
      svg += `<rect class="sk-bar ${f.cls}" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w}" height="${(yOf(0) - y).toFixed(1)}"/>`;
      svg += both
        ? `<text class="sk-snum" x="${(k ? x : x + w).toFixed(1)}" y="${(y - 3).toFixed(1)}" text-anchor="${k ? "start" : "end"}">${esc(f.text(f.shown))}</text>`
        : n(mid, y - 3, f.text(f.shown));
    });
  }
  return `<g class="sk-sum">${svg}</g>`;
}

/**
 * The chart over the lift hours (step 12b; one chart since step 14, drawn in two sections since step
 * 14b): small panels over each day's lift hours - temperature at the top and the base with the 0 °C line,
 * the wind at the top (the mean wind a line, the gusts a band over it, amber and orange above the day
 * rules' limits, step 13c), what falls at the top - snow and rain in millimetres of water in one lower
 * panel, "Zrážky" (step 14c), only when there is any - and a strip of the visibility at the top hour by
 * hour (step 13b).
 *
 * `count` 1 is "Dnes": one day, the top station only (its height in the section's heading, one temperature line that is amber above 0 °C, the base as valleyNote's sentence under it) - no head over it - its lines named at their ends and its
 * hours in a row over the chart (step 14d). Otherwise the chart is "Predpoveď" (step 14b): chartDays' days side by side -
 * hourly days from the first model, then summary days from the second, narrower and muted (summaryMarks)
 * - with no heads; laid out like a meteogram, every row has the time axis under it, the hours and the
 * days' names (a summary's "výhľad" where an hourly day has its hours). The night's snow is a mark over
 * the snow row: between two days, and at the first day's left edge while its night is still ahead.
 * `widthPx` is the room the page gives the chart (renderSki's `view.width`).
 */
function weatherChart(resort, days, count, cfg, nowMs, widthPx, models) {
  const tz = cfg.timezone;
  const r = cfg.rules;
  const hrs = liftHoursOf(resort, cfg);
  const span = `prevádzka ${hourText(hrs.open)}${NB}–${NB}${hourText(hrs.close)}`;
  if (!days.length) return `<p class="sk-none">Hodinové hodnoty na čas prevádzky nie sú k dispozícii.</p>`;
  const one = count === 1;
  const scale = widthPx >= WIDE_PX ? WIDE_SCALE : 1;
  const px = widthPx;
  const right = one ? END_LABEL_RIGHT : PAD.right;
  const layout = chartColumns(days.map((d) => d.kind), px / scale, right);
  const W = layout.width;
  const cols = layout.cols;
  const xOf = dayAxis(days, cols);
  const hourlyDays = days.filter((d) => d.kind === "hourly");

  // The hourly days' values as one set of lines, a null stamp between two days.
  const h = { timesMs: [] };
  const lines = { topTemp: [], baseTemp: [], wind: [], gust: [], precip: [], snow: [], vis: [] };
  const parts = [];
  hourlyDays.forEach((d, k) => {
    const L = d.lines;
    if (k) {
      h.timesMs.push(d.day.openMs - HOUR_MS / 2);
      for (const key of Object.keys(lines)) lines[key].push(null);
    }
    const at = drawnAt(L, d.day);
    const from = h.timesMs.length;
    const lineAt = (line, i) => (line ? line[i] : null);
    for (const i of at) {
      h.timesMs.push(L.timesMs[i]);
      lines.topTemp.push(L.topTempC[i]);
      lines.baseTemp.push(L.baseTempC[i]);
      lines.wind.push(L.windKmh[i]);
      lines.gust.push(L.gustKmh[i]);
      lines.precip.push(L.precipMm[i]);
      lines.snow.push(L.snowCm[i]);
      lines.vis.push(cfg.weather.visibility ? { ...visibilityOf({ inCloud: lineAt(L.topInCloud, i), precipMm: L.precipMm[i], tempC: L.topTempC[i], visibilityM: lineAt(L.visibilityM, i) }, cfg), m: lineAt(L.visibilityM, i) } : null);
    }
    const col = cols[days.indexOf(d)];
    parts.push({ d, from, to: h.timesMs.length - 1, col });
  });
  // What falls at the top is snow or rain, never both in one hour; an hour whose kind is unknown (no
  // temperature) is neither.
  const rain = lines.precip.map((v, i) => (has(v) && has(lines.snow[i]) ? (lines.snow[i] > 0 ? 0 : v) : null));
  // The snow hours' precipitation: "Zrážky" draws snow as the water it came from (step 14c).
  const snowWater = lines.precip.map((v, i) => (has(v) && has(lines.snow[i]) ? (lines.snow[i] > 0 ? v : 0) : null));
  const sums = days.filter((d) => d.kind === "summary");

  // The night before each day: the day's own model where it holds the whole night, else the other's.
  // Only in "Predpoveď" (step 14e, the owner: "Dnes" has no night mark, its row is just "Zrážky"). The
  // night before the first day only while it is still ahead or under way.
  const nights = days
    .map((d, k) => {
      const other = d.kind === "hourly" ? (sums[0] ? sums[0] : null) : hourlyDays[0] || null;
      let night = nightSnow(d.lines, d.date, resort, cfg);
      let model = d.model;
      if (night.cm === null && other) {
        const alt = nightSnow(other.lines, d.date, resort, cfg);
        if (alt.cm !== null) {
          night = alt;
          model = other.model;
        }
      }
      return { ...night, k, model };
    })
    .filter((n) => !one && (n.k > 0 || nowMs < n.toMs));
  const shownNights = nights.filter((n) => n.cm === null || n.cm >= 0.05);
  const anySnow = lines.snow.some((v) => has(v) && v >= 0.05) || sums.some((d) => has(d.day.snowCm) && d.day.snowCm >= 0.05) || shownNights.some((n) => n.cm !== null);
  const anyRain = rain.some((v) => has(v) && v >= 0.05) || sums.some((d) => has(d.day.rainMm) && d.day.rainMm >= 0.05);

  const nowX = hourlyDays.some((d) => nowMs >= d.day.openMs && nowMs <= d.day.closeMs) ? xOf(nowMs) : null;
  // `width` bounds the rows' legends: the part of the chart in view before it is scrolled, so a legend
  // right-aligned in its title row is never out of sight on a narrow screen (step 14c).
  const base = { xOf, cols, nowX, right, ends: one, width: Math.min(W, px / scale) };
  // "Dnes" has its hours once, in a row over the chart (step 14d), and the word "teraz" under them, over
  // its line.
  const hoursRow = one ? HOURS_ROW_H : 0;
  const top = hoursRow + (has(nowX) ? NOW_ROW_H : 0);
  const over = (what) => (yOf) => sums.map((d) => summaryMarks(what, d.day, cols[days.indexOf(d)], yOf, r)).join("");
  const extra = (f) => sums.flatMap((d) => f(d.day)).filter(has);
  // The nights' snow over the snow panel: in the gap between two days the words that fit between the
  // neighbours; the first day's night starts at its left edge. Left to right, each word keeps clear of
  // the one before it as drawn, and takes at most half the way to the next one.
  const at = (n) => (n.k === 0 ? cols[0].x0 : cols[n.k].x0 - DAY_GAP / 2);
  let prevRight = -Infinity;
  const marks = shownNights.map((n) => {
    const x = at(n);
    const next = shownNights.find((m) => m.k === n.k + 1);
    const ahead = (next ? (at(next) - x) / 2 : W - x) - 2;
    const room = n.k === 0 ? ahead - 2 : 2 * Math.min(x - Math.max(prevRight, PAD.left - 8) - 4, ahead);
    const amount = n.cm === null ? "–" : `+${cmText(n.cm)}`;
    const text = [`v noci ${amount}`, `noc ${amount}`, amount].find((t) => t.length * DAY_CHAR_W <= room) || amount;
    prevRight = n.k === 0 ? x + text.length * DAY_CHAR_W : x + (text.length * DAY_CHAR_W) / 2;
    const tip = `Nový sneh hore v noci pred dňom ${headName(days[n.k].date, nowMs, cfg)} (${clockOf(n.fromMs, tz)}–${clockOf(n.toMs, tz)}): ${n.cm === null ? "bez údaja" : `${cmText(n.cm)} (${mmText(snowMm(n.cm, r))} zrážok)`}, model ${n.model}`;
    // The word over the gap between the two days (or over the first day's edge), a short line down to it.
    return {
      x,
      svg: (y, y0) =>
        `<line class="sk-nighttick" x1="${x.toFixed(1)}" x2="${x.toFixed(1)}" y1="${y + 3}" y2="${y0 + 8}"/>` +
        `<text class="sk-nightmark${n.cm === null ? " sk-v-none" : ""}" x="${x.toFixed(1)}" y="${y}" text-anchor="${n.k === 0 ? "start" : "middle"}"><title>${esc(tip)}</title>${esc(text)}</text>`,
    };
  });

  // "Dnes" draws the top station only (step 14e, the owner): its height is in the section's heading, so
  // the rows' titles go without "hore"; one temperature line, amber above 0 °C; the base station is a
  // sentence under the row, and only when it is above 0 °C.
  const valley = one ? valleyNote(resort, lines.baseTemp, h.timesMs, tz) : "";
  const wrap = (text, room) => {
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
  };
  const valleyLines = valley ? wrap(valley, W - PAD.left - 4) : [];
  const rows = [
    ...(one
      ? [
          panel(h, "Teplota (°C)", [{ data: lines.topTemp, cls: "sk-top", above: { at: 0, cls: "sk-warm" } }], { ...base, refs: [{ value: 0, cls: "sk-zero" }] }),
          ...(valley ? [{ svg: valleyLines.map((t, k) => `<text class="sk-valley" x="${PAD.left}" y="${5 + k * LINE_H}">${esc(t)}</text>`).join(""), height: 5 + (valleyLines.length - 1) * LINE_H }] : []),
        ]
      : []),
    ...(one ? [] : [panel(h, "Teplota (°C)", [
      { data: lines.topTemp, cls: "sk-top" },
      { data: lines.baseTemp, cls: "sk-base" },
    ], { ...base, key: stationKey(resort), refs: [{ value: 0, cls: "sk-zero" }], extra: extra((L) => [L.topTemp && L.topTemp.min, L.topTemp && L.topTemp.max, L.baseTemp && L.baseTemp.min, L.baseTemp && L.baseTemp.max]), over: over("temp"), room: sums.length ? "both" : null })]),
    // The mean wind at the station's height is the line; the gusts are a band from it up, its part
    // above the day rules' limits amber and orange. Where the model's gust is under the mean wind
    // (it is the cell's, 10 m above its ground) the band is empty and only the gusts' thin line shows.
    panel(h, one ? "Vietor (km/h)" : "Vietor hore (km/h)", [
      { data: lines.gust, cls: "sk-gust", label: "nárazy", labelCls: "sk-soft" },
      { data: lines.wind, cls: "sk-mean", label: "priemer", labelCls: "sk-strong" },
    ], { ...base, floor: 0, under: (yOf) => bandZones(h, lines.wind, lines.gust, gustZones(r, true), xOf, yOf), refs: gustRefs(r), key: gustKey(r, one), extra: extra((L) => [L.windKmh, L.gustKmh]), over: over("wind"), room: sums.length ? "up" : null }),
    // A panel only for what falls: a dry stretch gets one line of text under the chart instead. Snow
    // and rain share it (step 14c, the owner's "Zrážky") on one scale in millimetres of water: an hour
    // is one or the other, so its bar is white for snow or light blue for rain (step 14d).
    ...(anySnow || anyRain
      ? [panel(h, "Zrážky (mm za hodinu)", [
          { data: snowWater, cls: "sk-snow" },
          { data: rain, cls: "sk-rain" },
        ], { ...base, height: FALL_H, bars: true, floor: 0, ceil: 1, marks, key: fallKey(anySnow, anyRain), extra: extra((L) => [has(L.snowCm) && L.hours ? snowMm(L.snowCm, r) / L.hours : null, has(L.rainMm) && L.hours ? L.rainMm / L.hours : null]), over: over("fall"), room: sums.length ? "up" : null })]
      : []),
  ];
  const visParts = cfg.weather.visibility
    ? parts.map((p) => ({ name: one ? "" : headName(p.d.date, nowMs, cfg), timesMs: h.timesMs.slice(p.from, p.to + 1), cells: lines.vis.slice(p.from, p.to + 1), x0: p.col.x0, x1: p.col.x1, words: p.col.x1 - p.col.x0 >= NARROW_DAY }))
    : [];

  // The hours along an hourly day: as many as fit, a narrow day of "Predpoveď" only its first and last.
  const hoursOf = (p) => {
    const first = Math.ceil(hrs.open);
    const last = Math.floor(hrs.close);
    const perHour = (p.col.x1 - p.col.x0) / (hrs.close - hrs.open);
    if (!one && p.col.x1 - p.col.x0 < NARROW_DAY) return [first, last];
    // A label is about 26 units wide; the first one starts at the day's edge, so the next one, centred,
    // needs some 40 units of way to clear it (and the last one, ending at the other edge, as much).
    const every = Math.max(one && last - first > 10 ? 2 : 1, [1, 2, 3, 4].find((k) => k * perHour >= 40) || 4);
    const shown = [];
    for (let hour = first; hour <= last; hour += every) shown.push(hour);
    // Away from "Dnes" every day ends with its closing hour; the one before it gives way when too close.
    if (!one && shown[shown.length - 1] !== last) {
      if ((last - shown[shown.length - 1]) * perHour < 40) shown.pop();
      shown.push(last);
    }
    return shown;
  };
  // The time axis: the hours of each hourly day at `yHours`; with `yDays` (step 14b) under them each
  // day's name, and a summary's "výhľad" where an hourly day has its hours.
  const axis = (yHours, yDays) => {
    let svg = "";
    for (const p of parts) {
      const first = Math.ceil(hrs.open);
      const last = Math.floor(hrs.close);
      for (const hour of hoursOf(p)) {
        const x = xOf(localHourMs(p.d.date, hour, tz));
        const anchor = hour === first && hrs.open === first ? "start" : hour === last && !one ? "end" : "middle";
        svg += `<text class="sk-tick" x="${x.toFixed(1)}" y="${yHours}" text-anchor="${anchor}">${hour}:00</text>`;
      }
    }
    if (has(yDays)) {
      days.forEach((d, k) => {
        const c = cols[k];
        const mid = ((c.x0 + c.x1) / 2).toFixed(1);
        if (d.kind === "summary") svg += `<text class="sk-sumtag" x="${mid}" y="${yHours}" text-anchor="middle">výhľad</text>`;
        svg += `<text class="sk-daytick" x="${mid}" y="${yDays}" text-anchor="middle">${esc(axisDayName(d.date, nowMs, cfg, c.x1 - c.x0 + DAY_GAP - 4))}</text>`;
      });
    }
    return svg;
  };
  const withAxes = (list) => (one ? list : list.flatMap((p) => [p, { svg: axis(DAYS_AXIS.hours, DAYS_AXIS.days), height: DAYS_AXIS.height }]));
  const charts = stackPanels(withAxes(rows), top);
  // The strip under them, out of the hours' hover strips: each of its spans names itself.
  const strip = visParts.length ? stackPanels(withAxes([visibilityStrip(visParts, one ? { ...base, title: "Viditeľnosť" } : base, tz)]), charts.y) : null;
  const y = strip ? strip.y : charts.y;
  let body = charts.body + (strip ? strip.body : "");
  if (has(nowX)) {
    const anchor = nowX < PAD.left + 16 ? "start" : nowX > cols[cols.length - 1].x1 - 16 ? "end" : "middle";
    body += `<text class="sk-nowlabel" x="${nowX.toFixed(1)}" y="${hoursRow + 9}" text-anchor="${anchor}">teraz</text>`;
  }
  if (one) body += axis(9, null);
  const height = y - 8;
  // One strip per hour over all the panels: pointing at it names that hour's values.
  const unit = (v, u, digits = 0) => (has(v) ? `${num(v, digits)}${NB}${u}` : "–");
  // New snow in cm (step 14d), with the millimetres its bar stands for.
  const fell = (i) => (!has(lines.precip[i]) || !has(lines.snow[i]) ? "zrážky –" : lines.snow[i] > 0 ? `nový sneh ${unit(lines.snow[i], "cm", 1)} (${unit(lines.precip[i], "mm", 1)})` : lines.precip[i] > 0 ? `dážď ${unit(lines.precip[i], "mm", 1)}` : "bez zrážok");
  // The level, its cause and the visibility model's distance: "viditeľnosť zlá: hore v oblaku (v okolí 12 km)".
  const km = (m) => `${num(m / 1000, m < 10000 ? 1 : 0)}${NB}km`;
  const sight = (c) => {
    if (!c || !c.level) return "viditeľnosť –";
    const far = has(c.m) ? (c.cause === "fog" || c.cause === "haze" ? ` (${km(c.m)})` : ` (v okolí ${km(c.m)})`) : "";
    return `viditeľnosť ${VIS_WORD[c.level]}${c.cause ? `: ${VIS_CAUSE[c.cause]}` : ""}${far}`;
  };
  const hitTop = top + PAD.top;
  const hitH = charts.y - 8 - PAD.bottom - top - PAD.top;
  for (const p of parts) {
    const clamp = (x) => Math.min(Math.max(x, p.col.x0), p.col.x1);
    for (let i = p.from; i <= p.to; i++) {
      const t = h.timesMs[i];
      const a = clamp(xOf(t - HOUR_MS / 2));
      const b = clamp(xOf(t + HOUR_MS / 2));
      const tip =
        `${one ? "" : `${headName(p.d.date, nowMs, cfg)}, `}${clockOf(t, tz)} · teplota hore ${unit(lines.topTemp[i], "°C", 1)}${one ? "" : `, dole ${unit(lines.baseTemp[i], "°C", 1)}`}` +
        ` · vietor ${unit(lines.wind[i], "km/h")}, nárazy ${unit(lines.gust[i], "km/h")} · ${fell(i)}` +
        (cfg.weather.visibility ? ` · ${sight(lines.vis[i])}` : "");
      body += `<rect class="sk-hit" x="${a.toFixed(1)}" y="${hitTop}" width="${(b - a).toFixed(1)}" height="${hitH}"><title>${esc(tip)}</title></rect>`;
    }
  }
  for (const d of sums) {
    const c = cols[days.indexOf(d)];
    const tip = `${headName(d.date, nowMs, cfg)} · výhľad, súhrn prevádzky z modelu ${d.model}: ${summaryWords(d.day, r).join(" · ")}`;
    body += `<rect class="sk-hit" x="${c.x0.toFixed(1)}" y="${hitTop}" width="${(c.x1 - c.x0).toFixed(1)}" height="${hitH}"><title>${esc(tip)}</title></rect>`;
  }

  // The same in words, for a reader who cannot see the chart.
  const known = (line) => line.filter(has);
  const span2 = (line, u) => (known(line).length ? range(Math.min(...known(line)), Math.max(...known(line)), u) : null);
  const peak = (line) => (known(line).length ? Math.max(...known(line)) : null);
  const hourlyWords = (p) => {
    const sl = (line) => line.slice(p.from, p.to + 1);
    const times = h.timesMs.slice(p.from, p.to + 1);
    const gust = sl(lines.gust);
    // The hours whose gusts pass a limit - what the amber and orange fills show.
    const overAt = (limit) => {
      const hours = times.filter((_, i) => has(gust[i]) && gust[i] > limit);
      return hours.length ? `nad ${limit}${NB}km/h (${limit === r.gustBadKmh ? GUST_WORD.bad : GUST_WORD.fair}) ${hourRuns(hours, tz)}` : "";
    };
    const gusts = has(peak(gust)) ? [`nárazy do ${num(peak(gust))}${NB}km/h`, overAt(r.gustFairKmh), overAt(r.gustBadKmh)].filter(Boolean).join(", ") : "";
    const L = p.d.day;
    const fall = [has(L.snowCm) && L.snowCm >= 0.05 ? `nový sneh hore ${num(L.snowCm, 1)}${NB}cm` : "", has(L.rainMm) && L.rainMm >= 0.05 ? `dážď hore ${num(L.rainMm, 1)}${NB}mm` : ""].filter(Boolean);
    const dry = has(L.snowCm) && has(L.rainMm) && !fall.length;
    const vis = sl(lines.vis);
    // The hours the top is above 0 °C - what the amber part of its line shows.
    const warmTop = times.filter((_, i) => has(sl(lines.topTemp)[i]) && sl(lines.topTemp)[i] > 0);
    return [
      span2(sl(lines.topTemp), "°C") ? `teplota hore ${span2(sl(lines.topTemp), "°C")}${one && warmTop.length ? `, nad nulou ${hourRuns(warmTop, tz)}` : ""}` : "",
      // "Dnes" says of the base what its chart does: the sentence about the valley, or nothing.
      one ? valley : span2(sl(lines.baseTemp), "°C") ? `dole ${span2(sl(lines.baseTemp), "°C")}` : "",
      has(peak(sl(lines.wind))) ? `vietor hore do ${num(peak(sl(lines.wind)))}${NB}km/h` : "",
      gusts,
      ...fall,
      dry ? "bez zrážok" : "",
      cfg.weather.visibility ? `viditeľnosť hore ${sightRuns(vis, times, tz)}` : "",
    ].filter(Boolean);
  };
  // The night's snow opens the sentence of the day it leads to, so it cannot be read as the day before's.
  const nightWords = (k) => {
    const night = shownNights.find((n) => n.k === k);
    return night ? [`v noci pred týmto dňom nový sneh ${night.cm === null ? "bez údaja" : cmText(night.cm)}`] : [];
  };
  let label;
  if (one) {
    label = `${resort.name}, ${dayName(days[0].date, nowMs, cfg)}, ${span}: ${[...nightWords(0), ...hourlyWords(parts[0])].join("; ")}`;
  } else {
    const said = days.map((d, k) => {
      const words = d.kind === "hourly" ? hourlyWords(parts.find((p) => p.d === d)) : summaryWords(d.day, r);
      const name = headName(d.date, nowMs, cfg);
      return `${name[0].toUpperCase()}${name.slice(1)}${d.kind === "summary" ? ` (výhľad, súhrn z modelu ${d.model})` : ""}: ${[...nightWords(k), ...words].join("; ")}.`;
    });
    label = `${resort.name}, predpoveď na ${days.length} ${days.length > 4 ? "dní" : "dni"}, ${span}. ${said.join(" ")}`;
  }

  const dry = !anySnow && !anyRain && days.every((d) => has(d.day.snowCm) && has(d.day.rainMm));
  const noPanel = anySnow || anyRain ? "" : `<p class="sk-dry">Zrážky ${one ? "" : "hore "}počas prevádzky${one ? "" : " v týchto dňoch"}: ${dry ? "žiadne" : `<span class="sk-none">bez údaja</span>`}</p>`;
  // Which model each day of "Predpoveď" is from - and that the summaries are the less sure outlook.
  const names = (list) => list.map((d) => headName(d.date, nowMs, cfg)).join(", ");
  const source = one
    ? ""
    : `<p class="sk-src">${hourlyDays.length ? `Hodinové dni (${esc(names(hourlyDays))}): model ${esc(models.now)}. ` : ""}${sums.length ? `Súhrny (${esc(names(sums))}): model ${esc(models.short)} – menej presný výhľad. ` : ""}Nočný sneh je z modelu nasledujúceho dňa.</p>`;
  const pxW = Math.round(W * scale);
  const plot =
    `<div class="sk-plot${layout.scroll ? " sk-wide" : ""}" style="width:${pxW}px">` +
    `<svg class="sk-svg sk-liftsvg" viewBox="0 0 ${W.toFixed(0)} ${height}" role="img" aria-label="${esc(label)}">${body}</svg>` +
    `</div>`;
  return (
    // Every row names its own marks in its title row (step 14e: the stations' legend too).
    `<div class="sk-scroll">${plot}</div>` +
    noPanel +
    source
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
 * The resort's report (step 11c; headed "Stredisko hlási" until step 14b): how many lifts and pistes run and the snow depth of the resort's own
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
  // No heading since step 14b (the owner's wish): the table follows the resort's name; its caption names it for a screen reader.
  return `<table class="sk-lv sk-rep"><caption>${esc(resort.name)}: čo hlási stredisko</caption><tbody>${rows}</tbody></table>`;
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

/** The labels of the switch of "Predpoveď" (step 14b): one per view, each pointing at the page's radio button. */
function viewSwitch() {
  return `<span class="sk-switch">${VIEWS.map((n) => `<label for="sk-w${n}">${n}${NB}${n > 4 ? "dní" : "dni"}</label>`).join("")}</span>`;
}

/**
 * "Dnes" (step 14b; "Počas prevádzky" until then): the chart of the lift day alone, no switch - today
 * until the resort's lifts close, then tomorrow, and the heading says which ("Dnes" / "Zajtra", with
 * the date).
 */
function todaySection(resort, nowEntry, shortEntry, H, cfg, nowMs, widthPx) {
  const models = { now: H.now.label, short: H.short.label };
  const shown = chartDays(resort, nowEntry, shortEntry, H.now.dates[0], cfg, nowMs, 1, models);
  const date = shown.length ? shown[0].date : liftDayAt(nowMs, resort, cfg);
  const today = localDateOf(nowMs, cfg.timezone);
  const d = utcDate(date);
  const word = date === today ? "Dnes" : date === addDays(today, 1) ? "Zajtra" : new Intl.DateTimeFormat("sk-SK", { weekday: "long", timeZone: "UTC" }).format(d);
  return (
    `<h3><span>${esc(word[0].toUpperCase() + word.slice(1))} <small>${d.getUTCDate()}.${NB}${d.getUTCMonth() + 1}. · hore, ${num(resort.top.elevation)}${NB}m</small></span></h3>` +
    `<div class="sk-wx sk-today">${weatherChart(resort, shown, 1, cfg, nowMs, widthPx, models)}</div>`
  );
}

/**
 * "Predpoveď" (step 14b): the days after the day of "Dnes" in two views, 3 and 5 days, one shown at a
 * time by the switch in the heading (radio buttons, so without JavaScript too).
 */
function forecastSection(resort, nowEntry, shortEntry, H, cfg, nowMs, widthPx) {
  const models = { now: H.now.label, short: H.short.label };
  const views = VIEWS.map((n) => `<div class="sk-view sk-view${n}">${weatherChart(resort, chartDays(resort, nowEntry, shortEntry, H.now.dates[0], cfg, nowMs, n, models), n, cfg, nowMs, widthPx, models)}</div>`).join("");
  return `<h3><span>Predpoveď</span>${viewSwitch()}</h3><div class="sk-wx">${views}</div>`;
}

/**
 * Everything about one resort, in one column (step 14; order of step 14b): the name, the season and
 * powder notes, then what the resort reports (its table, no heading) beside "Počasie teraz" (one under
 * the other on a phone; the resort's own report first - the only part that is not a forecast, step
 * 12a), then "Dnes" and "Predpoveď" across the page's width, the webcams when they are on, and last the
 * resort's links as a row of buttons. `days` is the first lift day from the first horizon (ICON-D2)
 * followed by the later days of the second (IFS) - for the powder chance.
 */
function resortBlock(resort, nowEntry, shortEntry, days, H, cfg, ava, ops, nowMs, widthPx) {
  const season = seasonNote(resort, H.now.dates[0]);
  const report = reportBlock(resort, ops, cfg);
  return (
    `<section class="sk-resort" id="sk-r-${esc(resort.id)}">` +
    `<h2>${esc(resort.name)}</h2>` +
    (season ? `<p class="sk-season">${esc(season)}</p>` : "") +
    powderFlag(days, cfg, nowMs) +
    `<div class="sk-pair${report ? "" : " sk-solo"}">${report ? `<div>${report}</div>` : ""}<div>${nowFacts(resort, nowEntry, cfg, ava, H.now.dates[0], nowMs)}</div></div>` +
    todaySection(resort, nowEntry, shortEntry, H, cfg, nowMs, widthPx) +
    forecastSection(resort, nowEntry, shortEntry, H, cfg, nowMs, widthPx) +
    webcamBlock(resort, cfg) +
    links(resort, ava, cfg) +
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
    `<p><b>Dole</b> je najnižšia stanica lanovky, <b>hore</b> najvyššia. Všetko je <b>predpoveď modelu, nie meranie</b> – aj „Počasie teraz“ pre túto hodinu: pri strediskách nie je verejná meteorologická stanica so živými dátami.</p>` +
    `<p><b>Počasie teraz</b> je hodina modelu najbližšia k času čítania: teplota hore a dole, vietor a nárazy hore, obloha so zrážkami pre hornú stanicu (sneženie v centimetroch nového snehu za hodinu, dážď v milimetroch; keď hore sneží a dole prší, je to pripísané), viditeľnosť hore a lavínový stupeň. Dlaždica má jantárové pozadie, keď je hodnota za hranicou: teplota hore alebo dole <b>nad nulou</b> (dážď, mokrý a ťažký sneh), nárazy nad ${r.gustFairKmh}${NB}km/h, dážď hore a zlá viditeľnosť – vždy aj so slovom, prečo. Lavínový stupeň je jeden; hore a dole zvlášť je len vtedy, keď správa dáva ich výškam rôzny. Pod ním je tendencia na ďalší deň a oblasť, pre ktorú správa platí.</p>` +
    `<p><b>Dnes</b> je graf dnešného dňa len na čas, keď idú lanovky${liftHoursText(cfg)}; po záverečnej ukazuje zajtrajšok a nadpis sa zmení na <b>Zajtra</b>. Ukazuje len hornú stanicu, jej výška je v nadpise; je to predpoveď modelu pre tú výšku. Riadky: teplota s hladinou 0${NB}°C – čiara je modrá, jej úsek nad nulou jantárový (hore sa topí: mokrý, ťažký sneh alebo dážď), farba sa mení presne tam, kde čiara pretne nulu. Dolná stanica v grafe nie je: keď je tam počas prevádzky nad nulou, pod grafom teploty je veta „dole (výška) celý deň nad nulou, do X${NB}°C“, alebo s hodinami, keď je to len časť dňa; keď je dole celý čas na nule alebo pod ňou, veta tam nie je. Vietor – plná čiara je priemerný vietor vo výške stanice, svetlomodrá plocha nad ňou siaha po nárazy; riadok <b>Zrážky</b> – to, čo hore padá, na jednej stupnici v milimetroch vody za hodinu: sneh biely stĺpec s obrysom, dážď svetlomodrý; čo z toho, určuje teplota hornej stanice, v jednej hodine nikdy oboje. Milimeter zrážok dá asi ${num(cfg.rules.snowCmPerMm, 1)}${NB}cm nového snehu – čísla snehu (v noci, v súhrnoch dní) sú preto v centimetroch nového snehu, len stĺpce v milimetroch. Riadok je nižší a je tam len vtedy, keď niečo padá, inak je pod grafom jedna veta${w.visibility ? "; a pásik viditeľnosti hore po hodinách podľa toho istého pravidla ako dlaždica „Viditeľnosť hore“ (nižšie) – prázdne políčko je hodina bez údaja, ukázaním na úsek sa vypíše jeho stav" : ""}. Prerušované čiary vo vetre sú hranice ${r.gustFairKmh} a ${r.gustBadKmh}${NB}km/h z pravidiel hodnotenia dňa tejto stránky (nie predpis strediska): nad ${r.gustFairKmh}${NB}km/h je ${GUST_WORD.fair}, nad ${r.gustBadKmh}${NB}km/h ${GUST_WORD.bad}; čísla sú na osi, význam nad riadkom. Časť nárazov nad ${r.gustFairKmh}${NB}km/h je preto jantárová, nad ${r.gustBadKmh}${NB}km/h oranžová. Hodiny sú v riadku nad grafom, zvislá čiara je „teraz“, čiary sú pomenované na pravom konci. Ukázaním myšou na hodinu sa vypíšu jej hodnoty.</p>` +
    `<p><b>Predpoveď</b> sú dni po dni v grafe „Dnes“ – cez deň od zajtrajška, po záverečnej od pozajtrajška – s prepínačom <b>3 dni / 5 dní</b> (otvára sa na 3 dňoch). Riadky sú tie isté ako pri „Dnes“. Každý deň má svoj panel len na čas prevádzky (noci sa nekreslia) a všetky dni v riadku majú spoločnú stupnicu, takže sa dajú porovnať pohľadom. Ako na meteograme je pod každým riadkom časová os: hodiny a pod nimi deň a dátum.</p>` +
    `<p><b>Hodinové dni a súhrny:</b> po hodinách sú len dni, ktoré celé pokrýva jemný model ICON-D2 (2,2${NB}km). Ten siaha asi 48 hodín dopredu, preto je to v predpovedi obyčajne len zajtrajšok (po záverečnej podľa behu modelu pozajtrajšok); kde presne končí, sa číta z dát. Ďalšie dni sú z hrubšieho modelu ECMWF IFS (9${NB}km) a sú len <b>denným súhrnom</b> – užší, tlmený stĺpec s nápisom „výhľad“ na osi, lebo je to menej presný výhľad: teplota ako zvislý pásik od najnižšej po najvyššiu hodnotu počas prevádzky, zvlášť hore (modrý) a dole (slivkový), s číslami; vietor ako stĺpec najsilnejšieho priemerného vetra so svetlejším nadstavcom po najsilnejší náraz, nad ${r.gustFairKmh} a ${r.gustBadKmh}${NB}km/h zafarbený rovnako ako pri hodinách; sneh a dážď v riadku „Zrážky“ ako stĺpec – jeho výška je priemer za hodinu prevádzky (aby sedel s hodinovou stupnicou riadku), číslo nad ním je súčet za deň (sneh v centimetroch, dážď v milimetroch); keď deň má sneh aj dážď, sú to dva stĺpce vedľa seba, sneh vľavo. Viditeľnosť pri súhrne nie je. Pod grafom je napísané, ktoré dni sú z ktorého modelu.</p>` +
    `<p><b>Farby v grafoch:</b> modrá čiara je hore, slivková dole (dole kreslí len „Predpoveď“); v riadku „Zrážky“ je sneh biely stĺpec s obrysom a dážď svetlomodrý, oboje v milimetroch vody. Jantárová a oranžová len varujú: teplota hore nad nulou, nárazy nad hranicou, zhoršená a zlá viditeľnosť, veta o doline nad nulou a podfarbené hodnoty v dlaždiciach.</p>` +
    `<p><b>Nočný sneh</b> je to, čo by sa orezaním na čas prevádzky stratilo: nový sneh pri hornej stanici od záverečnej predošlého dňa po otvorenie ďalšieho, podľa modelu toho ďalšieho dňa. Je to značka „v noci +X${NB}cm“ (kde je málo miesta, len „noc +X${NB}cm“ alebo „+X${NB}cm“) nad riadkom „Zrážky“ v „Predpovedi“: medzi dvoma dňami a na začiatku prvého dňa, kým tá noc ešte neprešla. Keď v noci nesneží, značka tam nie je; graf „Dnes“ nočný sneh neukazuje.</p>` +
    (w.visibility
      ? `<p><b>Viditeľnosť hore</b> je odhad z modelov, nie meranie. <b>Zlá</b>, keď je horná stanica v oblaku (model ICON-D2, oblačnosť vo výške stanice aspoň ${w.inCloudPct}${NB}%), keď hore sneží aspoň ${num(w.visibility.heavySnowCmH, 1)}${NB}cm za hodinu alebo keď európsky model IFS dáva v okolí dohľadnosť pod ${num(w.visibility.poorM / 1000)}${NB}km („v okolí hmla“); <b>zhoršená</b> pri slabšom sneženiu alebo pri dohľadnosti do ${num(w.visibility.reducedM / 1000)}${NB}km („v okolí opar“); inak <b>dobrá</b>. IFS počíta jednu hodnotu pre štvorec 9 × 9${NB}km bez ohľadu na výšku stanice, preto má oblak vo výške stanice prednosť. ${num(w.visibility.poorM / 1000)} a ${num(w.visibility.reducedM / 1000)}${NB}km sú meteorologické hranice hmly a dymna. O kontraste nehovorí: pri zamračenej oblohe môže byť svetlo ploché aj pri dobrej viditeľnosti. Proti meraniam sme to neoverili.</p>`
      : "") +
    `<p><b>Čo sa medzi výškami líši:</b> teplota a s ňou to, či padá dážď alebo sneh (do ${num(r.snowMaxTempC)}${NB}°C sneh, nad ňou dážď), vietor a oblak vo výške stanice. Zrážky, nárazy vetra a slnko počíta model pre celé stredisko naraz.</p>` +
    `<p><b>Obloha:</b> „sneží“ alebo „prší“, keď za hodinu spadne aspoň ${num(w.precipMinMm, 1)}${NB}mm; „hmla“, keď model dáva vo výške stanice oblak (oblačnosť aspoň ${w.inCloudPct}${NB}%) – stanica je v ňom a viditeľnosť je zlá; inak jasno, polojasno, oblačno alebo zamračené podľa oblačnosti nad strediskom.</p>` +
    `<p><b>Vietor</b> je rýchlosť vetra vo voľnom ovzduší vo výške stanice (z tlakových hladín modelu), pri dni najsilnejší počas prevádzky. Na hrebeni to sedí lepšie než v lese či v závetrí. <b>Nárazy</b> počíta model 10${NB}m nad svojím terénom pre celé stredisko, nie pre hrebeň – preto môže priemerný vietor vo výške stanice vyjsť aj vyšší než nárazy; na vrchole rátajte s tým vyšším z oboch. Vietor a hmlu vo výške sme proti meraniam zatiaľ neoverili.</p>` +
    `<p><b>Nový sneh</b> v grafoch je úhrn podľa modelu počas prevádzky lanoviek (zo zrážok, 10${NB}mm vody = ${num(r.snowCmPerMm * 10)}${NB}cm snehu), nočný sneh je zvlášť (vyššie); spolu dávajú sneh od záverečnej do záverečnej. Model nevie, koľko snehu leží na zjazdovke – tú stredisko zasnežuje a upravuje; na to je „Sneh podľa strediska“.</p>` +
    `<p><b>Prašan</b> je aspoň ${p.thresholdCm}${NB}cm nového snehu pri hornej stanici do ${p.windowHour}:00. Percento vychádza z predpovedaného úhrnu a z toho, ako sa predpovede s rovnakým predstihom trafili v minulých zimách na staniciach, kde sa nový sneh meria. <b>POWDER ALERT</b> svieti od ${Math.round(p.alert.minProb * 100)}${NB}% na prvé ${alertDays} dni, <b>POWDER POZOR</b> a <b>POWDER VÝHĽAD</b> ďalej. „Okolo“ je stredná hodnota, „až“ hodnota, pod ktorou ostane deväť z desiatich prípadov; suchý, vlhší alebo mokrý sneh je podľa teploty počas sneženia (do ${num(st.dryC)}${NB}°C, do ${num(st.wetC)}${NB}°C, teplejšie).</p>` +
    avalanche +
    `<p><b>Modely:</b> „Počasie teraz“, „Dnes“ a hodinové dni predpovede sú z nemeckého modelu ICON-D2 s mriežkou 2,2${NB}km, súhrny ďalších dní z európskeho ECMWF IFS s mriežkou 9${NB}km. Čím ďalej, tým je predpoveď menej istá; súhrny berte ako výhľad. Táto stránka je z behov: ${runs}.</p>` +
    (cfg.operations && (cfg.operations.lifts.enabled || cfg.operations.snow.enabled)
      ? `<p><b>Tabuľka pod menom strediska</b> nie je predpoveď, ale to, čo stredisko samo zverejnilo: počet lanoviek a vlekov v prevádzke a otvorených zjazdoviek z jeho interaktívnej mapy (<a href="${esc(cfg.operations.lifts.home)}" target="_blank" rel="noopener">${esc(cfg.operations.lifts.name)}</a>; ráta sa všetko, čo mapa uvádza, aj detské pásy a lyžiarske trasy) a výšku snehu zo snehovej správy (<a href="${esc(cfg.operations.snow.url)}" target="_blank" rel="noopener">${esc(cfg.operations.snow.name)}</a>). Stredisko, ktoré ešte neotvorilo, môže mať hlásenie staré aj niekoľko týždňov. Na ďalšie dni sa prevádzka predpovedať nedá.</p>`
      : "") +
    (cfg.webcams && cfg.webcams.enabled
      ? `<p><b>Webkamery</b> ukazujú posledný obrázok kamery (mení sa každých 5 až 10 minút, čas je v obrázku vľavo hore); načíta sa pri otvorení a pri obnove stránky. Obrázky patria ${esc(cfg.webcams.provider.name)} a strediskám; kliknutím sa otvorí kamera s väčším obrázkom a históriou. Kde prevádzkovateľ vloženie nepovoľuje, je len odkaz.</p>`
      : "") +
    `<p><b>Čo predpoveď nevie:</b> či je stredisko otvorené, koľko snehu je na zjazdovke a či je upravená alebo technicky zasnežená. Na to slúžia hlásenie strediska, snehová správa a webkamera. Chýbajúce údaje sa nikdy nepočítajú ako nula – políčko ostane prázdne.</p>` +
    `</details>`
  );
}

/**
 * Everything below the header, from one snapshot. `nowMs` picks the hour of "now", names today and
 * tomorrow and decides the staleness note - the numbers themselves come from the snapshot, so a
 * refreshed page and a generated one cannot differ. `view.chart` is the chart's open view (1, 3 or 5
 * days; 3 unless it says another), `view.resort` the id of the resort whose tab is open (the first one
 * unless it names another), `view.width` the CSS pixels the page gives the chart (step 14; a phone's
 * when it is not known).
 */
function renderSki(snapshot, nowMs, view = {}) {
  const cfg = snapshot.config;
  const H = snapshot.horizons;
  const byId = (h, id) => h.resorts.find((x) => x.id === id);
  const source = (h) => `${h.label}${h.runAtMs ? `, beh ${clockLabel(h.runAtMs, nowMs, cfg.timezone)}` : ""}`;
  const stale = firstSkiDate(nowMs, cfg) > snapshot.firstDate;
  // A bulletin past its validity says nothing about the lift day: it is drawn as no bulletin (step 10b).
  const ava = avalancheCurrent(snapshot.avalanche, snapshot.firstDate, nowMs) ? snapshot.avalanche : null;
  const chart = VIEWS.includes(view.chart) ? view.chart : DEFAULT_VIEW;
  const widthPx = typeof view.width === "number" && view.width > 0 ? view.width : DEFAULT_WIDTH_PX;
  const active = cfg.resorts.some((r) => r.id === view.resort) ? view.resort : cfg.resorts[0].id;

  return (
    (stale ? `<p class="sk-warn">Tieto dáta sú staršie a začínajú dňom, ktorý už je za nami. Obnovte predpoveď.</p>` : "") +
    ICON_DEFS +
    // The switch of "Predpoveď" (step 14; 3 and 5 days since step 14b): radio buttons every resort's
    // labels point at, so it works without JavaScript and one choice holds for the whole page.
    VIEWS.map((n) => `<input class="sk-viewsw" type="radio" name="sk-view" id="sk-w${n}" value="${n}" aria-label="Predpoveď: ${n} ${n > 4 ? "dní" : "dni"}"${n === chart ? " checked" : ""}>`).join("") +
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
        return resortBlock(r, nowEntry, shortEntry, days, H, cfg, ava, snapshot.operations || null, nowMs, widthPx);
      })
      .join("") +
    `</div>` +
    // Which runs the numbers come from sits with the explanation of the models, not above the tabs
    // (step 12a, the owner's wish); that they are a forecast, not a measurement, is said there too.
    method(cfg, `Počasie teraz a hodinové dni: ${esc(source(H.now))} · súhrny ďalších dní: ${esc(source(H.short))}${avalancheSource(ava, nowMs, cfg)}`)
  );
}

function renderMetaText(snapshot, nowMs) {
  return `Načítané ${clockLabel(snapshot.fetchedAtMs, nowMs, snapshot.config.timezone)} · dáta Open-Meteo`;
}

// ---------------------------------------------------------------------------
// Browser only
// ---------------------------------------------------------------------------

/** `paintedDay` is the local day of the last drawing, `failedAtMs` the last failed refresh, `chart` the
 * open view of the chart, `width` the room the page gives it (CSS pixels; measured after each drawing). */
const state = { snapshot: null, pending: false, seq: 0, error: null, paintedDay: null, failedAtMs: 0, chart: DEFAULT_VIEW, resort: null, width: null };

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
  // Keep the open explanation open across a re-render, and the reader's choice of view and of resort.
  const open = new Set([...document.querySelectorAll("#sk-main details[open] > summary")].map((s) => s.textContent));
  const view = [...document.querySelectorAll('#sk-main input[name="sk-view"]')].find((t) => t.checked);
  if (view) state.chart = Number(view.value);
  const tab = [...document.querySelectorAll('#sk-main input[name="sk-tab"]')].find((t) => t.checked);
  if (tab) state.resort = tab.value;
  const main = document.getElementById("sk-main");
  const draw = () => {
    main.innerHTML = renderSki(state.snapshot, nowMs, { chart: state.chart, resort: state.resort, width: state.width ?? undefined });
  };
  draw();
  // The chart is drawn for the room it has (step 14): measured in the open resort, drawn again when it differs.
  const room = chartRoom();
  if (room && room !== state.width) {
    state.width = room;
    draw();
  }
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
