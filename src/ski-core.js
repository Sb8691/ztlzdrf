/**
 * Everything the ski-conditions page computes, as plain ESM JavaScript with no imports at all.
 *
 * The site is static (GitHub Pages), so the page's refresh button can only re-fetch Open-Meteo from
 * the browser, and the only way to keep one algorithm instead of two is to ship this exact source to
 * the generator, the tests and the page. tsc copies it to dist/ (allowJs); the page renderer
 * inlines it - which is also why it carries its own local-time helpers instead of importing any.
 *
 * Conventions the rest of the code depends on:
 *   - Instants are UTC epoch milliseconds. Local time exists only for labels and day boundaries and
 *     is derived through Intl with an explicit IANA zone.
 *   - Every hourly variable used here is "preceding hour" on Open-Meteo (precipitation sum, gust
 *     maximum, sunshine seconds), so the lift day 09:00-16:00 is the stamps 10:00 ... 16:00. The
 *     temperature at those stamps is instantaneous; using the same stamps keeps one set of hours.
 *   - Missing and zero are different things. A gap never becomes 0 mm, never improves a verdict and
 *     never shrinks a denominator.
 *
 * POWDER_SNEH (step 4 of the powder model, 4 Oct 2026): each deterministic day also carries the
 * calibrated probability of >= 15 cm of new snow in the 24 h to 09:00 at the top station, from the
 * two-part distribution in src/powder-model.ts (fitted in scripts/model-fit.ts, METODIKA §4).
 *
 * Since step 11 (9 Dec 2026) the page draws the weather at the stations (levelHours), the powder
 * probability, the avalanche level and what the resorts report; since step 14 the days ahead are one
 * chart over the lift hours of each day (liftLines, liftDay) - the table of the base, middle and top
 * station is gone, and with it the middle station and the model's snow depth per station. The day
 * verdicts, their good / fair / bad shares, the snow-cover gate and the ten-day ensemble are still
 * computed here, but only for the season log that the May 2027 verification reads (src/prospective.ts).
 *
 * What the data can and cannot say (verified live 2026-10-03): Open-Meteo's `elevation=` only
 * re-computes temperature for the given height. Precipitation, gusts and sunshine are the model
 * cell's values, identical for a resort's base and top. So whether a millimetre falls as rain or as
 * snow at a station is decided here, from that station's temperature, and the gust is the cell's
 * 10 m gust - an exposed summit sees more. The mean wind beside it is the same cell's 10 m wind (step
 * 16; meanWind): until then it was read between pressure levels at the station's height, the wind of
 * the free air, which is often above a gust taken 10 m over the model's ground.
 */

export const HOUR_MS = 3_600_000;

export const FORECAST_ENDPOINT = "https://api.open-meteo.com/v1/forecast";
export const ENSEMBLE_ENDPOINT = "https://ensemble-api.open-meteo.com/v1/ensemble";

/** All three horizons ask for exactly these, for every point. */
export const VARS = ["temperature_2m", "precipitation", "wind_gusts_10m", "sunshine_duration"];
/** The deterministic horizons also ask for these (step 6: low cloud and humidity sharpen the overcast
 * probability from ICON-D2); the ensemble does not, and a response without them still parses. */
export const DET_EXTRA_VARS = ["cloud_cover_low", "relative_humidity_2m"];
/** Every horizon also asks for the model's snow depth (step 8: the snow-cover precondition of a ski
 * day); a response without it still parses, and its days then carry no cover. */
export const COVER_VARS = ["snow_depth"];
/** The page's own requests for the deterministic horizons also ask for the cell's total cloud cover
 * and 10 m wind (step 11a; since step 16 the page's only mean wind); the verification stations' do not. */
export const WEATHER_VARS = ["cloud_cover", "wind_speed_10m"];
/** What is read at each pressure level, as `${field}_${hPa}hPa`: the cloud cover there and the level's
 * height, which places a station between two levels. The wind of the levels is not asked for since
 * step 16 (meanWind). */
export const LEVEL_FIELDS = ["cloud_cover", "geopotential_height"];
export const LEVEL_UNITS = { cloud_cover: "%", geopotential_height: "m" };

export function levelVars(hPa) {
  return hPa.flatMap((l) => LEVEL_FIELDS.map((f) => `${f}_${l}hPa`));
}

/** Verified live 2026-10-03 (extras 2026-10-04). Other units are a changed API, not something to convert silently. */
export const EXPECTED_UNITS = {
  temperature_2m: "°C",
  precipitation: "mm",
  wind_gusts_10m: "km/h",
  sunshine_duration: "s",
  cloud_cover_low: "%",
  relative_humidity_2m: "%",
  snow_depth: "m",
  cloud_cover: "%",
  wind_speed_10m: "km/h",
  visibility: "m",
};

export const HORIZON_KEYS = ["now", "short", "long"];

/** The horizons the page draws - what the open page fetches on a refresh. A `logOnly` horizon (the
 * ten-day ensemble since step 11e) is the generator's alone, for the season log. */
export function pageHorizonKeys(cfg) {
  return HORIZON_KEYS.filter((key) => !cfg.horizons[key].logOnly);
}

// ---------------------------------------------------------------------------
// Local time (DST-safe, no offset tables)
// ---------------------------------------------------------------------------

const partsCache = new Map();

function formatterFor(timeZone) {
  let f = partsCache.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    partsCache.set(timeZone, f);
  }
  return f;
}

export function localParts(ms, timeZone) {
  const out = {};
  for (const p of formatterFor(timeZone).formatToParts(new Date(ms))) out[p.type] = p.value;
  return out;
}

/** "YYYY-MM-DD" of an instant in the given zone. */
export function localDateOf(ms, timeZone) {
  const p = localParts(ms, timeZone);
  return `${p.year}-${p.month}-${p.day}`;
}

/** Pure calendar arithmetic on an ISO date - no zone involved. */
export function addDays(isoDate, days) {
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** The instant at which the given local wall-clock hour of the given local date begins. */
export function localTimeMs(isoDate, hour, timeZone) {
  const [y, m, d] = isoDate.split("-").map(Number);
  const target = Date.UTC(y, m - 1, d, hour);
  let ms = target;
  for (let i = 0; i < 4; i++) {
    const p = localParts(ms, timeZone);
    const asUtc = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute));
    const diff = asUtc - target;
    if (diff === 0) break;
    ms -= diff;
  }
  return ms;
}

export function localMidnightMs(isoDate, timeZone) {
  return localTimeMs(isoDate, 0, timeZone);
}

/** Sums of one-decimal values accumulate float dust; 3 decimals is far below what the data resolves. */
export function round3(x) {
  return Math.round(x * 1000) / 1000;
}

// ---------------------------------------------------------------------------
// Which days, which points, which requests
// ---------------------------------------------------------------------------

/**
 * The first lift day still ahead: today while the lifts are still running, tomorrow once they have
 * closed. Every horizon counts its days from here, so "1 day" is always the next day one can ski.
 */
export function firstSkiDate(nowMs, cfg) {
  const today = localDateOf(nowMs, cfg.timezone);
  return nowMs < localTimeMs(today, cfg.liftCloseHour, cfg.timezone) ? today : addDays(today, 1);
}

/** The lift hours of a resort for which the configuration gives none at all (step 12b). */
export const DEFAULT_LIFT_HOURS = { open: 8, close: 17 };

/**
 * The hours a resort's lifts run, as local decimal hours (8.5 is 08:30), and where they come from: the
 * resort's own `liftHours` when the configuration gives one, else the hours every verdict is computed
 * over (cfg.liftOpenHour to cfg.liftCloseHour), else 08:00-17:00. Only the lift-hours chart (step 12b;
 * since step 14 with its day heads and summaries) reads a resort's own hours; the verdicts and the season
 * log keep the shared ones.
 */
export function liftHoursOf(resort, cfg) {
  const ok = (v) => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 24;
  const own = resort ? resort.liftHours : null;
  if (own && ok(own.open) && ok(own.close) && own.open < own.close) return { open: own.open, close: own.close, from: "resort" };
  if (ok(cfg.liftOpenHour) && ok(cfg.liftCloseHour) && cfg.liftOpenHour < cfg.liftCloseHour) return { open: cfg.liftOpenHour, close: cfg.liftCloseHour, from: "config" };
  return { ...DEFAULT_LIFT_HOURS, from: "default" };
}

/** The instant of a local decimal hour (8.5 is 08:30) of a local date. */
export function localHourMs(isoDate, hour, timeZone) {
  const whole = Math.floor(hour);
  return localTimeMs(isoDate, whole, timeZone) + Math.round((hour - whole) * 60) * 60_000;
}

/** The lift day the lift-hours charts show for a resort: today until its lifts close, then tomorrow. */
export function liftDayAt(nowMs, resort, cfg) {
  const today = localDateOf(nowMs, cfg.timezone);
  return nowMs < localHourMs(today, liftHoursOf(resort, cfg).close, cfg.timezone) ? today : addDays(today, 1);
}

/**
 * The step, in hours, at which a horizon's model itself gives its values at the instant `tMs` (step 15):
 * Open-Meteo answers every hour whatever the model's own step and fills the hours in between itself.
 * A horizon without `steps` is hourly all the way (ICON-D2). One with `steps` is hourly up to
 * `hourlyLeadH` hours after its run `runAtMs` and gives every `laterH`-th hour after that; without a
 * known run it is taken as the coarser step everywhere, never as the finer one.
 */
export function modelStepH(h, runAtMs, tMs) {
  const s = h ? h.steps : null;
  if (!s) return 1;
  const known = runAtMs !== null && runAtMs !== undefined;
  return known && tMs <= runAtMs + s.hourlyLeadH * HOUR_MS ? 1 : s.laterH;
}

/** Whether a full hour is one of a step's own stamps: the models count their steps from 00:00 UTC. */
export function onStep(tMs, stepH) {
  const hours = tMs / HOUR_MS;
  return Number.isInteger(hours) && hours % stepH === 0;
}

/** The local dates a horizon shows. */
export function horizonDates(cfg, key, firstDate) {
  const out = [];
  for (let i = 0; i < cfg.horizons[key].days; i++) out.push(addDays(firstDate, i));
  return out;
}

/**
 * Every resort contributes two points, top first: index 2r is resort r's top station, 2r+1 its
 * base. One request per horizon carries all of them (Open-Meteo answers a list of coordinates with
 * a list of results in the same order). From step 11a to step 14 the deterministic horizons also
 * asked for each resort's middle station; the page no longer draws it, so nobody asks.
 */
export function requestPoints(cfg, key) {
  const out = [];
  for (const r of cfg.resorts) {
    out.push({ resortId: r.id, role: "top", ...r.top });
    out.push({ resortId: r.id, role: "base", ...r.base });
  }
  return out;
}

/**
 * The deterministic horizons also reach back freshSnowHours before the first day's lifts open, so
 * the first day's fresh snow is a real number. The ensemble does not: its days are judged without
 * fresh snow (it never decides a verdict) and it is by far the heaviest response.
 *
 * The end is one day past the last shown day: Open-Meteo's end_date stops at 23:00, and the stamp
 * at the following midnight is the one that closes the last day's 23:00-24:00 hour.
 */
export function requestDates(cfg, key, firstDate) {
  const h = cfg.horizons[key];
  const back = h.ensemble ? 0 : Math.ceil((cfg.rules.freshSnowHours - cfg.liftOpenHour) / 24);
  return { startDate: addDays(firstDate, -back), endDate: addDays(firstDate, h.days) };
}

