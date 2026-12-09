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
 * decision of 9 Dec 2026); the snapshot still carries them for the season log.
 *
 * In the chart colour follows the station: the top station is the first series colour, the base the
 * second. A danger level or a sky always carries its number or word, never colour alone.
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

function links(resort, ava) {
  const bulletin = ava ? `<a href="${esc(ava.pageUrl)}" target="_blank" rel="noopener">Lavínová správa</a>` : "";
  return (
    `<p class="sk-links"><a href="${esc(resort.links.snowReport)}" target="_blank" rel="noopener">Snehová správa</a>` +
    `<a href="${esc(resort.links.webcam)}" target="_blank" rel="noopener">Webkamera</a>${bulletin}</p>`
  );
}

/** The danger level in its EAWS colour; the number is always there, never colour alone. */
function levelMark(level) {
  return `<b class="sk-lvl sk-lvl${level}">${level}</b>`;
}

/** "1800 m" or "hranicou lesa", after "nad" / "pod". */
function boundText(bound) {
  return bound === "treeline" ? "hranicou lesa" : `${num(Number(bound))}${NB}m`;
}

/**
 * The danger ratings of one region as one phrase: "3 zvýšené lavínové nebezpečenstvo nad 1800 m,
 * 1 nízke pod 1800 m"; with a daily course "ráno …; popoludní …". Within a part of the day the higher
 * level (the one above the bound) comes first.
 */
function ratingsText(ratings) {
  const parts = [];
  for (const period of ["all_day", "earlier", "later"]) {
    const rs = ratings.filter((r) => r.period === period).sort((a, b) => b.level - a.level);
    if (!rs.length) continue;
    const prefix = period === "earlier" ? "ráno " : period === "later" ? "popoludní " : "";
    const items = rs.map((r, i) => {
      const where = r.lower && r.upper ? ` medzi ${boundText(r.lower)} a ${boundText(r.upper)}` : r.lower ? ` nad ${boundText(r.lower)}` : r.upper ? ` pod ${boundText(r.upper)}` : "";
      return `${levelMark(r.level)} ${LEVEL_WORD[r.level]}${!parts.length && i === 0 ? " lavínové nebezpečenstvo" : ""}${where}`;
    });
    parts.push(prefix + items.join(", "));
  }
  return parts.join("; ");
}

/**
 * The avalanche line of a card (step 9): the danger ratings of the resort's region, the tendency, the
 * region's name, and a note when the bulletin in hand is for the day before the lift day (tomorrow's
 * edition is not out before 17:00). Nothing without a bulletin at all; a muted line when the bulletin
 * does not name the region (spring).
 */
function avalancheLine(ava, resort, liftDate, nowMs, cfg) {
  if (!ava) return "";
  const e = ava.resorts[resort.id];
  if (!e) return `<p class="sk-ava"><span class="sk-none">Lavínová správa pre túto oblasť nevyšla.</span></p>`;
  const bits = [];
  if (e.maxLevel === null) bits.push(e.noSnow ? "lavínová správa bez stupňa (bez snehu)" : "lavínová správa bez stupňa");
  else bits.push(ratingsText(e.ratings));
  if (e.tendency) bits.push(TENDENCY_WORD[e.tendency]);
  bits.push(esc(e.regionName));
  if (ava.date !== liftDate) bits.push(`správa na ${esc(dayLabel(ava.date))}${ava.validToMs ? `, platí do ${esc(clockLabel(ava.validToMs, nowMs, cfg.timezone))}` : ""}`);
  return `<p class="sk-ava">${bits.join(" · ")}</p>`;
}

/** " · lavínová správa dnes 8:00" for the section's source line, "" without a bulletin. */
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

function niceStep(span, target) {
  const raw = span / target;
  const mag = 10 ** Math.floor(Math.log10(raw));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * mag >= raw) return m * mag;
  return 10 * mag;
}