function withQuery(base, params) {
  const q = Object.entries(params)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join("&");
  return `${base}?${q}`;
}

export function horizonUrl(cfg, key, firstDate) {
  return pointsUrl(cfg, key, firstDate, requestPoints(cfg, key), true);
}

/** The same request as the horizon makes, for any list of points (the prospective log asks for the
 * verification stations this way, so their numbers are produced exactly like the resorts'). With
 * `weather` a deterministic horizon also asks for what only the page's weather reads: the cell's cloud
 * and wind, the visibility when the horizon is the one cfg.weather.visibility reads it from (step 13:
 * ICON-D2 has none on Open-Meteo, IFS has), and the pressure levels when its own model carries them. */
export function pointsUrl(cfg, key, firstDate, pts, weather = false) {
  const h = cfg.horizons[key];
  const vis = cfg.weather && cfg.weather.visibility && cfg.weather.visibility.horizon === key ? ["visibility"] : [];
  const extra = weather && !h.ensemble ? [...WEATHER_VARS, ...vis, ...(h.levels && !h.levels.model ? levelVars(h.levels.hPa) : [])] : [];
  return openMeteoUrl(cfg, key, firstDate, pts, h.model, [...VARS, ...COVER_VARS, ...(h.ensemble ? [] : DET_EXTRA_VARS), ...extra]);
}

/**
 * The pressure levels of a horizon whose own model has none on Open-Meteo (the 9 km IFS): the same
 * points and days from the model named in `levels.model`. Null when the horizon needs no such
 * request. The answer is an extra - without it no station is named "in cloud", and nothing else
 * changes.
 */
export function levelsUrl(cfg, key, firstDate) {
  const h = cfg.horizons[key];
  if (h.ensemble || !h.levels || !h.levels.model) return null;
  return openMeteoUrl(cfg, key, firstDate, requestPoints(cfg, key), h.levels.model, levelVars(h.levels.hPa));
}

function openMeteoUrl(cfg, key, firstDate, pts, model, hourly) {
  const h = cfg.horizons[key];
  const { startDate, endDate } = requestDates(cfg, key, firstDate);
  return withQuery(h.ensemble ? ENSEMBLE_ENDPOINT : FORECAST_ENDPOINT, {
    latitude: pts.map((p) => p.latitude).join(","),
    longitude: pts.map((p) => p.longitude).join(","),
    elevation: pts.map((p) => p.elevation).join(","),
    models: model,
    hourly: hourly.join(","),
    start_date: startDate,
    end_date: endDate,
    timezone: cfg.timezone,
    // Epoch seconds: unambiguous instants in, local labels derived here.
    timeformat: "unixtime",
  });
}

/** Run metadata lives on the same host as the data it describes. */
export function metaUrl(cfg, key) {
  const h = cfg.horizons[key];
  const host = h.ensemble ? "https://ensemble-api.open-meteo.com" : "https://api.open-meteo.com";
  return `${host}/data/${h.metaDomain}/static/meta.json`;
}

/**
 * The model run the numbers come from, or null when the source does not say. Past the data end of
 * the newest run (ECMWF's 06z/18z ensemble stops at 144 h) the API still serves the previous run,
 * so the newest initialisation time would overstate the freshness.
 */
export function resolveRun(meta, lastNeededMs) {
  if (!meta) return null;
  const init = meta.last_run_initialisation_time;
  const dataEnd = meta.data_end_time;
  const interval = meta.update_interval_seconds;
  if (![init, dataEnd, interval].every((v) => typeof v === "number" && Number.isFinite(v))) return null;
  if (dataEnd * 1000 >= lastNeededMs) return init * 1000;
  return (init - interval) * 1000;
}

// ---------------------------------------------------------------------------
// Parsing
// ---------------------------------------------------------------------------

/** Numbers stay numbers, everything else (including undefined past the horizon) becomes null. */
function column(hourly, name, length) {
  const raw = hourly[name];
  const out = new Array(length);
  for (let i = 0; i < length; i++) {
    const v = Array.isArray(raw) ? raw[i] : undefined;
    out[i] = typeof v === "number" && Number.isFinite(v) ? v : null;
  }
  return out;
}

/**
 * Member suffixes ("" for the control/deterministic run, "_member01" ...) that carry every variable,
 * discovered from the response rather than from a hardcoded list. Control sorts first.
 */
export function memberSuffixes(hourly) {
  let common = null;
  for (const v of VARS) {
    const re = new RegExp(`^${v}(_member\\d+)?$`);
    const found = new Set(Object.keys(hourly).filter((k) => re.test(k)).map((k) => k.slice(v.length)));
    common = common === null ? found : new Set([...common].filter((s) => found.has(s)));
  }
  return [...(common ?? [])].sort((a, b) => (a === "" ? -1 : b === "" ? 1 : a.localeCompare(b)));
}

/**
 * One response (a list of points, or a single object when only one point was asked for) into
 * per-point member series. A deterministic model simply has one member, "control".
 */
export function parsePoints(json, what) {
  if (json && !Array.isArray(json) && json.error) throw new Error(`Open-Meteo (${what}): ${json.reason || "neznáma chyba"}`);
  const list = Array.isArray(json) ? json : [json];
  return list.map((p, n) => {
    if (!p || !p.hourly || !Array.isArray(p.hourly.time)) throw new Error(`Open-Meteo (${what}): bod ${n + 1} bez hodinových dát`);
    const units = p.hourly_units || {};
    for (const v of Object.keys(EXPECTED_UNITS)) {
      const got = units[v];
      if (got && got !== EXPECTED_UNITS[v]) throw new Error(`Open-Meteo (${what}): ${v} prišlo v ${got}, očakávam ${EXPECTED_UNITS[v]}`);
    }
    checkLevelUnits(units, what);
    const h = p.hourly;
    const len = h.time.length;
    return {
      timesMs: h.time.map((t) => t * 1000),
      grid: { latitude: p.latitude, longitude: p.longitude, elevation: p.elevation },
      // Pressure levels when the response carries them (ICON-D2); an empty list otherwise.
      levels: levelColumns(h, len),
      members: memberSuffixes(h).map((s) => ({
        key: s === "" ? "control" : s.replace(/^_/, ""),
        temperature: column(h, `temperature_2m${s}`, len),
        precipitation: column(h, `precipitation${s}`, len),
        gust: column(h, `wind_gusts_10m${s}`, len),
        sunSeconds: column(h, `sunshine_duration${s}`, len),
        // Optional (deterministic horizons only): all null when the response lacks them.
        lowCloud: column(h, `cloud_cover_low${s}`, len),
        humidity: column(h, `relative_humidity_2m${s}`, len),
        // Optional for every horizon (m): all null when the response lacks it.
        snowDepth: column(h, `snow_depth${s}`, len),
        // Optional (the page's deterministic requests, step 11a): all null when the response lacks them.
        cloud: column(h, `cloud_cover${s}`, len),
        wind: column(h, `wind_speed_10m${s}`, len),
        // Optional (the visibility horizon's page request, step 13; m): all null when the response lacks it.
        visibility: column(h, `visibility${s}`, len),
      })),
    };
  });
}

function checkLevelUnits(units, what) {
  for (const [k, got] of Object.entries(units)) {
    const m = /^(cloud_cover|geopotential_height)_\d+hPa$/.exec(k);
    if (m && got && got !== LEVEL_UNITS[m[1]]) throw new Error(`Open-Meteo (${what}): ${k} prišlo v ${got}, očakávam ${LEVEL_UNITS[m[1]]}`);
  }
}

/** The pressure levels an hourly block carries, lowest level (highest pressure) first: for each its
 * cloud cover (%) and height (m). Found from the response, not from a list. */
function levelColumns(hourly, length) {
  const hPa = Object.keys(hourly)
    .map((k) => /^geopotential_height_(\d+)hPa$/.exec(k))
    .filter(Boolean)
    .map((m) => Number(m[1]))
    .sort((a, b) => b - a);
  return hPa.map((l) => ({
    hPa: l,
    cloud: column(hourly, `cloud_cover_${l}hPa`, length),
    height: column(hourly, `geopotential_height_${l}hPa`, length),
  }));
}

/**
 * A pressure-level response (levelsUrl) into per-point levels on their own time axis. Units are
 * checked like parsePoints does; a point without hourly data is an error.
 */
export function parseLevels(json, what) {
  if (json && !Array.isArray(json) && json.error) throw new Error(`Open-Meteo (${what}): ${json.reason || "neznáma chyba"}`);
  const list = Array.isArray(json) ? json : [json];
  return list.map((p, n) => {
    if (!p || !p.hourly || !Array.isArray(p.hourly.time)) throw new Error(`Open-Meteo (${what}): bod ${n + 1} bez hodinových dát`);
    checkLevelUnits(p.hourly_units || {}, what);
    return { timesMs: p.hourly.time.map((t) => t * 1000), levels: levelColumns(p.hourly, p.hourly.time.length) };
  });
}

// ---------------------------------------------------------------------------
// One day at one resort
// ---------------------------------------------------------------------------

export function indexByTime(timesMs) {
  const idx = new Map();
  for (let i = 0; i < timesMs.length; i++) idx.set(timesMs[i], i);
  return idx;
}

/** Stamps ending each hour in (fromMs, toMs]. */
function stamps(fromMs, toMs) {
  const out = [];
  for (let t = fromMs + HOUR_MS; t <= toMs; t += HOUR_MS) out.push(t);
  return out;
}

/** Snow (cm) that one hour leaves at a station: the cell's precipitation where the station is cold
 * enough, converted with the same ratio Open-Meteo uses for its own snowfall (7 cm = 10 mm). */
export function snowCm(precipMm, tempC, rules) {
  return round3(tempC) <= rules.snowMaxTempC ? precipMm * rules.snowCmPerMm : 0;
}

export function rainMm(precipMm, tempC, rules) {
  return round3(tempC) <= rules.snowMaxTempC ? 0 : precipMm;
}

/**
 * @typedef {{
 *   status: "good" | "fair" | "bad" | null,
 *   reasons: string[],
 *   softSnow: boolean,
 *   powder: boolean,
 *   freshSnowCm: number | null,
 *   rainBaseMm: number | null,
 *   rainTopMm: number | null,
 *   maxGustKmh: number | null,
 *   sunHours: number | null,
 *   baseTemp: { min: number, max: number } | null,
 *   topTemp: { min: number, max: number } | null,
 * }} DayVerdict
 */

/**
 * One lift day at one resort, from one member's top and base series (which share a time axis -
 * they come from the same response).
 *
 * The status is the worst of the rules; null when any lift-hour value it needs is missing. Fresh
 * snow is reported beside it and only ever adds the "prašan" tag - it never makes a day worse, so
 * a missing past (the ensemble does not fetch one) leaves it null without touching the status.
 *
 * @returns {DayVerdict}
 */
export function judgeDay(top, base, date, cfg, idx) {
  const rules = cfg.rules;
  const openMs = localTimeMs(date, cfg.liftOpenHour, cfg.timezone);
  const closeMs = localTimeMs(date, cfg.liftCloseHour, cfg.timezone);
  const lift = stamps(openMs, closeMs);

  let freshSnowCm = 0;
  for (const t of stamps(openMs - rules.freshSnowHours * HOUR_MS, closeMs)) {
    const i = idx.get(t);
    const p = i === undefined ? null : top.precipitation[i];
    const temp = i === undefined ? null : top.temperature[i];
    if (p === null || temp === null) {
      freshSnowCm = null;
      break;
    }
    freshSnowCm += snowCm(p, temp, rules);
  }
  if (freshSnowCm !== null) freshSnowCm = round3(freshSnowCm);

  const empty = {
    status: null,
    reasons: [],
    softSnow: false,
    powder: freshSnowCm !== null && freshSnowCm >= rules.powderCm,
    freshSnowCm,
    rainBaseMm: null,
    rainTopMm: null,
    maxGustKmh: null,
    sunHours: null,
    baseTemp: null,
    topTemp: null,
  };

  let rainBase = 0;
  let rainTop = 0;
  let gust = -Infinity;
  let sunSeconds = 0;
  let softHours = 0;
  const baseT = { min: Infinity, max: -Infinity };
  const topT = { min: Infinity, max: -Infinity };
  for (const t of lift) {
    const i = idx.get(t);
    if (i === undefined) return empty;
    const values = [top.temperature[i], top.precipitation[i], top.gust[i], top.sunSeconds[i], base.temperature[i], base.precipitation[i]];
    if (values.some((v) => v === null)) return empty;
    rainTop += rainMm(top.precipitation[i], top.temperature[i], rules);
    rainBase += rainMm(base.precipitation[i], base.temperature[i], rules);
    gust = Math.max(gust, top.gust[i]);
    sunSeconds += top.sunSeconds[i];
    if (round3(base.temperature[i]) > rules.softSnowTempC) softHours++;
    baseT.min = Math.min(baseT.min, base.temperature[i]);
    baseT.max = Math.max(baseT.max, base.temperature[i]);
    topT.min = Math.min(topT.min, top.temperature[i]);
    topT.max = Math.max(topT.max, top.temperature[i]);
  }
  rainBase = round3(rainBase);
  rainTop = round3(rainTop);
  // Compared in seconds, so an hour short by one second is short - rounding hours would hide it.
  sunSeconds = round3(sunSeconds);
  const sunHours = round3(sunSeconds / 3600);

  const bad = [];
  const fair = [];
  const mm = (x) => String(Math.round(x * 10) / 10).replace(".", ",");
  if (rainBase >= rules.rainBadMm) bad.push(rainTop >= rules.rainBadMm ? `dážď aj na vrchole (${mm(rainTop)} mm)` : `dážď dole (${mm(rainBase)} mm)`);
  else if (rainBase >= rules.rainFairMm) fair.push(`slabý dážď dole (${mm(rainBase)} mm)`);
  if (gust > rules.gustBadKmh) bad.push(`nárazy vetra ${Math.round(gust)} km/h, lanovky môžu stáť`);
  else if (gust > rules.gustFairKmh) fair.push(`veterno (nárazy ${Math.round(gust)} km/h)`);
  const softSnow = softHours / lift.length >= rules.softSnowShare;
  if (softSnow) fair.push(`mäkký sneh dole (nad ${rules.softSnowTempC} °C)`);
  if (sunSeconds < rules.minSunHours * 3600) fair.push("zamračené, horšia viditeľnosť");

  return {
    ...empty,
    status: bad.length ? "bad" : fair.length ? "fair" : "good",
    reasons: [...bad, ...fair],
    softSnow,
    rainBaseMm: rainBase,
    rainTopMm: rainTop,
    maxGustKmh: Math.round(gust),
    sunHours,
    baseTemp: { min: baseT.min, max: baseT.max },
    topTemp: { min: topT.min, max: topT.max },
  };
}

/** Snow (cm) a station gets over one whole local day - the 10-day view's "new snow". Null when any
 * hour of the day is missing. */
export function daySnowCm(point, date, cfg, idx) {
  let sum = 0;
  for (const t of stamps(localMidnightMs(date, cfg.timezone), localMidnightMs(addDays(date, 1), cfg.timezone))) {
    const i = idx.get(t);
    const p = i === undefined ? null : point.precipitation[i];
    const temp = i === undefined ? null : point.temperature[i];
    if (p === null || temp === null) return null;
    sum += snowCm(p, temp, cfg.rules);
  }
  return round3(sum);
}

// ---------------------------------------------------------------------------
// POWDER_SNEH: the 24 h new snow at the top station as a calibrated probability (METODIKA §4)
// ---------------------------------------------------------------------------
//
// The amount x is the page rule summed over the window D-1 09:00 -> D 09:00 (the same rule as
// freshSnowCm, over a different window). The observed amount Y given x follows a two-part
// distribution fitted on station truth: P(Y > 0) = Phi(h0 + h1 sqrt x) and, given snow,
// sqrt Y ~ Normal(a + b sqrt x, c + d sqrt x) truncated at 0. The coefficients move linearly with
// the lead time (hours from the run's publication to the end of the window) and are clamped to the
// range the fit covered. These functions mirror scripts/lib/powder-model.ts; a test keeps them equal.