function panel(h, title, values, opts) {
  const x0 = PAD.left;
  const x1 = CW - PAD.right;
  const fromMs = h.timesMs[0] - HOUR_MS;
  const toMs = h.timesMs[h.timesMs.length - 1];
  const xOf = (ms) => x0 + ((ms - fromMs) / (toMs - fromMs)) * (x1 - x0);
  const finite = values.flatMap((s) => s.data).filter((v) => v !== null);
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
  const cfg = opts.cfg;
  for (const date of opts.dates) {
    const a = xOf(localTimeMs(date, cfg.liftOpenHour, cfg.timezone));
    const b = xOf(localTimeMs(date, cfg.liftCloseHour, cfg.timezone));
    svg += `<rect class="sk-lift" x="${a.toFixed(1)}" y="${y0}" width="${(b - a).toFixed(1)}" height="${PANEL_H}"/>`;
  }
  for (let v = lo; v <= hi + 1e-9; v += step) {
    const y = yOf(v).toFixed(1);
    svg += `<line class="sk-grid" x1="${x0}" x2="${x1}" y1="${y}" y2="${y}"/><text class="sk-tick" x="${x0 - 4}" y="${(+y + 3.5).toFixed(1)}" text-anchor="end">${num(v, 1)}</text>`;
  }
  for (const date of opts.dates.slice(1)) {
    const x = xOf(localMidnightMs(date, cfg.timezone)).toFixed(1);
    svg += `<line class="sk-dayline" x1="${x}" x2="${x}" y1="${y0}" y2="${y1}"/>`;
  }
  for (const r of opts.refs ?? []) {
    const y = yOf(r.value).toFixed(1);
    svg += `<line class="sk-ref" x1="${x0}" x2="${x1}" y1="${y}" y2="${y}"/><text class="sk-reflabel" x="${x1 - 2}" y="${(+y - 3).toFixed(1)}" text-anchor="end">${esc(r.label)}</text>`;
  }
  for (const s of values) {
    if (opts.bars) {
      // Each bar covers the hour its accumulation belongs to (the stamp ends the hour).
      const w = Math.max(1, (x1 - x0) / h.timesMs.length - 0.6);
      h.timesMs.forEach((t, i) => {
        const v = s.data[i];
        if (v === null || v <= 0) return;
        const top = yOf(v);
        svg += `<rect class="sk-bar ${s.cls}" x="${(xOf(t - HOUR_MS) + 0.3).toFixed(1)}" y="${top.toFixed(1)}" width="${w.toFixed(1)}" height="${(y1 - top).toFixed(1)}"/>`;
      });
    } else {
      // A gap breaks the line; it is never bridged.
      let d = "";
      let pen = false;
      h.timesMs.forEach((t, i) => {
        const v = s.data[i];
        if (v === null) {
          pen = false;
          return;
        }
        d += `${pen ? "L" : "M"}${xOf(t).toFixed(1)},${yOf(v).toFixed(1)}`;
        pen = true;
      });
      if (d) svg += `<path class="sk-line ${s.cls}" d="${d}"/>`;
    }
  }
  return { svg, height: y1 + PAD.bottom };
}