/** Standard normal CDF, absolute error < 1.5e-7 (Abramowitz & Stegun 7.1.26). */
export function normalCdf(z) {
  if (z < -8) return 0;
  if (z > 8) return 1;
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const poly = t * (0.319381530 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  const tail = Math.exp(-0.5 * z * z) / Math.sqrt(2 * Math.PI) * poly;
  return z >= 0 ? 1 - tail : tail;
}

/** The law's coefficients at a lead time (hours). */
export function powderLawAt(law, leadH) {
  const l = (Math.min(Math.max(leadH, 0), law.maxLeadH) - law.leadRefH) / 24;
  return { h0: law.h00 + law.h01 * l, h1: law.h10 + law.h11 * l, a: law.a0 + law.a1 * l, b: law.b0 + law.b1 * l, c: law.c0 + law.c1 * l, d: law.d0 + law.d1 * l };
}

/** P(snow at all), and the location and spread of sqrt(Y) given snow, for a forecast amount x (cm). */
export function powderDistribution(xCm, p) {
  const r = Math.sqrt(Math.max(0, xCm));
  return { p0: normalCdf(p.h0 + p.h1 * r), mu: p.a + p.b * r, sigma: Math.max(0.05, p.c + p.d * r) };
}

/** P(Y >= thresholdCm | x). */
export function powderProbAtLeast(xCm, thresholdCm, p) {
  const { p0, mu, sigma } = powderDistribution(xCm, p);
  const below0 = normalCdf(-mu / sigma);
  const tail = 1 - normalCdf((Math.sqrt(thresholdCm) - mu) / sigma);
  return p0 * Math.min(1, tail / Math.max(1e-12, 1 - below0));
}

/** P(Y <= tCm | x). */
export function powderCdf(tCm, xCm, p) {
  const { p0, mu, sigma } = powderDistribution(xCm, p);
  const below0 = normalCdf(-mu / sigma);
  const inner = (normalCdf((Math.sqrt(Math.max(0, tCm)) - mu) / sigma) - below0) / Math.max(1e-12, 1 - below0);
  return 1 - p0 + p0 * Math.min(1, Math.max(0, inner));
}

/** Quantile q of Y in cm (0 while the dry mass covers q), by bisection on the CDF. */
export function powderQuantileCm(xCm, q, p) {
  if (powderCdf(0, xCm, p) >= q) return 0;
  let lo = 0;
  let hi = 200;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (powderCdf(mid, xCm, p) < q) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/**
 * When the forecast could first be read: the run's initialisation plus the model's typical delay.
 * Without run metadata the fetch time stands in - it is later than the real publication, so the
 * lead comes out shorter and the probability a little sharper than calibrated.
 */
export function publishedAtMs(runAtMs, fetchedAtMs, delayH) {
  return runAtMs === null || runAtMs === undefined ? fetchedAtMs : runAtMs + (delayH ?? 0) * HOUR_MS;
}

/** The window of ski day `date`: from windowHour the day before to windowHour on the day. */
export function powderWindow(date, cfg) {
  return { startMs: localTimeMs(addDays(date, -1), cfg.powder.windowHour, cfg.timezone), endMs: localTimeMs(date, cfg.powder.windowHour, cfg.timezone) };
}

/** The page rule's snow (cm) at the top over the window; null when any hour is missing. */
export function windowSnowCm(top, date, cfg, idx) {
  const { startMs, endMs } = powderWindow(date, cfg);
  let sum = 0;
  for (const t of stamps(startMs, endMs)) {
    const i = idx.get(t);
    const p = i === undefined ? null : top.precipitation[i];
    const temp = i === undefined ? null : top.temperature[i];
    if (p === null || temp === null) return null;
    sum += snowCm(p, temp, cfg.rules);
  }
  return round3(sum);
}

/** The stage a day belongs to by its offset from the first ski day; null beyond the last stage. */
export function powderStage(dayOffset, cfg) {
  for (const s of cfg.powder.stages) if (dayOffset <= s.maxDayOffset) return s.stage;
  return null;
}

/**
 * @typedef {{
 *   forecastCm: number,
 *   leadH: number,
 *   probability: number,
 *   medianCm: number,
 *   p90Cm: number,
 *   stage: "alert" | "pozor" | "vyhlad" | null,
 *   alert: boolean,
 * }} PowderSnow
 */

/**
 * POWDER_SNEH for one ski day at one resort: the window's forecast amount, the lead time and the
 * calibrated probability of at least cfg.powder.thresholdCm, with the median and 90th percentile of
 * the amount; the day's stage (ALERT / POZOR / VÝHĽAD by its offset from the first ski day) and
 * whether the probability reaches the flag threshold. Null when the model has no law or the window
 * has a gap - a gap never becomes a quiet "no powder".
 *
 * @returns {PowderSnow | null}
 */
export function powderSnow(top, date, cfg, idx, law, publishedMs, dayOffset = 0) {
  if (!law) return null;
  const x = windowSnowCm(top, date, cfg, idx);
  if (x === null) return null;
  const leadH = (powderWindow(date, cfg).endMs - publishedMs) / HOUR_MS;
  const p = powderLawAt(law, leadH);
  const tenth = (v) => Math.round(v * 10) / 10;
  const probability = round3(powderProbAtLeast(x, cfg.powder.thresholdCm, p));
  return {
    forecastCm: x,
    leadH: tenth(leadH),
    probability,
    medianCm: tenth(powderQuantileCm(x, 0.5, p)),
    p90Cm: tenth(powderQuantileCm(x, 0.9, p)),
    stage: powderStage(dayOffset, cfg),
    alert: probability >= cfg.powder.alert.minProb,
  };
}

// ---------------------------------------------------------------------------
// Day quality as probabilities (step 6, METODIKA §4.5)
// ---------------------------------------------------------------------------
//
// The page's yes/no rules verified poorly against stations (rain over-warns, the gust threshold
// has no skill from IFS, overcast under-warns), while a logistic curve on the same model value is
// calibrated. These functions turn the lift-day aggregates into probabilities of the page's own
// events, a probability of a "good" day as the product of its parts (as good as a direct fit on the
// archive), the inversion at 13:00 (ICON-D2 only) and the temperature during the POWDER_SNEH
// snowfall with each model's bias added back.

export const logistic = (z) => 1 / (1 + Math.exp(-z));

/** Probability from a one-input curve {a, b} or a multi-input curve {a, b: []}. */
export function curveProb(curve, g) {
  if (Array.isArray(curve.b)) {
    let z = curve.a;
    for (let i = 0; i < curve.b.length; i++) z += curve.b[i] * g[i];
    return logistic(z);
  }
  return logistic(curve.a + curve.b * g);
}

/**
 * @typedef {{
 *   rainBad: number, rainFair: number, gustBad: number, gustFair: number, sunLow: number, good: number,
 *   inversion: { deltaTC: number, probability: number } | null,
 *   snowTemp: { tC: number, band: "dry" | "moist" | "wet" } | null,
 *   windowGustKmh: number | null,
 * }} DayQuality
 */

/**
 * One lift day at one resort as calibrated probabilities. `base` may be the same series as `top`
 * (a single station), in which case there is no inversion. Null when the model has no curves or a
 * lift hour is missing; the powder-window parts are null on their own when that window has a gap.
 *
 * @returns {DayQuality | null}
 */
export function dayQuality(top, base, date, cfg, idx, model) {
  const q = cfg.quality;
  const curves = q.curves[model];
  if (!curves) return null;
  const rules = cfg.rules;
  const lift = stamps(localTimeMs(date, cfg.liftOpenHour, cfg.timezone), localTimeMs(date, cfg.liftCloseHour, cfg.timezone));
  let rainBase = 0, gust = -Infinity, sunSeconds = 0, cloud = 0, humidity = 0, extras = 0;
  for (const t of lift) {
    const i = idx.get(t);
    if (i === undefined) return null;
    const values = [top.temperature[i], top.precipitation[i], top.gust[i], top.sunSeconds[i], base.temperature[i], base.precipitation[i]];
    if (values.some((v) => v === null)) return null;
    rainBase += rainMm(base.precipitation[i], base.temperature[i], rules);
    gust = Math.max(gust, top.gust[i]);
    sunSeconds += top.sunSeconds[i];
    const lc = top.lowCloud ? top.lowCloud[i] : null, rh = top.humidity ? top.humidity[i] : null;
    if (lc !== null && rh !== null) { cloud += lc; humidity += rh; extras++; }
  }
  const sunHours = sunSeconds / 3600;
  const rainG = Math.sqrt(round3(rainBase));
  const rainBad = curveProb(curves.rainBad, rainG), rainFair = curveProb(curves.rainFair, rainG);
  const gustBad = curveProb(curves.gustBad, gust / 10), gustFair = curveProb(curves.gustFair, gust / 10);
  const sunLow = extras === lift.length && curves.sunLowCloud ? curveProb(curves.sunLowCloud, [7 - sunHours, cloud / extras / 100, humidity / extras / 100]) : curveProb(curves.sunLow, 7 - sunHours);

  let inversion = null;
  const inv = q.inversion[model];
  if (inv && base !== top) {
    const i = idx.get(localTimeMs(date, 13, cfg.timezone));
    if (i !== undefined && top.temperature[i] !== null && base.temperature[i] !== null) {
      const deltaTC = top.temperature[i] - base.temperature[i];
      inversion = { deltaTC: Math.round(deltaTC * 10) / 10, probability: round3(curveProb(inv, deltaTC)) };
    }
  }

  const w = powderWindow(date, cfg);
  let snow = 0, snowT = 0, windowGust = -Infinity, windowOk = true;
  for (const t of stamps(w.startMs, w.endMs)) {
    const i = idx.get(t);
    const p = i === undefined ? null : top.precipitation[i], temp = i === undefined ? null : top.temperature[i], g = i === undefined ? null : top.gust[i];
    if (p === null || temp === null || g === null) { windowOk = false; break; }
    const s = snowCm(p, temp, rules);
    if (s > 0) { snow += s; snowT += s * temp; }
    windowGust = Math.max(windowGust, g);
  }
  let snowTemp = null;
  if (windowOk && snow >= q.snowTemp.minSnowCm) {
    const tC = snowT / snow + (q.snowTemp.biasC[model] ?? 0);
    snowTemp = { tC: Math.round(tC * 10) / 10, band: tC <= q.snowTemp.dryC ? "dry" : tC <= q.snowTemp.wetC ? "moist" : "wet" };
  }

  return {
    rainBad: round3(rainBad),
    rainFair: round3(rainFair),
    gustBad: round3(gustBad),
    gustFair: round3(gustFair),
    sunLow: round3(sunLow),
    good: round3((1 - rainFair) * (1 - gustFair) * (1 - sunLow)),
    inversion,
    snowTemp,
    windowGustKmh: windowOk ? Math.round(windowGust) : null,
  };
}

/**
 * @typedef {{ goodPct: number | null, fairPct: number | null, badPct: number | null }} DayShares
 */

/**
 * The day's verdict as three shares, the same three the ensemble days carry. The page drew them
 * until step 11b; since then they are kept for the season log only
 * (step 7, METODIKA §4.6): P(bad) = 1 − (1 − P rain ≥ rainBadMm)(1 − P gust > gustBadKmh), P(good) =
 * the calibrated good-day product - zero when the valley is soft, a temperature rule that stays
 * deterministic - and "fair" the rest. Both products verified against a direct fit (§5.4). Whole
 * percentages that sum to 100; null when the day has no verdict or the model no curves.
 *
 * @returns {DayShares}
 */
export function dayShares(verdict, quality) {
  if (!verdict.status || !quality) return { goodPct: null, fairPct: null, badPct: null };
  const bad = 1 - (1 - quality.rainBad) * (1 - quality.gustBad);
  const good = verdict.softSnow ? 0 : Math.min(quality.good, 1 - bad);
  const badPct = Math.round(bad * 100);
  const goodPct = Math.min(Math.round(good * 100), 100 - badPct);
  return { goodPct, fairPct: 100 - goodPct - badPct, badPct };
}

/**
 * @typedef {{ topCm: number, probability: number }} SnowCover
 */

/**
 * The snow-cover precondition of a ski day (step 8, METODIKA §4.7): the model's snow depth at the
 * top station when the lifts open, as the calibrated probability that a station under such a value
 * measures at least cfg.cover.coverCm. Only ICON-D2's depth verified well enough to carry a curve;
 * the other horizons take ICON-D2's depth on the first day as the level (`anchorCm`) and add their
 * own model's change since that day, so a storm or a thaw in the outlook still counts while the
 * level stays the verified one. One member gives one value; several (the ensemble) give the median
 * depth and the mean probability. Null without a curve or a value - a missing depth never passes as
 * "no snow".
 *
 * @param {{ a: number, b: number }} curve
 * @param {number | null} [anchorCm]
 * @param {string | null} [anchorDate]
 * @returns {SnowCover | null}
 */
export function snowCover(members, date, cfg, idx, curve, anchorCm = null, anchorDate = null) {
  if (!curve) return null;
  const i = idx.get(localTimeMs(date, cfg.liftOpenHour, cfg.timezone));
  const i0 = anchorCm === null ? undefined : idx.get(localTimeMs(anchorDate, cfg.liftOpenHour, cfg.timezone));
  if (i === undefined || (anchorCm !== null && i0 === undefined)) return null;
  const cms = [];
  for (const m of members) {
    const v = m.snowDepth ? m.snowDepth[i] : null;
    const v0 = anchorCm === null ? 0 : m.snowDepth ? m.snowDepth[i0] : null;
    if (v === null || v === undefined || v0 === null || v0 === undefined) return null;
    cms.push(Math.max(0, anchorCm === null ? v * 100 : anchorCm + (v - v0) * 100));
  }
  if (!cms.length) return null;
  const probs = cms.map((cm) => logistic(curve.a + curve.b * Math.sqrt(cm)));
  const sorted = [...cms].sort((a, b) => a - b);
  return { topCm: Math.round(sorted[Math.floor(sorted.length / 2)]), probability: round3(probs.reduce((a, p) => a + p, 0) / probs.length) };
}

/** The curve a horizon's cover is judged with (always the anchor model's) and whether the horizon's
 * own depth is the level (the anchor model) or only a change on top of `anchors`. */
function coverPlan(cfg, model, anchors) {
  const cover = cfg.cover;
  if (!cover) return null;
  const curve = cover.curves[cover.anchor];
  if (!curve) return null;
  if (model === cover.anchor) return { curve, anchored: false };
  return anchors ? { curve, anchored: true, anchors } : null;
}

/** The anchor model's depth (cm) at each resort's top station when the first day's lifts open, or null. */
export function coverAnchors(points, cfg, firstDate) {
  const out = {};
  cfg.resorts.forEach((resort, r) => {
    const { top } = resortPoints(points, cfg, r);
    const i = indexByTime(top.timesMs).get(localTimeMs(firstDate, cfg.liftOpenHour, cfg.timezone));
    const v = i === undefined || !top.members[0].snowDepth ? null : top.members[0].snowDepth[i];
    out[resort.id] = v === null || v === undefined ? null : Math.max(0, v * 100);
  });
  return out;
}

// ---------------------------------------------------------------------------
// The weather at the stations (step 11a; the middle station until step 14)
// ---------------------------------------------------------------------------
//
// What differs between a resort's base and top station in the data: the temperature (the API
// recomputes it for each height), hence rain or snow from the same precipitation, and the cloud at
// the station's height (read between the model's pressure levels). Everything else is the cell's -
// since step 16 the mean wind too (meanWind). The "in cloud" test from pressure levels is an estimate
// nothing here has verified against stations.

export const LEVEL_ROLES = ["base", "top"];

/**
 * A pressure-level value at a height: linear between the level below and the level above, the
 * nearest level's value outside their range. Levels without the value or their own height at this
 * hour are skipped; null when none is left.
 */
export function atHeight(levels, field, i, heightM) {
  let below = null;
  let above = null;
  for (const l of levels) {
    const h = l.height[i];
    const v = l[field][i];
    if (h === null || h === undefined || v === null || v === undefined) continue;
    if (h <= heightM && (!below || h > below.h)) below = { h, v };
    if (h >= heightM && (!above || h < above.h)) above = { h, v };
  }
  if (!below && !above) return null;
  if (!below) return above.v;
  if (!above || above.h === below.h) return below.v;
  return below.v + ((above.v - below.v) * (heightM - below.h)) / (above.h - below.h);
}

/**
 * One word for an hour at a station: "snow" or "rain" when the hour is wet (by the station's
 * temperature, the page's rule), "fog" when the station is in cloud, else the sky from the cell's
 * total cloud cover - "clear", "partly", "cloudy" or "overcast". Null when the temperature or the
 * precipitation is missing, or the hour is neither wet nor in cloud and the cloud cover is.
 */
export function skyOf(hour, cfg) {
  const w = cfg.weather;
  if (hour.precipMm === null || hour.tempC === null) return null;
  if (hour.precipMm >= w.precipMinMm) return round3(hour.tempC) <= cfg.rules.snowMaxTempC ? "snow" : "rain";
  if (hour.levelCloudPct !== null && hour.levelCloudPct >= w.inCloudPct) return "fog";
  return cloudLevel(hour.cloudPct, cfg);
}

/**
 * The word for the cell's total cloud cover (%): "clear", "partly", "cloudy" or "overcast" by
 * cfg.weather.sky; null when the cover is missing. It is the cover of the whole column over the model's
 * cell - high thin cloud counts as much as low thick cloud, and it does not say whether a station is
 * under, in or above the cloud (that is `inCloud`, from the pressure levels).
 */
export function cloudLevel(cloudPct, cfg) {
  const sky = cfg.weather.sky;
  if (cloudPct === null || cloudPct === undefined) return null;
  if (cloudPct <= sky.clearPct) return "clear";
  if (cloudPct <= sky.partlyPct) return "partly";
  return cloudPct <= sky.cloudyPct ? "cloudy" : "overcast";
}

const oneDecimal = (v) => (v === null ? null : Math.round(v * 10) / 10);
const wholeNumber = (v) => (v === null || v === undefined ? null : Math.round(v));

/** The pressure levels of a point with an index of their own time axis, or null without any. */
function levelSource(point) {
  return point && point.levels && point.levels.length ? { levels: point.levels, idx: indexByTime(point.timesMs) } : null;
}

/**
 * The mean wind the page shows beside the gust of hour `i` (step 16): the cell's 10 m wind
 * (`wind_speed_10m`) - the same model and run, the same cell and the same 10 m over the model's ground
 * as its gust (`wind_gusts_10m`), neither moved to the station's height. Until step 16 it was the wind
 * read between pressure levels at the station's height: the wind of the free air, beside a gust from
 * 10 m over the ground, so the "mean" was often above the "gusts" (Turracher Höhe on 9 Dec 2026:
 * 56 km/h between 800 and 700 hPa, gusts 49 km/h, 10 m wind 22 km/h). The gusts are what the day rules
 * and the calibrated curves read and were verified with, so they stay as they are and the mean wind
 * comes to them, not they to it; no height correction is applied to either, because nothing here could
 * verify one. The two still differ in time by the model's definition: the wind is the value at the
 * stamp, the gust the highest of the hour that ends at it - which holds the stamp, so a model's own
 * pair has gust >= wind.
 *
 * The safeguard: where the pair breaks that anyway, the mean wind is cut to the gust. In the answers of
 * 9 Dec 2026 that was one stamp of 2 656, 7.7 over 5.8 km/h at a base station at 18:00 UTC of a past
 * day - the start of an ICON-D2 run, where the API has that run's wind at the stamp but no gust of the
 * hour before it from the same run. It is not the fix (the fix is the source above), the gust is never
 * raised, and windOverGust counts the stamps it changes from the raw answers.
 */
function meanWind(member, i) {
  const wind = member.wind ? member.wind[i] : null;
  const gust = member.gust[i];
  if (wind === null || wind === undefined) return null;
  return gust !== null && gust !== undefined && wind > gust ? gust : wind;
}

/** One hour at one station: `member` is the station's own series, `lev` the pressure levels over it. */
function levelHour(member, i, lev, ms, elevation, cfg) {
  const li = lev ? lev.idx.get(ms) : undefined;
  const hour = {
    tempC: member.temperature[i],
    precipMm: member.precipitation[i],
    cloudPct: member.cloud ? member.cloud[i] : null,
    levelCloudPct: li === undefined ? null : atHeight(lev.levels, "cloud", li, elevation),
    windKmh: meanWind(member, i),
  };
  // In cloud whatever falls (the sky's "fog" only says so for a dry hour); null without the levels.
  const inCloud = hour.levelCloudPct === null ? null : hour.levelCloudPct >= cfg.weather.inCloudPct;
  return { ...hour, inCloud, sky: skyOf(hour, cfg) };
}

/**
 * One word for a lift day from its hours' words (`skies`) and cloud cover (`clouds`), both over the
 * hours that end within the lift day: rain or snow from cfg.weather.wetHours wet hours, cloud ("fog")
 * from cfg.weather.fogHours hours in cloud, else the mean cloud cover's word. Null when a word it needs
 * is missing (the rule of the forecast table from step 11a; since step 14 the day's head in the chart).
 */
export function daySky(skies, clouds, cfg) {
  const w = cfg.weather;
  if (!skies.length || skies.some((k) => k === null || k === undefined)) return null;
  const count = {};
  for (const k of skies) count[k] = (count[k] || 0) + 1;
  const snow = count.snow || 0;
  const rain = count.rain || 0;
  if (snow + rain >= w.wetHours) return snow >= rain ? "snow" : "rain";
  if ((count.fog || 0) >= w.fogHours) return "fog";
  if (!clouds.length || clouds.some((c) => c === null || c === undefined)) return null;
  return skyOf({ tempC: 0, precipMm: 0, levelCloudPct: null, cloudPct: clouds.reduce((a, b) => a + b, 0) / clouds.length }, cfg);
}

/**
 * The hourly lines behind "now" at one station, for the stamps `timesMs`: temperature, the hour's
 * precipitation, the cell's 10 m wind (meanWind), the word for the sky and whether the station is in
 * cloud (step 13; null without pressure levels). A missing hour is null in every line.
 */
export function levelHours(point, lev, elevation, timesMs, cfg, idx) {
  const member = point.members[0];
  const out = { tempC: [], precipMm: [], windKmh: [], sky: [], inCloud: [] };
  for (const t of timesMs) {
    const i = idx.get(t);
    const h = i === undefined ? null : levelHour(member, i, lev, t, elevation, cfg);
    out.tempC.push(h ? oneDecimal(h.tempC) : null);
    out.precipMm.push(h ? oneDecimal(h.precipMm) : null);
    out.windKmh.push(h ? wholeNumber(h.windKmh) : null);
    out.sky.push(h ? h.sky : null);
    out.inCloud.push(h ? h.inCloud : null);
  }
  return out;
}

/** The base and top station of resort `r`, by role: each with its configured height and its own
 * pressure levels, else those of the companion response `levPoints` (same order of points), else none. */
function levelStations(points, levPoints, cfg, r) {
  const at = { top: 2 * r, base: 2 * r + 1 };
  const out = {};
  for (const role of LEVEL_ROLES) {
    const point = points[at[role]] || null;
    const station = cfg.resorts[r][role];
    out[role] = point && station ? { point, elevation: station.elevation, lev: levelSource(point) || levelSource(levPoints ? levPoints[at[role]] : null) } : null;
  }
  return out;
}

/**
 * The avalanche danger level at a height, from a resort's entry in the bulletin: the ratings whose
 * elevation band holds the height ("above 1800" from 1800 m up, "below 1800" under it; "treeline" is
 * cfg.weather.treelineM). `level` is the highest of the day, `earlier` and `later` the levels of the
 * morning and the afternoon when the bulletin splits the day, else null. Null without a rating for
 * the height.
 */
export function avalancheAt(entry, elevationM, cfg) {
  if (!entry || !entry.ratings.length) return null;
  const metres = (b) => (b === "treeline" ? cfg.weather.treelineM : Number(b));
  const holds = (r) => (r.lower === null || elevationM >= metres(r.lower)) && (r.upper === null || elevationM < metres(r.upper));
  const max = (period) => {
    const levels = entry.ratings.filter((r) => holds(r) && (r.period === period || r.period === "all_day")).map((r) => r.level);
    return levels.length ? Math.max(...levels) : null;
  };
  const split = entry.ratings.some((r) => r.period !== "all_day");
  const earlier = max("earlier");
  const later = max("later");
  const level = Math.max(earlier ?? 0, later ?? 0) || null;
  return level === null ? null : { level, earlier: split ? earlier : null, later: split ? later : null };
}

/**
 * The visibility at the top station in one hour (step 13), as a level and its cause, from that hour's
 * `inCloud`, `precipMm` and `tempC` at the top and the visibility model's `visibilityM` (each
 * null or undefined when missing). The tile "now" (visibilityAt) and the lift-hours strip (step 13b)
 * both ask here, so the two never disagree. From the worst down:
 * - "poor": the station is in cloud (the first horizon's pressure levels, cfg.weather.inCloudPct) -
 *   "cloud"; snow of at least `heavySnowCmH` an hour at the top - "heavySnow"; the visibility model's
 *   value under `poorM` - "fog";
 * - "reduced": lighter snow at the top (a wet hour by cfg.weather.precipMinMm) - "snow"; the model's
 *   value under `reducedM` - "haze";
 * - "good": none of that, with every input known.
 * The visibility model (IFS, `visibilityM`) gives one value for its 9 km cell whatever the
 * station's height, so the station's own cloud comes first. A missing input that could have changed
 * the answer makes the level null - never "good" by default. Rain does not lower it here; the model's
 * value carries what rain does.
 *
 * @returns {{ level: "good" | "reduced" | "poor" | null, cause: "cloud" | "heavySnow" | "fog" | "snow" | "haze" | null }}
 */
export function visibilityOf(hour, cfg) {
  const v = cfg.weather.visibility;
  const none = { level: null, cause: null };
  if (!v || !hour) return none;
  const known = (x) => x !== null && x !== undefined;
  const inCloud = hour.inCloud;
  const p = hour.precipMm;
  const t = hour.tempC;
  const snowH = known(p) && known(t) ? round3(snowCm(p, t, cfg.rules)) : null;
  const snowing = known(snowH) && p >= cfg.weather.precipMinMm && snowH > 0;
  const m = hour.visibilityM;
  if (inCloud === true) return { level: "poor", cause: "cloud" };
  if (snowing && snowH >= v.heavySnowCmH) return { level: "poor", cause: "heavySnow" };
  if (known(m) && m < v.poorM) return { level: "poor", cause: "fog" };
  if (snowing) return { level: "reduced", cause: "snow" };
  if (known(m) && m < v.reducedM) return { level: "reduced", cause: "haze" };
  return inCloud === false && known(snowH) && known(m) ? { level: "good", cause: null } : none;
}

/** visibilityOf for hour `i` of the lines behind "now" (`entry.current`). */
export function visibilityAt(cur, i, cfg) {
  const top = cur && cur.levels ? cur.levels.top : null;
  if (!top || i < 0 || i >= cur.timesMs.length) return { level: null, cause: null };
  return visibilityOf({ inCloud: top.inCloud ? top.inCloud[i] : null, precipMm: top.precipMm[i], tempC: top.tempC[i], visibilityM: cur.visibilityM ? cur.visibilityM[i] : null }, cfg);
}

// ---------------------------------------------------------------------------
// Horizons
// ---------------------------------------------------------------------------

function resortPoints(points, cfg, r) {
  const top = points[2 * r];
  const base = points[2 * r + 1];
  if (!top || !base) throw new Error(`Open-Meteo: chýba bod pre ${cfg.resorts[r].name}`);
  return { top, base };
}

/** Whether two stations are answered from different cells of a model: `a` and `b` are the cells'
 * centres as Open-Meteo names them in its response (parsePoints' `grid`). Unknown is not "different". */
function ownCell(a, b) {
  const known = (g) => !!g && typeof g.latitude === "number" && typeof g.longitude === "number";
  return known(a) && known(b) && (a.latitude !== b.latitude || a.longitude !== b.longitude);
}

/**
 * The gust at the base while the wind at the top is strongest (step 19, the owner: the same hours
 * compared, not two maxima of the day that may come at different times). `times` are the stamps the
 * chart draws, `topGust` and `baseGust` their gusts. Returns the stamp of the top's strongest gust - the
 * first of equal ones - with both gusts there, or null when the top has no gust or the base none at
 * that stamp (a base without a cell of its own has none at all). A gust is the strongest of the time
 * since the model's stamp before, so the two are the same stretch of time.
 *
 * @param {number[]} times
 * @param {(number | null)[]} topGust
 * @param {(number | null)[]} baseGust
 * @returns {{ t: number, topKmh: number, baseKmh: number } | null}
 */
export function gustAtTopPeak(times, topGust, baseGust) {
  const known = (v) => typeof v === "number" && Number.isFinite(v);
  let k = -1;
  times.forEach((_, i) => {
    if (known(topGust[i]) && (k < 0 || topGust[i] > topGust[k])) k = i;
  });
  if (k < 0 || !baseGust || !known(baseGust[k])) return null;
  return { t: times[k], topKmh: topGust[k], baseKmh: baseGust[k] };
}

/**
 * The hourly lines behind the lift-hours chart (step 12b), over [fromMs, toMs]:
 * temperature at the top and at the base, the cell's 10 m wind (meanWind), gust and
 * precipitation at the top, and what of that precipitation is snow at the top (snowCm); since step 13b
 * whether the top station is in cloud (`topInCloud`, as in levelHour) - and, added by addVisibility, the
 * visibility model's `visibilityM`. Since step 14 also what the day's word for the sky needs (liftDay):
 * the top station's word for the hour (`sky`) and the cell's cloud cover (`cloudPct`), and the lines
 * come from both deterministic horizons. Since step 19 the gust at the base (`baseGustKmh`) - only
 * where the model has a cell of its own for the base station (ownCell): the gust is the cell's, not
 * the station's, so in the top's cell it would be the top's gust said twice. A missing value is null
 * in its line.
 */
function liftLines(stations, cfg, fromMs, toMs) {
  const { top, base } = stations;
  const out = { timesMs: [], topTempC: [], baseTempC: [], windKmh: [], gustKmh: [], baseGustKmh: [], precipMm: [], snowCm: [], topInCloud: [], sky: [], cloudPct: [] };
  if (!top || !base) return out;
  const baseOwn = ownCell(base.point.grid, top.point.grid);
  const tm = top.point.members[0];
  const bm = base.point.members[0];
  const tIdx = indexByTime(top.point.timesMs);
  const bIdx = indexByTime(base.point.timesMs);
  for (const t of stamps(fromMs, toMs)) {
    const i = tIdx.get(t);
    if (i === undefined) continue;
    const h = levelHour(tm, i, top.lev, t, top.elevation, cfg);
    const j = bIdx.get(t);
    out.timesMs.push(t);
    out.topTempC.push(oneDecimal(h.tempC));
    out.baseTempC.push(j === undefined ? null : oneDecimal(bm.temperature[j]));
    out.windKmh.push(wholeNumber(h.windKmh));
    out.gustKmh.push(wholeNumber(tm.gust[i]));
    out.baseGustKmh.push(baseOwn && j !== undefined ? wholeNumber(bm.gust[j]) : null);
    out.precipMm.push(oneDecimal(h.precipMm));
    out.snowCm.push(h.precipMm === null || h.tempC === null ? null : round3(snowCm(h.precipMm, h.tempC, cfg.rules)));
    out.topInCloud.push(h.inCloud);
    out.sky.push(h.sky);
    out.cloudPct.push(wholeNumber(h.cloudPct));
  }
  return out;
}

/**
 * One lift day of a resort from hourly lines (liftLines), the same for either model: when its lifts open
 * and close, whether the lines hold the whole day (`complete`: every full hour from the opening to the
 * close, both included, has its temperatures, precipitation and gust - where the fine model ends is read
 * from this), and the day's word for the sky (daySky) over the hours that end within the lift hours -
 * null when an hour it needs is missing. What the day's chart and its tab say in numbers is summed
 * from the marks the chart draws, in ski-ui.js (step 15; the day heads and summary columns of step 14,
 * which took their numbers from here, are gone).
 */
export function liftDay(lines, date, resort, cfg) {
  const hrs = liftHoursOf(resort, cfg);
  const openMs = localHourMs(date, hrs.open, cfg.timezone);
  const closeMs = localHourMs(date, hrs.close, cfg.timezone);
  const idx = lines && lines.timesMs ? indexByTime(lines.timesMs) : new Map();
  const drawn = [];
  for (let t = Math.ceil(openMs / HOUR_MS) * HOUR_MS; t <= closeMs; t += HOUR_MS) drawn.push(t);
  const ending = drawn.filter((t) => t > openMs);
  const col = (name, ts) =>
    ts.map((t) => {
      const i = idx.get(t);
      return i === undefined || !lines[name] ? null : lines[name][i];
    });
  const known = (xs) => xs.length > 0 && xs.every((v) => v !== null && v !== undefined);
  return {
    date,
    openMs,
    closeMs,
    complete: ["topTempC", "baseTempC", "gustKmh", "precipMm"].every((name) => known(col(name, drawn))),
    sky: daySky(col("sky", ending), col("cloudPct", ending), cfg),
  };
}

/**
 * A deterministic horizon: one verdict per resort and day with its calibrated quality and the
 * good / fair / bad shares derived from it, the POWDER_SNEH probability of the day (null without a
 * law for the model), plus the hourly lines behind it.
 *
 * `weather.levPoints` are the pressure levels of a companion response, and `weather.currentMs` asks
 * for the hourly lines behind "now" from that hour (`current`). Every resort carries the hourly lines
 * behind the lift-hours chart (`liftHourly`, step 12b; since step 14 in both deterministic horizons):
 * from noon of the day before the first lift day to the end of the day after the last day - the extra
 * day the request already holds (requestDates). So a page read after the lifts have closed still has
 * tomorrow until it gets a new snapshot, and the chart's day tabs (step 15) their fourth day.
 * The table of the base, middle and top station per day (`levels`, step 11a) is gone since step 14.
 */
export function judgeDeterministic(points, cfg, dates, law = null, publishedMs = 0, model = null, anchors = null, weather = {}) {
  const plan = coverPlan(cfg, model, anchors);
  const linesFrom = localTimeMs(addDays(dates[0], -1), 12, cfg.timezone);
  const linesTo = localMidnightMs(addDays(dates[dates.length - 1], 2), cfg.timezone);
  return cfg.resorts.map((resort, r) => {
    const { top, base } = resortPoints(points, cfg, r);
    const idx = indexByTime(top.timesMs);
    const stations = levelStations(points, weather.levPoints || null, cfg, r);
    let current = null;
    if (weather.currentMs !== undefined && weather.currentMs !== null) {
      const first = Math.floor(weather.currentMs / HOUR_MS) * HOUR_MS;
      const timesMs = stamps(first - HOUR_MS, first + cfg.weather.currentHours * HOUR_MS).filter((t) => idx.has(t));
      const m = top.members[0];
      current = { timesMs, gustKmh: timesMs.map((t) => wholeNumber(m.gust[idx.get(t)])), levels: {} };
      for (const role of LEVEL_ROLES) {
        const s = stations[role];
        current.levels[role] = s ? levelHours(s.point, s.lev, s.elevation, timesMs, cfg, indexByTime(s.point.timesMs)) : null;
      }
    }
    const cover = (date) => (!plan ? null : plan.anchored ? (plan.anchors[resort.id] === null ? null : snowCover(top.members, date, cfg, idx, plan.curve, plan.anchors[resort.id], dates[0])) : snowCover(top.members, date, cfg, idx, plan.curve));
    return {
      id: resort.id,
      days: dates.map((date, i) => {
        const verdict = judgeDay(top.members[0], base.members[0], date, cfg, idx);
        const quality = model ? dayQuality(top.members[0], base.members[0], date, cfg, idx, model) : null;
        return {
          date,
          ...verdict,
          powderSnow: powderSnow(top.members[0], date, cfg, idx, law, publishedMs, i),
          quality,
          ...dayShares(verdict, quality),
          snowCover: cover(date),
        };
      }),
      liftHourly: liftLines(stations, cfg, linesFrom, linesTo),
      ...(current ? { current } : {}),
    };
  });
}

/** Linear-interpolated percentile of an already sorted list. */
export function percentile(sorted, q) {
  if (sorted.length === 0) return null;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return round3(sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo));
}

/**
 * The ensemble horizon: every member judged with the very same judgeDay, then counted. The
 * denominator is the product's expected membership, never "however many arrived" - a missing member
 * or a member short of a value makes the day `null` with a reason ("members" / "horizon") instead
 * of a better-looking percentage.
 */
export function summarizeEnsemble(points, cfg, dates, anchors = null) {
  const expected = cfg.horizons.long.expectedMembers;
  const plan = coverPlan(cfg, cfg.horizons.long.model, anchors);
  return cfg.resorts.map((resort, r) => {
    const { top, base } = resortPoints(points, cfg, r);
    const idx = indexByTime(top.timesMs);
    const cover = (date) => (!plan ? null : plan.anchored ? (plan.anchors[resort.id] === null ? null : snowCover(top.members, date, cfg, idx, plan.curve, plan.anchors[resort.id], dates[0])) : snowCover(top.members, date, cfg, idx, plan.curve));
    const complete = top.members.length === expected && base.members.length === expected;
    const days = dates.map((date) => {
      const none = { date, goodPct: null, fairPct: null, badPct: null, snowCm: null, expected, snowCover: null };
      if (!complete) return { ...none, reason: "members" };
      const counts = { good: 0, fair: 0, bad: 0 };
      const snows = [];
      for (let m = 0; m < expected; m++) {
        const v = judgeDay(top.members[m], base.members[m], date, cfg, idx);
        if (v.status === null) return { ...none, reason: "horizon" };
        counts[v.status]++;
        const s = daySnowCm(top.members[m], date, cfg, idx);
        if (s !== null) snows.push(s);
      }
      snows.sort((a, b) => a - b);
      // Rounded as dayShares rounds: bad first, good capped by what is left, fair the rest - three
      // whole percentages that always sum to 100 (rounded separately, 35/8/8 members gave 101).
      const badPct = Math.round((100 * counts.bad) / expected);
      const goodPct = Math.min(Math.round((100 * counts.good) / expected), 100 - badPct);
      return {
        date,
        goodPct,
        fairPct: 100 - goodPct - badPct,
        badPct,
        snowCm: snows.length === expected ? { p10: percentile(snows, 0.1), p50: percentile(snows, 0.5), p90: percentile(snows, 0.9) } : null,
        expected,
        reason: null,
        snowCover: cover(date),
      };
    });
    return { id: resort.id, days };
  });
}

// ---------------------------------------------------------------------------
// The avalanche bulletin (step 9, METODIKA §4.8)
// ---------------------------------------------------------------------------

/** EAWS danger levels as CAAML v6 names them. Anything else ("no_snow", "no_rating") carries no level. */
export const AVALANCHE_LEVELS = { low: 1, moderate: 2, considerable: 3, high: 4, very_high: 5 };

/** The CAAML v6 JSON of the bulletin whose main day is `date` - its folder on the open-data host. */
export function avalancheUrl(cfg, date) {
  const a = cfg.avalanche;
  return `${a.base}/${date}/${date}_${a.set}_${a.lang}_CAAMLv6.json`;
}

/**
 * Which bulletin days to try for a lift day, in order: the day itself (its bulletin comes out the
 * evening before, around 17:00), else the day before - still valid until 17:00 when the lift day is
 * tomorrow and tomorrow's edition is not out yet. Nothing older: a bulletin that ended yesterday
 * says nothing about today. Whether the day before's is still valid is avalancheCurrent's call.
 */
export function avalancheDates(firstDate) {
  return [firstDate, addDays(firstDate, -1)];
}

/**
 * Whether a bulletin still speaks for the lift day at `nowMs` (step 10b): the lift day's own always
 * does, the day before's only until its validity ends - from the lifts closing at 16:00 until the
 * next edition at 17:00. Past that it says nothing about the lift day: at the end of the service's
 * season, or on a day without a new edition, it would otherwise pass for the current danger level.
 *
 * @param {Avalanche | null} ava
 * @param {string} firstDate
 * @param {number} nowMs
 */
export function avalancheCurrent(ava, firstDate, nowMs) {
  if (!ava) return false;
  if (ava.date === firstDate) return true;
  return ava.date === addDays(firstDate, -1) && ava.validToMs !== null && nowMs < ava.validToMs;
}

function isoMs(s) {
  const ms = typeof s === "string" ? Date.parse(s) : NaN;
  return Number.isFinite(ms) ? ms : null;
}

/** An elevation bound as the bulletin writes it: metres as a string, or "treeline"; else null. */
function bound(v) {
  if (v === undefined || v === null) return null;
  return v === "treeline" ? "treeline" : /^\d+$/.test(String(v)) ? String(v) : null;
}

/** One danger rating as the page needs it: level, part of the day, and the elevation it holds from
 * (`lower`, "above") or to (`upper`, "below"). Null for a value without a level. */
function parseRating(r) {
  const level = r && AVALANCHE_LEVELS[r.mainValue];
  if (!level) return null;
  const e = r.elevation || {};
  return {
    level,
    period: r.validTimePeriod === "earlier" || r.validTimePeriod === "later" ? r.validTimePeriod : "all_day",
    lower: bound(e.lowerBound),
    upper: bound(e.upperBound),
  };
}

/**
 * The bulletin of `date` reduced to one entry per resort: the danger ratings of the micro-region its
 * top station lies in (cfg.resorts[].avalancheRegion), the highest of them, and the tendency for the
 * day after. A resort whose region no bulletin names gets null - in spring the service drops regions
 * without snow. Texts are not kept: the page shows levels, and links to the bulletin for the rest.
 * Publication and validity are those of the bulletins used (the file's when none applies).
 */
export function parseAvalanche(json, cfg, date) {
  /** @type {Record<string, { regionId: string, regionName: string, ratings: { level: number, period: string, lower: string | null, upper: string | null }[], maxLevel: number | null, noSnow: boolean, tendency: string | null } | null>} */
  const resorts = {};
  const list = json && Array.isArray(json.bulletins) ? json.bulletins : null;
  if (!list) throw new Error("Lavínová správa: odpoveď bez zoznamu bulletinov");
  const names = (b) => (Array.isArray(b.regions) ? b.regions.filter((r) => r && typeof r.regionID === "string") : []);
  const used = new Set();
  for (const resort of cfg.resorts) {
    const b = list.find((x) => x && names(x).some((r) => r.regionID === resort.avalancheRegion));
    if (!b) {
      resorts[resort.id] = null;
      continue;
    }
    used.add(b);
    const region = names(b).find((r) => r.regionID === resort.avalancheRegion);
    const raw = Array.isArray(b.dangerRatings) ? b.dangerRatings : [];
    const ratings = raw.map(parseRating).filter(Boolean);
    const t = Array.isArray(b.tendency) && b.tendency[0] ? b.tendency[0].tendencyType : null;
    resorts[resort.id] = {
      regionId: resort.avalancheRegion,
      regionName: typeof region.name === "string" && region.name ? region.name : resort.avalancheRegion,
      ratings,
      maxLevel: ratings.length ? Math.max(...ratings.map((r) => r.level)) : null,
      noSnow: raw.some((r) => r && r.mainValue === "no_snow"),
      tendency: t === "increasing" || t === "decreasing" || t === "steady" ? t : null,
    };
  }
  const pool = used.size ? [...used] : list;
  const pick = (f, reduce) => {
    const xs = pool.map(f).filter((v) => v !== null);
    return xs.length ? reduce(...xs) : null;
  };
  return {
    /** @type {string} */
    date,
    /** @type {number | null} */
    publishedAtMs: pick((b) => isoMs(b.publicationTime), Math.max),
    /** @type {number | null} */
    validFromMs: pick((b) => isoMs(b.validTime && b.validTime.startTime), Math.min),
    /** @type {number | null} */
    validToMs: pick((b) => isoMs(b.validTime && b.validTime.endTime), Math.max),
    pageUrl: `${cfg.avalanche.pageUrl}${date}`,
    resorts,
  };
}

// ---------------------------------------------------------------------------
// What the resorts report (step 11c): open lifts and pistes, snow report
// ---------------------------------------------------------------------------

/** The statuses of intermaps' feed that mean "running" (an ungroomed open piste is open) and "shut". */
export const OPEN_STATUSES = ["open", "open_ungroomed"];
export const CLOSED_STATUSES = ["closed", "closed_outoforder"];

/** The lifts-and-pistes feed of a resort, or null when the source is switched off or does not have it. */
export function liftsUrl(cfg, resort) {
  const src = cfg.operations ? cfg.operations.lifts : null;
  const id = resort.operations ? resort.operations.intermaps : null;
  return src && src.enabled && id ? src.url.replace("{id}", id) : null;
}

/** "2026-12-08T04:05:17" or "2026-12-08 04:05:17" - a wall-clock time in `timeZone` - as an instant;
 * null when it is not such a stamp. */
export function localStampMs(stamp, timeZone) {
  const m = typeof stamp === "string" ? /^(\d{4}-\d\d-\d\d)[T ](\d\d):(\d\d)(?::(\d\d))?/.exec(stamp) : null;
  if (!m || Number(m[2]) > 23 || Number(m[3]) > 59) return null;
  const ms = localTimeMs(m[1], Number(m[2]), timeZone) + Number(m[3]) * 60_000 + Number(m[4] || 0) * 1000;
  return Number.isFinite(ms) ? ms : null;
}

/** How many of a feed's items run. A status the feed does not explain counts as unknown, never as shut. */
function tally(items) {
  const t = { open: 0, total: items.length, preparing: 0, unknown: 0 };
  for (const it of items) {
    const status = it && typeof it.status === "string" ? it.status : "";
    if (OPEN_STATUSES.includes(status)) t.open++;
    else if (status === "in_preparation") t.preparing++;
    else if (!CLOSED_STATUSES.includes(status)) t.unknown++;
  }
  return t;
}

/**
 * Open lifts and pistes of one resort from intermaps' feed: `{ lifts, slopes }` as counts
 * `{ open, total, preparing, unknown }` over everything the feed lists (drag lifts and magic carpets
 * are lifts, ski routes are pistes), and the feed's own time of the last change. Throws on another
 * shape, so a changed feed shows as a missing report rather than as "nothing runs".
 */
export function parseLifts(json, timeZone) {
  if (!json || typeof json !== "object" || !Array.isArray(json.lifts) || !Array.isArray(json.slopes)) throw new Error("intermaps: odpoveď nemá lifts a slopes");
  if (json.lifts.length === 0) throw new Error("intermaps: odpoveď bez lanoviek");
  return { lifts: tally(json.lifts), slopes: tally(json.slopes), updatedAtMs: localStampMs(json.lastUpdate, timeZone) };
}

/**
 * What the resorts report, per resort `{ status, snow }`: `status` is parseLifts' result, `snow` the
 * snow report (`{ mountainCm, valleyCm, lastSnowDate, updatedAtMs }`, parsed by the generator in
 * src/operations.ts). A part that was not fetched this time - a failed request, or the snow report on
 * a refresh in the browser, which cannot read it - is kept from `earlier`; each part carries its own
 * time, so the page never passes an old report off as new. A source switched off drops its part.
 * Null when there is nothing at all.
 *
 * @typedef {{ mountainCm: number | null, valleyCm: number | null, lastSnowDate: string | null, updatedAtMs: number | null }} SnowReport
 * @typedef {{ resorts: Record<string, { status: ReturnType<typeof parseLifts> | null, snow: SnowReport | null }> }} Operations
 * @param {Record<string, ReturnType<typeof parseLifts>> | null} status
 * @param {Record<string, SnowReport> | null} snow
 * @param {Operations | null} [earlier]
 * @returns {Operations | null}
 */
export function buildOperations(cfg, status, snow, earlier = null) {
  const src = cfg.operations;
  if (!src) return null;
  /** @type {Operations["resorts"]} */
  const resorts = {};
  let any = false;
  for (const r of cfg.resorts) {
    const was = earlier && earlier.resorts ? earlier.resorts[r.id] : null;
    const entry = {
      status: src.lifts.enabled ? (status && status[r.id]) || (was && was.status) || null : null,
      snow: src.snow.enabled ? (snow && snow[r.id]) || (was && was.snow) || null : null,
    };
    if (entry.status || entry.snow) any = true;
    resorts[r.id] = entry;
  }
  return any ? { resorts } : null;
}

// ---------------------------------------------------------------------------
// The snapshot embedded in the page (and re-made in the browser on refresh)
// ---------------------------------------------------------------------------

/** Bumped whenever the snapshot's shape changes, so an older stored one is rejected, not misread.
 * 2 (4 Oct 2026): powderSnow (amount, lead, probability, median, p90, stage, alert flag) on deterministic
 * days, powderLaw and publishedAtMs on horizons. 3 (4 Oct 2026): quality (calibrated day-rule
 * probabilities, good-day probability, inversion, snow temperature, window gust) on deterministic days.
 * 4 (5 Oct 2026): softSnow on verdicts and goodPct / fairPct / badPct on deterministic days, the shares
 * the page draws instead of the yes/no verdict. 5 (16 Oct 2026): snowCover (model depth at the top,
 * probability of a cover) on every day; the ensemble horizon drops a trailing day it cannot judge.
 * 6 (16 Oct 2026): avalanche (the bulletin's day, its times and per-resort danger ratings, or null).
 * 7 (9 Dec 2026): `levels` on deterministic days (the weather at the base, middle and top station),
 * `current` on the first horizon's resorts (the hourly lines behind "now"), `levelsFrom` on horizons;
 * the short horizon reaches five days. 8 (9 Dec 2026): `operations` (what the resorts report: open
 * lifts and pistes, snow depth of the snow report; or null). 9 (9 Dec 2026): `liftHourly` on the first
 * horizon's resorts (the hourly lines behind the lift-hours charts). 10 (9 Dec 2026):
 * `inCloud` in the hourly lines behind "now" and `visibilityM` beside them (the visibility, step 13).
 * 11 (9 Dec 2026): `topInCloud` and `visibilityM` in `liftHourly` (the lift-hours visibility strip, step 13b).
 * 12 (9 Dec 2026): `liftHourly` in both deterministic horizons, with `sky` and `cloudPct` (and `sunS`); the days
 * lose `levels` and the resorts `hourly`, the lines behind "now" `snow24Cm` and `depthCm`, the requests the
 * middle station (step 14: one chart instead of the table of three heights). 13 (9 Dec 2026): the
 * config in the snapshot names the steps of the short horizon's model (`steps`, `levels.stepH`); a
 * snapshot without them would have the chart of an outlook day draw the hours Open-Meteo fills in as
 * the model's own (step 15); `liftHourly` loses `sunS`, which only the day heads of step 14 read.
 * 14 (9 Dec 2026): `windKmh` (in `liftHourly` and behind "now") is the cell's 10 m wind on its model's
 * own step, no longer the wind between pressure levels on theirs (step 16) - an older snapshot's would
 * be drawn above its gusts, and hourly where the levels are three-hourly. 15 (11 Dec 2026):
 * `baseGustKmh` in `liftHourly` (step 19: the base's gust under the wind row; an older snapshot has
 * none and its page says nothing there). */
export const SKI_SNAPSHOT_VERSION = 15;

/** @typedef {ReturnType<typeof parseAvalanche>} Avalanche */

/**
 * The visibility behind "now" (step 13) and the lift-hours chart (step 13b): the first horizon's model
 * has none, so the lines behind "now" and every deterministic horizon's `liftHourly` get `visibilityM` -
 * the value of the horizon named in cfg.weather.visibility at each of their stamps, from the cell of the
 * resort's top station, in whole metres; null where that horizon has no value.
 */
function addVisibility(horizons, parsed, cfg) {
  const vis = cfg.weather.visibility;
  const pts = vis ? parsed[vis.horizon] : null;
  if (!pts) return;
  for (const key of HORIZON_KEYS) {
    const h = horizons[key];
    if (!h) continue;
    h.resorts.forEach((entry, r) => {
      if (!entry.current && !entry.liftHourly) return;
      const top = pts[2 * r];
      const idx = top ? indexByTime(top.timesMs) : new Map();
      const line = top ? top.members[0].visibility : null;
      const at = (timesMs) =>
        timesMs.map((t) => {
          const i = idx.get(t);
          return i === undefined || !line ? null : wholeNumber(line[i]);
        });
      if (entry.current) entry.current.visibilityM = at(entry.current.timesMs);
      if (entry.liftHourly) entry.liftHourly.visibilityM = at(entry.liftHourly.timesMs);
    });
  }
}

/**
 * Everything the page draws and the season log records, derived once by whoever has the raw
 * responses - the generator, or the
 * page after a refresh. `responses[key]` is `{ data, meta }` for each of HORIZON_KEYS (the page may
 * leave out a `logOnly` horizon, which the snapshot then does not have), plus
 * `levels` (the answer to levelsUrl) where the horizon's pressure levels come from another model; `avalanche`
 * is parseAvalanche's result for the first lift day, or null when there is no bulletin (the fetch is
 * the caller's, since a missing bulletin is a normal state and never fails a snapshot). `operations`
 * is buildOperations' result, or null - what the resorts report is fetched by the caller too.
 *
 * @param {Avalanche | null} [avalanche]
 * @param {Operations | null} [operations]
 */
export function buildSkiSnapshot(responses, cfg, fetchedAtMs, avalanche = null, operations = null) {
  const firstDate = firstSkiDate(fetchedAtMs, cfg);
  /** @type {Record<string, { model: string, label: string, runAtMs: number | null, publishedAtMs: number | null, powderLaw: string | null, dates: string[], grids: object[], resorts: { id: string, days: Record<string, any>[], hourly?: object }[] }>} */
  const horizons = {};
  /** The anchor model's depth per resort, once its horizon has been parsed (HORIZON_KEYS puts it first). */
  let anchors = null;
  /** Each horizon's parsed points, for the visibility line read from another horizon (step 13). */
  const parsed = {};
  for (const key of HORIZON_KEYS) {
    const h = cfg.horizons[key];
    // A horizon kept only for the log may be absent: the open page does not fetch it.
    if (h.logOnly && !responses[key]) continue;
    const dates = horizonDates(cfg, key, firstDate);
    const points = parsePoints(responses[key].data, h.label);
    parsed[key] = points;
    if (!h.ensemble && cfg.cover && h.model === cfg.cover.anchor && !anchors) {
      anchors = coverAnchors(points, cfg, firstDate);
    }
    // Pressure levels from another model are an extra: an unreadable answer costs the cloud at station
    // height, never the snapshot.
    let levPoints = null;
    if (!h.ensemble && h.levels && h.levels.model && responses[key].levels) {
      try {
        levPoints = parseLevels(responses[key].levels, h.levels.model);
        if (levPoints.length !== points.length) levPoints = null;
      } catch {
        levPoints = null;
      }
    }
    const weather = { levPoints, currentMs: key === HORIZON_KEYS[0] ? fetchedAtMs : null };
    const hasLevels = (pts) => !!pts && pts.some((p) => p.levels.length > 0);
    const lastNeeded = localTimeMs(dates[dates.length - 1], cfg.liftCloseHour, cfg.timezone);
    const runAtMs = resolveRun(responses[key].meta, lastNeeded);
    // The ensemble has no calibrated law yet (no member archive to fit one on), so its days carry none.
    const law = h.ensemble ? null : cfg.powder.laws[h.model] ?? null;
    const publishedMs = law ? publishedAtMs(runAtMs, fetchedAtMs, cfg.powder.publishDelayH[h.model]) : null;
    let shownDates = dates;
    let resorts = h.ensemble ? summarizeEnsemble(points, cfg, dates, anchors) : judgeDeterministic(points, cfg, dates, law, publishedMs, h.model, anchors, weather);
    if (h.ensemble) {
      // The ensemble reaches about ten days from its run, so early in the day the last day's lift
      // hours are not there yet. A trailing day no resort can judge for want of hours is dropped
      // rather than shown as a gap (step 8); a gap inside the horizon still shows as one.
      let n = dates.length;
      while (n > 1 && resorts.every((r) => r.days[n - 1].goodPct === null && r.days[n - 1].reason === "horizon")) n--;
      if (n < dates.length) {
        shownDates = dates.slice(0, n);
        resorts = resorts.map((r) => ({ ...r, days: r.days.slice(0, n) }));
      }
    }
    horizons[key] = {
      model: h.model,
      label: h.label,
      runAtMs,
      publishedAtMs: publishedMs,
      powderLaw: law ? h.model : null,
      /** The model the cloud at station height was read from, or null without levels. */
      levelsFrom: h.ensemble || !h.levels ? null : h.levels.model ? (hasLevels(levPoints) ? h.levels.model : null) : hasLevels(points) ? h.model : null,
      dates: shownDates,
      grids: points.map((p) => p.grid),
      resorts,
    };
  }
  addVisibility(horizons, parsed, cfg);
  return { version: SKI_SNAPSHOT_VERSION, fetchedAtMs, firstDate, config: cfg, horizons, avalanche, operations };
}

/**
 * The check behind the mean wind (step 16): over the raw answers of the deterministic horizons, every
 * resort's top and base point and every stamp that has both values, where the model's 10 m wind is
 * above its gust of the same stamp - before meanWind's safeguard, which hides exactly these from the
 * page. `stamps` is how many pairs were compared; `over` lists the broken ones, values as the API gave
 * them. The generator prints it after every fetch; an empty `over` is the normal state, a long one
 * means the two no longer come from one source and the safeguard is doing a fix's work.
 *
 * @returns {{ stamps: number, over: { key: string, model: string, resort: string, role: "top" | "base", tMs: number, windKmh: number, gustKmh: number }[] }}
 */
export function windOverGust(responses, cfg) {
  const out = { stamps: 0, over: [] };
  for (const key of HORIZON_KEYS) {
    const h = cfg.horizons[key];
    if (h.ensemble || !responses[key]) continue;
    const points = parsePoints(responses[key].data, h.label);
    cfg.resorts.forEach((resort, r) => {
      LEVEL_ROLES.forEach((role) => {
        const point = points[role === "top" ? 2 * r : 2 * r + 1];
        const m = point ? point.members[0] : null;
        if (!m) return;
        point.timesMs.forEach((tMs, i) => {
          const wind = m.wind[i];
          const gust = m.gust[i];
          if (wind === null || gust === null) return;
          out.stamps++;
          if (wind > gust) out.over.push({ key, model: h.model, resort: resort.id, role, tMs, windKmh: wind, gustKmh: gust });
        });
      });
    });
  }
  return out;
}

/** Whether `isoDate` lies in a resort's usual season ("MM-DD" to "MM-DD", over the new year); true
 * without one. */
export function inSeason(resort, isoDate) {
  const s = resort && resort.season;
  if (!s) return true;
  const md = isoDate.slice(5);
  return s.opens <= s.closes ? md >= s.opens && md <= s.closes : md >= s.opens || md <= s.closes;
}

/**
 * The resorts of one lift day in the order of the page's one-sentence answer (step 18, "Dnes je
 * najlepšie ..."). It has no number of its own - only an order of values the page already has:
 *
 *   1. A resort that runs. Its own report decides (`liftsOpen` > 0); without a report (`null`) the
 *      usual season does (`inSeason`). The others never win.
 *   2. The day's verdict by the day rules (judgeDay): good before fair before bad. A resort without a
 *      verdict (a missing input) is not ranked.
 *   3. More open pistes by the resort's report - only when every ranked resort reports them, so an
 *      unknown count is never read as zero.
 *   4. The higher calibrated chance of a good day (`goodPct`), then the weaker strongest gust.
 *
 * `best` are the ids that share the first place - more than one when every key above is equal.
 * `kind`: "best" (one), "tie" (several), "allBad" (the first place itself has a bad verdict), "closed"
 * (no resort runs) or "unknown" (some run, none has a verdict).
 *
 * @param {{ id: string, status: "good" | "fair" | "bad" | null, goodPct: number | null, maxGustKmh: number | null, liftsOpen: number | null, slopesOpen: number | null, inSeason: boolean }[]} entries
 * @returns {{ kind: "best" | "tie" | "allBad" | "closed" | "unknown", best: string[], ranked: string[] }}
 */
export function rankResorts(entries) {
  const running = entries.filter((e) => (e.liftsOpen === null || e.liftsOpen === undefined ? e.inSeason : e.liftsOpen > 0));
  const judged = running.filter((e) => e.status === "good" || e.status === "fair" || e.status === "bad");
  if (!judged.length) return { kind: running.length ? "unknown" : "closed", best: [], ranked: [] };
  const known = (v) => v !== null && v !== undefined;
  const byPistes = judged.every((e) => known(e.slopesOpen));
  const tier = { good: 0, fair: 1, bad: 2 };
  // Each key as "smaller is better"; an unknown chance or gust comes after every known one.
  const keys = (e) => [tier[e.status], byPistes ? -e.slopesOpen : 0, known(e.goodPct) ? -e.goodPct : Infinity, known(e.maxGustKmh) ? e.maxGustKmh : Infinity];
  const compare = (a, b) => {
    const ka = keys(a);
    const kb = keys(b);
    for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return ka[i] < kb[i] ? -1 : 1;
    return 0;
  };
  const ranked = [...judged].sort(compare);
  const best = ranked.filter((e) => compare(e, ranked[0]) === 0).map((e) => e.id);
  return { kind: ranked[0].status === "bad" ? "allBad" : best.length > 1 ? "tie" : "best", best, ranked: ranked.map((e) => e.id) };
}

/**
 * Whether a snapshot should be fetched again (step 10b): it is at least `maxAgeMinutes` old, it was
 * made for a first lift day that has passed (once the lifts close the next one is tomorrow), or the
 * avalanche bulletin it carries has run out. The generator asks with serverMinRefreshMinutes, the
 * open page with clientRefreshMinutes.
 *
 * @param {{ fetchedAtMs: number, firstDate: string, config: { timezone: string, liftCloseHour: number }, avalanche: Avalanche | null }} snapshot
 * @param {number} nowMs
 * @param {number} maxAgeMinutes
 */
export function snapshotStale(snapshot, nowMs, maxAgeMinutes) {
  if (nowMs - snapshot.fetchedAtMs >= maxAgeMinutes * 60_000) return true;
  if (firstSkiDate(nowMs, snapshot.config) !== snapshot.firstDate) return true;
  return !!snapshot.avalanche && !avalancheCurrent(snapshot.avalanche, snapshot.firstDate, nowMs);
}