function hourlyChart(resort, hourly, dates, cfg) {
  if (!hourly || hourly.timesMs.length === 0) return "";
  const base = { cfg, dates };
  const panels = [
    panel(hourly, "Teplota (°C)", [
      { data: hourly.topTemp, cls: "sk-top" },
      { data: hourly.baseTemp, cls: "sk-base" },
    ], { ...base, refs: [{ value: 0, label: "0 °C" }] }),
    panel(hourly, "Sneh hore (cm za hodinu)", [{ data: hourly.snowTopCm, cls: "sk-top" }], { ...base, bars: true, floor: 0, ceil: 1 }),
    panel(hourly, "Nárazy vetra (km/h)", [{ data: hourly.gustKmh, cls: "sk-top" }], {
      ...base,
      floor: 0,
      refs: [
        { value: cfg.rules.gustFairKmh, label: `${cfg.rules.gustFairKmh}` },
        { value: cfg.rules.gustBadKmh, label: `${cfg.rules.gustBadKmh}` },
      ],
    }),
  ];
  let y = 0;
  let body = "";
  for (const p of panels) {
    body += `<g transform="translate(0,${y})">${p.svg}</g>`;
    y += p.height + 8;
  }
  // Day labels under the last panel.
  const x0 = PAD.left;
  const x1 = CW - PAD.right;
  const fromMs = hourly.timesMs[0] - HOUR_MS;
  const toMs = hourly.timesMs[hourly.timesMs.length - 1];
  for (const date of dates) {
    const mid = (localMidnightMs(date, cfg.timezone) + localMidnightMs(addDays(date, 1), cfg.timezone)) / 2;
    const x = x0 + ((mid - fromMs) / (toMs - fromMs)) * (x1 - x0);
    body += `<text class="sk-tick" x="${x.toFixed(1)}" y="${y + 6}" text-anchor="middle">${esc(dayLabel(date))}</text>`;
  }
  const height = y + AXIS_H - 6;
  const label = `Hodinový priebeh na ${resort.name}: teplota hore a dole, sneh a nárazy vetra`;
  return (
    `<details class="sk-hourly"><summary>${esc(resort.name)} – hodinový priebeh</summary>` +
    `<p class="sk-legend"><span><i class="sk-top"></i>hore ${num(resort.top.elevation)}${NB}m</span><span><i class="sk-base"></i>dole ${num(resort.base.elevation)}${NB}m</span><span><i class="sk-liftkey"></i>prevádzka lanoviek</span></p>` +
    `<svg class="sk-svg" viewBox="0 0 ${CW} ${height}" role="img" aria-label="${esc(label)}">${body}</svg>` +
    `</details>`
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

/** The danger level at a station as a badge, "1 → 2" when the bulletin splits the day. */
function levelAt(entry, elevation, cfg) {
  const a = avalancheAt(entry, elevation, cfg);
  if (!a) return DASH;
  return has(a.earlier) && has(a.later) && a.earlier !== a.later ? `${levelMark(a.earlier)}<span class="sk-arrow" aria-label="popoludní">→</span>${levelMark(a.later)}` : levelMark(a.level);
}

/**
 * "Teraz" for one resort: rows of measures, columns base | middle | top, from the model hour nearest
 * to `nowMs` (the snapshot carries the hours after its fetch). It is a model value, not a
 * measurement, and the heading says for which hour. The avalanche row is the bulletin's level at each
 * station's height; without a current bulletin it shows a dash.
 */
function nowTable(resort, entry, cfg, ava, nowMs) {
  const cur = entry.current;
  const i = cur ? nearestHour(cur.timesMs, nowMs) : -1;
  if (i < 0) return `<h3>Teraz</h3><p class="sk-none">Aktuálne hodnoty modelu nie sú k dispozícii.</p>`;
  const t = cur.timesMs[i];
  const old = Math.abs(t - nowMs) > 90 * 60_000;
  const cells = (f) => LEVEL_ROLES.map((role) => `<td>${cur.levels[role] ? f(cur.levels[role], resort[role]) : DASH}</td>`).join("");
  const val = (v, unit, digits = 0) => (has(v) ? `${num(v, digits)}${NB}${unit}` : DASH);
  const row = (label, tds) => `<tr><th scope="row">${label}</th>${tds}</tr>`;
  const precip = (L) => {
    if (!has(L.precipMm[i])) return DASH;
    if (L.precipMm[i] < cfg.weather.precipMinMm) return "žiadne";
    return `${num(L.precipMm[i], 1)}${NB}mm ${L.sky[i] === "rain" ? "dážď" : "sneh"}`;
  };
  const e = ava ? ava.resorts[resort.id] : null;
  const gust = cur.gustKmh[i];
  return (
    `<h3>Teraz <small>${old ? "posledná hodina v dátach" : "model pre"} ${esc(clockLabel(t, nowMs, cfg.timezone))}</small></h3>` +
    `<table class="sk-lv sk-now"><caption>${esc(resort.name)}: počasie teraz dole, v strede a hore</caption>` +
    `<thead><tr><td></td>${levelHead(resort)}</tr></thead><tbody>` +
    row("Teplota", cells((L) => val(L.tempC[i], "°C", 1))) +
    row("Obloha", cells((L) => skyMark(L.sky[i]))) +
    row("Zrážky za hodinu", cells(precip)) +
    row("Nový sneh za 24&nbsp;h", cells((L) => val(L.snow24Cm[i], "cm"))) +
    row("Sneh podľa modelu", cells((L) => val(L.depthCm[i], "cm"))) +
    row("Vietor", cells((L) => val(L.windKmh[i], "km/h"))) +
    row("Nárazy vetra", `<td colspan="3">${has(gust) ? `do ${num(gust)}${NB}km/h` : "–"} <span class="sk-none">(spoločné pre stredisko)</span></td>`) +
    row("Lavíny (1–5)", ava ? LEVEL_ROLES.map((role) => `<td>${levelAt(e, resort[role].elevation, cfg)}</td>`).join("") : `<td colspan="3">${DASH}</td>`) +
    `</tbody></table>`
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
function reportBlock(resort, ops, cfg, nowMs) {
  const src = cfg.operations;
  if (!src || (!src.lifts.enabled && !src.snow.enabled)) return "";
  const e = ops && ops.resorts ? ops.resorts[resort.id] : null;
  const ids = resort.operations || {};
  const when = (ms) => (has(ms) ? `naposledy zmenené ${esc(clockLabel(ms, nowMs, cfg.timezone))}` : "čas zmeny neuvedený");
  const none = `<span class="sk-none">bez hlásenia</span>`;
  const row = (label, value) => `<tr><th scope="row">${label}</th><td>${value}</td></tr>`;
  const link = (url, name) => `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(name)}</a>`;
  let rows = "";
  const sources = [];
  if (src.lifts.enabled && ids.intermaps) {
    const st = e ? e.status : null;
    rows += st
      ? row("Lanovky a vleky v prevádzke", countText(st.lifts)) + row("Otvorené zjazdovky", st.slopes.total ? countText(st.slopes) : DASH)
      : row("Lanovky a zjazdovky", none);
    sources.push(`lanovky a zjazdovky ${link(src.lifts.site.replace("{id}", ids.intermaps), src.lifts.name)}${st ? `, ${when(st.updatedAtMs)}` : ""}`);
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
    sources.push(`sneh ${link(src.snow.url, src.snow.name)}${sn ? `, ${when(sn.updatedAtMs)}` : ""}`);
  }
  if (!rows) return "";
  return (
    `<h3>Stredisko hlási</h3>` +
    `<table class="sk-lv sk-rep"><caption>${esc(resort.name)}: čo hlási stredisko</caption><tbody>${rows}</tbody></table>` +
    `<p class="sk-src">Zdroj: ${sources.join(" · ")}</p>`
  );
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
 * Everything about one resort: the powder headline, "now", the avalanche line, what the resort
 * reports, its webcams, the days ahead, the hourly chart and the links. `days` is the first lift day from the first horizon (ICON-D2) followed
 * by the later days of the second (IFS) - the best model for each day, never two in one row.
 */
function resortBlock(resort, nowEntry, shortEntry, days, H, cfg, ava, ops, nowMs, near) {
  const season = seasonNote(resort, H.now.dates[0]);
  return (
    `<section class="sk-resort" id="sk-r-${esc(resort.id)}">` +
    `<h2>${esc(resort.name)}</h2>` +
    (season ? `<p class="sk-season">${esc(season)}</p>` : "") +
    powderFlag(days, cfg, nowMs) +
    nowTable(resort, nowEntry, cfg, ava, nowMs) +
    avalancheLine(ava, resort, H.now.dates[0], nowMs, cfg) +
    reportBlock(resort, ops, cfg, nowMs) +
    webcamBlock(resort, cfg) +
    `<h3>Predpoveď ${days.length > near ? daysSwitch(near, days.length) : ""}</h3>` +
    daysTable(resort, days, cfg, nowMs, near) +
    hourlyChart(resort, shortEntry.hourly, H.short.dates, cfg) +
    links(resort, ava) +
    `</section>`
  );
}

// ---------------------------------------------------------------------------
// The whole page body
// ---------------------------------------------------------------------------

function method(cfg) {
  const r = cfg.rules;
  const p = cfg.powder;
  const w = cfg.weather;
  const st = cfg.quality.snowTemp;
  const a = cfg.avalanche;
  const alertDays = p.stages[0].maxDayOffset + 1;
  const avalanche = a
    ? `<p><b>Lavíny</b> sú stupeň 1 až 5 (5 je najviac) z lavínovej správy, ktorú ${esc(a.provider.name)} vydáva v spoločnom systéme ${esc(a.site.name)}: o 17:00 na nasledujúci deň, ráno o 8:00 môže prísť aktualizácia. Stredisko dostane stupne mikroregiónu, v ktorom leží jeho horná stanica, a každá výška ten, ktorý správa dáva jej pásmu („nad 1800${NB}m“, „pod hranicou lesa“ – tú berieme ako ${num(w.treelineM)}${NB}m). „1 → 2“ je zmena z rána na popoludnie, „ďalší deň“ tendencia na deň po správe; na ďalšie dni lavínová predpoveď neexistuje. Stupeň hovorí o voľnom teréne mimo zabezpečených zjazdoviek; na otvorenej zjazdovke zodpovedá za bezpečnosť stredisko, pri vyšších stupňoch však bývajú zatvorené lanovky, zjazdovky aj cesty.</p>`
    : "";
  return (
    `<details class="sk-method"><summary>Ako čítať tabuľky?</summary>` +
    `<p>Každé stredisko má tri výšky: <b>dole</b> je najnižšia stanica lanovky, <b>hore</b> najvyššia a <b>stred</b> medzistanica alebo stred hlavného vleku. Všetko je <b>predpoveď modelu, nie meranie</b> – ani „Teraz“: pri strediskách nie je verejná meteorologická stanica so živými dátami.</p>` +
    `<p><b>Čo sa medzi výškami líši:</b> teplota a s ňou to, či padá dážď alebo sneh (do ${num(r.snowMaxTempC)}${NB}°C sneh, nad ňou dážď), vietor a oblak vo výške stanice. Zrážky, nárazy vetra a slnko počíta model pre celé stredisko naraz.</p>` +
    `<p><b>Obloha:</b> „sneží“ alebo „prší“, keď za hodinu spadne aspoň ${num(w.precipMinMm, 1)}${NB}mm; „hmla“, keď model dáva vo výške stanice oblak (oblačnosť aspoň ${w.inCloudPct}${NB}%) – stanica je v ňom a viditeľnosť je zlá; inak jasno, polojasno, oblačno alebo zamračené podľa oblačnosti nad strediskom. Deň sa pomenuje po zrážkach, keď počas prevádzky lanoviek (${cfg.liftOpenHour}:00–${cfg.liftCloseHour}:00) trvajú aspoň ${w.wetHours} hodiny, po hmle od ${w.fogHours} hodín.</p>` +
    `<p><b>Vietor</b> je rýchlosť vetra vo voľnom ovzduší vo výške stanice (z tlakových hladín modelu), pri dni najsilnejší počas prevádzky. Na hrebeni to sedí lepšie než v lese či v závetrí; <b>nárazy</b> bývajú vyššie. Vietor a hmlu vo výške sme proti meraniam zatiaľ neoverili.</p>` +
    `<p><b>Nový sneh</b> pri dni je sneh od ${p.windowHour}:00 predošlého dňa do ${p.windowHour}:00, teda to, čo ráno leží čerstvé; „cez deň“ je sneh alebo dážď počas prevádzky. Je to úhrn podľa modelu (zo zrážok, 10${NB}mm vody = ${num(r.snowCmPerMm * 10)}${NB}cm snehu).</p>` +
    `<p><b>Sneh podľa modelu</b> je výška prírodného snehu v bunke modelu, nie sneh na zjazdovke – tú stredisko zasnežuje a upravuje. Aká je naozaj, povie snehová správa.</p>` +
    `<p><b>Prašan</b> je aspoň ${p.thresholdCm}${NB}cm nového snehu pri hornej stanici do ${p.windowHour}:00. Percento vychádza z predpovedaného úhrnu a z toho, ako sa predpovede s rovnakým predstihom trafili v minulých zimách na staniciach, kde sa nový sneh meria. <b>POWDER ALERT</b> svieti od ${Math.round(p.alert.minProb * 100)}${NB}% na prvé ${alertDays} dni, <b>POWDER POZOR</b> a <b>POWDER VÝHĽAD</b> ďalej. „Okolo“ je stredná hodnota, „až“ hodnota, pod ktorou ostane deväť z desiatich prípadov; suchý, vlhší alebo mokrý sneh je podľa teploty počas sneženia (do ${num(st.dryC)}${NB}°C, do ${num(st.wetC)}${NB}°C, teplejšie).</p>` +
    avalanche +
    `<p><b>Modely:</b> „Teraz“ a prvý deň sú z nemeckého modelu ICON-D2 s mriežkou 2,2${NB}km, ďalšie dni z európskeho ECMWF IFS s mriežkou 9${NB}km. Čím ďalej, tým je predpoveď menej istá; štvrtý a piaty deň berte ako výhľad.</p>` +
    (cfg.operations && (cfg.operations.lifts.enabled || cfg.operations.snow.enabled)
      ? `<p><b>Stredisko hlási</b> nie je predpoveď, ale to, čo stredisko samo zverejnilo: počet lanoviek a vlekov v prevádzke a otvorených zjazdoviek z jeho interaktívnej mapy (${esc(cfg.operations.lifts.name)}; ráta sa všetko, čo mapa uvádza, aj detské pásy a lyžiarske trasy) a výšku snehu zo snehovej správy (${esc(cfg.operations.snow.name)}). Pri každom je čas, kedy to stredisko naposledy zmenilo – starý dátum pri stredisku, ktoré ešte neotvorilo, znamená, že odvtedy nič nehlásilo. Na ďalšie dni sa prevádzka predpovedať nedá.</p>`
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
 * refreshed page and a generated one cannot differ. `view.days` is how many days of the forecast are
 * open (the nearer ones unless it says all of them).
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

  return (
    (stale ? `<p class="sk-warn">Tieto dáta sú staršie a začínajú dňom, ktorý už je za nami. Obnovte predpoveď.</p>` : "") +
    ICON_DEFS +
    // The switch between the nearer days and all of them: two radio buttons every resort's labels
    // point at, so it works without JavaScript and one choice holds for the whole page.
    `<input class="sk-daysw" type="radio" name="sk-days" id="sk-d3" aria-label="Predpoveď na ${near} dni"${wide ? "" : " checked"}>` +
    `<input class="sk-daysw" type="radio" name="sk-days" id="sk-d5" aria-label="Predpoveď na ${all} dní"${wide ? " checked" : ""}>` +
    `<nav class="sk-nav" aria-label="Strediská">${cfg.resorts.map((r) => `<a href="#sk-r-${esc(r.id)}">${esc(r.shortName)}</a>`).join("")}</nav>` +
    `<p class="sk-src">Teraz a prvý deň: ${esc(source(H.now))} · ďalšie dni: ${esc(source(H.short))}${avalancheSource(ava, nowMs, cfg)}</p>` +
    `<p class="sk-note">Počasie dole, v strede a hore je predpoveď modelu, nie meranie.${ava ? "" : " Lavínová správa pre tento deň nie je k dispozícii."}</p>` +
    `<div class="sk-grid">` +
    cfg.resorts
      .map((r) => {
        const nowEntry = byId(H.now, r.id);
        const shortEntry = byId(H.short, r.id);
        // The first day from the first horizon when both start on the same day, the rest from the second.
        const first = nowEntry.days[0] && shortEntry.days[0] && nowEntry.days[0].date === shortEntry.days[0].date ? [nowEntry.days[0]] : [];
        const days = [...first, ...shortEntry.days.slice(first.length)];
        return resortBlock(r, nowEntry, shortEntry, days, H, cfg, ava, snapshot.operations || null, nowMs, near);
      })
      .join("") +
    `</div>` +
    method(cfg)
  );
}

function renderMetaText(snapshot, nowMs) {
  return `Načítané ${clockLabel(snapshot.fetchedAtMs, nowMs, snapshot.config.timezone)} · dáta Open-Meteo`;
}

// ---------------------------------------------------------------------------
// Browser only
// ---------------------------------------------------------------------------

/** `paintedDay` is the local day of the last drawing, `failedAtMs` the last failed refresh. */
const state = { snapshot: null, pending: false, seq: 0, error: null, paintedDay: null, failedAtMs: 0, allDays: false };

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
  // Keep open hourly charts open across a re-render, and the reader's choice of 3 or 5 days.
  const open = new Set([...document.querySelectorAll("#sk-main details[open] > summary")].map((s) => s.textContent));
  const all = document.getElementById("sk-d5");
  if (all && typeof all.checked === "boolean") state.allDays = all.checked;
  document.getElementById("sk-main").innerHTML = renderSki(state.snapshot, nowMs, state.allDays ? { days: Infinity } : {});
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
  document.getElementById("sk-refresh").addEventListener("click", () => refresh());
  document.addEventListener("visibilitychange", tick);
  setInterval(tick, 60_000);
  paint();
  refreshIfStale();
}

if (typeof document !== "undefined") boot();
