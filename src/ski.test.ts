import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { SKI_CONFIG } from "./config.js";
import { fetchJson } from "./fetch-json.js";
import { fetchOperations, parseSnowReport, type Operations } from "./operations.js";
import { clientBundle, clientRender, renderSkiPage } from "./ski-page.js";
import { fetchAvalanche, LOG_MONTHS, logDirFor, readSnapshot, windCheckLine } from "./ski.js";
import {
  HOUR_MS,
  addDays,
  atHeight,
  avalancheAt,
  avalancheCurrent,
  avalancheDates,
  avalancheUrl,
  buildOperations,
  buildSkiSnapshot,
  curveProb,
  dayQuality,
  daySky,
  firstSkiDate,
  gustAtTopPeak,
  horizonDates,
  horizonUrl,
  inSeason,
  judgeDay,
  levelsUrl,
  liftDay,
  liftDayAt,
  liftHoursOf,
  liftsUrl,
  localDateOf,
  localHourMs,
  localMidnightMs,
  localStampMs,
  localTimeMs,
  metaUrl,
  modelStepH,
  onStep,
  pageHorizonKeys,
  parseAvalanche,
  parseLifts,
  parsePoints,
  percentile,
  powderLawAt,
  powderProbAtLeast,
  powderQuantileCm,
  powderStage,
  powderWindow,
  publishedAtMs,
  requestDates,
  requestPoints,
  resolveRun,
  SKI_SNAPSHOT_VERSION,
  skyOf,
  snapshotStale,
  summarizeEnsemble,
  cloudLevel,
  visibilityAt,
  visibilityOf,
  windOverGust,
  rankResorts,
} from "./ski-core.js";

/*
 * The algorithm behind the ski page. These tests pin the boundaries that decide a verdict: which
 * hours a lift day covers, where rain turns into snow, which side of each threshold a value lands
 * on, and what missing data does to a verdict and to a percentage.
 */

type Cfg = typeof SKI_CONFIG;
/** One pressure level of an hour: cloud cover (%) and height (m) - and the wind there (km/h), which the
 * page asked for until step 16 and must not read if an answer still has it. */
type Level = { wind?: number | null; cloud: number | null; height: number | null };
type Hour = { temp: number | null; precip: number | null; gust: number | null; sun: number | null; cloud?: number | null; rh?: number | null; depth?: number | null; wind?: number | null; sky?: number | null; vis?: number | null; levels?: Record<number, Level> };
/** Fills one point's hour: point index (2r = top, 2r+1 = base, 2R + r = middle), member index, stamp. */
type Fill = (point: number, member: number, ms: number) => Partial<Hour>;

const cfg: Cfg = SKI_CONFIG;
const tz = cfg.timezone;
const DAY = "2027-01-15";

/** A calm, cold, sunny hour - a "good" day unless a test changes something. */
const NICE: Hour = { temp: -5, precip: 0, gust: 10, sun: 3600 };

/**
 * An Open-Meteo multi-point response (a list, one entry per requested point, unixtime stamps) from
 * local midnight `from` to local midnight after `to`. Members > 1 makes it an ensemble response:
 * control unsuffixed, then _member01...
 */
function response(from: string, to: string, fill: Fill = () => ({}), members = 1, points = 2 * cfg.resorts.length) {
  const times: number[] = [];
  for (let t = localMidnightMs(from, tz); t < localMidnightMs(addDays(to, 1), tz); t += HOUR_MS) times.push(t);
  return Array.from({ length: points }, (_, p) => {
    const hourly: Record<string, (number | null)[]> = { time: times.map((t) => t / 1000) };
    for (let m = 0; m < members; m++) {
      const s = m === 0 ? "" : `_member${String(m).padStart(2, "0")}`;
      const hours = times.map((t) => ({ ...NICE, ...fill(p, m, t) }));
      hourly[`temperature_2m${s}`] = hours.map((h) => h.temp);
      hourly[`precipitation${s}`] = hours.map((h) => h.precip);
      hourly[`wind_gusts_10m${s}`] = hours.map((h) => h.gust);
      hourly[`sunshine_duration${s}`] = hours.map((h) => h.sun);
      // The extra deterministic columns only when a test asks for them.
      if (hours.some((h) => h.cloud !== undefined)) { hourly[`cloud_cover_low${s}`] = hours.map((h) => h.cloud ?? null); hourly[`relative_humidity_2m${s}`] = hours.map((h) => h.rh ?? null); }
      // Snow depth (m) only when a test asks for it; a response without it carries no cover.
      if (hours.some((h) => h.depth !== undefined)) hourly[`snow_depth${s}`] = hours.map((h) => h.depth ?? null);
      // The weather table's columns (step 11a) only when a test asks for them: 10 m wind, total cloud
      // cover (`sky`) and pressure levels.
      if (hours.some((h) => h.wind !== undefined)) hourly[`wind_speed_10m${s}`] = hours.map((h) => h.wind ?? null);
      if (hours.some((h) => h.sky !== undefined)) hourly[`cloud_cover${s}`] = hours.map((h) => h.sky ?? null);
      // The visibility (m, step 13) only when a test asks for it.
      if (hours.some((h) => h.vis !== undefined)) hourly[`visibility${s}`] = hours.map((h) => h.vis ?? null);
      if (m === 0) Object.assign(hourly, levelColumnsOf(hours));
    }
    return {
      latitude: 46.9,
      longitude: 13.9,
      elevation: 1500,
      hourly_units: { time: "unixtime", temperature_2m: "°C", precipitation: "mm", wind_gusts_10m: "km/h", sunshine_duration: "s" },
      hourly,
    };
  });
}

/** The pressure-level columns of a list of hours, for every level any hour names. */
function levelColumnsOf(hours: Partial<Hour>[]): Record<string, (number | null)[]> {
  const out: Record<string, (number | null)[]> = {};
  for (const hPa of new Set(hours.flatMap((h) => Object.keys(h.levels ?? {}).map(Number)))) {
    if (hours.some((h) => h.levels?.[hPa]?.wind !== undefined)) out[`wind_speed_${hPa}hPa`] = hours.map((h) => h.levels?.[hPa]?.wind ?? null);
    out[`cloud_cover_${hPa}hPa`] = hours.map((h) => h.levels?.[hPa]?.cloud ?? null);
    out[`geopotential_height_${hPa}hPa`] = hours.map((h) => h.levels?.[hPa]?.height ?? null);
  }
  return out;
}

/** A pressure-level response (the answer to levelsUrl): the same time axis, level columns only. */
function levelsResponse(from: string, to: string, fill: (point: number, ms: number) => Record<number, Level>, points = 3 * cfg.resorts.length) {
  const times: number[] = [];
  for (let t = localMidnightMs(from, tz); t < localMidnightMs(addDays(to, 1), tz); t += HOUR_MS) times.push(t);
  return Array.from({ length: points }, (_, p) => ({
    latitude: 47,
    longitude: 13.75,
    hourly_units: { time: "unixtime", cloud_cover_850hPa: "%", geopotential_height_850hPa: "m" },
    hourly: { time: times.map((t) => t / 1000), ...levelColumnsOf(times.map((t) => ({ levels: fill(p, t) }))) },
  }));
}

/** Judge resort 0 on DAY from a response built with `fill`. */
function judge(fill: Fill, from = addDays(DAY, -3)) {
  const points = parsePoints(response(from, DAY, fill), "test");
  const idx = new Map(points[0].timesMs.map((t, i) => [t, i] as const));
  return judgeDay(points[0].members[0], points[1].members[0], DAY, cfg, idx);
}

const at = (hour: number, date = DAY) => localTimeMs(date, hour, tz);
const TOP = 0;
const BASE = 1;

test("prvý lyžiarsky deň je dnes, kým lanovky bežia, potom zajtra", () => {
  assert.equal(firstSkiDate(at(15, DAY) + 59 * 60_000, cfg), DAY);
  assert.equal(firstSkiDate(at(cfg.liftCloseHour, DAY), cfg), addDays(DAY, 1));
  assert.equal(firstSkiDate(at(0, DAY), cfg), DAY);
  assert.deepEqual(horizonDates(cfg, "now", DAY), [DAY]);
  assert.equal(horizonDates(cfg, "short", DAY).length, 5);
  assert.equal(horizonDates(cfg, "long", DAY).length, 10);
});

test("každé stredisko má dva body, vrchol pred dolnou stanicou; rovnaké body vo všetkých horizontoch, žiadna stredná stanica", () => {
  const R = cfg.resorts.length;
  const pts = requestPoints(cfg, "short");
  assert.equal(pts.length, 2 * R);
  assert.deepEqual(requestPoints(cfg, "now"), pts);
  assert.deepEqual(requestPoints(cfg, "long"), pts);
  cfg.resorts.forEach((r, i) => {
    assert.equal(pts[2 * i].resortId, r.id);
    assert.equal(pts[2 * i].role, "top");
    assert.equal(pts[2 * i + 1].role, "base");
    assert.ok(r.top.elevation > r.base.elevation, `${r.name}: vrchol musí byť vyššie ako dolná stanica`);
    assert.equal((r as { mid?: unknown }).mid, undefined, `${r.name}: stredná stanica sa od kroku 14 nepýta`);
  });
  const url = new URL(horizonUrl(cfg, "short", DAY));
  assert.equal(url.searchParams.get("elevation"), pts.map((p) => p.elevation).join(","));
  assert.equal(url.searchParams.get("latitude")!.split(",").length, pts.length);
  assert.equal(url.searchParams.get("models"), cfg.horizons.short.model);
  assert.equal(url.searchParams.get("timeformat"), "unixtime");
  // Every horizon asks for snow depth (step 8); the deterministic ones also for low cloud and humidity
  // (step 6) and, for the weather table, total cloud and 10 m wind (step 11a). ICON-D2 carries its own
  // pressure levels; the 9 km IFS asks its 0.25° product for them in a second request. Only the IFS
  // request asks for the visibility (step 13): ICON-D2 has none on Open-Meteo.
  const det = "temperature_2m,precipitation,wind_gusts_10m,sunshine_duration,snow_depth,cloud_cover_low,relative_humidity_2m";
  assert.equal(url.searchParams.get("hourly"), `${det},cloud_cover,wind_speed_10m,visibility`);
  // The levels' wind is not asked for (step 16): the mean wind is the cell's 10 m wind, like the gust.
  const levels = (hPa: number[]) => hPa.flatMap((l) => [`cloud_cover_${l}hPa`, `geopotential_height_${l}hPa`]).join(",");
  assert.equal(new URL(horizonUrl(cfg, "now", DAY)).searchParams.get("hourly"), `${det},cloud_cover,wind_speed_10m,${levels([900, 850, 800, 700])}`);
  assert.equal(levelsUrl(cfg, "now", DAY), null);
  assert.equal(levelsUrl(cfg, "long", DAY), null);
  const lev = new URL(levelsUrl(cfg, "short", DAY)!);
  assert.equal(lev.searchParams.get("models"), "ecmwf_ifs025");
  assert.equal(lev.searchParams.get("hourly"), levels([925, 850, 700]));
  for (const k of ["latitude", "longitude", "start_date", "end_date", "timezone", "timeformat"]) assert.equal(lev.searchParams.get(k), url.searchParams.get(k), k);
  assert.equal(new URL(horizonUrl(cfg, "long", DAY)).searchParams.get("hourly"), "temperature_2m,precipitation,wind_gusts_10m,sunshine_duration,snow_depth");
  assert.match(horizonUrl(cfg, "long", DAY), /^https:\/\/ensemble-api\.open-meteo\.com\/v1\/ensemble\?/);
  assert.match(metaUrl(cfg, "long"), /^https:\/\/ensemble-api\.open-meteo\.com\/data\/ecmwf_ifs025_ensemble\//);
  assert.match(metaUrl(cfg, "now"), /^https:\/\/api\.open-meteo\.com\/data\/dwd_icon_d2\//);
});

test("deterministické horizonty siahajú 72 h pred otvorenie, ansámbel nie; všetky o deň za koniec", () => {
  // One day past the last shown day: end_date stops at 23:00, the closing midnight stamp is the next day's.
  assert.deepEqual(requestDates(cfg, "now", DAY), { startDate: addDays(DAY, -3), endDate: addDays(DAY, 1) });
  assert.deepEqual(requestDates(cfg, "short", DAY), { startDate: addDays(DAY, -3), endDate: addDays(DAY, 5) });
  assert.deepEqual(requestDates(cfg, "long", DAY), { startDate: DAY, endDate: addDays(DAY, 10) });
});

test("lyžiarsky deň sú značky 10:00 až 16:00; 9:00 a 17:00 sa nerátajú", () => {
  const rainAt = (h: number) => judge((p, _m, t) => (t === at(h) ? { temp: 5, precip: 5 } : {}));
  assert.equal(rainAt(cfg.liftOpenHour).status, "good");
  assert.equal(rainAt(cfg.liftOpenHour + 1).status, "bad");
  assert.equal(rainAt(cfg.liftCloseHour).status, "bad");
  assert.equal(rainAt(cfg.liftCloseHour + 1).status, "good");
});

test("dážď alebo sneh rozhoduje teplota stanice: presne 1 °C je ešte sneh", () => {
  const at1 = judge((p, _m, t) => (t === at(12) ? { temp: cfg.rules.snowMaxTempC, precip: 3 } : {}));
  assert.equal(at1.rainBaseMm, 0);
  assert.equal(at1.status, "good");
  const warmer = judge((p, _m, t) => (t === at(12) ? { temp: cfg.rules.snowMaxTempC + 0.1, precip: 3 } : {}));
  assert.equal(warmer.rainBaseMm, 3);
  assert.equal(warmer.status, "bad");
});

test("dážď dole: 1 mm je zlé, 0,2 mm ujde, 0,19 mm je dobré; vrchol sa spomenie, keď prší aj tam", () => {
  const rain = (mm: number, topToo = false) =>
    judge((p, _m, t) => (t === at(12) ? { temp: p === BASE || topToo ? 4 : -2, precip: mm } : {}));
  assert.equal(rain(cfg.rules.rainBadMm).status, "bad");
  assert.match(rain(cfg.rules.rainBadMm).reasons[0], /^dážď dole/);
  assert.match(rain(cfg.rules.rainBadMm, true).reasons[0], /^dážď aj na vrchole/);
  assert.equal(rain(cfg.rules.rainFairMm).status, "fair");
  assert.equal(rain(0.19).status, "good");
});

test("nárazy na vrchole: nad 60 km/h zlé, nad 40 ujde, presne na hranici nie", () => {
  const gust = (kmh: number) => judge((p, _m, t) => (p === TOP && t === at(13) ? { gust: kmh } : {}));
  assert.equal(gust(cfg.rules.gustBadKmh).status, "fair");
  assert.equal(gust(cfg.rules.gustBadKmh + 1).status, "bad");
  assert.equal(gust(cfg.rules.gustFairKmh).status, "good");
  assert.equal(gust(cfg.rules.gustFairKmh + 1).status, "fair");
  assert.equal(gust(cfg.rules.gustBadKmh + 1).maxGustKmh, cfg.rules.gustBadKmh + 1);
});

test("mäkký sneh: aspoň polovica hodín dole nad 3 °C; presne 3 °C sa neráta", () => {
  const warmHours = (n: number, temp = cfg.rules.softSnowTempC + 0.5) =>
    judge((p, _m, t) => (p === BASE && t > at(cfg.liftOpenHour) && t <= at(cfg.liftOpenHour + n) ? { temp } : {}));
  const liftHours = cfg.liftCloseHour - cfg.liftOpenHour;
  assert.equal(warmHours(Math.ceil(liftHours * cfg.rules.softSnowShare)).status, "fair");
  assert.equal(warmHours(Math.ceil(liftHours * cfg.rules.softSnowShare) - 1).status, "good");
  assert.equal(warmHours(liftHours, cfg.rules.softSnowTempC).status, "good");
});

test("menej ako hodina slnka je horšia viditeľnosť, nie zlý deň", () => {
  const sun = (seconds: number) => judge(() => ({ sun: seconds / (cfg.liftCloseHour - cfg.liftOpenHour) }));
  assert.equal(sun(3599).status, "fair");
  assert.equal(sun(3600).status, "good");
  assert.equal(sun(0).reasons.join(), "zamračené, horšia viditeľnosť");
});

test("čerstvý sneh: 72 h pred otvorením a počas dňa; prašan len pridá značku", () => {
  const snowAt = (ms: number, mm: number) => judge((p, _m, t) => (p === TOP && t === ms ? { precip: mm } : {}));
  const tenCm = cfg.rules.powderCm / cfg.rules.snowCmPerMm;
  const inside = snowAt(at(cfg.liftOpenHour) - 71 * HOUR_MS, tenCm);
  assert.equal(inside.freshSnowCm, cfg.rules.powderCm);
  assert.equal(inside.powder, true);
  assert.equal(inside.status, "good");
  assert.equal(snowAt(at(cfg.liftOpenHour) - 72 * HOUR_MS, tenCm).freshSnowCm, 0);
  assert.equal(snowAt(at(12), tenCm - 1).powder, false);
});

test("chýbajúca minulosť nechá čerstvý sneh prázdny, ale verdikt dňa vypočíta", () => {
  const v = judge(() => ({}), DAY);
  assert.equal(v.freshSnowCm, null);
  assert.equal(v.powder, false);
  assert.equal(v.status, "good");
});

test("chýbajúca hodnota počas prevádzky robí verdikt neznámym, nie lepším", () => {
  for (const field of ["temp", "precip", "gust", "sun"] as const) {
    const v = judge((p, _m, t) => (p === TOP && t === at(14) ? { [field]: null } : {}));
    assert.equal(v.status, null, field);
  }
  assert.equal(judge((p, _m, t) => (p === BASE && t === at(14) ? { precip: null } : {})).status, null);
  // A gap outside the lift hours changes nothing.
  assert.equal(judge((p, _m, t) => (p === TOP && t === at(20) ? { gust: null } : {})).status, "good");
});

test("ansámbel: percentá z očakávaného počtu členov, sneh ako p10-p50-p90", () => {
  const expected = cfg.horizons.long.expectedMembers;
  // Members 0-19 get a windy day (bad), 20-29 a breezy one (fair), the rest stay nice. Every member
  // m gets m tenths of a millimetre of snow at the top at 03:00.
  const fill: Fill = (p, m, t) => ({
    ...(p === TOP && t === at(13) ? { gust: m < 20 ? 80 : m < 30 ? 50 : 10 } : {}),
    ...(p === TOP && t === at(3) ? { precip: m / 10 } : {}),
  });
  const points = parsePoints(response(DAY, addDays(DAY, 1), fill, expected), "test");
  const day = summarizeEnsemble(points, cfg, [DAY])[0].days[0];
  assert.equal(day.reason, null);
  assert.equal(day.badPct, Math.round((100 * 20) / expected));
  assert.equal(day.fairPct, Math.round((100 * 10) / expected));
  assert.equal(day.goodPct, Math.round((100 * 21) / expected));
  const snows = Array.from({ length: expected }, (_, m) => (m / 10) * cfg.rules.snowCmPerMm).sort((a, b) => a - b);
  assert.deepEqual(day.snowCm, { p10: percentile(snows, 0.1), p50: percentile(snows, 0.5), p90: percentile(snows, 0.9) });
  // 8 bad, 8 fair, 35 good members: rounded one by one that showed 16 + 16 + 69 = 101 %.
  const odd: Fill = (p, m, t) => (p === TOP && t === at(13) ? { gust: m < 8 ? 80 : m < 16 ? 50 : 10 } : {});
  const oddDay = summarizeEnsemble(parsePoints(response(DAY, addDays(DAY, 1), odd, expected), "test"), cfg, [DAY])[0].days[0];
  assert.deepEqual([oddDay.goodPct, oddDay.fairPct, oddDay.badPct], [69, 15, 16]);
});

test("neúplný ansámbel ani člen s medzerou sa nevydávajú za celok", () => {
  const expected = cfg.horizons.long.expectedMembers;
  const short = parsePoints(response(DAY, DAY, () => ({}), expected - 1), "test");
  assert.equal(summarizeEnsemble(short, cfg, [DAY])[0].days[0].reason, "members");
  const gap = parsePoints(response(DAY, DAY, (p, m, t) => (m === 7 && t === at(12) ? { temp: null } : {}), expected), "test");
  const day = summarizeEnsemble(gap, cfg, [DAY])[0].days[0];
  assert.equal(day.reason, "horizon");
  assert.equal(day.goodPct, null);
});

test("odpoveď: zoznam aj jeden bod, jednotky sa overujú, chyba API sa hlási", () => {
  const list = response(DAY, DAY);
  assert.equal(parsePoints(list, "t").length, list.length);
  assert.equal(parsePoints(list[0], "t").length, 1);
  assert.deepEqual(parsePoints(list, "t")[0].members.map((m) => m.key), ["control"]);
  const ens = parsePoints(response(DAY, DAY, () => ({}), 3), "t")[0].members.map((m) => m.key);
  assert.deepEqual(ens, ["control", "member01", "member02"]);
  const bad = response(DAY, DAY);
  bad[0].hourly_units.wind_gusts_10m = "m/s";
  assert.throws(() => parsePoints(bad, "t"), /m\/s/);
  assert.throws(() => parsePoints({ error: true, reason: "Parameter X" }, "t"), /Parameter X/);
});

test("čas behu modelu: nový beh, kým siaha dosť ďaleko, inak predchádzajúci", () => {
  const meta = { last_run_initialisation_time: 1_000_000, data_end_time: 2_000_000, update_interval_seconds: 21_600 };
  assert.equal(resolveRun(meta, 2_000_000 * 1000), 1_000_000 * 1000);
  assert.equal(resolveRun(meta, 2_000_001 * 1000), (1_000_000 - 21_600) * 1000);
  assert.equal(resolveRun(null, 0), null);
  assert.equal(resolveRun({ last_run_initialisation_time: 1 }, 0), null);
});

test("snímka sa poskladá zo všetkých troch horizontov a sedí s konfiguráciou", () => {
  const fetchedAtMs = at(10);
  // Exactly the ranges the real requests ask for.
  const range = (key: "now" | "short" | "long") => requestDates(cfg, key, DAY);
  const responses = {
    now: { data: response(range("now").startDate, range("now").endDate), meta: null },
    short: { data: response(range("short").startDate, range("short").endDate), meta: null },
    long: { data: response(range("long").startDate, range("long").endDate, () => ({}), cfg.horizons.long.expectedMembers), meta: null },
  };
  const snap = buildSkiSnapshot(responses, cfg, fetchedAtMs);
  assert.equal(snap.firstDate, DAY);
  assert.deepEqual(snap.horizons.now.dates, [DAY]);
  for (const key of ["now", "short", "long"] as const) {
    const h = snap.horizons[key];
    assert.equal(h.resorts.length, cfg.resorts.length);
    assert.equal(h.dates.length, cfg.horizons[key].days);
    assert.deepEqual(h.resorts.map((r) => r.id), cfg.resorts.map((r) => r.id));
  }
  const nowDay = snap.horizons.now.resorts[0].days[0] as { status: string; freshSnowCm: number | null };
  assert.equal(nowDay.status, "good");
  assert.equal(nowDay.freshSnowCm, 0);
  // Both deterministic horizons carry the chart's hourly lines; the old per-day table and hourly block are gone.
  for (const key of ["now", "short"] as const) {
    const r0 = snap.horizons[key].resorts[0] as { liftHourly: { timesMs: number[] }; hourly?: unknown; days: { levels?: unknown }[] };
    assert.equal(localDateOf(r0.liftHourly.timesMs[0], tz), addDays(DAY, -1));
    assert.equal(r0.hourly, undefined);
    assert.equal(r0.days[0].levels, undefined);
  }
  const longDays = snap.horizons.long.resorts[0].days as { goodPct: number; snowCm: object | null }[];
  assert.equal(longDays[0].goodPct, 100);
  // The last shown day's whole-day snow needs the midnight stamp after it.
  assert.deepEqual(longDays[longDays.length - 1].snowCm, { p10: 0, p50: 0, p90: 0 });
});

test("ski-core.js sa dá vložiť do stránky: žiadne importy", () => {
  const src = readFileSync(fileURLToPath(new URL("./ski-core.js", import.meta.url)), "utf8");
  assert.doesNotMatch(src, /^\s*import\s/m);
  assert.doesNotMatch(src, /\brequire\(/);
});

test("strediská majú odkazy na snehovú správu a webkameru", () => {
  for (const r of cfg.resorts) {
    assert.match(r.links.snowReport, /^https:\/\//, r.name);
    assert.match(r.links.webcam, /^https:\/\//, r.name);
  }
});

// ---------------------------------------------------------------------------
// POWDER_SNEH
// ---------------------------------------------------------------------------

const IFS_LAW = cfg.powder.laws.ecmwf_ifs;

/** The short horizon's first resort on DAY from a response built with `fill`, run metadata optional. */
function shortDay(fill: Fill, meta: object | null = null, fetchedAtMs = at(10)) {
  const range = requestDates(cfg, "short", DAY);
  const points = parsePoints(response(range.startDate, range.endDate, fill), "test");
  const idx = new Map(points[0].timesMs.map((t, i) => [t, i] as const));
  const snap = buildSkiSnapshot({ now: { data: response(requestDates(cfg, "now", DAY).startDate, requestDates(cfg, "now", DAY).endDate, fill), meta: null }, short: { data: response(range.startDate, range.endDate, fill), meta }, long: { data: response(DAY, addDays(DAY, 10), fill, cfg.horizons.long.expectedMembers), meta: null } }, cfg, fetchedAtMs);
  void idx;
  return snap.horizons.short.resorts[0].days[0] as { powderSnow: { forecastCm: number; leadH: number; probability: number; medianCm: number; p90Cm: number } | null };
}

test("POWDER_SNEH: okno je D−1 09:00 → D 09:00 na vrchole, hranice presne", () => {
  const w = powderWindow(DAY, cfg);
  assert.equal(w.startMs, at(cfg.powder.windowHour, addDays(DAY, -1)));
  assert.equal(w.endMs, at(cfg.powder.windowHour, DAY));
  const snowAt = (ms: number) => shortDay((p, _m, t) => (p === TOP && t === ms ? { precip: 10 } : {})).powderSnow!.forecastCm;
  // Stamps are "preceding hour": the 09:00 stamp of D−1 belongs to 08:00-09:00 and is outside, 10:00 inside; 09:00 on D inside, 10:00 outside.
  assert.equal(snowAt(w.startMs), 0);
  assert.equal(snowAt(w.startMs + HOUR_MS), 7);
  assert.equal(snowAt(w.endMs), 7);
  assert.equal(snowAt(w.endMs + HOUR_MS), 0);
  // Rain (above 1 °C) is not snow, a gap makes the whole thing unknown.
  assert.equal(shortDay((p, _m, t) => (p === TOP && t === w.endMs ? { precip: 10, temp: 2 } : {})).powderSnow!.forecastCm, 0);
  assert.equal(shortDay((p, _m, t) => (p === TOP && t === w.endMs ? { precip: null } : {})).powderSnow, null);
});

test("POWDER_SNEH: pravdepodobnosť rastie s úhrnom, klesá s predstihom, zákon sa oreže na fitovaný rozsah", () => {
  const p23 = powderLawAt(IFS_LAW, 23);
  const prob = (x: number, p = p23) => powderProbAtLeast(x, cfg.powder.thresholdCm, p);
  assert.ok(prob(0) < 0.001, String(prob(0)));
  assert.ok(prob(5) < prob(10) && prob(10) < prob(20) && prob(20) < prob(30));
  // The numbers METODIKA §4.1 quotes for the IFS law.
  assert.ok(Math.abs(prob(20) - 0.54) < 0.02, String(prob(20)));
  assert.ok(Math.abs(prob(20, powderLawAt(IFS_LAW, 71)) - 0.41) < 0.02);
  assert.ok(Math.abs(prob(20, powderLawAt(IFS_LAW, 131)) - 0.27) < 0.02);
  assert.deepEqual(powderLawAt(IFS_LAW, 200), powderLawAt(IFS_LAW, IFS_LAW.maxLeadH));
  assert.deepEqual(powderLawAt(IFS_LAW, -3), powderLawAt(IFS_LAW, 0));
  // Median of a 20 cm forecast is near 20 cm a day ahead and lower five days ahead; p90 above the median.
  const med23 = powderQuantileCm(20, 0.5, p23);
  assert.ok(med23 > 14 && med23 < 22, String(med23));
  assert.ok(powderQuantileCm(20, 0.5, powderLawAt(IFS_LAW, 131)) < med23);
  assert.ok(powderQuantileCm(20, 0.9, p23) > med23);
  assert.equal(powderQuantileCm(0, 0.5, p23), 0);
});

test("POWDER_SNEH: predstih z času behu a oneskorenia zverejnenia, bez metadát z času načítania", () => {
  assert.equal(publishedAtMs(1_000 * HOUR_MS, 5_000 * HOUR_MS, 7), 1_007 * HOUR_MS);
  assert.equal(publishedAtMs(null, 5_000 * HOUR_MS, 7), 5_000 * HOUR_MS);
  const endMs = powderWindow(DAY, cfg).endMs;
  // A run initialised 30 h before the window end, published 7 h later: lead 23 h.
  const init = (endMs - 30 * HOUR_MS) / 1000;
  const meta = { last_run_initialisation_time: init, data_end_time: init + 240 * 3600, update_interval_seconds: 21_600 };
  const day = shortDay((p, _m, t) => (p === TOP && t === endMs ? { precip: 20 } : {}), meta);
  assert.equal(day.powderSnow!.leadH, 30 - cfg.powder.publishDelayH.ecmwf_ifs);
  assert.equal(day.powderSnow!.forecastCm, 14);
  // Without metadata the fetch time (10:00 on DAY, an hour after the window closed) stands in.
  assert.equal(shortDay(() => ({}), null, at(10)).powderSnow!.leadH, -1);
});

test("POWDER_SNEH: stupeň podľa poradia dňa, značka ALERT od prahu p* = 1 / (N + 1)", () => {
  assert.equal(powderStage(0, cfg), "alert");
  assert.equal(powderStage(1, cfg), "alert");
  assert.equal(powderStage(2, cfg), "pozor");
  assert.equal(powderStage(3, cfg), "pozor");
  assert.equal(powderStage(4, cfg), "vyhlad");
  assert.equal(powderStage(9, cfg), "vyhlad");
  assert.equal(powderStage(10, cfg), null);
  assert.ok(Math.abs(cfg.powder.alert.minProb - 1 / (cfg.powder.alert.costRatioN + 1)) < 1e-9);
  // A dry window is never flagged; a 40 mm cold night (28 cm) a day ahead is; the flag is exactly probability >= p*.
  const w = powderWindow(DAY, cfg);
  const init = (w.endMs - 30 * HOUR_MS) / 1000;
  const meta = { last_run_initialisation_time: init, data_end_time: init + 240 * 3600, update_interval_seconds: 21_600 };
  const dry = shortDay(() => ({}), meta).powderSnow!;
  assert.equal(dry.alert, false);
  assert.equal(dry.stage, "alert");
  for (const mm of [5, 12, 20, 40]) {
    const d = shortDay((p, _m, t) => (p === TOP && t === w.endMs ? { precip: mm } : {}), meta).powderSnow!;
    assert.equal(d.alert, d.probability >= cfg.powder.alert.minProb, `${mm} mm`);
  }
  assert.equal(shortDay((p, _m, t) => (p === TOP && t === w.endMs ? { precip: 40 } : {}), meta).powderSnow!.alert, true);
  // The third and fourth day of the short horizon are POZOR, the fifth VÝHĽAD.
  const snap = snapshotFor();
  const stages = (snap.horizons.short.resorts[0].days as { powderSnow: { stage: string } }[]).map((d) => d.powderSnow.stage);
  assert.deepEqual(stages, ["alert", "alert", "pozor", "pozor", "vyhlad"]);
});

test("snímka: powderSnow na deterministických dňoch, ansámbel bez zákona, konfigurácia sedí s fitom", () => {
  const snap = snapshotFor();
  assert.equal(snap.version, 15);
  assert.equal(SKI_SNAPSHOT_VERSION, 15);
  assert.equal(snap.horizons.short.powderLaw, "ecmwf_ifs");
  assert.equal(snap.horizons.now.powderLaw, "icon_d2");
  assert.equal(snap.horizons.long.powderLaw, null);
  for (const key of ["now", "short"] as const) {
    for (const r of snap.horizons[key].resorts) for (const d of r.days as { powderSnow: { probability: number } | null }[]) assert.ok(d.powderSnow && d.powderSnow.probability >= 0 && d.powderSnow.probability <= 1);
  }
  for (const d of snap.horizons.long.resorts[0].days as { powderSnow?: unknown }[]) assert.equal(d.powderSnow, undefined);
  const fitted = JSON.parse(readFileSync(join(REPO_ROOT, "data", "model", "powder-model.json"), "utf8"));
  assert.deepEqual(cfg.powder.laws.ecmwf_ifs, fitted.sources.ecmwf_ifs.law);
  assert.deepEqual(cfg.powder.laws.icon_d2, fitted.sources.icon_d2.law);
  assert.equal(cfg.powder.thresholdCm, fitted.event.thresholdCm);
  assert.equal(cfg.powder.thresholdCm, fitted.event.continuousThresholdCm);
  assert.equal(cfg.rules.snowMaxTempC, fitted.physics.phaseMidC);
  assert.equal(cfg.rules.snowCmPerMm, fitted.physics.slr0 / 10);
});

test("podiely dňa: zlé zo súčinu, dobré z kalibrovaného súčinu, mäkký sneh dole dobré vynuluje, súčet 100", () => {
  type Day = { status: string | null; softSnow: boolean; goodPct: number | null; fairPct: number | null; badPct: number | null; quality: { good: number; rainBad: number; gustBad: number } | null };
  const day = (fill: Fill, key: "now" | "short" = "short") => snapshotFor(fill).horizons[key].resorts[0].days[0] as Day;
  const nice = day(() => ({}));
  assert.ok(nice.goodPct! >= 70 && nice.badPct! <= 5, JSON.stringify(nice));
  assert.equal(nice.goodPct! + nice.fairPct! + nice.badPct!, 100);
  assert.equal(nice.goodPct, Math.round(nice.quality!.good * 100));
  assert.equal(nice.badPct, Math.round((1 - (1 - nice.quality!.rainBad) * (1 - nice.quality!.gustBad)) * 100));
  // Rain at the base all lift day: a bad day, in both models.
  const rainy = day((p, _m, t) => (p === BASE && t >= at(10) && t <= at(16) ? { temp: 5, precip: 3 } : {}));
  assert.ok(rainy.badPct! >= 80 && rainy.goodPct! <= 5, JSON.stringify(rainy));
  assert.ok(day((p, _m, t) => (p === BASE && t >= at(10) && t <= at(16) ? { temp: 5, precip: 3 } : {}), "now").badPct! >= 80);
  // A warm valley (soft snow) is at best "fair": the good share is zero, the bad share stays small.
  const soft = day((p) => (p === BASE ? { temp: 6 } : {}));
  assert.equal(soft.status, "fair");
  assert.equal(soft.softSnow, true);
  assert.equal(soft.goodPct, 0);
  assert.ok(soft.badPct! <= 5 && soft.fairPct === 100 - soft.badPct!);
  assert.equal(nice.softSnow, false);
  // No verdict, no shares.
  const gap = day((p, _m, t) => (p === TOP && t === at(12) ? { gust: null } : {}));
  assert.equal(gap.status, null);
  assert.deepEqual([gap.goodPct, gap.fairPct, gap.badPct], [null, null, null]);
  // The ensemble days keep their member shares.
  const ens = snapshotFor().horizons.long.resorts[0].days[0] as { goodPct: number; expected: number };
  assert.equal(ens.goodPct, 100);
  assert.equal(ens.expected, cfg.horizons.long.expectedMembers);
});

// ---------------------------------------------------------------------------
// Day quality
// ---------------------------------------------------------------------------

/** Resort 0 on DAY in the short horizon (IFS) and now horizon (ICON-D2) from a response built with `fill`. */
function qualityOf(fill: Fill, key: "now" | "short" = "short") {
  const snap = snapshotFor(fill);
  return (snap.horizons[key].resorts[0].days[0] as { quality: ReturnType<typeof dayQuality> }).quality!;
}

test("kvalita dňa: pravdepodobnosti rastú so vstupom, dobrý deň je súčin, krivky sedia s fitom", () => {
  const dry = qualityOf(() => ({}));
  assert.ok(dry.rainBad < 0.02 && dry.rainFair < 0.05, JSON.stringify(dry));
  assert.ok(dry.gustBad < 0.05 && dry.sunLow < 0.1);
  assert.ok(Math.abs(dry.good - (1 - dry.rainFair) * (1 - dry.gustFair) * (1 - dry.sunLow)) < 0.002);
  // Rain at the base during the lift hours raises the rain probabilities, nothing else.
  const wet = qualityOf((p, _m, t) => (p === BASE && t === at(12) ? { temp: 5, precip: 8 } : {}));
  assert.ok(wet.rainBad > 0.5 && wet.rainFair > wet.rainBad, JSON.stringify(wet));
  assert.equal(wet.gustBad, dry.gustBad);
  // A 70 km/h gust at the top: the gust probabilities rise, the good-day probability falls.
  const windy = qualityOf((p, _m, t) => (p === TOP && t === at(13) ? { gust: 70 } : {}));
  assert.ok(windy.gustBad > dry.gustBad && windy.gustFair > 0.5 && windy.good < dry.good);
  // No sun all day: overcast likely.
  const grey = qualityOf(() => ({ sun: 0 }));
  assert.ok(grey.sunLow > 0.5 && grey.sunLow > dry.sunLow);
  const fitted = JSON.parse(readFileSync(join(REPO_ROOT, "data", "quality", "quality-model.json"), "utf8"));
  for (const model of ["ecmwf_ifs", "icon_d2"]) for (const k of ["rainBad", "rainFair", "gustBad", "gustFair", "sunLow", "sunLowCloud"]) {
    assert.deepEqual((cfg.quality.curves[model] as Record<string, { a: number; b: unknown }>)[k], { a: fitted.curves[model][k].a, b: fitted.curves[model][k].b }, `${model} ${k}`);
  }
  assert.deepEqual(cfg.quality.inversion.icon_d2, { a: fitted.inversion.icon_d2.a, b: fitted.inversion.icon_d2.b });
  assert.deepEqual(cfg.quality.snowTemp, fitted.snowTemp);
  assert.equal(curveProb({ a: 0, b: 1 }, 0), 0.5);
  assert.ok(Math.abs(curveProb({ a: 0, b: [1, 1] }, [1, -1]) - 0.5) < 1e-12);
});

test("kvalita dňa: nízka oblačnosť a vlhkosť sa použijú len keď prišli a model má krivku; inverzia len z ICON-D2", () => {
  const withExtras: Fill = () => ({ sun: 1800, cloud: 90, rh: 95 });
  const without: Fill = () => ({ sun: 1800 });
  const d2 = qualityOf(withExtras, "now"), d2plain = qualityOf(without, "now");
  assert.ok(d2.sunLow > d2plain.sunLow, `${d2.sunLow} vs ${d2plain.sunLow}`);
  // Probabilities are stored to three decimals.
  assert.ok(Math.abs(d2.sunLow - curveProb(cfg.quality.curves.icon_d2.sunLowCloud, [7 - 3.5, 0.9, 0.95])) < 1e-3);
  assert.ok(Math.abs(d2plain.sunLow - curveProb(cfg.quality.curves.icon_d2.sunLow, 7 - 3.5)) < 1e-3);
  // Inversion: top 2 °C warmer than the base at 13:00 -> likely from ICON-D2, absent from IFS.
  const inv: Fill = (p, _m, t) => (t === at(13) ? { temp: p === TOP ? -1 : -3 } : {});
  const now = qualityOf(inv, "now"), short = qualityOf(inv, "short");
  assert.equal(now.inversion!.deltaTC, 2);
  assert.ok(now.inversion!.probability > 0.8, String(now.inversion!.probability));
  assert.equal(short.inversion, null);
  assert.ok(qualityOf(() => ({}), "now").inversion!.probability < qualityOf(inv, "now").inversion!.probability);
});

test("kvalita dňa: teplota počas sneženia s korekciou modelu, pásma, náraz v okne; bez snehu žiadne pásmo", () => {
  const w = powderWindow(DAY, cfg);
  // 20 mm at -6 °C in the window at the top: 14 cm of snow at -6 °C; IFS adds its +1 °C bias -> -5 °C, still dry.
  const snowy: Fill = (p, _m, t) => (p === TOP && t === w.endMs ? { precip: 20, temp: -6, gust: 55 } : {});
  const short = qualityOf(snowy, "short"), now = qualityOf(snowy, "now");
  assert.deepEqual(short.snowTemp, { tC: -6 + cfg.quality.snowTemp.biasC.ecmwf_ifs, band: "dry" });
  assert.deepEqual(now.snowTemp, { tC: Math.round((-6 + cfg.quality.snowTemp.biasC.icon_d2) * 10) / 10, band: "dry" });
  assert.equal(short.windowGustKmh, 55);
  const warm = qualityOf((p, _m, t) => (p === TOP && t === w.endMs ? { precip: 20, temp: 0.5 } : {}), "now");
  assert.equal(warm.snowTemp!.band, "wet");
  assert.equal(qualityOf(() => ({}), "short").snowTemp, null);
  // A gap in the window leaves the window parts null but keeps the lift-day probabilities.
  const gap = qualityOf((p, _m, t) => (p === TOP && t === w.startMs + HOUR_MS ? { gust: null } : {}), "short");
  assert.equal(gap.windowGustKmh, null);
  assert.ok(gap.rainBad >= 0);
});

// ---------------------------------------------------------------------------
// The page
// ---------------------------------------------------------------------------

type HorizonKey = "now" | "short" | "long";
/** A whole snapshot as the generator would build it at 10:00 on `day`, every horizon from `fill` unless `perHorizon` names its own; without a bulletin unless one is given. */
function snapshotFor(fill: Fill = () => ({}), fetchedAtMs?: number, day = DAY, perHorizon: Partial<Record<HorizonKey, Fill>> = {}, avalanche: Avalanche | null = null, operations: Operations = null) {
  const range = (key: HorizonKey) => requestDates(cfg, key, day);
  const data = (key: HorizonKey, members = 1) => response(range(key).startDate, range(key).endDate, perHorizon[key] ?? fill, members);
  return buildSkiSnapshot(
    {
      now: { data: data("now"), meta: null },
      short: { data: data("short"), meta: null },
      long: { data: data("long", cfg.horizons.long.expectedMembers), meta: null },
    },
    cfg,
    fetchedAtMs ?? at(10, day),
    avalanche,
    operations
  );
}

type Cover = { topCm: number; probability: number } | null;
const coverOf = (snap: ReturnType<typeof snapshotFor>, key: HorizonKey, dayIndex = 0, resort = 0) => (snap.horizons[key].resorts[resort].days[dayIndex] as { snowCover: Cover }).snowCover;

test("snehová pokrývka: ICON-D2 priamo, ostatné horizonty od jej úrovne plus vlastná zmena; bez hodnoty nič", () => {
  assert.equal(coverOf(snapshotFor(), "now"), null);
  assert.equal(coverOf(snapshotFor(), "long", 3), null);
  // Bare ground in every model: no cover anywhere.
  const bare = snapshotFor(() => ({ depth: 0 }));
  assert.deepEqual(coverOf(bare, "now"), { topCm: 0, probability: 0.001 });
  assert.ok(coverOf(bare, "short", 2)!.probability < 0.01 && coverOf(bare, "long", 5)!.probability < 0.01);
  // ICON-D2 sees 0.4 m; IFS carries 0.9 m rising to 1.1 m on D+2: its level is ignored, its change counts.
  const curve = cfg.cover.curves.icon_d2;
  const p = (cm: number) => 1 / (1 + Math.exp(-(curve.a + curve.b * Math.sqrt(cm))));
  const anchored = snapshotFor(() => ({ depth: 0.4 }), undefined, DAY, {
    short: (_p, _m, t) => ({ depth: t >= at(0, addDays(DAY, 2)) ? 1.1 : 0.9 }),
    long: (_p, m, t) => ({ depth: t >= at(0, addDays(DAY, 5)) ? 0.1 + 0.3 * (m % 2) : 0.1 }),
  });
  assert.deepEqual(coverOf(anchored, "now"), { topCm: 40, probability: Math.round(p(40) * 1000) / 1000 });
  assert.deepEqual(coverOf(anchored, "short", 0), { topCm: 40, probability: Math.round(p(40) * 1000) / 1000 });
  assert.deepEqual(coverOf(anchored, "short", 2), { topCm: 60, probability: Math.round(p(60) * 1000) / 1000 });
  // Ensemble: 26 members keep the level, 25 gain 30 cm -> median 40 cm, mean probability between.
  const ens = coverOf(anchored, "long", 5)!;
  assert.equal(ens.topCm, 40);
  assert.ok(ens.probability > p(40) && ens.probability < p(70), String(ens.probability));
  // A missing ICON-D2 depth at the opening hour: no anchor, so nothing is gated - never a silent "no snow".
  const gap = snapshotFor(() => ({ depth: 0.4 }), undefined, DAY, { now: (p, _m, t) => ({ depth: p === TOP && t === at(9) ? null : 0.4 }) });
  assert.equal(coverOf(gap, "now"), null);
  assert.equal(coverOf(gap, "short", 1), null);
});

test("snehová pokrývka: krivka na stránke je kópia fitu z data/cover/cover-model.json", () => {
  const fitted = JSON.parse(readFileSync(join(REPO_ROOT, "data", "cover", "cover-model.json"), "utf8"));
  assert.equal(cfg.cover.version, fitted.version);
  assert.equal(cfg.cover.coverCm, fitted.coverCm);
  assert.deepEqual(Object.keys(cfg.cover.curves), [cfg.cover.anchor]);
  assert.deepEqual(cfg.cover.curves.icon_d2, { a: fitted.curves.icon_d2.a, b: fitted.curves.icon_d2.b });
});

test("výhľad: posledný deň bez hodín prevádzky sa vypustí, medzera uprostred ostane medzerou", () => {
  const last = addDays(DAY, cfg.horizons.long.days - 1);
  const trimmed = snapshotFor(() => ({}), undefined, DAY, { long: (_p, _m, t) => (t >= at(10, last) ? { temp: null } : {}) });
  assert.equal(trimmed.horizons.long.dates.length, cfg.horizons.long.days - 1);
  assert.equal(trimmed.horizons.long.resorts[0].days.length, cfg.horizons.long.days - 1);
  assert.equal(trimmed.horizons.short.dates.length, cfg.horizons.short.days);
  const mid = addDays(DAY, 4);
  const holed = snapshotFor(() => ({}), undefined, DAY, { long: (_p, _m, t) => (t === at(12, mid) ? { temp: null } : {}) });
  assert.equal(holed.horizons.long.dates.length, cfg.horizons.long.days);
  assert.equal((holed.horizons.long.resorts[0].days[4] as { reason: string | null }).reason, "horizon");
});

const REPO_ROOT = fileURLToPath(new URL("../", import.meta.url));

/** Only the rendered content - the page also inlines the client code, whose source contains the
 * very class names a whole-page regex would count. */
function mainOf(html: string): string {
  return html.match(/<main id="sk-main">([\s\S]*?)<\/main>/)![1];
}

// ---------------------------------------------------------------------------
// The avalanche bulletin (step 9)
// ---------------------------------------------------------------------------

type Avalanche = ReturnType<typeof parseAvalanche>;
type Rating = { level: number; period: string; lower: string | null; upper: string | null };
type Entry = { regionId: string; regionName: string; ratings: Rating[]; maxLevel: number | null; noSnow: boolean; tendency: string | null } | null;

/** Real Kärnten bulletins of the 2025/26 season (CAAML v6, German, avalanche.report), cut to the
 * bulletins that name the resorts' regions; dates chosen for the shapes they carry. */
function bulletin(date: string): unknown {
  return JSON.parse(readFileSync(new URL(`./fixtures/avalanche/${date}_AT-02_de.json`, import.meta.url), "utf8"));
}

/** One bulletin for all four regions as a regular winter edition: out at 17:00 the evening before
 * `date`, valid until 17:00 on it. */
function bulletinFor(date: string, mainValue = "moderate") {
  const from = `${addDays(date, -1)}T16:00:00Z`;
  return { bulletins: [{ regions: cfg.resorts.map((r) => ({ regionID: r.avalancheRegion, name: "R" })), dangerRatings: [{ mainValue, validTimePeriod: "all_day" }], publicationTime: from, validTime: { startTime: from, endTime: `${date}T16:00:00Z` } }] };
}
const entry = (ava: Avalanche, id: string): Entry => ava.resorts[id] as Entry;

test("lavíny: adresa správy podľa dňa; najprv deň lanoviek, potom deň pred ním, nič staršie", () => {
  assert.equal(avalancheUrl(cfg, "2026-02-10"), "https://static.avalanche.report/bulletins/2026-02-10/2026-02-10_AT-02_de_CAAMLv6.json");
  assert.deepEqual(avalancheDates("2027-01-01"), ["2027-01-01", "2026-12-31"]);
  for (const r of cfg.resorts) assert.match(r.avalancheRegion, /^AT-02-\d\d(-\d\d)?$/, r.name);
});

test("lavíny: stupne regiónu hornej stanice s výškou, denným chodom a tendenciou; región bez správy je null", () => {
  // 10 Feb 2026, evening edition, two bulletins: Nockberge considerable above 1800 m, Gurktal moderate above 1900 m.
  const feb = parseAvalanche(bulletin("2026-02-10"), cfg, "2026-02-10");
  assert.equal(feb.date, "2026-02-10");
  assert.equal(feb.pageUrl, "https://lawinen.report/bulletin/2026-02-10");
  assert.equal(feb.publishedAtMs, Date.parse("2026-02-09T16:00:00Z"));
  assert.equal(feb.validFromMs, Date.parse("2026-02-09T16:00:00Z"));
  assert.equal(feb.validToMs, Date.parse("2026-02-10T16:00:00Z"));
  assert.deepEqual(entry(feb, "falkert"), {
    regionId: "AT-02-04-01",
    regionName: "Nockberge Mitte",
    ratings: [
      { level: 1, period: "all_day", lower: null, upper: "1800" },
      { level: 3, period: "all_day", lower: "1800", upper: null },
    ],
    maxLevel: 3,
    noSnow: false,
    tendency: "steady",
  });
  assert.equal(entry(feb, "turracher-hoehe")!.regionId, "AT-02-04-01");
  assert.equal(entry(feb, "bad-kleinkirchheim")!.regionName, "Nockberge Süd");
  assert.equal(entry(feb, "hochrindl")!.maxLevel, 2);
  assert.deepEqual(entry(feb, "hochrindl")!.ratings.map((r) => [r.level, r.lower ?? r.upper]), [[1, "1900"], [2, "1900"]]);
  // 25 Jan 2026, the 08:00 update: one bulletin for all three regions, rising in the afternoon above the treeline.
  const jan = parseAvalanche(bulletin("2026-01-25"), cfg, "2026-01-25");
  assert.equal(jan.publishedAtMs, Date.parse("2026-01-25T07:00:00Z"));
  assert.deepEqual(entry(jan, "hochrindl")!.ratings, [
    { level: 1, period: "earlier", lower: null, upper: null },
    { level: 1, period: "later", lower: null, upper: "treeline" },
    { level: 2, period: "later", lower: "treeline", upper: null },
  ]);
  assert.equal(entry(jan, "hochrindl")!.maxLevel, 2);
  // 20 Apr 2026: only Nockberge Mitte still has a bulletin; summer time moves the validity to 15:00 UTC.
  const apr = parseAvalanche(bulletin("2026-04-20"), cfg, "2026-04-20");
  assert.equal(entry(apr, "falkert")!.tendency, "decreasing");
  assert.equal(entry(apr, "bad-kleinkirchheim"), null);
  assert.equal(entry(apr, "hochrindl"), null);
  assert.equal(apr.validToMs, Date.parse("2026-04-20T15:00:00Z"));
  // 29 Nov 2025, the first joint bulletin of Kärnten in the Euregio system.
  assert.equal(entry(parseAvalanche(bulletin("2025-11-29"), cfg, "2025-11-29"), "turracher-hoehe")!.maxLevel, 1);
  // Values without a level ("no_snow", "no_rating") carry none; a body without bulletins is an error, not a blank.
  const odd = parseAvalanche({ bulletins: [{ regions: [{ regionID: "AT-02-04-01", name: "X" }], dangerRatings: [{ mainValue: "no_snow", validTimePeriod: "all_day" }, { mainValue: "no_rating" }] }] }, cfg, "2027-01-15");
  assert.deepEqual(entry(odd, "falkert"), { regionId: "AT-02-04-01", regionName: "X", ratings: [], maxLevel: null, noSnow: true, tendency: null });
  assert.equal(odd.publishedAtMs, null);
  assert.throws(() => parseAvalanche({ foo: 1 }, cfg, "2027-01-15"), /bez zoznamu/);
});

test("lavíny: snímka nesie správu alebo null; staršia snímka sa odmietne", () => {
  assert.equal(snapshotFor().avalanche, null);
  const feb = parseAvalanche(bulletin("2026-02-10"), cfg, "2026-02-10");
  const snap = snapshotFor(() => ({}), undefined, "2026-02-10", {}, feb);
  assert.equal(snap.version, SKI_SNAPSHOT_VERSION);
  assert.deepEqual(snap.avalanche, feb);
  const dir = mkdtempSync(join(tmpdir(), "ztlzdrf-ski-"));
  const path = join(dir, "ski.json");
  writeFileSync(path, JSON.stringify({ ...snap, version: SKI_SNAPSHOT_VERSION - 1 }));
  assert.equal(readSnapshot(path), null);
});

test("lavíny: generátor berie správu na deň lanoviek, inak včerajšiu, kým platí; 404 je stav, zlyhanie siete necháva stránku bez správy", async () => {
  const real = globalThis.fetch;
  const calls: string[] = [];
  const stub = (handler: (url: string) => Response) => {
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = String(input);
      calls.push(url);
      return handler(url);
    }) as typeof fetch;
  };
  const notFound = () => new Response("", { status: 404, statusText: "Not Found" });
  const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  const lift = "2027-01-15";
  const before = "2027-01-14";
  try {
    // 16:30 the day before: the lift day's edition is not out yet, the day before's runs until 17:00.
    stub((url) => (url.includes(`/${lift}/`) ? notFound() : json(bulletinFor(before))));
    const ava = await fetchAvalanche(cfg, lift, at(16, before) + 30 * 60_000);
    assert.equal(ava!.date, before);
    assert.equal(entry(ava!, "falkert")!.maxLevel, 2);
    assert.deepEqual(calls, [avalancheUrl(cfg, lift), avalancheUrl(cfg, before)]);
    // At 18:00 it has run out and nothing newer came: no bulletin rather than an expired level.
    assert.equal(await fetchAvalanche(cfg, lift, at(18, before)), null);
    // The lift day's own bulletin counts whenever it is there.
    stub(() => json(bulletinFor(lift)));
    assert.equal((await fetchAvalanche(cfg, lift, at(12, lift)))!.date, lift);
    stub(notFound);
    assert.equal(await fetchAvalanche(cfg, lift, at(12, lift)), null);
    stub(() => {
      throw new TypeError("fetch failed");
    });
    assert.equal(await fetchAvalanche(cfg, lift, at(12, lift)), null);
  } finally {
    globalThis.fetch = real;
  }
});

test("lavíny: včerajšia správa platí len do 17:00, nič staršie; potom ju stránka neukáže", () => {
  const lift = "2026-02-10";
  const eve = "2026-02-09";
  const yesterday = parseAvalanche(bulletinFor(eve), cfg, eve);
  assert.equal(avalancheCurrent(null, lift, at(16, eve)), false);
  assert.equal(avalancheCurrent(parseAvalanche(bulletinFor(lift), cfg, lift), lift, at(20, lift)), true, "správa na deň lanoviek platí vždy");
  assert.equal(avalancheCurrent(yesterday, lift, at(16, eve) + 59 * 60_000), true);
  assert.equal(avalancheCurrent(yesterday, lift, at(17, eve)), false);
  assert.equal(avalancheCurrent(parseAvalanche(bulletinFor("2026-02-08"), cfg, "2026-02-08"), lift, at(10, "2026-02-08")), false, "nič staršie ako deň pred dňom lanoviek");
  // The same snapshot drawn at 16:45 shows the level with its end, drawn at 17:30 no level at all.
  const render = clientRender();
  const snap = snapshotFor(() => ({}), at(16, eve) + 30 * 60_000, lift, {}, yesterday);
  assert.match(render.renderSki(snap, at(16, eve) + 45 * 60_000), /<small>správa na \S+ 9\. 2\., platí do dnes 17:00<\/small><\/dd>/);
  const late = render.renderSki(snap, at(17, eve) + 30 * 60_000);
  assert.doesNotMatch(late, /class="sk-lvl/);
  assert.doesNotMatch(late, /lawinen\.report\/bulletin/);
  assert.equal([...late.matchAll(/<small>správa nie je k dispozícii<\/small>/g)].length, cfg.resorts.length);
});

test("stránka: lavínový stupeň ako posledný riadok hlásenia strediska, len stupeň a slovo, s denným chodom, odkaz na správu; bez správy pomlčka s dôvodom", () => {
  const render = clientRender();
  const feb = parseAvalanche(bulletin("2026-02-10"), cfg, "2026-02-10");
  const page = renderSkiPage(snapshotFor(() => ({}), undefined, "2026-02-10", {}, feb));
  const html = mainOf(page);
  // The line under the row said the level a second time; since step 12c its words are in the tile.
  assert.doesNotMatch(html, /class="sk-ava"|lavínové nebezpečenstvo/);
  assert.equal([...html.matchAll(/href="https:\/\/lawinen\.report\/bulletin\/2026-02-10"/g)].length, cfg.resorts.length);
  assert.doesNotMatch(html, /nie je k dispozícii/);
  // The footer names the source and its licence; the explanation under the page is gone (step 15).
  assert.doesNotMatch(html, /<details|Ako čítať|sú stupeň 1 až 5/);
  // One badge per resort in the last row of its table (step 18; a tile of "Počasie teraz" until then);
  // the top and the base station each get their own, under the station's name, only when
  // the bulletin rates their heights differently (step 12b). Bad Kleinkirchheim's base lies below
  // 1800 m and its top above, Falkert sits above 1800 m from its base up, Hochrindl's lifts end below
  // its region's 1900 m. Under the badge the tendency and the region (step 12c).
  const badge = (n: number) => `<b class="sk-lvl sk-lvl${n}">${n}</b>`;
  const AVA_ROW = `<div><dt>Lavíny</dt> `;
  const fact = (value: string) => `${AVA_ROW}<dd>${value}</dd></div></dl>`;
  const avaOf = (block: string) => block.split(`${AVA_ROW}<dd>`)[1].split("</dd>")[0];
  const [bkkTop, bkkBase] = [cfg.resorts[0].top.name, cfg.resorts[0].base.name];
  assert.match(avaOf(resortHtml(html, 0)), new RegExp(`^<span class="sk-lvat">${bkkTop} ${badge(3)}</span> <span class="sk-lvat">${bkkBase} ${badge(1)}</span>$`));
  assert.doesNotMatch(html, /sk-lvat">(hore|dole) /);
  assert.ok(resortHtml(html, 1).includes(fact(`${badge(3)} <span class="sk-lvword">Zvýšené</span>`)));
  assert.ok(resortHtml(html, 3).includes(fact(`${badge(1)} <span class="sk-lvword">Nízke</span>`)));
  assert.equal(html.split(AVA_ROW).length - 1, cfg.resorts.length);
  // The level and its word only (step 18d, the owner): no tendency for the day after, no region's name.
  assert.doesNotMatch(html, /ďalší deň|Nockberge|Gurktaler/);
  assert.match(page, /<a href="https:\/\/lawinenwarndienst\.ktn\.gv\.at\/" target="_blank" rel="noopener">Lawinenwarndienst Kärnten<\/a> v spoločnej správe <a href="https:\/\/lawinen\.report\/" target="_blank" rel="noopener">lawinen\.report<\/a> \(CC BY 4\.0\)/);
  // A daily course: morning, then afternoon with the treeline.
  const jan = parseAvalanche(bulletin("2026-01-25"), cfg, "2026-01-25");
  const janHtml = render.renderSki(snapshotFor(() => ({}), undefined, "2026-01-25", {}, jan), at(10, "2026-01-25"));
  assert.match(janHtml, new RegExp(`<span class="sk-lvat">${bkkTop} <b class="sk-lvl sk-lvl1">1</b><span class="sk-arrow" aria-label="popoludní">→</span><b class="sk-lvl sk-lvl2">2</b></span>`));
  assert.doesNotMatch(janHtml, /ďalší deň/);
  // Spring: a region the bulletin no longer names gets a dash with the reason, the others their level.
  const apr = parseAvalanche(bulletin("2026-04-20"), cfg, "2026-04-20");
  const aprHtml = render.renderSki(snapshotFor(() => ({}), undefined, "2026-04-20", {}, apr), at(10, "2026-04-20"));
  assert.equal([...aprHtml.matchAll(/<dd><span class="sk-none">–<\/span><small>pre túto oblasť správa nevyšla<\/small><\/dd>/g)].length, 2);
  assert.match(aprHtml, /<b class="sk-lvl sk-lvl1">1<\/b> <span class="sk-lvword">Nízke<\/span><\/dd>/);
  // After the lifts close the lift day is tomorrow, whose bulletin is not out before 17:00: today's is shown as such.
  const today = parseAvalanche({ bulletins: [{ regions: cfg.resorts.map((r) => ({ regionID: r.avalancheRegion, name: "R" })), dangerRatings: [{ mainValue: "moderate", validTimePeriod: "all_day" }], publicationTime: "2026-02-08T16:00:00Z", validTime: { startTime: "2026-02-08T16:00:00Z", endTime: "2026-02-09T16:00:00Z" }, tendency: [{ tendencyType: "increasing" }] }] }, cfg, "2026-02-09");
  const evening = at(16, "2026-02-09") + 30 * 60_000;
  const snap = snapshotFor(() => ({}), evening, "2026-02-10", {}, today);
  assert.equal(snap.firstDate, "2026-02-10");
  const lateHtml = render.renderSki(snap, evening);
  assert.match(lateHtml, /<b class="sk-lvl sk-lvl2">2<\/b> <span class="sk-lvword">Mierne<\/span><small>správa na \S+ 9\.\u00a02\., platí do dnes 17:00<\/small><\/dd>/);
  // No bulletin at all: a dash for the avalanche level with the reason, no badge, no bulletin link.
  const none = mainOf(renderSkiPage(snapshotFor()));
  assert.equal(none.split(fact(`<span class="sk-none">–</span><small>správa nie je k dispozícii</small>`)).length - 1, cfg.resorts.length);
  assert.doesNotMatch(none, /class="sk-lvl/);
  assert.doesNotMatch(none, /lawinen\.report\/bulletin/);
});

test("snímka je zastaraná po hodine, po zmene najbližšieho dňa aj po skončení platnosti lavínovej správy", () => {
  const max = cfg.clientRefreshMinutes;
  const morning = snapshotFor();
  assert.equal(snapshotStale(morning, at(10) + 59 * 60_000, max), false);
  assert.equal(snapshotStale(morning, at(11), max), true);
  // Fetched at 15:50: still fresh at 15:59, stale at 16:00 - the next lift day is tomorrow.
  const afternoon = snapshotFor(() => ({}), at(15) + 50 * 60_000);
  assert.equal(snapshotStale(afternoon, at(15) + 59 * 60_000, max), false);
  assert.equal(snapshotStale(afternoon, at(16), max), true);
  // Fetched at 16:30 with the day's own bulletin, tomorrow's not out yet: stale when it runs out at 17:00.
  const evening = snapshotFor(() => ({}), at(16) + 30 * 60_000, addDays(DAY, 1), {}, parseAvalanche(bulletinFor(DAY), cfg, DAY));
  assert.equal(snapshotStale(evening, at(16) + 59 * 60_000, max), false);
  assert.equal(snapshotStale(evening, at(17), max), true);
  // The generator asks the same question with its own 20 minutes.
  assert.equal(snapshotStale(morning, at(10) + 25 * 60_000, cfg.serverMinRefreshMinutes), true);
});

/**
 * The page's real inline bundle booted against a fake document, fetch, clock and timers - the part of
 * the page the prerender never runs: staleness checks, refresh, timeouts.
 */
function bootPage(snapshot: unknown, startMs: number, fetchImpl: (url: string, signal: AbortSignal) => Promise<unknown>, prepare?: (el: (id: string) => Record<string, unknown>) => void, globals: Record<string, unknown> = {}) {
  const els = new Map<string, Record<string, unknown>>();
  const el = (id: string) => {
    if (!els.has(id)) els.set(id, { textContent: "", innerHTML: "", hidden: true, disabled: false, addEventListener() {} });
    return els.get(id)!;
  };
  el("sk-snapshot").textContent = JSON.stringify(snapshot);
  if (prepare) prepare(el);
  const timers: { fn: () => void; ms: number; every: boolean; live: boolean }[] = [];
  const calls: string[] = [];
  const clock = { now: startMs };
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  vm.runInNewContext(`Date.now = () => clock.now;\n${clientBundle()}`, {
    clock,
    console,
    AbortController,
    document: { visibilityState: "visible", getElementById: el, querySelectorAll: () => [], addEventListener() {} },
    window: { addEventListener() {} },
    fetch: (url: string, init: { signal: AbortSignal }) => {
      calls.push(String(url));
      return fetchImpl(String(url), init.signal);
    },
    setTimeout: (fn: () => void, ms: number) => timers.push({ fn, ms, every: false, live: true }),
    clearTimeout: (id: number) => {
      if (timers[id - 1]) timers[id - 1].live = false;
    },
    setInterval: (fn: () => void, ms: number) => timers.push({ fn, ms, every: true, live: true }),
    ...globals,
  });
  return {
    calls,
    el,
    settle,
    /** Moves the clock and runs the page's minute check. */
    async minuteAt(ms: number) {
      clock.now = ms;
      for (const t of timers) if (t.every && t.live) t.fn();
      await settle();
    },
    /** Runs the pending one-off timers of this delay (the fetch timeout). */
    async elapse(ms: number) {
      for (const t of timers) {
        if (t.every || !t.live || t.ms !== ms) continue;
        t.live = false;
        t.fn();
      }
      await settle();
    },
  };
}

const serverDown = async () => ({ ok: false, status: 503, json: async () => ({}) });

test("otvorená stránka: po 16:00 sa obnoví aj bez návratu na kartu, po chybe počká, zaseknuté sťahovanie preruší", async () => {
  // Fetched at 15:50, opened at 15:55: fresh. The minute check at 16:01 fetches for tomorrow.
  const page = bootPage(snapshotFor(() => ({}), at(15) + 50 * 60_000), at(15) + 55 * 60_000, serverDown);
  await page.settle();
  assert.equal(page.calls.length, 0);
  await page.minuteAt(at(16) + 60_000);
  assert.deepEqual(page.calls, [horizonUrl(cfg, "now", addDays(DAY, 1))]);
  assert.match(String(page.el("sk-status").textContent), /Predpoveď sa nepodarilo obnoviť \(HTTP 503\)/);
  // No button (step 18): the page fetches by itself and the line under the title says while it does.
  assert.doesNotMatch(String(page.el("sk-meta").textContent), /načítavam/);
  // After a failure it waits ten minutes before trying again by itself.
  await page.minuteAt(at(16) + 5 * 60_000);
  assert.equal(page.calls.length, 1);
  await page.minuteAt(at(16) + 12 * 60_000);
  assert.equal(page.calls.length, 2);
  // A request that never answers is cut off after 45 s, and the line stops saying it is fetching.
  const hang = (_url: string, signal: AbortSignal) => new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(new Error("aborted"))));
  const stuck = bootPage(snapshotFor(), at(12), hang);
  await stuck.settle();
  assert.equal(stuck.calls.length, 1, "dáta z 10:00 sú o 12:00 staré");
  assert.match(String(stuck.el("sk-meta").textContent), /^Načítané dnes 10:00 · dáta Open-Meteo · načítavam nové dáta…$/);
  await stuck.elapse(45_000);
  assert.equal(String(stuck.el("sk-meta").textContent), "Načítané dnes 10:00 · dáta Open-Meteo");
  assert.match(String(stuck.el("sk-status").textContent), /server neodpovedal včas/);
});

test("otvorená stránka: po polnoci prekreslí „dnes“ na „včera“ bez sťahovania; po 17:00 skryje včerajšiu lavínovú správu a obnoví sa", async () => {
  const night = bootPage(snapshotFor(() => ({}), at(23) + 50 * 60_000, addDays(DAY, 1)), at(23) + 55 * 60_000, serverDown);
  await night.settle();
  assert.match(String(night.el("sk-meta").textContent), /Načítané dnes 23:50/);
  await night.minuteAt(at(0, addDays(DAY, 1)) + 5 * 60_000);
  assert.match(String(night.el("sk-meta").textContent), /Načítané včera 23:50/);
  assert.equal(night.calls.length, 0);
  const evening = snapshotFor(() => ({}), at(16) + 30 * 60_000, addDays(DAY, 1), {}, parseAvalanche(bulletinFor(DAY), cfg, DAY));
  const page = bootPage(evening, at(16) + 35 * 60_000, serverDown);
  await page.settle();
  assert.match(String(page.el("sk-main").innerHTML), /class="sk-lvl /);
  await page.minuteAt(at(16) + 50 * 60_000);
  assert.equal(page.calls.length, 0);
  await page.minuteAt(at(17) + 60_000);
  assert.equal(page.calls.length, 1);
  assert.doesNotMatch(String(page.el("sk-main").innerHTML), /class="sk-lvl /);
  assert.match(String(page.el("sk-main").innerHTML), /<small>správa nie je k dispozícii<\/small>/);
});

test("generátor: chybovú odpoveď Open-Meteo pod HTTP 200 skúsi znova, pri 429 počká dlhšie, chybnú požiadavku nie", async () => {
  const real = globalThis.fetch;
  let n = 0;
  const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const stub = (handler: (i: number) => Response) => {
    n = 0;
    globalThis.fetch = (async () => handler(n++)) as typeof fetch;
  };
  const busy = { error: true, reason: "Too many concurrent requests" };
  try {
    stub((i) => (i === 0 ? reply(200, busy) : reply(200, { ok: 1 })));
    assert.deepEqual(await fetchJson("https://example.test/a", { backoffMs: 1 }), { ok: 1 });
    assert.equal(n, 2);
    stub(() => reply(200, busy));
    await assert.rejects(fetchJson("https://example.test/a", { backoffMs: 1, retries: 2 }), /Open-Meteo: Too many concurrent requests/);
    assert.equal(n, 3);
    stub((i) => (i === 0 ? reply(429, { error: true, reason: "Minutely API request limit exceeded" }) : reply(200, { ok: 2 })));
    const t0 = Date.now();
    assert.deepEqual(await fetchJson("https://example.test/a", { backoffMs: 1, rateLimitWaitMs: 40 }), { ok: 2 });
    assert.ok(Date.now() - t0 >= 35, "pri 429 sa čaká aspoň rateLimitWaitMs");
    stub(() => reply(400, { error: true, reason: "Cannot initialize WeatherVariable" }));
    await assert.rejects(fetchJson("https://example.test/a", { backoffMs: 1 }), /^Error: 400 /);
    assert.equal(n, 1, "chybná požiadavka sa neopakuje");
  } finally {
    globalThis.fetch = real;
  }
});

test("vložená snímka sa dá prečítať späť a vložený kód je bez import/export", () => {
  const snap = snapshotFor();
  const html = renderSkiPage(snap);
  const json = html.match(/<script type="application\/json" id="sk-snapshot">([\s\S]*?)<\/script>/)![1];
  assert.deepEqual(JSON.parse(json), JSON.parse(JSON.stringify(snap)));
  assert.doesNotMatch(clientBundle(), /^\s*(import|export)\s/m);
});

test("rovnaká snímka dá bajt po bajte rovnakú stránku; čas načítania je s dátumom", () => {
  const snap = snapshotFor();
  assert.equal(renderSkiPage(snap), renderSkiPage(snap));
  assert.match(renderSkiPage(snap), /id="sk-meta">Načítané 15\.\u00a01\. 10:00/);
  assert.match(clientRender().renderMetaText(snap, at(12)), /Načítané dnes 10:00/);
});

test("medzera v hodinových dátach preruší čiaru grafu, nespojí ju", () => {
  const snap = snapshotFor((p, _m, t) => (p === TOP && t === at(12) ? { temp: null } : {}));
  const html = clientRender().renderSki(snap, at(10));
  const firstTop = html.split('<div class="sk-wx">')[1].match(/<path class="sk-line sk-top" d="([^"]+)"/)![1];
  assert.equal(firstTop.split("M").length - 1, 2);
});

function runSkiCli(env: Record<string, string>): { status: number | null; stdout: string; stderr: string } {
  const r = spawnSync(process.execPath, ["--import", "tsx", "src/ski.ts"], {
    cwd: REPO_ROOT,
    env: { ...process.env, ...env },
    encoding: "utf8",
    timeout: 60_000,
  });
  return { status: r.status, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
}

test("generátor renderuje z uloženej snímky bez siete, len do scratch adresára", () => {
  const dir = mkdtempSync(join(tmpdir(), "ztlzdrf-ski-"));
  mkdirSync(join(dir, "data"));
  writeFileSync(join(dir, "data", "ski.json"), `${JSON.stringify(snapshotFor())}\n`);
  const env = { SKI_DOCS_DIR: dir, SKI_RENDER_ONLY: "true" };
  const first = runSkiCli(env);
  assert.equal(first.status, 0, first.stderr);
  assert.match(first.stdout, /nič sa nesťahuje/);
  assert.match(first.stdout, /index\.html aktualizovaná/);
  assert.equal([...mainOf(readFileSync(join(dir, "index.html"), "utf8")).matchAll(/<section class="sk-resort"/g)].length, cfg.resorts.length);
  const second = runSkiCli(env);
  assert.equal(second.status, 0, second.stderr);
  assert.match(second.stdout, /index\.html bez zmeny/, "rovnaké dáta nesmú robiť zmenu v gite");
});

test("snímka iného tvaru sa nepoužije", () => {
  const dir = mkdtempSync(join(tmpdir(), "ztlzdrf-ski-"));
  const path = join(dir, "ski.json");
  writeFileSync(path, JSON.stringify({ ...snapshotFor(), version: 0 }));
  assert.equal(readSnapshot(path), null);
  writeFileSync(path, JSON.stringify(snapshotFor()));
  assert.notEqual(readSnapshot(path), null);
  const bad = mkdtempSync(join(tmpdir(), "ztlzdrf-ski-"));
  const r = runSkiCli({ SKI_DOCS_DIR: bad, SKI_RENDER_ONLY: "true" });
  assert.notEqual(r.status, 0, "bez snímky nemá generátor čo vymyslieť");
});

test("log predpovedí: v mesiacoch cronu do data/prospective/, mimo nich do dočasného priečinka; SKI_LOG_DIR má prednosť", () => {
  const repo = join(REPO_ROOT, "data", "prospective");
  assert.equal(logDirFor(at(10, "2026-11-01"), cfg, {}), repo);
  assert.equal(logDirFor(at(18, "2027-04-30"), cfg, {}), repo, "posledný beh 30. 4. o 16:13 UTC ešte patrí do sezóny");
  assert.notEqual(logDirFor(at(10, "2026-10-23"), cfg, {}), repo);
  assert.notEqual(logDirFor(at(10, "2027-05-01"), cfg, {}), repo);
  assert.equal(logDirFor(at(10, "2026-10-23"), cfg, { SKI_LOG_DIR: "/tmp/ski-log" }), resolve("/tmp/ski-log"));
  // The same months as the CI schedule, so a scheduled run always logs into the repository.
  const workflow = readFileSync(join(REPO_ROOT, ".github", "workflows", "ski.yml"), "utf8");
  const cronMonths = workflow.match(/cron: "\d+ [\d,]+ \* ([\d,]+) \*"/)![1].split(",").map(Number);
  assert.deepEqual([...cronMonths].sort((a, b) => a - b), [...LOG_MONTHS].sort((a, b) => a - b));
});

// ---------------------------------------------------------------------------
// The weather at three heights (step 11a)
// ---------------------------------------------------------------------------

const R = cfg.resorts.length;
type Current = { timesMs: number[]; gustKmh: (number | null)[]; levels: Record<"base" | "top", { tempC: (number | null)[]; precipMm: (number | null)[]; windKmh: (number | null)[]; sky: (string | null)[]; inCloud: (boolean | null)[] } | null> };
type LiftHourly = { timesMs: number[]; topTempC: (number | null)[]; baseTempC: (number | null)[]; windKmh: (number | null)[]; gustKmh: (number | null)[]; baseGustKmh: (number | null)[]; precipMm: (number | null)[]; snowCm: (number | null)[]; topInCloud: (boolean | null)[]; sky: (string | null)[]; cloudPct: (number | null)[]; visibilityM?: (number | null)[] };

/** A snapshot from responses that carry the weather columns of every resort's two stations. */
function weatherSnapshot(opts: { now?: Fill; short?: Fill; levels?: unknown; fetchedAtMs?: number; shortMeta?: object | null; cells?: (key: HorizonKey, point: number) => number } = {}) {
  const range = (key: HorizonKey) => requestDates(cfg, key, DAY);
  // Every point is answered from one cell of the model unless a test names the cells (`cells`: a
  // number per point of a horizon, equal numbers are one cell).
  const data = (key: HorizonKey, fill: Fill | undefined) =>
    response(range(key).startDate, range(key).endDate, fill ?? (() => ({})), 1).map((p, n) => (opts.cells ? { ...p, latitude: 46.9 + opts.cells(key, n) / 100 } : p));
  return buildSkiSnapshot(
    {
      now: { data: data("now", opts.now), meta: null },
      short: { data: data("short", opts.short), meta: opts.shortMeta ?? null, levels: opts.levels ?? null },
      long: { data: response(range("long").startDate, range("long").endDate, () => ({}), cfg.horizons.long.expectedMembers), meta: null },
    },
    cfg,
    opts.fetchedAtMs ?? at(10),
    null
  );
}
/** The hourly lines of a resort in a horizon (step 12b; since step 14 in both deterministic horizons). */
const liftHourlyOf = (snap: ReturnType<typeof weatherSnapshot>, resort = 0, key: "now" | "short" = "now") => (snap.horizons[key].resorts[resort] as unknown as { liftHourly: LiftHourly }).liftHourly;
/** The value of one line at one stamp. */
const lineAt = (L: LiftHourly, name: keyof LiftHourly, ms: number) => (L[name] as unknown[])[L.timesMs.indexOf(ms)];
/** One lift day of resort 0 from the lines of a horizon (what the chart's day head says). */
const dayOf = (snap: ReturnType<typeof weatherSnapshot>, date = DAY, key: "now" | "short" = "now") => liftDay(liftHourlyOf(snap, 0, key), date, cfg.resorts[0], cfg);

/** Bad Kleinkirchheim (resort 0): top 2043 m cold, base 1017 m mild. */
const tempOf = (p: number) => (p === TOP ? -6 : p === BASE ? 3 : -5);
/** ICON-D2's four levels over every point: calm and clear low down, windy and in cloud from 2000 m. */
const D2_LEVELS: Record<number, Level> = {
  900: { height: 1000, wind: 10, cloud: 0 },
  850: { height: 1500, wind: 20, cloud: 40 },
  800: { height: 2000, wind: 30, cloud: 100 },
  700: { height: 3000, wind: 60, cloud: 100 },
};
/** Three wet lift hours (1 mm each at 11:00-13:00) and 2 mm in the night before, in the POWDER_SNEH window. */
const wetDay: Fill = (p, _m, t) => ({
  temp: tempOf(p),
  precip: t === at(3) ? 2 : t >= at(11) && t <= at(13) ? 1 : 0,
  wind: 8,
  sky: 50,
  levels: D2_LEVELS,
});

test("hodnota vo výške stanice: lineárne medzi hladinami, mimo nich najbližšia, hladina bez hodnoty sa preskočí", () => {
  const levels = [
    { hPa: 900, wind: [10], cloud: [0], height: [1000] },
    { hPa: 850, wind: [20], cloud: [100], height: [1500] },
    { hPa: 700, wind: [50], cloud: [null], height: [3000] },
  ];
  assert.equal(atHeight(levels, "wind", 0, 1250), 15);
  assert.equal(atHeight(levels, "wind", 0, 1500), 20);
  assert.equal(atHeight(levels, "wind", 0, 2250), 35);
  assert.equal(atHeight(levels, "wind", 0, 800), 10);
  assert.equal(atHeight(levels, "wind", 0, 3500), 50);
  // 700 hPa has no cloud value: above 1500 m the nearest level that has one stands in.
  assert.equal(atHeight(levels, "cloud", 0, 2000), 100);
  assert.equal(atHeight(levels, "cloud", 0, 1100), 20);
  assert.equal(atHeight([], "wind", 0, 1000), null);
  assert.equal(atHeight([{ hPa: 850, wind: [null], cloud: [null], height: [1500] }], "wind", 0, 1000), null);
  // A level without its own height cannot be placed.
  assert.equal(atHeight([{ hPa: 850, wind: [20], cloud: [50], height: [null] }], "wind", 0, 1000), null);
});

test("obloha hodiny: mokrá hodina je sneh alebo dážď podľa teploty stanice, potom oblak vo výške stanice, potom celková oblačnosť", () => {
  const sky = (o: object) => skyOf({ tempC: -2, precipMm: 0, levelCloudPct: 0, cloudPct: 0, ...o }, cfg);
  assert.equal(sky({ precipMm: 0.2 }), "snow");
  assert.equal(sky({ precipMm: 0.2, tempC: 1 }), "snow");
  assert.equal(sky({ precipMm: 0.2, tempC: 1.1 }), "rain");
  // Below the wet threshold the hour is dry; a station in cloud is "fog" whatever the sky above.
  assert.equal(sky({ precipMm: 0.19, levelCloudPct: 80, cloudPct: 100 }), "fog");
  assert.equal(sky({ levelCloudPct: 79, cloudPct: 100 }), "overcast");
  assert.deepEqual([0, 20, 21, 60, 61, 90, 91].map((c) => sky({ cloudPct: c })), ["clear", "clear", "partly", "partly", "cloudy", "cloudy", "overcast"]);
  // Without pressure levels the sky still has a name; without anything it has none.
  assert.equal(sky({ levelCloudPct: null, cloudPct: 50 }), "partly");
  assert.equal(sky({ levelCloudPct: 90, cloudPct: null }), "fog");
  assert.equal(sky({ cloudPct: null }), null);
  assert.equal(sky({ precipMm: null }), null);
  assert.equal(sky({ tempC: null }), null);
});

test("hodinové čiary: teplota a dole, vietor a nárazy z 10 m tej istej bunky, sneh alebo dážď, oblak a obloha pre každú hodinu", () => {
  const L = liftHourlyOf(weatherSnapshot({ now: wetDay }));
  assert.deepEqual([lineAt(L, "topTempC", at(11)), lineAt(L, "baseTempC", at(11))], [-6, 3]);
  // The cell's 10 m wind beside the cell's 10 m gust (step 16) - not the wind between the levels around
  // the top station (2043 m: 31 km/h in this answer, three times the gust).
  assert.deepEqual([lineAt(L, "windKmh", at(11)), lineAt(L, "gustKmh", at(11))], [8, 10]);
  // The cell's 1 mm is snow at the cold top: 0.7 cm.
  assert.deepEqual([lineAt(L, "precipMm", at(11)), lineAt(L, "snowCm", at(11)), lineAt(L, "snowCm", at(10))], [1, 0.7, 0]);
  // The top is in cloud; a dry hour there is "fog", a wet one "snow". The cell's cloud cover as it came.
  assert.deepEqual([lineAt(L, "topInCloud", at(10)), lineAt(L, "sky", at(10)), lineAt(L, "sky", at(11))], [true, "fog", "snow"]);
  assert.equal(lineAt(L, "cloudPct", at(10)), 50);
  assert.equal((L as unknown as { sunS?: unknown }).sunS, undefined, "slnko čítali len hlavičky dní kroku 14");
});

test("deň lanoviek z hodinových čiar: otvorenie a záverečná, či ho čiary držia celý, a slovo oblohy z hodín prevádzky", () => {
  const d = dayOf(weatherSnapshot({ now: wetDay }));
  const hrs = liftHoursOf(cfg.resorts[0], cfg);
  assert.deepEqual(Object.keys(d).sort(), ["closeMs", "complete", "date", "openMs", "sky"]);
  assert.deepEqual([d.date, d.openMs, d.closeMs], [DAY, at(hrs.open), at(hrs.close)]);
  assert.equal(d.complete, true);
  // 3 wet hours at the cold top: snow. Warm at the top as well: the same 3 mm are rain.
  assert.equal(d.sky, "snow");
  assert.equal(dayOf(weatherSnapshot({ now: (p, m, t) => ({ ...wetDay(p, m, t), temp: 4 }) })).sky, "rain");
});

test("deň lanoviek sa volá po zrážkach od dvoch mokrých hodín, po oblaku od štyroch hodín v ňom, inak po oblačnosti", () => {
  const day = (wet: number, cloudAtTop: number, sky = 50) =>
    dayOf(weatherSnapshot({ now: (p, _m, t) => ({ temp: tempOf(p), precip: t > at(10) && t <= at(10 + wet) ? 1 : 0, sky, levels: { ...D2_LEVELS, 800: { height: 2000, wind: 30, cloud: t <= at(13) ? cloudAtTop : 0 }, 700: { height: 3000, wind: 60, cloud: t <= at(13) ? cloudAtTop : 0 } } }) })).sky;
  assert.equal(day(1, 0), "partly");
  assert.equal(day(2, 0), "snow");
  // In cloud at 10:00-13:00 (four lift hours); one of them wet leaves three.
  assert.equal(day(0, 100), "fog");
  assert.equal(day(1, 100), "partly");
  assert.equal(day(0, 79, 95), "overcast");
  assert.equal(day(0, 0, 10), "clear");
  // The rule on its own: words and cloud of the hours, null when a word it needs is missing.
  assert.equal(daySky(["rain", "snow", "rain"], [100, 100, 100], cfg), "rain");
  assert.equal(daySky(["clear", null], [0, 0], cfg), null);
  assert.equal(daySky(["clear", "clear"], [0, null], cfg), null);
  assert.equal(daySky([], [], cfg), null);
});

test("hodinové čiary bez hladín: vietor z 10 m a žiadny oblak; chýbajúca hodina robí deň neúplným a oblohu prázdnou", () => {
  const noLevels = weatherSnapshot({ now: (p) => ({ temp: tempOf(p), wind: 8, sky: 100 }) });
  const L = liftHourlyOf(noLevels);
  assert.deepEqual([lineAt(L, "windKmh", at(11)), lineAt(L, "topInCloud", at(11)), lineAt(L, "sky", at(11))], [8, null, "overcast"]);
  assert.equal(dayOf(noLevels).sky, "overcast");
  // Nothing asked for at all (the verification stations' request): no wind, no sky, but the temperature stays.
  const bareSnap = weatherSnapshot({ now: (p) => ({ temp: tempOf(p) }) });
  assert.deepEqual([lineAt(liftHourlyOf(bareSnap), "windKmh", at(11)), lineAt(liftHourlyOf(bareSnap), "topTempC", at(11)), dayOf(bareSnap).sky], [null, -6, null]);
  assert.equal(dayOf(bareSnap).complete, true, "deň bez vetra a oblohy je stále celý: teploty, zrážky a nárazy má");
  // A missing temperature, gust or precipitation in a drawn hour: the day is not whole.
  for (const hole of [{ temp: null }, { gust: null }, { precip: null }]) {
    const gap = dayOf(weatherSnapshot({ now: (p, _m, t) => ({ ...wetDay(p, 0, t), ...(p === TOP && t === at(12) ? hole : {}) }) }));
    assert.equal(gap.complete, false, JSON.stringify(hole));
  }
  assert.equal(dayOf(weatherSnapshot({ now: (p, _m, t) => ({ ...wetDay(p, 0, t), ...(p === BASE && t === at(9) ? { temp: null } : {}) }) })).complete, false);
  assert.equal(dayOf(weatherSnapshot({ now: (p, _m, t) => ({ ...wetDay(p, 0, t), ...(p === TOP && t === at(12) ? { precip: null } : {}) }) })).sky, null);
  // An hour missing outside the lift hours changes nothing.
  assert.equal(dayOf(weatherSnapshot({ now: (p, _m, t) => ({ ...wetDay(p, 0, t), ...(p === TOP && t === at(17) ? { temp: null } : {}) }) })).complete, true);
  // No lines at all.
  const none = liftDay({ timesMs: [] } as unknown as LiftHourly, DAY, cfg.resorts[0], cfg);
  assert.deepEqual([none.complete, none.sky], [false, null]);
});

test("IFS berie hladiny z druhej odpovede; pokazená odpoveď stojí len hladiny", () => {
  const range = requestDates(cfg, "short", DAY);
  const ifsLevels = (): Record<number, Level> => ({ 925: { height: 800, wind: 5, cloud: 0 }, 850: { height: 1500, wind: 20, cloud: 40 }, 700: { height: 3000, wind: 60, cloud: 100 } });
  const short: Fill = (p) => ({ temp: tempOf(p), wind: 8, sky: 50 });
  const snap = weatherSnapshot({ now: wetDay, short, levels: levelsResponse(range.startDate, range.endDate, ifsLevels, 2 * R) });
  assert.equal(snap.horizons.now.levelsFrom, "icon_d2");
  assert.equal(snap.horizons.short.levelsFrom, "ecmwf_ifs025");
  assert.equal(snap.horizons.long.levelsFrom, null);
  // 2043 m between 850 hPa (1500 m) and 700 hPa (3000 m): cloud there 62 % - not in cloud. The wind is
  // the horizon's own 10 m wind (8), not the other model's between those levels (34).
  const L = liftHourlyOf(snap, 0, "short");
  const t = at(11, addDays(DAY, 1));
  assert.deepEqual([lineAt(L, "windKmh", t), lineAt(L, "topInCloud", t), lineAt(L, "sky", t)], [8, false, "partly"]);
  assert.equal(dayOf(snap, addDays(DAY, 4), "short").sky, "partly");
  // No answer, an error body or an answer with the wrong number of points: no "in cloud", nothing else lost.
  for (const levels of [null, { error: true, reason: "x" }, levelsResponse(range.startDate, range.endDate, ifsLevels, 3 * R)]) {
    const s = weatherSnapshot({ now: wetDay, short, levels });
    assert.equal(s.horizons.short.levelsFrom, null);
    const B = liftHourlyOf(s, 0, "short");
    assert.deepEqual([lineAt(B, "windKmh", t), lineAt(B, "topInCloud", t), lineAt(B, "topTempC", t)], [8, null, -6]);
  }
  // A unit other than the verified one is a changed API, in either response.
  const bad = levelsResponse(range.startDate, range.endDate, ifsLevels, 2 * R);
  bad[0].hourly_units.cloud_cover_850hPa = "fraction";
  assert.equal(weatherSnapshot({ short, levels: bad }).horizons.short.levelsFrom, null);
});

test("vietor: priemer je 10 m vietor tej istej bunky a behu ako nárazy; nikde nie je nad nárazmi a kontrola povie, kde ho poistka orezala", () => {
  const range = (key: HorizonKey) => requestDates(cfg, key, DAY);
  const responsesOf = (now: Fill, short: Fill, levels: unknown = null) => ({
    now: { data: response(range("now").startDate, range("now").endDate, now, 1), meta: null },
    short: { data: response(range("short").startDate, range("short").endDate, short, 1), meta: null, levels },
    long: { data: response(range("long").startDate, range("long").endDate, () => ({}), cfg.horizons.long.expectedMembers), meta: null },
  });
  const snapOf = (r: ReturnType<typeof responsesOf>) => buildSkiSnapshot(r, cfg, at(10), null);
  /** Every pair the page can show - the lines of every resort in both deterministic horizons and the
   * lines behind "now": [pairs with both values, pairs with the mean wind above the gust]. */
  const pairsOf = (snap: ReturnType<typeof snapOf>) => {
    let pairs = 0, broken = 0;
    const count = (wind: (number | null)[], gust: (number | null)[]) =>
      wind.forEach((w, i) => {
        if (w === null || gust[i] === null) return;
        pairs++;
        if (w > gust[i]!) broken++;
      });
    for (const key of ["now", "short"] as const) {
      for (const entry of snap.horizons[key].resorts as unknown as { liftHourly: LiftHourly; current?: Current }[]) {
        count(entry.liftHourly.windKmh, entry.liftHourly.gustKmh);
        if (entry.current) count(entry.current.levels.top!.windKmh, entry.current.gustKmh);
      }
    }
    return [pairs, broken];
  };

  // 1. The cause of step 16, as an answer: the wind of the free air between the levels around the top
  // station (D2_LEVELS: 31 km/h at 2043 m; the other model's 34 km/h for IFS) over a 10 m gust of 10.
  // The page's mean wind is the cell's 10 m wind (8), the same in both models.
  const ifsRange = range("short");
  const ifsLevels = (): Record<number, Level> => ({ 925: { height: 800, wind: 5, cloud: 0 }, 850: { height: 1500, wind: 20, cloud: 40 }, 700: { height: 3000, wind: 60, cloud: 100 } });
  const calm = responsesOf(wetDay, (p) => ({ temp: tempOf(p), wind: 8, sky: 50 }), levelsResponse(ifsRange.startDate, ifsRange.endDate, ifsLevels, 2 * R));
  const calmSnap = snapOf(calm);
  assert.equal(calmSnap.horizons.short.levelsFrom, "ecmwf_ifs025");
  for (const key of ["now", "short"] as const) {
    const L = liftHourlyOf(calmSnap, 0, key);
    assert.deepEqual([...new Set(L.windKmh)], [8], key);
    assert.deepEqual([...new Set(L.gustKmh)], [10], key);
  }
  const [calmPairs, calmBroken] = pairsOf(calmSnap);
  assert.ok(calmPairs > 0 && calmBroken === 0);
  // The check on the raw answers: both stations of every resort, both models, every stamp - none over.
  const nowHours = (calm.now.data as { hourly: { time: number[] } }[])[0].hourly.time.length;
  const shortHours = (calm.short.data as { hourly: { time: number[] } }[])[0].hourly.time.length;
  assert.deepEqual(windOverGust(calm, cfg), { stamps: 2 * R * (nowHours + shortHours), over: [] });
  assert.equal(windCheckLine(calm, cfg), `Vietor: priemer (10 m) nie je nad nárazmi v žiadnom z ${2 * R * (nowHours + shortHours)} údajov oboch modelov.`);

  // 2. The safeguard: a stamp where the answer itself has the 10 m wind over the gust (a run's first
  // hour, whose gust is another run's) - the mean wind is cut to the gust, the gust stays as it came,
  // and the check names the stamp with the values the API gave.
  const mixed: Fill = (p, m, t) => ({ ...wetDay(p, m, t), ...(p === TOP && t === at(13) ? { wind: 14.4, gust: 11.6 } : {}), ...(p === BASE && t === at(11) ? { wind: 12 } : {}) });
  const broken = responsesOf(mixed, (p, _m, t) => ({ temp: tempOf(p), wind: p === 2 && t === at(13, addDays(DAY, 2)) ? 30 : 8, sky: 50 }));
  const brokenSnap = snapOf(broken);
  const B = liftHourlyOf(brokenSnap);
  assert.deepEqual([lineAt(B, "windKmh", at(13)), lineAt(B, "gustKmh", at(13)), lineAt(B, "windKmh", at(12)), lineAt(B, "gustKmh", at(12))], [12, 12, 8, 10]);
  const cur = (brokenSnap.horizons.now.resorts[0] as unknown as { current: Current }).current;
  assert.deepEqual([cur.levels.top!.windKmh[cur.timesMs.indexOf(at(13))], cur.gustKmh[cur.timesMs.indexOf(at(13))]], [12, 12]);
  assert.deepEqual([cur.levels.base!.windKmh[cur.timesMs.indexOf(at(11))], cur.levels.base!.windKmh[cur.timesMs.indexOf(at(12))]], [10, 8]);
  assert.equal(lineAt(liftHourlyOf(brokenSnap, 1, "short"), "windKmh", at(13, addDays(DAY, 2))), 10);
  assert.equal(pairsOf(brokenSnap)[1], 0, "na stránke nie je priemer nad nárazmi nikde");
  const check = windOverGust(broken, cfg);
  assert.equal(check.stamps, 2 * R * (nowHours + shortHours));
  assert.deepEqual(check.over, [
    { key: "now", model: "icon_d2", resort: cfg.resorts[0].id, role: "base", tMs: at(11), windKmh: 12, gustKmh: 10 },
    { key: "now", model: "icon_d2", resort: cfg.resorts[0].id, role: "top", tMs: at(13), windKmh: 14.4, gustKmh: 11.6 },
    { key: "short", model: "ecmwf_ifs", resort: cfg.resorts[1].id, role: "top", tMs: at(13, addDays(DAY, 2)), windKmh: 30, gustKmh: 10 },
  ]);
  assert.equal(
    windCheckLine(broken, cfg),
    `Vietor: priemer (10 m) je nad nárazmi v 3 z ${check.stamps} údajov – stránka ho tam orezáva na nárazy. Najviac ${cfg.resorts[1].id} (hore, ecmwf_ifs) ${new Date(at(13, addDays(DAY, 2))).toISOString()}: 30 oproti 10 km/h.`
  );

  // 3. A stamp without a gust has nothing to be cut to and is no pair; an answer without the 10 m wind
  // has no mean wind and no pairs.
  const noGust = responsesOf((p, m, t) => ({ ...wetDay(p, m, t), ...(p === TOP && t === at(13) ? { wind: 50, gust: null } : {}) }), () => ({ wind: 8 }));
  assert.equal(lineAt(liftHourlyOf(snapOf(noGust)), "windKmh", at(13)), 50);
  assert.deepEqual(windOverGust(noGust, cfg), { stamps: 2 * R * (nowHours + shortHours) - 1, over: [] });
  assert.deepEqual(windOverGust(responsesOf(() => ({}), () => ({})), cfg), { stamps: 0, over: [] });
});

test("teraz: hodinové čiary od hodiny načítania pre hornú a dolnú stanicu; len v prvom horizonte", () => {
  const snap = weatherSnapshot({ now: wetDay, fetchedAtMs: at(10) + 20 * 60_000 });
  const cur = (snap.horizons.now.resorts[0] as unknown as { current: Current }).current;
  assert.equal(cur.timesMs[0], at(10));
  assert.equal(cur.timesMs.length, cfg.weather.currentHours + 1);
  assert.equal(cur.timesMs[cur.timesMs.length - 1], at(10) + cfg.weather.currentHours * HOUR_MS);
  assert.deepEqual(Object.keys(cur.levels).sort(), ["base", "top"]);
  const top = cur.levels.top!, base = cur.levels.base!;
  assert.deepEqual(top.tempC.slice(0, 2), [-6, -6]);
  assert.deepEqual(top.sky.slice(0, 5), ["fog", "snow", "snow", "snow", "fog"]);
  assert.deepEqual(base.sky.slice(0, 5), ["partly", "rain", "rain", "rain", "partly"]);
  assert.deepEqual(top.precipMm.slice(0, 3), [0, 1, 1]);
  assert.deepEqual(top.windKmh.slice(0, 2), [8, 8]);
  assert.equal(cur.gustKmh[0], 10);
  assert.equal((snap.horizons.short.resorts[0] as { current?: unknown }).current, undefined);
  // After the lifts close the first day is tomorrow, but "now" is still this evening.
  const evening = weatherSnapshot({ now: wetDay, fetchedAtMs: at(18) });
  assert.equal(evening.firstDate, addDays(DAY, 1));
  assert.equal((evening.horizons.now.resorts[0] as unknown as { current: Current }).current.timesMs[0], at(18));
});

test("lavíny podľa výšky: stupeň pásma, v ktorom stanica leží; hranica lesa z konfigurácie; denný chod", () => {
  const entry = (date: string, resort: string) => parseAvalanche(bulletin(date), cfg, date).resorts[resort];
  const res = (id: string) => cfg.resorts.find((r) => r.id === id)!;
  // 10 Feb 2026, Nockberge: 1 below 1800 m, 3 from 1800 m up.
  const bkk = res("bad-kleinkirchheim"), feb = entry("2026-02-10", "bad-kleinkirchheim");
  assert.deepEqual([bkk.base, bkk.top].map((s) => avalancheAt(feb, s.elevation, cfg)!.level), [1, 3]);
  assert.equal(avalancheAt(feb, 1799, cfg)!.level, 1);
  assert.equal(avalancheAt(feb, 1800, cfg)!.level, 3);
  assert.deepEqual(avalancheAt(feb, 2043, cfg), { level: 3, earlier: null, later: null });
  // Hochrindl's lifts end below the 1900 m from which its region had level 2 that day.
  const hr = res("hochrindl");
  assert.deepEqual([hr.base, hr.top].map((s) => avalancheAt(entry("2026-02-10", "hochrindl"), s.elevation, cfg)!.level), [1, 1]);
  // 25 Jan 2026: 1 in the morning, in the afternoon 2 above the treeline (taken as cfg.weather.treelineM).
  const jan = entry("2026-01-25", "turracher-hoehe"), th = res("turracher-hoehe");
  assert.deepEqual(avalancheAt(jan, th.top.elevation, cfg), { level: 2, earlier: 1, later: 2 });
  assert.deepEqual(avalancheAt(jan, th.base.elevation, cfg), { level: 1, earlier: 1, later: 1 });
  assert.equal(avalancheAt(jan, cfg.weather.treelineM - 1, cfg)!.level, 1);
  assert.equal(avalancheAt(jan, cfg.weather.treelineM, cfg)!.level, 2);
  // A region the bulletin does not name, or names without a level, has none at any height.
  assert.equal(avalancheAt(entry("2025-11-29", "hochrindl"), 1800, cfg), null);
  assert.equal(avalancheAt({ ratings: [] } as unknown as typeof feb, 1800, cfg), null);
});

// ---------------------------------------------------------------------------
// The page: one block per resort (step 11b)
// ---------------------------------------------------------------------------

const NBSP = " ";
/** The block of one resort in the rendered page. */
const resortHtml = (html: string, index = 0) => html.split('<section class="sk-resort"')[index + 1];
/** The day tabs of a resort block (step 15) as its row of labels gives them: the classes that tie a tab
 * to the page's day buttons, its button, name, pictogram, what it says of the day (`value` on a wide
 * screen, `short` on a narrow one), and whether its title warns ("pozor: ..." - gusts over the upper
 * limit or rain at the top; the dot that marked it on the tab is gone since step 18). Nothing on a tab
 * says which model its day comes from (step 15c: the word "výhľad" is gone) - modelsOf reads that under
 * the charts. */
const tabsOf = (block: string) => {
  const text = (x: string) => x.replace(/<[^>]+>/g, "");
  const row = block.split('<div class="sk-dtabs">')[1].split('<div class="sk-days">')[0];
  const re = /<label class="sk-dt ([^"]+)" for="sk-d(\d)" title="([^"]*)"><span class="sk-dtn">([^<]+)<\/span><span class="sk-dts">(?:<svg class="sk-ico sk-ico-([a-z]+)" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><use href="#sk-i-[a-z]+"\/><\/svg>)?<span>(.*?)<\/span><\/span><\/label>/g;
  return [...row.matchAll(re)].map((m) => ({
    cls: m[1],
    button: Number(m[2]),
    title: m[3],
    name: m[4],
    sky: m[5] ?? null,
    value: text(m[6].replace(/<span class="sk-ds-short">.*?<\/span>/, "")),
    short: text(m[6].replace(/<span class="sk-ds-long">.*?<\/span>/, "")),
    warn: m[3].includes(" · pozor: "),
  }));
};
/** The line under a coarser day's chart starts with this (step 18: no model name or run on the page). */
const COARSE_NOTE = "Predpoveď na tento deň je menej presná.";
/** The day panels of a resort block, each from its classes to its chart's end and with its note - which
 * stands under the resort's links since step 18d, tied to its day by the same classes - put back at its
 * end as the line it was under the chart. */
const dayViews = (block: string) => {
  const notes = new Map([...block.matchAll(/<p class="sk-day ([^"]+) sk-src">([^<]+)<\/p>/g)].map((m) => [m[1], m[2]]));
  return block
    .split('<div class="sk-day ')
    .slice(1)
    .map((v) => {
      const cls = v.slice(0, v.indexOf('"'));
      return v.split(/<p class="sk-links">|<h3>Webkamery|<\/section>/)[0] + (notes.has(cls) ? `<p class="sk-src">${notes.get(cls)}</p>` : "");
    });
};
/** Which model each day panel of a resort block is drawn from: "coarse" (IFS) says so under its chart,
 * "fine" (ICON-D2) has no line there, null is a day without a chart. */
const modelsOf = (block: string) =>
  dayViews(block).map((v) => {
    if (!v.includes('<svg class="sk-svg sk-liftsvg"')) return null;
    const src = v.match(/<p class="sk-src">([^<]+)<\/p>/);
    if (!src) return "fine";
    return src[1].startsWith(COARSE_NOTE) ? "coarse" : "?";
  });
/** The panel of the k-th day tab of a resort block (step 15): from its classes to its source line. */
const viewOf = (block: string, k = 0) => dayViews(block)[k];
/** A day chart in words: its label for a reader who cannot see it. */
const labelOf = (view: string) => view.match(/<svg class="sk-svg sk-liftsvg" viewBox="[^"]+" role="img" aria-label="([^"]+)"/)![1];
/** The numbers on a row's value axis, top to bottom, with where each stands: [text, y]. */
const ticksOf = (view: string, title: string) => [...view.split(`>${title}</text>`)[1].split("</g>")[0].matchAll(/<text class="sk-tick(?: sk-reftick)?" x="30" y="([\d.]+)" text-anchor="end">([^<]+)</g)].map((m) => [m[2], m[1]]).sort((a, b) => Number(a[1]) - Number(b[1]));
/** Where each row of a day chart starts: [title, y]. */
const rowTops = (view: string) => [...view.matchAll(/<g transform="translate\(0,([\d.]+)\)"><text class="sk-ptitle" x="34" y="11">([^<]+)</g)].map((m) => [m[2], m[1]]);
/** The titles of a view's rows. */
const rowsOf = (view: string) => [...view.matchAll(/<text class="sk-ptitle"[^>]*>([^<]+)</g)].map((m) => m[1]);

test("stránka: jeden stĺpec na stredisko – meno, hlásenie na celú šírku, graf dňa s tabmi dní, odkazy a poznámky dní pod ním; žiadne Počasie teraz, tlačidlo obnovy, Predpoveď, prepínač dní ani vysvetlivky; jeden svetlý vzhľad s väčším písmom; odkazy len na strediská a zdroje", () => {
  const page = renderSkiPage(weatherSnapshot({ now: wetDay }));
  const html = mainOf(page);
  const count = (re: RegExp) => [...html.matchAll(re)].length;
  assert.equal(count(/<section class="sk-resort"/g), R);
  // "Počasie teraz" is gone (step 18, the owner): the chart shows the same hours, the avalanche level
  // moved into the resort's table, which takes the page's width.
  assert.doesNotMatch(html, /Počasie teraz|sk-facts|<table|sk-pair|sk-over|sk-answer|Obloha a zrážky|model pre/);
  // One section with a chart per resort (step 15): four day tabs, a chart behind each.
  assert.equal(count(/<h3 class="sk-vh">Graf dňa<\/h3><div class="sk-dtabs">/g), R);
  assert.equal(count(/<label class="sk-dt /g), 4 * R);
  assert.equal(count(/<div class="sk-day /g), 4 * R);
  assert.equal(count(/<div class="sk-wx">/g), 4 * R);
  assert.equal(count(/<svg class="sk-svg sk-liftsvg"/g), 4 * R);
  // The order in a block (step 15; without "now" since step 18): the name, the links, the resort's
  // report under its heading, then the day tabs and the charts.
  const block = resortHtml(html);
  const order = ["<h2>", '<h3 class="sk-vh">Stredisko hlási</h3>', '<dl class="sk-rep">', "<dt>Lavíny</dt>", '</dl><h3 class="sk-vh">Graf dňa</h3>', '<div class="sk-dtabs">', '<div class="sk-days">', '<div class="sk-wx">', '</div></div><p class="sk-links">', '<div class="sk-days sk-notes">', "</section>"].map((x) => block.indexOf(x));
  assert.ok(order.every((x, i) => x >= 0 && (i === 0 || x > order[i - 1])), String(order));
  // Whose values the chart shows and over which hours, once per day panel: the top station by its
  // name (step 18, the owner: not the word "hore").
  // The hours stand without the word "prevádzka" (step 18d, the owner).
  assert.doesNotMatch(html.replace(/aria-label="[^"]*"/g, ""), /prevádzka \d/);
  for (const r of cfg.resorts) assert.equal(count(new RegExp(`<p class="sk-dayinfo"><b>${r.top.name}, ${r.top.elevation}${NBSP}m</b> · 9:00${NBSP}–${NBSP}16:00</p>`, "g")), 4, r.name);
  assert.doesNotMatch(html.replace(/<svg[\s\S]*?<\/svg>/g, ""), /\bhore\b/);
  // What step 18 took off as unexplained: the warning dot of a day tab, the model's name and run under
  // a chart, the refresh button (the page fetches by itself).
  assert.doesNotMatch(page.replace(/<script type="module">[\s\S]*?<\/script>/, ""), /sk-dot|sk-refresh|Obnoviť predpoveď|<p class="sk-src">Model|, beh /);
  assert.doesNotMatch(html, /ICON-D2|ECMWF|IFS/);
  // What step 15 took off the page: "Predpoveď" with its switch and its summary days, the explanation.
  assert.doesNotMatch(html, /<h3>Predpoveď|Predpoveď<|sk-switch|sk-viewsw|sk-view\d|sk-w\d|sk-today|sk-scroll|sk-sumtag|sk-daytick|<details|Ako čítať|sk-method|Táto stránka je z behov/);
  // What the steps before it took off: the night's snow and the day's tiles over the chart, the forecast
  // table with its middle station and the model's snow depth, the right column.
  assert.doesNotMatch(html, /sk-night|Nočný sneh|Graf a nočný sneh|sk-dh|sk-hourly|sk-col"|pokrývka|>stred<|stredná stanica/);
  // What the owner took off the page on 9 Dec 2026.
  assert.doesNotMatch(html, /dobré \d+ %|sk-prob|sk-share|Výhľad na|Bez snehu|scenár/);
  const allowed = new Set(["https://open-meteo.com/", "https://data.hub.geosphere.at/", "https://ehyd.gv.at/", cfg.avalanche.provider.url, cfg.avalanche.site.url, cfg.operations.lifts.home, cfg.operations.snow.url, cfg.webcams.provider.url, ...cfg.resorts.flatMap((r) => [r.links.snowReport, r.links.webcam, `https://winter.intermaps.com/${r.operations.intermaps}`, ...r.webcams.map((c) => `https://www.foto-webcam.eu/webcam/${c.id}/`)])]);
  const markup = page.replace(/<script type="module">[\s\S]*?<\/script>/, "");
  const hrefs = [...markup.matchAll(/<(?:a|link) [^>]*?href="([^"]+)"/g)].map((m) => m[1].replace(/&amp;/g, "&"));
  for (const href of hrefs) assert.ok(allowed.has(href), `neočakávaný odkaz ${href}`);
  for (const r of cfg.resorts) {
    assert.ok(hrefs.includes(r.links.snowReport), `${r.name}: snehová správa`);
    assert.ok(hrefs.includes(r.links.webcam), `${r.name}: webkamera`);
  }
  // The footer is one line (step 15c): a button that opens the dialog "Použité dáta" - by itself in
  // newer browsers (commandfor), by the page's script in the others - and for a reader without
  // JavaScript the same paragraphs in the footer.
  const footer = page.slice(page.indexOf("<footer>"), page.indexOf("</footer>"));
  assert.match(footer, /^<footer>\s*<button type="button" id="sk-about-open" commandfor="sk-about" command="show-modal" aria-haspopup="dialog">Použité dáta<\/button>\s*<noscript>/);
  assert.equal(footer.replace(/<noscript>[\s\S]*<\/noscript>/, "").replace(/<[^>]+>/g, "").trim(), "Použité dáta");
  const dialog = page.slice(page.indexOf('<dialog id="sk-about"'), page.indexOf("</dialog>"));
  assert.match(dialog, /^<dialog id="sk-about" class="sk-about" aria-labelledby="sk-about-title" closedby="any">\s*<div class="sk-about-box">\s*<h2 id="sk-about-title">Použité dáta<\/h2>/);
  assert.match(dialog, /<form method="dialog"><button>Zavrieť<\/button><\/form>\s*<\/div>\s*$/);
  // The dialog names the data and its models, every source with its licence - what the footer said.
  const credits = [
    /<p>Predpoveď nevie, či je stredisko otvorené ani aký je sneh na zjazdovke\. Pred cestou pozrite snehovú správu a webkameru\.<\/p>/,
    /<p>Dáta: <a href="https:\/\/open-meteo\.com\/" target="_blank" rel="noopener">Open-Meteo<\/a> \(DWD ICON-D2 a ECMWF IFS\)\.<\/p>/,
    /GeoSphere Austria<\/a> \(CC BY 4\.0\) a <a href="https:\/\/ehyd\.gv\.at\/"[^>]*>eHYD<\/a> \(Datenquelle: ehyd\.gv\.at\)\./,
    /<p>Lavínové nebezpečenstvo: <a [^>]+>Lawinenwarndienst Kärnten<\/a> v spoločnej správe <a [^>]+>lawinen\.report<\/a> \(CC BY 4\.0\)\.<\/p>/,
    /<p>Hlásenia stredísk: [^<]*\(<a [^>]+>intermaps<\/a>\); [^<]*\(<a [^>]+>Kärnten Werbung<\/a>\)\. Údaje patria strediskám a týmto zdrojom\.<\/p>/,
  ];
  for (const re of credits) {
    assert.match(dialog, re);
    assert.match(footer.slice(footer.indexOf("<noscript>")), re);
  }
  // The dialog is outside the part of the page a refresh redraws.
  assert.ok(page.indexOf('<dialog id="sk-about"') > page.indexOf("</main>"));
  // Every pictogram a cell refers to is defined once at the top.
  for (const id of new Set([...html.matchAll(/<use href="#(sk-i-[a-z]+)"/g)].map((m) => m[1]))) assert.ok(html.includes(`<symbol id="${id}"`), id);
  // The page's stylesheet shows the chart of the checked day only and marks its tab - without a script:
  // a rule per day button, five of them (the resorts' first days can be a day apart).
  const style = page.slice(page.indexOf("<style>"), page.indexOf("</style>"));
  assert.ok(style.includes(".sk-day { grid-area: 1 / 1; min-width: 0; visibility: hidden; }"), "dni ležia na sebe a sú skryté");
  for (let i = 0; i <= 4; i++) {
    assert.ok(style.includes(`#sk-d${i}:checked ~ .sk-grid .sk-day${i} { visibility: visible; }`), `deň ${i}: graf`);
    assert.ok(style.includes(`#sk-d${i}:checked ~ .sk-grid .sk-dt${i} { background: var(--accent);`), `deň ${i}: zvolený tab`);
    assert.ok(style.includes(`#sk-d${i}:focus-visible ~ .sk-grid .sk-dt${i} { outline:`), `deň ${i}: klávesnica`);
  }
  assert.ok(!style.includes("#sk-d5") && !style.includes("#sk-w"));
  // One look (step 18, the owner): light with dark text, no dark variant, and larger type - the page's
  // sizes are in rem over a root of 112.5 %.
  assert.doesNotMatch(style, /prefers-color-scheme|color-scheme: dark/);
  assert.ok(style.includes("color-scheme: light;") && style.includes("--text: #101418; --muted: #3f4850;"));
  assert.ok(style.includes("html { font-size: 112.5%; }"));
  assert.doesNotMatch(style, /font-size: 0\.[0-5]\d*rem/, "žiadny text pod 0,6 rem");
  assert.match(style, /\.sk-dt \{[^}]*border: 1px solid var\(--hairline\); border-radius: 10px;/);
  assert.doesNotMatch(style, /sk-dtag|sk-outlook/);
});

test("stránka, záložky: tlačidlo na stredisko, otvorené je odporúčané alebo zvolené; pravidlá štýlu skryjú ostatné aj bez skriptu", () => {
  const snap = weatherSnapshot({ now: wetDay });
  const render = clientRender();
  const tabs = (html: string) => [...html.matchAll(/<input class="sk-tabsw" type="radio" name="sk-tab" id="sk-t-([a-z-]+)" value="([a-z-]+)"( checked)?>/g)];
  const first = render.renderSki(snap, at(10));
  // One radio button per resort, in the order of the config, ahead of the tabs and of the resorts.
  assert.deepEqual(tabs(first).map((m) => m[1]), cfg.resorts.map((r) => r.id));
  assert.deepEqual(tabs(first).map((m) => m[2]), cfg.resorts.map((r) => r.id));
  assert.equal(tabs(first).filter((m) => m[3]).length, 1, "otvorená je jedna záložka");
  assert.ok(first.lastIndexOf('class="sk-tabsw"') < first.indexOf('<div class="sk-tabs">'));
  assert.ok(first.indexOf('<div class="sk-tabs">') < first.indexOf('<div class="sk-grid">'));
  const bar = first.slice(first.indexOf('<div class="sk-tabs">'), first.indexOf('<div class="sk-grid">'));
  assert.equal(bar, `<div class="sk-tabs">${cfg.resorts.map((r) => `<label for="sk-t-${r.id}">${r.shortName}</label>`).join("")}</div>`);
  // Every resort is still in the page - the stylesheet hides the ones whose tab is not open.
  for (const r of cfg.resorts) assert.ok(first.includes(`<section class="sk-resort" id="sk-r-${r.id}">`), r.name);
  // The reader's tab survives a re-render; an id the config does not know is no choice at all.
  const other = render.renderSki(snap, at(10), { resort: cfg.resorts[2].id });
  assert.deepEqual(tabs(other).map((m) => !!m[3]), cfg.resorts.map((_, i) => i === 2));
  const unknown = render.renderSki(snap, at(10), { resort: "nikde" });
  assert.deepEqual(tabs(unknown).map((m) => !!m[3]), tabs(first).map((m) => !!m[3]));
  // Step 18b: the open tab is the resort the page's header recommends - here the only one
  // without gusts of 45 km/h - whatever was open on the last visit; the reader's own tab comes first.
  const openOf = (html: string) => tabs(html).filter((m) => m[3]).map((m) => m[1]);
  const windy = snapshotFor((p) => (Math.floor(p / 2) === 2 ? {} : { gust: 45 }), undefined, DAY, {}, null, operationsFor());
  assert.equal(render.renderPick(windy, at(10)), `Odporúčané: <label for="sk-t-${TURRACH.id}">${TURRACH.shortName}</label>`);
  assert.deepEqual(openOf(render.renderSki(windy, at(10))), [TURRACH.id]);
  assert.deepEqual(openOf(render.renderSki(windy, at(10), { lastResort: FALKERT.id })), [TURRACH.id]);
  assert.deepEqual(openOf(render.renderSki(windy, at(10), { resort: BKK.id, lastResort: FALKERT.id })), [BKK.id]);
  // Several equal: the first one the header names. Hochrindl and Turracher Höhe are calm, the rest windy.
  const two = snapshotFor((p) => (Math.floor(p / 2) >= 2 ? {} : { gust: 45 }));
  for (const r of two.horizons.now.resorts) (r.days[0] as { goodPct: number | null }).goodPct = 50;
  const twoPage = render.renderSki(two, at(10), { lastResort: BKK.id });
  const twoPick = render.renderPick(two, at(10)).match(/^Odporúčané: <label for="sk-t-([a-z-]+)">[^<]+<\/label> alebo <label /);
  assert.ok(twoPick, "dve rovnocenné strediská");
  assert.deepEqual(openOf(twoPage), [twoPick![1]]);
  assert.notEqual(openOf(twoPage)[0], cfg.resorts[0].id);
  // No resort recommended (gusts of 70 km/h everywhere): the tab of the last visit, else the first.
  const storm = snapshotFor(() => ({ gust: 70 }));
  assert.equal(render.renderPick(storm, at(10)), "Odporúčané: žiadne, všade zlé podmienky");
  assert.deepEqual(openOf(render.renderSki(storm, at(10), { lastResort: FALKERT.id })), [FALKERT.id]);
  assert.deepEqual(openOf(render.renderSki(storm, at(10), { lastResort: "nikde" })), [cfg.resorts[0].id]);
  assert.deepEqual(openOf(render.renderSki(storm, at(10))), [cfg.resorts[0].id]);
  // The chart's day and the resort's tab are independent choices (the days have a test of their own).
  const both = render.renderSki(snap, at(10), { day: addDays(DAY, 2), resort: cfg.resorts[1].id });
  assert.match(both, new RegExp(`id="sk-d2" value="${addDays(DAY, 2)}" aria-label="Deň grafu: nedeľa 17\\.${NBSP}1\\." checked>`));
  assert.deepEqual(tabs(both).map((m) => !!m[3]), cfg.resorts.map((_, i) => i === 1));
  assert.equal([...first.matchAll(/ checked>/g)].length, 2, "jeden zvolený deň a jedna otvorená záložka");
  // The generated page carries the three rules of every resort: hide, open tab, keyboard focus.
  const page = renderSkiPage(snap);
  const style = page.slice(page.indexOf("<style>"), page.indexOf("</style>"));
  for (const r of cfg.resorts) {
    assert.ok(style.includes(`input[id="sk-t-${r.id}"]:not(:checked) ~ .sk-grid [id="sk-r-${r.id}"] { display: none; }`), `${r.name}: skrytie`);
    assert.ok(style.includes(`input[id="sk-t-${r.id}"]:checked ~ .sk-tabs label[for="sk-t-${r.id}"] {`), `${r.name}: otvorená záložka`);
    assert.ok(style.includes(`input[id="sk-t-${r.id}"]:focus-visible ~ .sk-tabs label[for="sk-t-${r.id}"] {`), `${r.name}: klávesnica`);
  }
  assert.ok(!page.includes("sk-nav"));
  // Nothing stands between the header and the tabs; the model is named under each day's chart.
  assert.ok(first.indexOf('<input class="sk-tabsw"') < first.search(/<p[ >]/), "pred záložkami nie je žiadny odsek");
});

test("otvorená stránka: otvorí záložku odporúčaného strediska, nie tú z minulej návštevy; záložka, ktorú otvorí čitateľ, drží do konca dňa a zapamätá sa", async () => {
  const openOf = (html: unknown) => [...String(html).matchAll(/id="sk-t-([a-z-]+)" value="[a-z-]+" checked>/g)].map((m) => m[1]);
  const windy = snapshotFor((p) => (Math.floor(p / 2) === 2 ? {} : { gust: 45 }), undefined, DAY, {}, null, operationsFor());
  const stored: Record<string, string> = { "sk-resort": FALKERT.id };
  const localStorage = { getItem: (k: string) => stored[k] ?? null, setItem: (k: string, v: string) => void (stored[k] = v) };
  // The change listeners of the page booted last (the page hooks more than one on its main part).
  let listeners: ((e: unknown) => void)[] = [];
  const change = (e: unknown) => listeners.forEach((fn) => fn(e));
  const hook = (el: (id: string) => Record<string, unknown>) => {
    listeners = [];
    el("sk-main").addEventListener = (type: string, fn: (e: unknown) => void) => {
      if (type === "change") listeners.push(fn);
    };
  };
  const page = bootPage(windy, at(10), serverDown, hook, { localStorage });
  assert.deepEqual(openOf(page.el("sk-main").innerHTML), [TURRACH.id]);
  // The header's line is drawn with the page, from the same data.
  assert.equal(page.el("sk-pick").innerHTML, `Odporúčané: <label for="sk-t-${TURRACH.id}">${TURRACH.shortName}</label>`);
  // The reader opens another resort: it stays open through the next redrawing (a failed refresh here)
  // and is remembered. Another control's change is not a tab.
  change({ target: { name: "sk-day", value: addDays(DAY, 1) } });
  change({ target: { name: "sk-tab", value: BKK.id } });
  assert.equal(stored["sk-resort"], BKK.id);
  await page.minuteAt(at(11) + 5 * 60_000);
  assert.ok(page.calls.length > 0, "obnova prebehla");
  assert.deepEqual(openOf(page.el("sk-main").innerHTML), [BKK.id]);
  // The next day the page is drawn again and starts on the recommended resort, like a page opened anew.
  await page.minuteAt(at(8, addDays(DAY, 1)));
  assert.deepEqual(openOf(page.el("sk-main").innerHTML), [TURRACH.id]);
  // Without a recommendation the page starts where the last visit ended; storage that throws or is
  // missing changes nothing else.
  const storm = snapshotFor(() => ({ gust: 70 }));
  assert.deepEqual(openOf(bootPage(storm, at(10), serverDown, hook, { localStorage }).el("sk-main").innerHTML), [BKK.id]);
  const broken = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } };
  const blocked = bootPage(windy, at(10), serverDown, hook, { localStorage: broken });
  assert.deepEqual(openOf(blocked.el("sk-main").innerHTML), [TURRACH.id]);
  change({ target: { name: "sk-tab", value: HOCHRINDL.id } });
  await blocked.minuteAt(at(11) + 5 * 60_000);
  assert.deepEqual(openOf(blocked.el("sk-main").innerHTML), [HOCHRINDL.id]);
  assert.deepEqual(openOf(bootPage(storm, at(10), serverDown).el("sk-main").innerHTML), [cfg.resorts[0].id]);
});

test("otvorená stránka: riadok Použité dáta otvorí dialóg raz, klik vedľa neho ho zavrie, klik doň nie; bez podpory dialógu sa nič nepokazí", async () => {
  const snap = snapshotFor();
  const handlers: Record<string, Record<string, (e?: unknown) => void>> = { open: {}, dialog: {} };
  let shown = 0;
  let box = { open: false } as { open: boolean };
  bootPage(snap, at(10), serverDown, (el) => {
    // The document's dialog and its button, with what the page uses of them.
    box = Object.assign(el("sk-about"), {
      open: false,
      showModal() {
        shown++;
        box.open = true;
      },
      close() {
        box.open = false;
      },
      addEventListener(type: string, fn: () => void) {
        handlers.dialog[type] = fn;
      },
    });
    el("sk-about-open").addEventListener = (type: string, fn: () => void) => {
      handlers.open[type] = fn;
    };
  });
  handlers.open.click();
  assert.deepEqual([box.open, shown], [true, 1]);
  // A browser that acts on the button's own command has opened it already: not a second time (which would throw).
  handlers.open.click();
  assert.equal(shown, 1);
  // A click inside the box (on its content) leaves it open; one on the dialog itself - its backdrop - closes it.
  handlers.dialog.click({ target: { tagName: "P" } });
  assert.equal(box.open, true);
  handlers.dialog.click({ target: box });
  assert.equal(box.open, false);
  // A browser without <dialog>: the page starts as before and hooks nothing.
  const none: string[] = [];
  bootPage(snap, at(10), serverDown, (el) => {
    el("sk-about-open").addEventListener = (type: string) => {
      none.push(type);
    };
  });
  assert.deepEqual(none, []);
});

test("stránka, bez Počasia teraz: sekcia ani jej dlaždice na stránke nie sú v žiadnej hodine; snímka hodnoty „teraz“ nesie ďalej", () => {
  const render = clientRender();
  const snap = weatherSnapshot({ now: wetDay, fetchedAtMs: at(10) });
  // Whenever the page is read - a dry hour, a wet one, long after the snapshot's last hour.
  for (const nowMs of [at(10) + 20 * 60_000, at(10) + 40 * 60_000, at(10, addDays(DAY, 1))]) {
    const html = render.renderSki(snap, nowMs);
    assert.doesNotMatch(html, /Počasie teraz|sk-facts|<table|sk-over|model pre|posledná hodina v dátach|Obloha a zrážky|nad nulou<\/small>/);
    // What the section said of the base is still on the page: the valley's sentence in the chart.
    assert.equal(html.split('<h3 class="sk-vh">Stredisko hlási</h3>').length - 1, R);
  }
  // The snapshot is unchanged (version 14): "current" stays for the season log and a later use.
  const cur = (snap.horizons.now.resorts[0] as unknown as { current: Current }).current;
  assert.ok(cur.timesMs.length > 0 && cur.levels.top && cur.levels.base);
});

test("viditeľnosť pri hornej stanici: zlá v oblaku, pri hustom sneženiu a pod 1 km, zhoršená pri slabšom sneženiu a pod 5 km, inak dobrá; chýbajúci údaj nikdy nedá „dobrá“", () => {
  type V = { inCloud?: boolean | null; precip?: number | null; temp?: number | null; vis?: number | null };
  const curOf = (o: V) => ({
    timesMs: [at(10)],
    visibilityM: [o.vis === undefined ? 20_000 : o.vis],
    levels: { top: { tempC: [o.temp === undefined ? -5 : o.temp], precipMm: [o.precip === undefined ? 0 : o.precip], inCloud: [o.inCloud === undefined ? false : o.inCloud] } },
  });
  const vis = (o: V) => visibilityAt(curOf(o), 0, cfg);
  const good = { level: "good", cause: null };
  assert.deepEqual(vis({}), good);
  // In cloud comes first, whatever the 9 km cell says.
  assert.deepEqual(vis({ inCloud: true, vis: 40_000 }), { level: "poor", cause: "cloud" });
  assert.deepEqual(vis({ inCloud: true, precip: 2 }), { level: "poor", cause: "cloud" });
  // Snow at the cold top: 1 mm of water is 0.7 cm, heavy; less is lighter snow; under 0.2 mm a trace.
  assert.deepEqual(vis({ precip: 1 }), { level: "poor", cause: "heavySnow" });
  assert.deepEqual(vis({ precip: 0.9 }), { level: "reduced", cause: "snow" });
  assert.deepEqual(vis({ precip: 0.2 }), { level: "reduced", cause: "snow" });
  assert.deepEqual(vis({ precip: 0.1 }), good);
  // The same water as rain (above 1 °C at the top) does not lower it; the model's metres carry that.
  assert.deepEqual(vis({ precip: 2, temp: 2 }), good);
  // The model's metres: under 1 km poor, under 5 km reduced, the limits themselves the better side.
  assert.deepEqual(vis({ vis: 999 }), { level: "poor", cause: "fog" });
  assert.deepEqual(vis({ vis: 1000 }), { level: "reduced", cause: "haze" });
  assert.deepEqual(vis({ vis: 4999 }), { level: "reduced", cause: "haze" });
  assert.deepEqual(vis({ vis: 5000 }), good);
  // The worse cause wins.
  assert.deepEqual(vis({ precip: 0.5, vis: 800 }), { level: "poor", cause: "fog" });
  assert.deepEqual(vis({ precip: 0.5, vis: 3000 }), { level: "reduced", cause: "snow" });
  // A missing input never makes it "good"; a known reason to be worse still counts.
  for (const o of [{ inCloud: null }, { vis: null }, { temp: null }, { precip: null }]) assert.deepEqual(vis(o), { level: null, cause: null }, JSON.stringify(o));
  assert.deepEqual(vis({ inCloud: null, vis: 500 }), { level: "poor", cause: "fog" });
  assert.deepEqual(vis({ vis: null, precip: 0.5 }), { level: "reduced", cause: "snow" });
  assert.deepEqual(vis({ inCloud: null, precip: 1 }), { level: "poor", cause: "heavySnow" });
  assert.deepEqual(visibilityAt(null, 0, cfg), { level: null, cause: null });
  assert.deepEqual(visibilityAt(curOf({}), 1, cfg), { level: null, cause: null });

  // From the responses: in cloud by ICON-D2's levels over each station, the metres from the IFS
  // response at the top station's stamps of "now".
  const render = clientRender();
  const clear: Record<number, Level> = Object.fromEntries(Object.entries(D2_LEVELS).map(([k, l]) => [k, { ...l, cloud: 0 }]));
  const snap = weatherSnapshot({ now: (p, m, t) => ({ ...wetDay(p, m, t), levels: clear }), short: (p, _m, t) => ({ vis: p === TOP ? (t === at(11) ? 800 : 3000) : 50_000 }) });
  const cur = (snap.horizons.now.resorts[0] as unknown as { current: Current & { visibilityM: (number | null)[] } }).current;
  assert.equal(cur.visibilityM.length, cur.timesMs.length);
  assert.ok(cur.visibilityM.every((v, i) => v === (cur.timesMs[i] === at(11) ? 800 : 3000)));
  assert.ok(cur.levels.top!.inCloud.every((v) => v === false));
  const cloudy = (weatherSnapshot({ now: wetDay }).horizons.now.resorts[0] as unknown as { current: Current }).current;
  assert.ok(cloudy.levels.top!.inCloud.every((v) => v === true), "2043 m leží v oblaku nad 2000 m");
  assert.ok(cloudy.levels.base!.inCloud.every((v) => v === false));
  // On the page the rule speaks in the day chart (the tile of "Počasie teraz" until step 18): what an
  // hour of the chart says of the visibility when pointed at.
  const hour = (h: number, s: unknown = snap) => viewOf(resortHtml(render.renderSki(s, at(10)))).match(new RegExp(`<title>${h}:00 ·[^<]* · (viditeľnosť [^<]*)</title>`))![1];
  assert.equal(hour(10), `viditeľnosť zhoršená: v okolí opar (3${NBSP}km)`);
  // 11:00 snows 0.7 cm at the top and the cell is under 1 km: poor, the snow named first.
  assert.equal(hour(11), `viditeľnosť zlá: husté sneženie (v okolí 0,8${NBSP}km)`);
  // Without the IFS metres the hour has a dash, never "dobrá".
  const noMetres = weatherSnapshot({ now: (p, m, t) => ({ ...wetDay(p, m, t), levels: clear }) });
  assert.equal(hour(10, noMetres), "viditeľnosť –");
  // Good: clear at the top, no snow, far sight.
  const far = weatherSnapshot({ now: (p, m, t) => ({ ...wetDay(p, m, t), precip: 0, levels: clear }), short: () => ({ vis: 24_000 }) });
  assert.equal(hour(10, far), `viditeľnosť dobrá (v okolí 24${NBSP}km)`);
});

test("čas prevádzky strediska: vlastné hodiny strediska, inak spoločné z konfigurácie, inak 8:00–17:00; deň grafov je dnes do záverečnej, potom zajtra", () => {
  assert.deepEqual(liftHoursOf(cfg.resorts[0], cfg), { open: cfg.liftOpenHour, close: cfg.liftCloseHour, from: "config" });
  const own = { ...cfg.resorts[0], liftHours: { open: 8.5, close: 16.5 } };
  assert.deepEqual(liftHoursOf(own, cfg), { open: 8.5, close: 16.5, from: "resort" });
  assert.deepEqual(liftHoursOf(cfg.resorts[0], { timezone: tz }), { open: 8, close: 17, from: "default" });
  // Hours that make no sense are not used.
  assert.equal(liftHoursOf({ liftHours: { open: 16, close: 9 } }, cfg).from, "config");
  assert.equal(liftHoursOf({ liftHours: { open: 9 } }, cfg).from, "config");
  assert.equal(localHourMs(DAY, 8.5, tz), at(8) + 30 * 60_000);
  assert.equal(localHourMs(DAY, 16, tz), at(16));
  assert.equal(liftDayAt(at(16) - 1, cfg.resorts[0], cfg), DAY);
  assert.equal(liftDayAt(at(16), cfg.resorts[0], cfg), addDays(DAY, 1));
  assert.equal(liftDayAt(at(16) + 20 * 60_000, own, cfg), DAY);
  assert.equal(liftDayAt(at(16) + 30 * 60_000, own, cfg), addDays(DAY, 1));
});


test("hodinové čiary na čas prevádzky: od poludnia predošlého dňa po koniec dňa za posledným, v oboch deterministických horizontoch", () => {
  const snap = weatherSnapshot({ now: wetDay });
  const L = liftHourlyOf(snap);
  assert.equal(L.timesMs[0], at(13, addDays(DAY, -1)));
  assert.equal(L.timesMs[L.timesMs.length - 1], at(23, addDays(DAY, 1)));
  const i = (ms: number) => L.timesMs.indexOf(ms);
  assert.deepEqual([L.topTempC[i(at(11))], L.baseTempC[i(at(11))], L.windKmh[i(at(11))], L.gustKmh[i(at(11))], L.precipMm[i(at(11))], L.snowCm[i(at(11))]], [-6, 3, 8, 10, 1, 0.7]);
  // IFS's lines (step 14) reach through the day after its fifth - the request's extra day, which ends
  // at 23:00 - so the chart's fourth day is there after the lifts have closed too (step 15).
  const S = liftHourlyOf(snap, 0, "short");
  assert.equal(S.timesMs[0], at(13, addDays(DAY, -1)));
  assert.equal(S.timesMs[S.timesMs.length - 1], at(23, addDays(DAY, cfg.horizons.short.days)));
  assert.equal(S.timesMs.length, 11 + 24 * (cfg.horizons.short.days + 1));
  assert.equal(dayOf(snap, addDays(DAY, cfg.horizons.short.days), "short").complete, true);
  assert.equal((snap.horizons.long.resorts[0] as { liftHourly?: unknown }).liftHourly, undefined);
});

// ---------------------------------------------------------------------------
// The chart of a day and its tabs (step 15)
// ---------------------------------------------------------------------------

const D1 = addDays(DAY, 1);
const D2 = addDays(DAY, 2);
const D3 = addDays(DAY, 3);
const D4 = addDays(DAY, 4);
/** IFS days that differ from ICON-D2's: on the third day the top from −8 to −3 °C (at 13:00), 1 mm of
 * snow at 11:00 and at 12:00 and a gust of 65 km/h at 13:00; on the fourth +2 °C at the top with 2 mm of
 * rain at 13:00; on the fifth a gust of 61 km/h at noon - an hour the model's three-hourly step does
 * not have; the base at +1 °C; the mean wind 8 km/h, under the calmest gust. */
const outlook: Fill = (p, _m, t) => ({
  temp: p === BASE ? 1 : t >= at(0, D3) && t < at(0, D4) ? 2 : t === at(13, D2) ? -3 : -8,
  precip: p === TOP && (t === at(11, D2) || t === at(12, D2)) ? 1 : p === TOP && t === at(13, D3) ? 2 : 0,
  gust: p === TOP && t === at(13, D2) ? 65 : p === TOP && t === at(12, D4) ? 61 : 10,
  wind: 8,
  sky: 50,
});
/** Open-Meteo's metadata of an IFS run started at `runMs`. */
const runMeta = (runMs: number) => ({ last_run_initialisation_time: runMs / 1000, data_end_time: runMs / 1000 + 360 * 3600, update_interval_seconds: 21_600 });
/** The page's day buttons: [index, date, name, checked]. */
const dayButtons = (html: string) => [...html.matchAll(/<input class="sk-daysw" type="radio" name="sk-day" id="sk-d(\d)" value="([\d-]+)" aria-label="Deň grafu: ([^"]+)"( checked)?>/g)].map((m) => [Number(m[1]), m[2], m[3], !!m[4]]);
/** The points of a line of a day chart: [class, points, pieces]. */
const pathsOf = (view: string) => [...view.matchAll(/<path class="sk-line (sk-[a-z]+)" d="([^"]+)"/g)].map((m) => [m[1], m[2].split(/[ML]/).length - 1, m[2].split("M").length - 1]);
/** A line of a day chart as its points [x, y], in the order drawn. */
const pointsOf = (view: string, cls: string) => view.match(new RegExp(`<path class="sk-line ${cls}" d="([^"]+)"`))![1].split(/[ML]/).filter(Boolean).map((xy) => xy.split(",").map(Number));
/** The dots of a coarse model's lines in a day chart, by line: { "sk-top": ["75.6", ...] }. */
const dotsOf = (view: string) => {
  const out: Record<string, string[]> = {};
  for (const m of view.matchAll(/<circle class="sk-pt (sk-[a-z]+)" cx="([\d.]+)"/g)) (out[m[1]] ??= []).push(m[2]);
  return out;
};
/** The bars of "Zrážky" in a day chart: [class, x, width], without the legend's swatches. */
const barsOf = (view: string) => [...view.matchAll(/<rect class="sk-bar (sk-snow|sk-rain)" x="([\d.]+)" y="[\d.]+" width="([\d.]+)"/g)].map((m) => [m[1], m[2], m[3]]);
/** Where the gusts' column of an hour starts in the default chart (34 to 318 over the lift hours 9-16):
 * half an hour wide and centred on its hour, the first and the last moved inside the plot. */
const GUST_COL_W = 284 / 7 / 2;
const gustColX = (hour: number) => Math.max(34 + ((hour - 9) / 7) * 284 - GUST_COL_W / 2, 34).toFixed(1);
/** Its width: a column on the day's first or last hour is cut at the plot's edge (step 18e). */
const gustColW = (hour: number) => Number((hour === 9 || hour === 16 ? GUST_COL_W / 2 : GUST_COL_W).toFixed(1));
/** The gusts' columns of a day chart (step 18d): [x, y, width, height] of each, in the order drawn. */
const gustBarsOf = (view: string) => [...view.matchAll(/<rect class="sk-bar sk-gust" x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"\/>/g)].map((m) => m.slice(1, 5).map(Number));

test("modelStepH a onStep: IFS je hodinový do 90 h po behu, potom trojhodinový; bez času behu trojhodinový všade; ICON-D2 hodinový", () => {
  const ifs = cfg.horizons.short;
  assert.deepEqual(ifs.steps, { hourlyLeadH: 90, laterH: 3 });
  assert.equal(ifs.levels.stepH, 3);
  const run = Date.UTC(2027, 0, 14, 18);
  assert.equal(modelStepH(ifs, run, run), 1);
  assert.equal(modelStepH(ifs, run, run + 90 * HOUR_MS), 1);
  assert.equal(modelStepH(ifs, run, run + 91 * HOUR_MS), 3);
  // Without the run's time nothing says which hours are the model's own: the coarser step everywhere.
  assert.equal(modelStepH(ifs, null, run), 3);
  assert.equal(modelStepH(ifs, undefined, run), 3);
  // A model without steps in the config (ICON-D2) gives every hour.
  assert.equal(modelStepH(cfg.horizons.now, null, run), 1);
  assert.equal(modelStepH(null, null, run), 1);
  // The three-hourly stamps are 00, 03, ... UTC - 10:00, 13:00 and 16:00 of a winter lift day.
  assert.deepEqual([9, 10, 11, 12, 13, 14, 15, 16].filter((h) => onStep(at(h), 3)), [10, 13, 16]);
  assert.ok([9, 10, 11].every((h) => onStep(at(h), 1)));
  assert.equal(onStep(at(10) + 60_000, 1), false);
});

test("stránka, taby dní: Dnes a tri ďalšie dni, po záverečnej Zajtra; tab hovorí oblohu a nový sneh počas prevádzky od 1 cm, inak teplotu; upozornenie v popise pri nárazoch nad 60 km/h a pri daždi, bez bodky; dni z IFS bez slova výhľad", () => {
  const render = clientRender();
  const snap = weatherSnapshot({ now: wetDay, short: outlook });
  const page = (nowMs = at(10), s: unknown = snap, view: object = {}) => render.renderSki(s, nowMs, view);
  const tabs = (nowMs = at(10), s: unknown = snap, resort = 0) => tabsOf(resortHtml(page(nowMs, s), resort));
  const models = (nowMs = at(10), s: unknown = snap, resort = 0) => modelsOf(resortHtml(page(nowMs, s), resort));
  const open = tabs();
  // Four tabs: the day the lifts run and the three after it, a short weekday and the date.
  assert.deepEqual(open.map((t) => t.name), ["Dnes", `So 16.${NBSP}1.`, `Ne 17.${NBSP}1.`, `Po 18.${NBSP}1.`]);
  // ICON-D2 holds today and tomorrow whole; from the third day on the days are IFS's - which only the
  // line under the chart says: no word "výhľad" on a tab or in a chart (step 15c, the owner).
  assert.deepEqual(models(), ["fine", "fine", "coarse", "coarse"]);
  assert.doesNotMatch(page(), /výhľad|Výhľad|sk-dtag|sk-outlook/);
  // Today three snowy hours of 1 mm at −6 °C; tomorrow dry, the top at −6 °C all day; the third day 2 mm
  // of snow at −8 °C; the fourth +2 °C with rain - the new snow in cm, without it the top's temperature.
  assert.deepEqual(open.map((t) => t.value), [`2,1${NBSP}cm`, `−6${NBSP}°C`, `1,4${NBSP}cm`, `2${NBSP}°C`]);
  assert.deepEqual(open.map((t) => t.short), [`2,1${NBSP}cm`, "−6°", `1,4${NBSP}cm`, "2°"]);
  assert.deepEqual(open.map((t) => t.sky), ["snow", "fog", "snow", "partly"]);
  // The warning in the tab's title (a dot on the tab until step 18): gusts of 65 km/h on the third day, rain at the top on the fourth.
  assert.deepEqual(open.map((t) => t.warn), [false, false, true, true]);
  // Pointed at, a tab says the same in words.
  assert.deepEqual(open.map((t) => t.title), [
    `dnes · piatok 15.${NBSP}1. · sneží · nový sneh 2,1${NBSP}cm`,
    `zajtra · sobota 16.${NBSP}1. · hmla · teplota −6${NBSP}°C`,
    `nedeľa 17.${NBSP}1. · sneží · nový sneh 1,4${NBSP}cm · pozor: nárazy nad 60${NBSP}km/h`,
    `pondelok 18.${NBSP}1. · polojasno · teplota 2${NBSP}°C · pozor: dážď`,
  ]);
  // New snow is named from 1 cm, as the tab writes it (step 16, the owner): a dusting leaves the tab
  // with the top's temperatures, like a day without snow - the chart and its words still have it.
  const dusting = (mm: number) => weatherSnapshot({ now: (p, _m, t) => ({ temp: tempOf(p), precip: t === at(11) ? mm : 0, wind: 8, sky: 50 }), short: outlook });
  const light = tabs(at(10), dusting(0.3))[0];
  assert.deepEqual([light.value, light.short, light.title], [`−6${NBSP}°C`, "−6°", `dnes · piatok 15.${NBSP}1. · polojasno · teplota −6${NBSP}°C`]);
  assert.ok(labelOf(viewOf(resortHtml(page(at(10), dusting(0.3))), 0)).includes(`; nový sneh 0,2${NBSP}cm;`));
  assert.equal(barsOf(viewOf(resortHtml(page(at(10), dusting(0.3))), 0)).length, 1);
  // 1.3 mm is 0.9 cm - still the temperatures; 1.4 mm is 0.98 cm, which the tab writes as 1 cm.
  assert.equal(tabs(at(10), dusting(1.3))[0].value, `−6${NBSP}°C`);
  assert.deepEqual([tabs(at(10), dusting(1.4))[0].value, tabs(at(10), dusting(1.4))[0].title], [`1${NBSP}cm`, `dnes · piatok 15.${NBSP}1. · polojasno · nový sneh 1${NBSP}cm`]);
  // The tabs are labels of the page's day buttons: one per date, the first checked.
  assert.deepEqual(dayButtons(page()), [
    [0, DAY, `dnes · piatok 15.${NBSP}1.`, true],
    [1, D1, `zajtra · sobota 16.${NBSP}1.`, false],
    [2, D2, `nedeľa 17.${NBSP}1.`, false],
    [3, D3, `pondelok 18.${NBSP}1.`, false],
  ]);
  assert.deepEqual(open.map((t) => [t.button, t.cls]), [[0, "sk-dt0"], [1, "sk-dt1"], [2, "sk-dt2"], [3, "sk-dt3"]]);
  assert.ok(page().indexOf('class="sk-daysw"') < page().indexOf('<input class="sk-tabsw"'));
  // Every resort has the same four dates behind the same buttons, so the open day holds when the resort changes.
  for (let r = 0; r < R; r++) assert.deepEqual(tabs(at(10), snap, r).map((t) => [t.button, t.name]), open.map((t) => [t.button, t.name]));
  // The reader's day survives a re-render; a date the page has no tab for falls back to the first.
  assert.deepEqual(dayButtons(page(at(10), snap, { day: D2 })).map((b) => b[3]), [false, false, true, false]);
  for (const day of [D4, addDays(DAY, -1), "zajtra", 2]) assert.deepEqual(dayButtons(page(at(10), snap, { day })).map((b) => b[3]), [true, false, false, false], String(day));
  // The panels carry the same classes as their tabs, in the tabs' order.
  const block = resortHtml(page());
  assert.deepEqual([...block.matchAll(/<div class="sk-day ([^"]+)">/g)].map((m) => m[1]), ["sk-day0", "sk-day1", "sk-day2", "sk-day3"]);

  // A range of temperatures on a snowless day: lowest to highest, shorter on a narrow tab.
  const ranging = weatherSnapshot({ now: (p, m, t) => ({ ...wetDay(p, m, t), precip: 0, ...(p === TOP ? { temp: t === at(13) ? -3 : -6 } : {}) }), short: outlook });
  assert.deepEqual([tabs(at(10), ranging)[0].value, tabs(at(10), ranging)[0].short], [`−6 až −3${NBSP}°C`, "−6/−3°"]);
  // Gusts exactly on the limit are not over it; 1 km/h more is.
  const gusty = (g: number) => tabs(at(10), weatherSnapshot({ now: (p, m, t) => ({ ...wetDay(p, m, t), ...(p === TOP && t === at(12) ? { gust: g } : {}) }), short: outlook }))[0];
  assert.equal(gusty(cfg.rules.gustBadKmh).warn, false);
  assert.equal(gusty(cfg.rules.gustBadKmh + 1).warn, true);
  assert.match(gusty(cfg.rules.gustBadKmh + 1).title, new RegExp(`pozor: nárazy nad 60${NBSP}km/h$`));
  // Gusts outside the lift hours do not count.
  const night = tabs(at(10), weatherSnapshot({ now: (p, m, t) => ({ ...wetDay(p, m, t), ...(p === TOP && (t === at(8) || t === at(17)) ? { gust: 90 } : {}) }), short: outlook }))[0];
  assert.equal(night.warn, false);

  // Once the lifts have closed the first tab is tomorrow - also on a page that has not been refreshed yet.
  const closed = tabs(at(16));
  assert.deepEqual(closed.map((t) => t.name), ["Zajtra", `Ne 17.${NBSP}1.`, `Po 18.${NBSP}1.`, `Ut 19.${NBSP}1.`]);
  assert.deepEqual(models(at(16)), ["fine", "coarse", "coarse", "coarse"]);
  assert.deepEqual(dayButtons(page(at(16))).map((b) => [b[0], b[1], b[3]]), [[0, D1, true], [1, D2, false], [2, D3, false], [3, D4, false]]);
  assert.deepEqual(tabs(at(16) - 60_000).map((t) => t.name)[0], "Dnes");
  // The fifth day's gust of 61 km/h is at noon, which the three-hourly outlook does not have: it is not
  // drawn, so the tab has no dot for it either.
  assert.deepEqual(closed.map((t) => t.warn), [false, true, true, false]);
  assert.deepEqual(closed.map((t) => t.value), [`−6${NBSP}°C`, `1,4${NBSP}cm`, `2${NBSP}°C`, `−8${NBSP}°C`]);
  // A snapshot made in the evening starts with tomorrow by itself.
  const evening = weatherSnapshot({ now: wetDay, short: outlook, fetchedAtMs: at(18) });
  assert.equal(evening.firstDate, D1);
  assert.deepEqual(tabs(at(18) + 60_000, evening).map((t) => t.name), closed.map((t) => t.name));
  // ... and the morning after its first tab is "Dnes".
  assert.deepEqual(tabs(at(8, D1), evening).map((t) => t.name), ["Dnes", `Ne 17.${NBSP}1.`, `Po 18.${NBSP}1.`, `Ut 19.${NBSP}1.`]);

  // A resort with hours of its own: at 16:20 it is still open and the others have closed - the page has
  // a button for each of the five dates, and each resort's first or last tab also answers to the button
  // it has no day for, so some chart is open whichever date is checked.
  const own = { ...snap, config: { ...cfg, resorts: cfg.resorts.map((r, i) => (i === 0 ? { ...r, liftHours: { open: 8.5, close: 16.5 } } : r)) } };
  const late = at(16) + 20 * 60_000;
  assert.deepEqual(dayButtons(page(late, own)).map((b) => [b[0], b[1]]), [[0, DAY], [1, D1], [2, D2], [3, D3], [4, D4]]);
  assert.deepEqual(tabs(late, own, 0).map((t) => [t.name, t.button, t.cls]), [["Dnes", 0, "sk-dt0"], [`So 16.${NBSP}1.`, 1, "sk-dt1"], [`Ne 17.${NBSP}1.`, 2, "sk-dt2"], [`Po 18.${NBSP}1.`, 3, "sk-dt3 sk-dt4"]]);
  assert.deepEqual(tabs(late, own, 1).map((t) => [t.name, t.button, t.cls]), [["Zajtra", 1, "sk-dt1 sk-dt0"], [`Ne 17.${NBSP}1.`, 2, "sk-dt2"], [`Po 18.${NBSP}1.`, 3, "sk-dt3"], [`Ut 19.${NBSP}1.`, 4, "sk-dt4"]]);
  assert.deepEqual([...resortHtml(page(late, own), 1).matchAll(/<div class="sk-day ([^"]+)">/g)].map((m) => m[1]), ["sk-day1 sk-day0", "sk-day2", "sk-day3", "sk-day4"]);
  assert.match(resortHtml(page(late, own), 0), new RegExp(`<p class="sk-dayinfo"><b>Kaiserburgbahn II, 2043${NBSP}m</b> · 8:30${NBSP}–${NBSP}16:30</p>`));
  assert.match(resortHtml(page(late, own), 1), new RegExp(`<p class="sk-dayinfo"><b>${cfg.resorts[1].top.name}, \\d+${NBSP}m</b> · 9:00${NBSP}–${NBSP}16:00</p>`));

  // Where the fine model ends comes from the data: a missing hour tomorrow makes tomorrow an outlook
  // day, and so is every day after it.
  const holed = weatherSnapshot({ now: (p, m, t) => ({ ...wetDay(p, m, t), ...(p === TOP && t === at(12, D1) ? { temp: null } : {}) }), short: outlook });
  assert.deepEqual(models(at(10), holed), ["fine", "coarse", "coarse", "coarse"]);
  // A snapshot read late in its first day has that day's last hours only: still the fine model's.
  const lateFetch = weatherSnapshot({ now: wetDay, short: outlook, fetchedAtMs: at(14) });
  assert.deepEqual(models(at(14), lateFetch), ["fine", "fine", "coarse", "coarse"]);
  // A snapshot without the hourly lines (an older one) keeps the tabs and says so instead of drawing empty charts.
  const strip = (h: { resorts: object[] }) => ({ ...h, resorts: h.resorts.map((r) => ({ ...r, liftHourly: undefined })) });
  const bare = { ...snap, horizons: { ...snap.horizons, now: strip(snap.horizons.now), short: strip(snap.horizons.short) } };
  const bareBlock = resortHtml(page(at(10), bare));
  assert.deepEqual(tabsOf(bareBlock).map((t) => [t.name, t.value, t.sky, t.warn]), ["Dnes", `So 16.${NBSP}1.`, `Ne 17.${NBSP}1.`, `Po 18.${NBSP}1.`].map((n) => [n, "–", null, false]));
  assert.deepEqual(modelsOf(bareBlock), [null, null, null, null]);
  assert.equal([...bareBlock.matchAll(/<div class="sk-wx"><p class="sk-none">Hodinové hodnoty na čas prevádzky nie sú k dispozícii\.<\/p><\/div><\/div>/g)].length, 4);
  assert.doesNotMatch(bareBlock, /sk-liftsvg|sk-src/);
  // Without the fine model's lines alone every day is the coarser model's, today too.
  const coarseOnly = { ...snap, horizons: { ...snap.horizons, now: strip(snap.horizons.now) } };
  assert.deepEqual(models(at(10), coarseOnly), ["coarse", "coarse", "coarse", "coarse"]);
});

test("stránka, graf dňa: hodiny prevádzky hornej stanice s čiarou teraz len v Dnes; teplota, vietor, zrážky v mm a viditeľnosť; pod grafom nič, pri menej presnom dni veta o tom", () => {
  const render = clientRender();
  const snap = weatherSnapshot({ now: wetDay, short: outlook });
  const part = (k = 0, nowMs = at(10) + 20 * 60_000, s: unknown = snap, resort = 0, width?: number) => viewOf(resortHtml(render.renderSki(s, nowMs, { width }), resort), k);
  const dash = `${NBSP}–${NBSP}`;
  const ten = part();
  assert.ok(ten.startsWith(`sk-day0"><p class="sk-dayinfo"><b>Kaiserburgbahn II, 2043${NBSP}m</b> · 9:00${dash}16:00</p><div class="sk-wx"><div class="sk-plot"><svg class="sk-svg sk-liftsvg" viewBox="0 0 360 `), ten.slice(0, 200));
  // No head and no tiles over the chart, no mark of the night's snow (steps 14d and 14e).
  assert.doesNotMatch(ten, /sk-dh|sk-facts|<dl|sk-night/);
  assert.equal(labelOf(ten), `${cfg.resorts[0].name}, dnes · piatok 15.${NBSP}1., Kaiserburgbahn II 2043${NBSP}m, prevádzka 9:00${dash}16:00: teplota −6${NBSP}°C; dole (1017${NBSP}m) celý deň nad nulou, do 3${NBSP}°C; vietor do 8${NBSP}km/h; nárazy do 10${NBSP}km/h; nový sneh 2,1${NBSP}cm; oblačnosť polojasno 9:00–16:00; viditeľnosť zlá 9:00–16:00`);
  // Three rows - what falls at the cold top is snow - and the visibility strip; the axis runs from
  // opening to closing with a label per hour, in a row under the chart - its x axis (step 15b; over
  // the chart in step 14d): under the strip, the last thing in the drawing.
  assert.deepEqual(rowsOf(ten), ["Teplota (°C)", "Vietor (km/h)", "Zrážky (mm za hodinu)", "Oblačnosť", "Viditeľnosť"]);
  const hourTicks = [...ten.matchAll(/<text class="sk-tick" x="([\d.]+)" y="(\d+)" text-anchor="(start|middle)">(\d+:00)</g)].map((m) => ({ x: m[1], y: Number(m[2]), anchor: m[3], text: m[4] }));
  assert.deepEqual(hourTicks.map((t) => t.text), ["9:00", "10:00", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00"]);
  assert.deepEqual([hourTicks[0].x, hourTicks[0].anchor, hourTicks[7].x, hourTicks[7].anchor], ["34.0", "start", "318.0", "middle"]);
  const chartHeight = Number(ten.match(/viewBox="0 0 360 (\d+)"/)![1]);
  const stripTop = Number(rowTops(ten).find((r) => r[0] === "Viditeľnosť")![1]);
  assert.equal(new Set(hourTicks.map((t) => t.y)).size, 1);
  // The strip (its title row, the legend's line when it has one, 18 units of spans) ends above the
  // labels; they keep 3 units to the drawing's bottom edge.
  assert.ok(hourTicks[0].y - 9 >= stripTop + 16 + 18, `${hourTicks[0].y} ${stripTop}`);
  assert.equal(hourTicks[0].y, chartHeight - 3);
  // The top station is in cloud all day: one span over the whole axis, named with its cause.
  assert.deepEqual([...ten.matchAll(/<rect class="sk-vspan (sk-v-[a-z]+)" x="([\d.]+)" y="16" width="([\d.]+)"/g)].map((m) => [m[1], m[2], m[3]]), [["sk-v-poor", "34.0", "284.0"]]);
  assert.match(ten, /<text class="sk-vword sk-v-poor" x="176\.0" y="\d+" text-anchor="middle">zlá · v oblaku<\/text>/);
  // The top's temperature alone (step 14e) and the mean wind as lines over the eight stamps
  // 9:00-16:00, whole, without dots - the fine model has every hour - and the 0 °C line. The gusts
  // are no line (step 18d): a column per stamp.
  assert.deepEqual(pathsOf(ten), [["sk-top", 8, 1], ["sk-mean", 8, 1]]);
  assert.deepEqual(dotsOf(ten), {});
  assert.equal([...ten.matchAll(/<line class="sk-ref sk-zero"/g)].length, 1);
  // The gust limits (step 14): dashed lines in the plot, their numbers on the axis, their meaning in the
  // key over the row.
  assert.deepEqual([...ten.matchAll(/<text class="sk-tick sk-reftick"[^>]*>(\d+)</g)].map((m) => m[1]), [String(cfg.rules.gustFairKmh), String(cfg.rules.gustBadKmh)]);
  assert.match(ten, new RegExp(`<text class="sk-tick" x="[\\d.]+" y="11">${cfg.rules.gustFairKmh} veterno</text>`));
  assert.match(ten, new RegExp(`<text class="sk-tick" x="[\\d.]+" y="11">${cfg.rules.gustBadKmh} lanovky môžu stáť</text>`));
  // The gusts' columns and the mean wind's line are named where they end, in the margin right of the
  // plot: the gusts (10) over the mean wind (8), both the cell's 10 m values (step 16).
  assert.deepEqual([...ten.matchAll(/<text class="sk-endlabel (sk-[a-z]+)" x="322" y="([\d.]+)">([^<]+)</g)].map((m) => [m[1], m[3]]).sort(), [["sk-soft", "nárazy"], ["sk-strong", "priemer"]]);
  const endY = (word: string) => Number(ten.match(new RegExp(`<text class="sk-endlabel sk-[a-z]+" x="322" y="([\\d.]+)">${word}<`))![1]);
  assert.ok(endY("nárazy") < endY("priemer"));
  // One column per hour of the lift day, each half an hour wide, of one height (gusts of 10) and
  // standing on the axis; the first starts at the plot's left edge and the last ends at its right one,
  // so none reaches the axis' numbers (which end at x 30). No band, no line of the gusts.
  const cols = gustBarsOf(ten);
  assert.deepEqual(cols.map((c) => c[0].toFixed(1)), [9, 10, 11, 12, 13, 14, 15, 16].map(gustColX));
  assert.deepEqual([cols[0][0], (cols[7][0] + cols[7][2]).toFixed(0)], [34, "318"]);
  assert.deepEqual(cols.map((c) => c[2]), [9, 10, 11, 12, 13, 14, 15, 16].map(gustColW));
  assert.equal(new Set(cols.map((c) => `${c[1]}/${c[3]}`)).size, 1);
  assert.doesNotMatch(ten, /sk-band|sk-line sk-gust|sk-warn1|sk-warn2/);
  // One bar per snowy hour, 1 mm of water (0.7 cm of snow) each, as wide as its hour (284 units over 7 hours, less the gap).
  assert.deepEqual(barsOf(ten), [["sk-snow", "75.6", "38.6"], ["sk-snow", "116.1", "38.6"], ["sk-snow", "156.7", "38.6"]]);
  // The row of what falls is lower than the temperature and the wind (step 14).
  const rowHeight = (title: string) => Number(ten.split(`>${title}</text>`)[1].match(/<line class="sk-gridline" x1="[\d.]+" x2="[\d.]+" y1="([\d.]+)"/)![1]) - 16;
  assert.ok(rowHeight("Zrážky (mm za hodinu)") < rowHeight("Teplota (°C)") * 0.75);
  // The "now" line at 10:20, a third into the second hour, in every panel and both strips; the word
  // "teraz" over it, under the hours' row.
  assert.equal([...ten.matchAll(/<line class="sk-nowline" x1="88\.1" x2="88\.1"/g)].length, 5);
  assert.match(ten, /<text class="sk-nowlabel" x="88\.1" y="9" text-anchor="middle">teraz<\/text>/);
  assert.ok(ten.includes(`<g transform="translate(0,12)"><text class="sk-ptitle" x="34" y="11">Teplota (°C)</text>`));
  // One strip per stamp that names the hour's values.
  assert.equal([...ten.matchAll(/<rect class="sk-hit"/g)].length, 8);
  assert.ok(ten.includes(`<title>11:00 · teplota −6${NBSP}°C · vietor 8${NBSP}km/h, nárazy 10${NBSP}km/h · nový sneh 0,7${NBSP}cm (1${NBSP}mm) · oblačnosť 50${NBSP}% (polojasno) · viditeľnosť zlá: v oblaku</title>`));
  assert.ok(ten.includes(`<title>10:00 · teplota −6${NBSP}°C · vietor 8${NBSP}km/h, nárazy 10${NBSP}km/h · bez zrážok · oblačnosť 50${NBSP}% (polojasno) · viditeľnosť zlá: v oblaku</title>`));
  // Only the top station is drawn (step 14e): no legend of the stations, no line of the base.
  assert.doesNotMatch(ten, /sk-legend|sk-base|>hore 2043|sk-warm|sk-outlook/);
  // Nothing under the chart of a day from the fine model (step 18: the model's name is gone).
  assert.ok(ten.endsWith(`</svg></div></div></div>`), ten.slice(-160));

  // The other tabs are other days: no "now" line in any of them, each named in its label.
  const others = [1, 2, 3].map((k) => part(k));
  for (const v of others) assert.doesNotMatch(v, /sk-nowl/);
  assert.match(labelOf(others[0]), new RegExp(`^${cfg.resorts[0].name}, zajtra · sobota 16\\.${NBSP}1\\., Kaiserburgbahn II 2043${NBSP}m, prevádzka 9:00${dash}16:00: teplota −6${NBSP}°C; .*; bez zrážok; oblačnosť polojasno 9:00–16:00; viditeľnosť zlá 9:00–16:00$`));
  assert.match(labelOf(others[1]), new RegExp(`^${cfg.resorts[0].name}, nedeľa 17\\.${NBSP}1\\., Kaiserburgbahn II 2043${NBSP}m, prevádzka 9:00${dash}16:00, menej presná predpoveď: teplota −8 až −3${NBSP}°C; `));
  assert.match(labelOf(others[2]), new RegExp(`^${cfg.resorts[0].name}, pondelok 18\\.${NBSP}1\\., Kaiserburgbahn II 2043${NBSP}m, prevádzka 9:00${dash}16:00, menej presná predpoveď: teplota 2${NBSP}°C, nad nulou 10:00–16:00; `));
  // A dry day of a resort that has something falling on another day keeps the row and says so in it.
  assert.deepEqual(rowsOf(others[0]), rowsOf(ten));
  assert.deepEqual(barsOf(others[0]), []);
  assert.match(others[0], /<text class="sk-plotnote" x="176\.0" y="[\d.]+" text-anchor="middle">počas prevádzky žiadne<\/text>/);
  assert.doesNotMatch(others[0], /sk-dry/);
  assert.doesNotMatch(ten, /sk-plotnote/);

  // Before the lifts open: the same day, no "now" line and no row for its word - the first row starts
  // at the drawing's top edge.
  const early = part(0, at(7));
  assert.doesNotMatch(early, /sk-nowl/);
  assert.ok(early.includes(`<g transform="translate(0,0)"><text class="sk-ptitle" x="34" y="11">Teplota (°C)</text>`));
  // Once the lifts have closed the first chart is tomorrow's.
  const closed = part(0, at(16));
  assert.match(labelOf(closed), /, zajtra · sobota 16\./);
  assert.doesNotMatch(closed, /sk-nowl|<rect class="sk-bar sk-snow" x=/);
  // Above the snow limit at the top the hour's bar is rain, blue in the same row, and the legend names both.
  const rainy = part(3);
  assert.deepEqual(barsOf(rainy).map((b) => b[0]), ["sk-rain"]);
  assert.deepEqual([...ten.matchAll(/<rect class="sk-bar (sk-[a-z]+) sk-swatch"[^>]*\/><text class="sk-tick"[^>]*>([^<]+)</g)].map((m) => [m[1], m[2]]), [["sk-snow", "sneh"], ["sk-rain", "dážď"]]);
  assert.match(labelOf(rainy), new RegExp(`; dážď 2${NBSP}mm; oblačnosť polojasno 10:00–16:00; viditeľnosť `));

  // A resort whose four days are all dry has no row of what falls: one line of text under each chart.
  const dry = weatherSnapshot({ now: (p, m, t) => ({ ...wetDay(p, m, t), precip: 0 }), short: (p, m, t) => ({ ...outlook(p, m, t), precip: 0 }) });
  for (let k = 0; k < 4; k++) {
    const v = part(k, at(10), dry);
    assert.deepEqual(rowsOf(v), ["Teplota (°C)", "Vietor (km/h)", "Oblačnosť", "Viditeľnosť"]);
    assert.ok(v.includes(`</svg></div><p class="sk-dry">Zrážky počas prevádzky: žiadne</p></div></div>`), String(k));
    assert.equal(v.includes('<p class="sk-src">'), k >= 2, String(k));
    assert.match(labelOf(v), /; bez zrážok; oblačnosť [^;]+; viditeľnosť /);
  }
  // A gap in the lift hours breaks the line, and neither the label nor the tab sums what they cannot.
  const gapSnap = weatherSnapshot({ now: (p, m, t) => ({ ...wetDay(p, m, t), ...(p === TOP && t === at(12) ? { temp: null, precip: null } : {}) }), short: outlook });
  const gap = part(0, at(10), gapSnap);
  assert.deepEqual(pathsOf(gap)[0], ["sk-top", 7, 2]);
  assert.match(labelOf(gap), /; zrážky bez údaja; /);
  assert.deepEqual(barsOf(gap).map((b) => b[1]), ["75.6", "156.7"]);
  // A resort with hours of its own: its axis, its label; the others keep the shared hours.
  const own = { ...snap, config: { ...cfg, resorts: cfg.resorts.map((r, i) => (i === 0 ? { ...r, liftHours: { open: 8.5, close: 16.5 } } : r)) } };
  assert.match(labelOf(part(0, at(10), own)), new RegExp(`prevádzka 8:30${dash}16:30:`));
  assert.match(labelOf(part(0, at(10), own, 1)), new RegExp(`prevádzka 9:00${dash}16:00:`));
  // Its lines run from edge to edge too: cut at 8:30 and 16:30 on their way to the hours outside.
  assert.deepEqual(pathsOf(part(0, at(10), own))[0], ["sk-top", 10, 1]);
  assert.deepEqual([pointsOf(part(0, at(10), own), "sk-top")[0][0], pointsOf(part(0, at(10), own), "sk-top")[9][0]], [34, 318]);
  assert.doesNotMatch(part(0, at(10), own), /sk-pt /);
  // The chart takes the room it is given (step 14), its type larger since step 18: a unit of the
  // drawing is 1.2 px on a phone and 1.45 px on a wide page (1 and 1.2 until then).
  assert.match(part(0, at(10), snap, 0, 360), /<svg class="sk-svg sk-liftsvg" viewBox="0 0 300 /);
  assert.match(part(0, at(10), snap, 0, 1000), /<svg class="sk-svg sk-liftsvg" viewBox="0 0 690 /);
});

test("stránka, graf dňa: stupnice riadkov, ich miesta aj výška grafu sú vo všetkých štyroch taboch strediska rovnaké", () => {
  const render = clientRender();
  // A warm valley on one day only, a storm on another, rain on a third: every day asks for something else.
  const fill: Fill = (p, m, t) => ({ ...wetDay(p, m, t), ...(p === TOP && t === at(12) ? { gust: 82 } : {}), ...(p === BASE ? { temp: t === at(9) || (t >= at(12) && t <= at(13)) ? 2 : -1 } : {}) });
  const snap = weatherSnapshot({ now: fill, short: (p, m, t) => ({ ...outlook(p, m, t), ...(p === BASE ? { temp: -2 } : {}) }) });
  for (const [nowMs, width] of [[at(10) + 20 * 60_000, undefined], [at(7), undefined], [at(16), undefined], [at(10), 320], [at(10), 1000]] as [number, number | undefined][]) {
    const block = resortHtml(render.renderSki(snap, nowMs, { width }));
    const views = [0, 1, 2, 3].map((k) => viewOf(block, k));
    const first = views[0];
    const what = `${new Date(nowMs).toISOString()} ${width}`;
    for (const v of views.slice(1)) {
      // The same numbers at the same heights on every row's axis.
      for (const row of ["Teplota (°C)", "Vietor (km/h)", "Zrážky (mm za hodinu)"]) assert.deepEqual(ticksOf(v, row), ticksOf(first, row), `${what} ${row}`);
      // The rows start at the same places and the chart is as high.
      assert.deepEqual(rowTops(v), rowTops(first), what);
      assert.equal(v.match(/viewBox="([^"]+)"/)![1], first.match(/viewBox="([^"]+)"/)![1], what);
      // The strip's legend is in every tab, so it does not move either.
      assert.equal([...v.matchAll(/<rect class="sk-vspan sk-v-[a-z]+" x="[\d.]+" y="3"/g)].length, [...first.matchAll(/<rect class="sk-vspan sk-v-[a-z]+" x="[\d.]+" y="3"/g)].length, what);
    }
    assert.equal(rowTops(first).length, 5);
  }
  const block = resortHtml(render.renderSki(snap, at(10) + 20 * 60_000));
  const views = [0, 1, 2, 3].map((k) => viewOf(block, k));
  // The scales hold all four days on round numbers: the temperatures from −8 °C (the third day) to +2 °C
  // (the fourth), the gusts of 82 km/h (today), 1 mm in an hour (today's snow; the fourth day's 2 mm of
  // rain are the outlook's three hours, two thirds of a millimetre an hour).
  assert.deepEqual(ticksOf(views[1], "Teplota (°C)").map((t) => t[0]), ["5", "0", "−5", "−10"]);
  assert.deepEqual(ticksOf(views[1], "Zrážky (mm za hodinu)").map((t) => t[0]), ["1", "0,5", "0"]);
  const windTicks = ticksOf(views[1], "Vietor (km/h)").map((t) => Number(t[0]));
  // The wind's axis names zero and the two limits, and over them every 20 km/h the gusts reach (step 18e).
  assert.deepEqual(windTicks, [80, 60, 40, 0]);
  // A line never touches the plot's edge: the row is 74 units from y 16, and the outermost value of
  // every line keeps clear of its top and of its bottom - also where it lies on the scale's last number.
  for (const v of views) {
    for (const m of v.matchAll(/<path class="sk-line sk-[a-z]+" d="([^"]+)"/g)) {
      const ys = [...m[1].matchAll(/,([\d.]+)/g)].map((x) => Number(x[1]));
      assert.ok(Math.min(...ys) >= 16 + 2 && Math.max(...ys) <= 90 - 2, `${Math.min(...ys)} ${Math.max(...ys)}`);
    }
  }
  const flat = weatherSnapshot({ now: (p, m, t) => ({ ...wetDay(p, m, t), temp: p === TOP ? -10 : 3 }), short: () => ({ temp: -5, wind: 8, sky: 50 }) });
  const flatView = viewOf(resortHtml(render.renderSki(flat, at(10))), 0);
  assert.deepEqual(ticksOf(flatView, "Teplota (°C)").map((t) => t[0]), ["0", "−5", "−10"]);
  const flatY = Number(flatView.match(/<path class="sk-line sk-top" d="M[\d.]+,([\d.]+)/)![1]);
  assert.ok(flatY <= 90 - 2 && flatY > 80, String(flatY));
  // The sentence about the valley has two lines' room today (9:00 and 12:00 – 13:00 on a phone), one
  // tomorrow, none on the outlook days - and the wind's row starts at the same place in all of them.
  const valley = (v: string) => [...v.matchAll(/<text class="sk-valley" x="34" y="(\d+)">([^<]+)</g)].map((m) => [m[1], m[2]]);
  assert.deepEqual(valley(views[0]), [["2", `dole (1017${NBSP}m) nad nulou 9:00, 12:00${NBSP}–${NBSP}13:00, do 2${NBSP}°C`]]);
  assert.deepEqual(valley(views[2]), []);
  const narrow = [0, 1, 2, 3].map((k) => viewOf(resortHtml(render.renderSki(snap, at(10), { width: 230 })), k));
  assert.deepEqual(valley(narrow[0]), [["2", `dole (1017${NBSP}m) nad nulou 9:00,`], ["13", `12:00${NBSP}–${NBSP}13:00, do 2${NBSP}°C`]]);
  assert.deepEqual(rowTops(narrow[2]), rowTops(narrow[0]));
  // The gap under the sentence is wider than the one over it, so it reads as the temperature's note.
  const top = (v: string, title: string) => Number(rowTops(v).find((r) => r[0] === title)![1]);
  assert.equal(top(views[0], "Vietor (km/h)") - top(views[0], "Teplota (°C)"), 16 + 74 + 4 + 8 + 2 + 8 + 8);
});

test("stránka, graf dňa len horná stanica: čiara teploty jantárová presne od priesečníka s nulou, veta o doline len keď je dole nad nulou", () => {
  const render = clientRender();
  // The eight stamps 9:00-16:00 of the top and of the base, a dry day; the outlook days cold at both.
  const snapOf = (top: (number | null)[], base: (number | null)[]) =>
    weatherSnapshot({
      now: (p, m, t) => {
        const k = Math.round((t - at(9)) / 3_600_000);
        const own = k >= 0 && k <= 7 ? (p === TOP ? top[k] : p === BASE ? base[k] : undefined) : undefined;
        return { ...wetDay(p, m, t), precip: 0, ...(own !== undefined ? { temp: own } : {}) };
      },
      short: () => ({ temp: -4, wind: 8, sky: 50 }),
    });
  const dayOf = (top: (number | null)[], base: (number | null)[], nowMs = at(10), k = 0) => viewOf(resortHtml(render.renderSki(snapOf(top, base), nowMs)), k);
  const linesOf = (view: string) => Object.fromEntries([...view.matchAll(/<path class="sk-line (sk-top|sk-warm|sk-base)" d="([^"]+)"/g)].map((m) => [m[1], m[2]]));
  const valleyOf = (view: string) => [...view.matchAll(/<text class="sk-valley"[^>]*>([^<]+)</g)].map((m) => m[1]).join(" ");
  const cold = [-3, -3, -3, -2, -2, -3, -4, -4];
  const mild = [3, 3, 3, 3, 3, 3, 3, 3];

  // The line over the chart says whose values these are, once; the rows' titles go without "hore".
  const frozen = dayOf(cold, mild);
  assert.ok(frozen.includes(`<p class="sk-dayinfo"><b>Kaiserburgbahn II, 2043${NBSP}m</b> · 9:00${NBSP}–${NBSP}16:00</p>`));
  assert.doesNotMatch(frozen, /meran/i);
  assert.deepEqual(rowsOf(frozen), ["Teplota (°C)", "Vietor (km/h)", "Oblačnosť", "Viditeľnosť"]);

  // The top under 0 °C all day: one blue line over the eight stamps, nothing amber; the axis follows
  // the top alone (the base's +3 is not on it) and still holds the 0 °C line.
  assert.deepEqual(Object.keys(linesOf(frozen)), ["sk-top"]);
  assert.equal(linesOf(frozen)["sk-top"].split(/[ML]/).length - 1, 8);
  assert.equal(linesOf(frozen)["sk-top"].split("M").length - 1, 1);
  assert.deepEqual(ticksOf(frozen, "Teplota (°C)").map((t) => t[0]), ["0", "−2", "−4", "−6"]);
  assert.equal([...frozen.matchAll(/<line class="sk-ref sk-zero"/g)].length, 1);
  assert.doesNotMatch(labelOf(frozen), /teplota hore[^;]*nad nulou/);

  // Across zero between 12:00 (−2) and 13:00 (+2), and back between 14:00 (+2) and 15:00 (−1): the amber
  // part starts at 12:30 and ends at 14:40, on the 0 °C line - not at the stamps on either side.
  const thaw = dayOf([-3, -3, -3, -2, 2, 2, -1, -1], mild);
  const zeroY = thaw.match(/<line class="sk-ref sk-zero" x1="34\.0" x2="318\.0" y1="([\d.]+)"/)![1];
  const warm = linesOf(thaw)["sk-warm"];
  assert.ok(warm.startsWith(`M176.0,${zeroY}L196.3,`), warm);
  assert.ok(warm.endsWith(`L263.9,${zeroY}`), warm);
  assert.equal(warm.split("M").length - 1, 1);
  // The blue part stops and starts at the same two points.
  const blue = linesOf(thaw)["sk-top"];
  assert.ok(blue.includes(`L176.0,${zeroY}M263.9,${zeroY}L277.4,`), blue);
  assert.match(labelOf(thaw), new RegExp(`: teplota −3 až 2${NBSP}°C, nad nulou 13:00–14:00; dole \\(1017${NBSP}m\\) celý deň nad nulou, do 3${NBSP}°C; vietor`));

  // Several crossings: an amber piece for each stretch above zero. A stamp at exactly 0 °C is not above.
  const saw = linesOf(dayOf([-1, 1, -1, 1, -1, 1, -1, -1], mild));
  assert.equal(saw["sk-warm"].split("M").length - 1, 3);
  assert.equal(saw["sk-top"].split("M").length - 1, 4);
  assert.deepEqual(Object.keys(linesOf(dayOf([-1, 0, -1, 0, 0, -1, -1, -1], mild))), ["sk-top"]);
  // A gap is not bridged, in either colour.
  const gap = linesOf(dayOf([1, 1, null, 1, 1, -1, -1, -1], mild));
  assert.equal(gap["sk-warm"].split("M").length - 1, 2);

  // The valley: above zero all day, a part of it, never.
  assert.equal(valleyOf(frozen), `dole (1017${NBSP}m) celý deň nad nulou, do 3${NBSP}°C`);
  const partly = dayOf(cold, [-1, -1, 1, 2, 3, 2, 1, -1]);
  assert.equal(valleyOf(partly), `dole (1017${NBSP}m) nad nulou 11:00${NBSP}–${NBSP}15:00, do 3${NBSP}°C`);
  assert.match(labelOf(partly), new RegExp(`; dole \\(1017${NBSP}m\\) nad nulou 11:00${NBSP}–${NBSP}15:00, do 3${NBSP}°C; vietor`));
  assert.equal(valleyOf(dayOf(cold, [1, -1, -1, 1, 1, -1, -1, -1])), `dole (1017${NBSP}m) nad nulou 9:00, 12:00${NBSP}–${NBSP}13:00, do 1${NBSP}°C`);
  for (const base of [[-2, -2, -1, -1, -1, -2, -2, -3], [0, 0, 0, 0, 0, 0, 0, -1]]) {
    const none = dayOf(cold, base);
    assert.doesNotMatch(none, /sk-valley/);
    assert.doesNotMatch(labelOf(none), /dole/);
  }
  // The sentence stands under the temperature row, over the wind's.
  assert.ok(frozen.indexOf('class="sk-valley"') > frozen.indexOf(">Teplota (°C)<") && frozen.indexOf('class="sk-valley"') < frozen.indexOf(">Vietor (km/h)<"));
  // The sentence works for every day (step 15): tomorrow from the fine model (the base at +3 °C all
  // day), the outlook days from IFS - cold here, so they have none, in the label neither.
  assert.equal(valleyOf(dayOf(cold, mild, at(10), 1)), `dole (1017${NBSP}m) celý deň nad nulou, do 3${NBSP}°C`);
  assert.equal(valleyOf(dayOf(cold, mild, at(10), 2)), "");
  assert.doesNotMatch(labelOf(dayOf(cold, mild, at(10), 2)), /dole/);
  // ... and with a mild valley in the outlook too: from the model's own three-hourly stamps.
  const mildOutlook = weatherSnapshot({ now: wetDay, short: (p, _m, t) => ({ temp: p === BASE ? (t === at(13, D2) ? 2 : -1) : -4, wind: 8, sky: 50 }) });
  const third = viewOf(resortHtml(render.renderSki(mildOutlook, at(10))), 2);
  assert.equal(valleyOf(third), `dole (1017${NBSP}m) nad nulou 13:00, do 2${NBSP}°C`);
  assert.match(labelOf(third), new RegExp(`; dole \\(1017${NBSP}m\\) nad nulou 13:00, do 2${NBSP}°C; vietor`));
  // After the close the same for tomorrow.
  const closed = dayOf(cold, mild, at(16) + 60_000);
  assert.match(labelOf(closed), /, zajtra · sobota 16\./);
  assert.deepEqual(rowsOf(closed).slice(0, 2), ["Teplota (°C)", "Vietor (km/h)"]);
  assert.doesNotMatch(closed, /sk-base|sk-legend/);
});

test("stránka, graf dňa: nárazy sú stĺpce jednej farby, jeden na hodinu, priemerný vietor čiara cez ne; prahy 40 a 60 km/h ostávajú čiarami", () => {
  const render = clientRender();
  // At the top: gusts 30 at 9:00 up to 70 at noon, none at 15:00, 20 at 16:00 - the mean wind is 20
  // all day. Snow from 10:00 to 12:00, rain at 13:00 and 14:00 (+2 °C); the
  // base at 3 °C gets rain.
  const gusts: Record<number, number | null> = { 9: 30, 10: 45, 11: 61, 12: 70, 13: 50, 14: 35, 15: null, 16: 20 };
  const hourOf = (t: number) => (t - at(0)) / HOUR_MS;
  const stormy: Fill = (p, m, t) => ({
    ...wetDay(p, m, t),
    precip: t === at(3) ? 2 : t >= at(10) && t <= at(14) ? 1 : 0,
    ...(p === TOP ? { temp: t === at(13) || t === at(14) ? 2 : -2 } : {}),
    ...(p === TOP && t >= at(9) && t <= at(16) ? { gust: gusts[hourOf(t)], wind: 20 } : {}),
  });
  const snap = weatherSnapshot({ now: stormy });
  const block = resortHtml(render.renderSki(snap, at(10) + 20 * 60_000));
  const part = viewOf(block, 0);
  // The scale runs from zero to a little over the day's 70 km/h; an hour is 40.6 units from x 34.
  // Its axis names only zero and the two limits (step 18e, the owner: 25 and 75 stood too close to
  // them, and the grid's 50 had no number).
  assert.deepEqual(ticksOf(part, "Vietor (km/h)").map((t) => t[0]), ["60", "40", "0"]);
  assert.equal([...part.split(">Vietor (km/h)</text>")[1].split("</g>")[0].matchAll(/<line class="sk-gridline"/g)].length, 1);
  // A column per hour that has a gust, under the limits' dashed lines; the hour without one has none.
  const lineY = (tick: string) => Number(ticksOf(part, "Vietor (km/h)").find((t) => t[0] === tick)![1]) - 3.5;
  const yOf = (kmh: number) => lineY("0") - (kmh / 60) * (lineY("0") - lineY("60"));
  const y = (kmh: number) => yOf(kmh).toFixed(1);
  const cols = gustBarsOf(part);
  const hours = [9, 10, 11, 12, 13, 14, 16];
  assert.deepEqual(cols.map((c) => c[0].toFixed(1)), hours.map(gustColX));
  // Each as high as its gust and standing on zero: 70 km/h at noon is the highest.
  assert.deepEqual(cols.map((c) => c[1].toFixed(1)), hours.map((h) => y(gusts[h]!)));
  for (const c of cols) assert.ok(Math.abs(c[1] + c[3] - lineY("0")) < 0.11, String(c));
  // All of one colour, above the limits too (the owner): no amber, no orange, no band, no gusts' line.
  assert.doesNotMatch(part, /sk-band|sk-warn1|sk-warn2|sk-line sk-gust/);
  assert.equal([...part.matchAll(/<rect class="sk-bar sk-gust"/g)].length, 7);
  // The mean wind is one whole line, drawn after the columns and the limits' lines - over them.
  assert.deepEqual(pathsOf(part).filter(([c]) => c === "sk-mean").map(([c, , pieces]) => [c, pieces]), [["sk-mean", 1]]);
  const ref60 = part.indexOf(`<line class="sk-ref" x1="34.0" x2="318.0" y1="${y(60)}"`);
  assert.ok(ref60 > 0);
  assert.ok(part.lastIndexOf('<rect class="sk-bar sk-gust"') < ref60, "stĺpce ležia pod čiarami prahov");
  assert.ok(ref60 < part.indexOf('<path class="sk-line sk-mean"'), "priemer je nad stĺpcami");
  // The columns are named "nárazy" where the last one ends, the line "priemer".
  assert.deepEqual([...part.matchAll(/<text class="sk-endlabel (sk-[a-z]+)" x="322" y="[\d.]+">([^<]+)</g)].map((m) => m[2]).sort(), ["nárazy", "priemer"]);
  // In words: the hours over each limit, with what it means.
  assert.ok(labelOf(part).includes(`; nárazy do 70${NBSP}km/h, nad 40${NBSP}km/h (veterno) 10:00–13:00, nad 60${NBSP}km/h (lanovky môžu stáť) 11:00–12:00; nový sneh 2,1${NBSP}cm; dážď 2${NBSP}mm;`), labelOf(part));
  // The tab: snow today, its title warning twice over - the gusts and the rain at the top.
  assert.deepEqual(tabsOf(block).slice(0, 1).map((t) => [t.value, t.warn, t.title]), [[`2,1${NBSP}cm`, true, `dnes · piatok 15.${NBSP}1. · sneží · nový sneh 2,1${NBSP}cm · pozor: nárazy nad 60${NBSP}km/h, dážď`]]);
  // Snow and rain on one day: one row, named by its title, white snow bars and blue rain bars, both
  // named in its legend.
  assert.deepEqual(rowsOf(part), ["Teplota (°C)", "Vietor (km/h)", "Zrážky (mm za hodinu)", "Oblačnosť", "Viditeľnosť"]);
  assert.deepEqual(barsOf(part).map((b) => b[0]), ["sk-snow", "sk-snow", "sk-snow", "sk-rain", "sk-rain"]);
  assert.deepEqual([...part.matchAll(/<rect class="sk-bar (sk-[a-z]+) sk-swatch"[^>]*\/><text class="sk-tick"[^>]*>([^<]+)</g)].map((m) => [m[1], m[2]]), [["sk-snow", "sneh"], ["sk-rain", "dážď"]]);
  // The page's stylesheet: the columns' one colour, no band left.
  const style = renderSkiPage(snap);
  assert.match(style, /--gust: #a9dcae;/);
  assert.match(style, /\.sk-bar\.sk-gust \{ fill: var\(--gust\); \}/);
  assert.doesNotMatch(style.slice(style.indexOf("<style>"), style.indexOf("</style>")), /sk-band|sk-warn1|sk-warn2/);
});

test("stránka, graf dňa: pod vetrom nárazy pri dolnej stanici v čase najsilnejšieho vetra hore – tie isté hodiny, nie dve denné maximá; len keď má dolná stanica vlastnú bunku modelu", () => {
  // The rule itself: the stamp of the top's strongest gust, the first of equal ones, with the base's
  // gust at that stamp; nothing without a gust at the top or without the base's at that stamp.
  assert.deepEqual(gustAtTopPeak([1, 2, 3, 4], [30, 70, 70, 20], [5, 25, 40, 45]), { t: 2, topKmh: 70, baseKmh: 25 });
  assert.equal(gustAtTopPeak([1, 2, 3], [30, 70, 50], [5, null, 40]), null);
  assert.equal(gustAtTopPeak([1, 2], [null, null], [5, 6]), null);
  assert.equal(gustAtTopPeak([], [], []), null);

  const render = clientRender();
  // The top of the first resort: gusts to 70 km/h at noon. Its base: 25 km/h at noon and 40 km/h at
  // 15:00, the base's own maximum of the day - which the sentence must not name.
  const topGust: Record<number, number> = { 9: 30, 10: 45, 11: 61, 12: 70, 13: 50, 14: 35, 15: 30, 16: 20 };
  const baseGust: Record<number, number> = { 9: 12, 10: 15, 11: 22, 12: 25, 13: 30, 14: 35, 15: 40, 16: 18 };
  const hourOf = (t: number) => (t - at(0)) / HOUR_MS;
  const windy: Fill = (p, m, t) => ({ ...wetDay(p, m, t), ...(t >= at(9) && t <= at(16) && (p === TOP || p === BASE) ? { gust: (p === TOP ? topGust : baseGust)[hourOf(t)] } : {}) });
  // Every station in a cell of its own in both models - but the second resort's two stations share
  // one in the fine model, and the first resort's in the coarser one.
  const cells = (key: HorizonKey, point: number) => (key === "now" ? (point === 3 ? 2 : point) : point === BASE ? TOP : point);
  const snap = weatherSnapshot({ now: windy, short: outlook, cells });
  assert.deepEqual([9, 12, 15].map((h) => lineAt(liftHourlyOf(snap), "baseGustKmh", at(h))), [12, 25, 40]);
  assert.ok(liftHourlyOf(snap, 1).baseGustKmh.every((v) => v === null), "spoločná bunka: nárazy dole nie sú vlastná predpoveď");
  assert.ok(liftHourlyOf(snap, 0, "short").baseGustKmh.every((v) => v === null));
  assert.equal(lineAt(liftHourlyOf(snap, 1, "short"), "baseGustKmh", at(13, D2)), 10);

  const noteOf = (view: string) => [...view.matchAll(/<text class="sk-rownote" x="34" y="[\d.]+">([^<]+)</g)].map((m) => m[1]);
  const block = resortHtml(render.renderSki(snap, at(10) + 20 * 60_000));
  const views = [0, 1, 2, 3].map((k) => viewOf(block, k));
  // The gust of 12:00 is the strongest of the hour before it: that hour is named, with the base's 25.
  assert.equal(noteOf(views[0]).join(" "), `Pri dolnej stanici počas najsilnejšieho vetra hore (11:00–12:00): nárazy do${NBSP}25${NBSP}km/h.`);
  assert.ok(noteOf(views[0]).length <= 2 && noteOf(views[0]).every((line) => line.length * 5.2 <= 360 - 34 - 4), String(noteOf(views[0])));
  // It stands in the wind's row, after its columns and before the next row's title.
  const wind = views[0].split(">Vietor (km/h)</text>")[1];
  assert.ok(wind.indexOf('class="sk-bar sk-gust"') < wind.indexOf('class="sk-rownote"') && wind.indexOf('class="sk-rownote"') < wind.indexOf(">Zrážky (mm za hodinu)</text>"));
  // In words too, for a reader who cannot see the chart.
  assert.ok(labelOf(views[0]).includes(`nad 60${NBSP}km/h (lanovky môžu stáť) 11:00–12:00; pri dolnej stanici počas najsilnejšieho vetra hore (11:00–12:00): nárazy do${NBSP}25${NBSP}km/h; `), labelOf(views[0]));
  // The days of the coarser model have no cell of their own for this resort's base: nothing is said,
  // and the room of the sentence stays, so the rows are at one place in every tab.
  assert.deepEqual(modelsOf(block), ["fine", "fine", "coarse", "coarse"]);
  assert.deepEqual(noteOf(views[2]), []);
  assert.doesNotMatch(labelOf(views[2]), /pri dolnej stanici/);
  for (const v of views) assert.deepEqual(rowTops(v), rowTops(views[0]));
  // A resort whose stations share the fine model's cell and not the coarser one's: the sentence only
  // on the coarser days, over the model's three hours before its stamp of the strongest gust.
  const second = resortHtml(render.renderSki(snap, at(10) + 20 * 60_000), 1);
  assert.deepEqual(modelsOf(second), ["fine", "fine", "coarse", "coarse"]);
  assert.deepEqual(noteOf(viewOf(second, 0)), []);
  assert.equal(noteOf(viewOf(second, 2)).join(" "), `Pri dolnej stanici počas najsilnejšieho vetra hore (7:00–10:00): nárazy do${NBSP}10${NBSP}km/h.`);
  // Without a cell of its own anywhere (every fixture before step 19) the row is not there at all.
  const plain = resortHtml(render.renderSki(weatherSnapshot({ now: windy, short: outlook }), at(10) + 20 * 60_000));
  assert.doesNotMatch(plain, /sk-rownote|dolnej stanici/);
  assert.match(renderSkiPage(snap), /\.sk-rownote \{ fill: var\(--text\); font-size: 9px; \}/);
});

test("stránka, dni z IFS: hodnoty len v kroku modelu – hodinové do 90 h po behu, potom trojhodinové s bodmi; viditeľnosť s hladinami vždy trojhodinová, vietor v kroku nárazov; hodiny medzi nimi sa nedopočítavajú", () => {
  const render = clientRender();
  const range = requestDates(cfg, "short", DAY);
  const ifsLevels = (): Record<number, Level> => ({ 925: { height: 800, wind: 5, cloud: 0 }, 850: { height: 1500, wind: 20, cloud: 40 }, 700: { height: 3000, wind: 60, cloud: 100 } });
  const levels = () => levelsResponse(range.startDate, range.endDate, ifsLevels, 2 * R);
  const viewsOf = (s: unknown, nowMs = at(10)) => [0, 1, 2, 3].map((k) => viewOf(resortHtml(render.renderSki(s, nowMs)), k));
  const srcOf = (view: string) => view.match(/<p class="sk-src">([^<]+)<\/p>/)?.[1] ?? null;
  const hits = (view: string) => [...view.matchAll(/<rect class="sk-hit"[^>]*><title>(\d+:00) /g)].map((m) => m[1]);
  // The x of the stamps 9:00 ... 16:00 on a phone: 284 units over seven hours from 34.
  const xAt = (hour: number) => (34 + ((hour - 9) / 7) * 284).toFixed(1);

  // 1. The run's time unknown (no metadata): every outlook value on the three-hourly stamps 10:00,
  // 13:00 and 16:00 only - Open-Meteo's hours between them are in the snapshot and are left out.
  const unknown = weatherSnapshot({ now: wetDay, short: outlook });
  assert.equal(lineAt(liftHourlyOf(unknown, 0, "short"), "topTempC", at(11, D2)), -8, "hodina medzi krokmi v snímke je");
  const [, , third, fourth] = viewsOf(unknown);
  // The lines do not start at 10:00 as if the first hour were missing: each comes in from the chart's
  // left edge, on its way from the model's stamp before the opening (7:00) - a fourth point without a dot.
  assert.deepEqual(pathsOf(third), [["sk-top", 4, 1], ["sk-mean", 4, 1]]);
  // The gusts: a column per stamp of the model, as wide as an hourly one - fewer, not wider.
  assert.deepEqual(gustBarsOf(third).map((c) => [c[0].toFixed(1), c[2]]), [10, 13, 16].map((h) => [gustColX(h), gustColW(h)]));
  for (const cls of ["sk-top", "sk-mean"]) assert.deepEqual(pointsOf(third, cls).map((xy) => xy[0].toFixed(1)), [xAt(9), xAt(10), xAt(13), xAt(16)], cls);
  assert.equal(pointsOf(third, "sk-top")[0][1], pointsOf(third, "sk-top")[1][1], "7:00 aj 10:00 majú −8 °C: čiara vchádza vodorovne");
  assert.deepEqual(dotsOf(third), { "sk-top": [xAt(10), xAt(13), xAt(16)], "sk-mean": [xAt(10), xAt(13), xAt(16)] });
  // −14 °C at 7:00 and −8 °C at 10:00: the line crosses the opening at −10 °C, where the scale reaches
  // too; the day's summary stays the model's own values, −8 to −3 °C.
  const coldMorning = weatherSnapshot({ now: wetDay, short: (p, m, t) => ({ ...outlook(p, m, t), ...(p === TOP && t === at(7, D2) ? { temp: -14 } : {}) }) });
  const cold = viewsOf(coldMorning)[2];
  const minusTen = ticksOf(cold, "Teplota (°C)").find((tick) => tick[0] === "−10");
  assert.ok(minusTen, JSON.stringify(ticksOf(cold, "Teplota (°C)")));
  assert.deepEqual(pointsOf(cold, "sk-top")[0], [Number(xAt(9)), Number(minusTen[1]) - 3.5]);
  assert.ok(pointsOf(cold, "sk-top")[1][1] < pointsOf(cold, "sk-top")[0][1]);
  assert.deepEqual(dotsOf(cold)["sk-top"], [xAt(10), xAt(13), xAt(16)]);
  assert.match(labelOf(cold), new RegExp(`: teplota −8 až −3${NBSP}°C; `));
  // Without the model's value at 7:00 nothing is made up: that line starts at its first point.
  const noSeven = viewsOf(weatherSnapshot({ now: wetDay, short: (p, m, t) => ({ ...outlook(p, m, t), ...(p === TOP && t === at(7, D2) ? { temp: null } : {}) }) }))[2];
  assert.deepEqual(pointsOf(noSeven, "sk-top").map((xy) => xy[0].toFixed(1)), [xAt(10), xAt(13), xAt(16)]);
  assert.deepEqual(pointsOf(noSeven, "sk-mean").map((xy) => xy[0].toFixed(1)), [xAt(9), xAt(10), xAt(13), xAt(16)]);
  assert.deepEqual(hits(third), ["10:00", "13:00", "16:00"]);
  // What fell is the sum of the model's three hours, one bar over them at the hourly rate: 2 mm of snow
  // from 10:00 to 13:00 is two thirds of a millimetre an hour; the first bar holds the lift hours' one
  // hour of the step that ends at 10:00.
  assert.deepEqual(barsOf(third), [["sk-snow", "75.6", "119.7"]]);
  assert.ok(third.includes(`<title>13:00 · teplota −3${NBSP}°C · vietor 8${NBSP}km/h, nárazy 65${NBSP}km/h · za 3${NBSP}h: nový sneh 1,4${NBSP}cm (2${NBSP}mm) · oblačnosť 50${NBSP}% (polojasno) · viditeľnosť –</title>`), third.match(/<title>13:00[^<]+/)?.[0]);
  assert.ok(third.includes(`<title>10:00 · teplota −8${NBSP}°C · vietor 8${NBSP}km/h, nárazy 10${NBSP}km/h · bez zrážok · oblačnosť 50${NBSP}% (polojasno) · viditeľnosť –</title>`), third.match(/<title>10:00[^<]+/)?.[0]);
  assert.equal(labelOf(third), `${cfg.resorts[0].name}, nedeľa 17.${NBSP}1., Kaiserburgbahn II 2043${NBSP}m, prevádzka 9:00${NBSP}–${NBSP}16:00, menej presná predpoveď: teplota −8 až −3${NBSP}°C; dole (1017${NBSP}m) celý deň nad nulou, do 1${NBSP}°C; vietor do 8${NBSP}km/h; nárazy do 65${NBSP}km/h, nad 40${NBSP}km/h (veterno) 13:00, nad 60${NBSP}km/h (lanovky môžu stáť) 13:00; nový sneh 1,4${NBSP}cm; oblačnosť polojasno 10:00–16:00; viditeľnosť bez údaja 10:00–16:00`);
  // The line under the chart names the model and its step; the fine days name theirs. The chart itself
  // carries no word for it (step 15c) - the dots on its lines are what shows the coarser step.
  assert.doesNotMatch(third, /výhľad|sk-outlook/);
  assert.equal(srcOf(third), COARSE_NOTE);
  assert.equal(srcOf(viewsOf(unknown)[0]), null, "deň z jemného modelu nemá pod grafom riadok");
  assert.doesNotMatch(viewsOf(unknown)[1], /sk-outlook|sk-pt /);
  // The visibility has no input here (no cloud at the top's height, no metres): an empty span, never "dobrá",
  // and "bez údaja" in the legend of every tab of the resort.
  assert.deepEqual([...third.matchAll(/<rect class="sk-vspan (sk-v-[a-z]+)" x="[\d.]+" y="\d+" width="[\d.]+" height="18"/g)].map((m) => m[1]), ["sk-v-none"]);
  assert.match(third, /<text class="sk-vword sk-v-none"[^>]*>bez údaja<\/text>/);
  // The fourth day: +2 °C on all three stamps, amber, and the rain of the three hours to 13:00 as one bar.
  assert.deepEqual(barsOf(fourth), [["sk-rain", "75.6", "119.7"]]);
  assert.ok(fourth.includes(`· za 3${NBSP}h: dážď 2${NBSP}mm ·`));

  // 2. The run known: 90 hours after it the model is hourly. A run at 19:00 the day before reaches 13:00
  // of the fourth day - the third day is hourly throughout, the fourth from 14:00 three-hourly (16:00).
  const run = at(19, addDays(DAY, -1));
  const known = weatherSnapshot({ now: wetDay, short: outlook, shortMeta: runMeta(run) });
  assert.equal(known.horizons.short.runAtMs, run);
  const k = viewsOf(known);
  assert.deepEqual(pathsOf(k[2]), [["sk-top", 8, 1], ["sk-mean", 8, 1]]);
  assert.equal(gustBarsOf(k[2]).length, 8);
  assert.deepEqual(dotsOf(k[2]), {});
  assert.deepEqual(barsOf(k[2]), [["sk-snow", "75.6", "38.6"], ["sk-snow", "116.1", "38.6"]]);
  assert.equal(srcOf(k[2]), COARSE_NOTE);
  assert.deepEqual(hits(k[3]), ["9:00", "10:00", "11:00", "12:00", "13:00", "16:00"]);
  assert.deepEqual(pathsOf(k[3]).map((p) => p[1]), [6, 6]);
  assert.equal(gustBarsOf(k[3]).length, 6);
  // The coarse stretch has its dots on every line; the hourly bars up to 13:00, then one bar of three hours.
  assert.deepEqual(Object.values(dotsOf(k[3])).map((xs) => xs.length), [6, 6]);
  assert.deepEqual(barsOf(k[3]), [["sk-rain", "156.7", "38.6"]]);
  assert.equal(srcOf(k[3]), COARSE_NOTE);
  // The summary on the tab is of the drawn marks: with the hourly run the fifth day's gust of 61 km/h
  // at noon is not there either - that day is past the 90 hours - but the fourth day's hourly noon would be.
  const gustAtNoon = weatherSnapshot({ now: wetDay, short: (p, m, t) => ({ ...outlook(p, m, t), ...(p === TOP && t === at(12, D2) ? { gust: 66 } : {}) }), shortMeta: runMeta(run) });
  assert.match(labelOf(viewsOf(gustAtNoon)[2]), new RegExp(`nad 60${NBSP}km/h \\(lanovky môžu stáť\\) 12:00–13:00;`));
  assert.match(labelOf(viewsOf(weatherSnapshot({ now: wetDay, short: (p, m, t) => ({ ...outlook(p, m, t), ...(p === TOP && t === at(12, D2) ? { gust: 66 } : {}) }) }))[2]), new RegExp(`nad 60${NBSP}km/h \\(lanovky môžu stáť\\) 13:00;`));

  // 3. With the pressure levels of the 0.25° model (the cloud at the top's height): those are
  // three-hourly whatever the run - the visibility on 10:00, 13:00 and 16:00. The mean wind is not theirs
  // any more (step 16): it is the 9 km model's own 10 m wind, hourly like its gusts and without dots.
  const withLevels = weatherSnapshot({ now: wetDay, short: (p, m, t) => ({ ...outlook(p, m, t), vis: 24_000 }), levels: levels(), shortMeta: runMeta(run) });
  assert.equal(withLevels.horizons.short.levelsFrom, "ecmwf_ifs025");
  const l = viewsOf(withLevels);
  assert.deepEqual(pathsOf(l[2]), [["sk-top", 8, 1], ["sk-mean", 8, 1]]);
  assert.deepEqual(gustBarsOf(l[2]).map((c) => c[0].toFixed(1)), [9, 10, 11, 12, 13, 14, 15, 16].map(gustColX));
  assert.deepEqual(dotsOf(l[2]), {});
  assert.equal(srcOf(l[2]), COARSE_NOTE);
  // Every hour names the wind beside its gust - 8 km/h, the 9 km model's, not the 34 km/h between the
  // other model's levels; the visibility cell an hour lies in is the nearest stamp's.
  assert.ok(l[2].includes(`<title>11:00 · teplota −8${NBSP}°C · vietor 8${NBSP}km/h, nárazy 10${NBSP}km/h · nový sneh 0,7${NBSP}cm (1${NBSP}mm) · `), l[2].match(/<title>11:00[^<]+/)?.[0]);
  assert.ok(l[2].includes(`<title>10:00 · teplota −8${NBSP}°C · vietor 8${NBSP}km/h, nárazy 10${NBSP}km/h · `), l[2].match(/<title>10:00[^<]+/)?.[0]);
  // Three cells of visibility, each over the time its stamp stands for: to 11:30, to 14:30, to the close.
  assert.deepEqual([...l[2].matchAll(/<rect class="sk-vspan sk-v-[a-z]+" x="[\d.]+" y="\d+" width="[\d.]+" height="18" rx="3"><title>([^<]+)<\/title>/g)].map((m) => m[1]), ["Viditeľnosť 10:00–16:00: dobrá"]);
  assert.match(labelOf(l[2]), /; viditeľnosť dobrá 10:00–16:00$/);
  // The cloud cover is the 9 km model's own and hourly here, like the lines - not on the levels' three hours.
  assert.deepEqual([...l[2].matchAll(/<rect class="sk-vspan sk-c-[a-z]+" x="[\d.]+" y="\d+" width="[\d.]+" height="18" rx="3"><title>([^<]+)<\/title>/g)].map((m) => m[1]), [`Oblačnosť 9:00–16:00: polojasno (50${NBSP}%)`]);
  assert.equal(srcOf(l[3]), COARSE_NOTE);
  // A model that does not give a quantity at all: the row stays, with "bez údaja" - nothing is made up.
  const noWind = weatherSnapshot({ now: wetDay, short: (p, m, t) => ({ ...outlook(p, m, t), wind: undefined, gust: null, precip: null }) });
  const bare = viewsOf(noWind)[2];
  assert.deepEqual(rowsOf(bare), ["Teplota (°C)", "Vietor (km/h)", "Zrážky (mm za hodinu)", "Oblačnosť", "Viditeľnosť"]);
  assert.match(bare.split(">Vietor (km/h)</text>")[1].split("</g>")[0], /<text class="sk-plotnote"[^>]*>bez údaja<\/text>/);
  assert.match(bare.split(">Zrážky (mm za hodinu)</text>")[1].split("</g>")[0], /<text class="sk-plotnote"[^>]*>bez údaja<\/text>/);
  assert.match(labelOf(bare), /; priemerný vietor bez údaja; nárazy bez údaja; zrážky bez údaja; oblačnosť polojasno 10:00–16:00; viditeľnosť bez údaja 10:00–16:00$/);
  assert.deepEqual(tabsOf(resortHtml(render.renderSki(noWind, at(10))))[2], { cls: "sk-dt2", button: 2, title: `nedeľa 17.${NBSP}1. · teplota −8 až −3${NBSP}°C`, name: `Ne 17.${NBSP}1.`, sky: null, value: `−8 až −3${NBSP}°C`, short: "−8/−3°", warn: false });
});

test("pásik viditeľnosti: po hodinách podľa pravidla dlaždice, rovnaký výsledok ako dlaždica; slovo v úseku, kde sa zmestí, a pomenované odtiene v každom tabe; chýbajúca hodina je prázdna", () => {
  const render = clientRender();
  const clear: Record<number, Level> = Object.fromEntries(Object.entries(D2_LEVELS).map(([k, l]) => [k, { ...l, cloud: 0 }]));
  // Dry and clear at the top; the IFS cell 24 km, 3 km at 12:00, 800 m at 14:00 and 15:00, none at 10:00.
  const metres = (t: number) => (t === at(10) ? null : t === at(12) ? 3000 : t === at(14) || t === at(15) ? 800 : 24_000);
  const snap = weatherSnapshot({ now: (p, m, t) => ({ ...wetDay(p, m, t), precip: 0, levels: clear }), short: (p, _m, t) => ({ vis: p === TOP ? metres(t) : 50_000 }) });
  const L = liftHourlyOf(snap);
  // The lines carry the top's cloud and the IFS metres at their own stamps.
  assert.equal(L.topInCloud.length, L.timesMs.length);
  assert.ok(L.topInCloud.every((v) => v === false));
  assert.ok(L.visibilityM!.every((v, i) => v === metres(L.timesMs[i])));
  // Strip and tile agree at every hour of "now", in cloud or not, snowing or not.
  for (const s of [snap, weatherSnapshot({ now: wetDay, short: (p, _m, t) => ({ vis: p === TOP ? metres(t) : 50_000 }) })]) {
    const e = s.horizons.now.resorts[0] as unknown as { current: Current; liftHourly: LiftHourly };
    const j = (t: number) => e.liftHourly.timesMs.indexOf(t);
    e.current.timesMs.forEach((t, i) => {
      const k = j(t);
      const strip = visibilityOf({ inCloud: e.liftHourly.topInCloud[k], precipMm: e.liftHourly.precipMm[k], tempC: e.liftHourly.topTempC[k], visibilityM: e.liftHourly.visibilityM![k] }, cfg);
      assert.deepEqual(strip, visibilityAt(e.current, i, cfg), new Date(t).toISOString());
    });
  }
  const part = viewOf(resortHtml(render.renderSki(snap, at(10) + 20 * 60_000)), 0);
  const spans = [...part.matchAll(/<rect class="sk-vspan (sk-v-[a-z]+)" x="([\d.]+)" y="16" width="([\d.]+)"/g)].map((m) => [m[1], m[2], m[3]]);
  // 9:00 (from the opening), 10:00 missing, 11:00 good, 12:00 haze, 13:00 good, 14-15 fog, 16:00 good (to the closing);
  // 2 apart where two meet.
  assert.deepEqual(spans, [
    ["sk-v-good", "34.0", "19.3"],
    ["sk-v-none", "55.3", "38.6"],
    ["sk-v-good", "95.9", "38.6"],
    ["sk-v-reduced", "136.4", "38.6"],
    ["sk-v-good", "177.0", "38.6"],
    ["sk-v-poor", "217.6", "79.1"],
    ["sk-v-good", "298.7", "19.3"],
  ]);
  // A word where it fits: "dobrá" in an hour, "zlá" in two (its cause would not fit); half hours and
  // a lone "zhoršená" stay without one, and the missing hour is too narrow for "bez údaja".
  assert.deepEqual([...part.matchAll(/<text class="sk-vword (sk-v-[a-z]+)"[^>]*>([^<]+)</g)].map((m) => [m[1], m[2]]), [["sk-v-good", "dobrá"], ["sk-v-good", "dobrá"], ["sk-v-poor", "zlá"]]);
  // So the title row names the shades - and the empty span.
  const legendOf = (view: string) => [...view.matchAll(/<rect class="sk-vspan (sk-v-[a-z]+)" x="[\d.]+" y="3"[^>]*\/><text class="sk-tick"[^>]*>([^<]+)</g)].map((m) => [m[1], m[2]]);
  assert.deepEqual(legendOf(part), [["sk-v-good", "dobrá"], ["sk-v-reduced", "zhoršená"], ["sk-v-poor", "zlá"], ["sk-v-none", "bez údaja"]]);
  // Each hour's tooltip names the level, the cause and the cell's distance.
  assert.ok(part.includes(`· bez zrážok · oblačnosť 50${NBSP}% (polojasno) · viditeľnosť dobrá (v okolí 24${NBSP}km)</title>`));
  assert.ok(part.includes(`· bez zrážok · oblačnosť 50${NBSP}% (polojasno) · viditeľnosť zhoršená: v okolí opar (3${NBSP}km)</title>`));
  assert.ok(part.includes(`· bez zrážok · oblačnosť 50${NBSP}% (polojasno) · viditeľnosť zlá: v okolí hmla (0,8${NBSP}km)</title>`));
  assert.ok(part.includes(`10:00 · teplota −6${NBSP}°C · vietor 8${NBSP}km/h, nárazy 10${NBSP}km/h · bez zrážok · oblačnosť 50${NBSP}% (polojasno) · viditeľnosť –</title>`));
  assert.match(labelOf(part), /; viditeľnosť dobrá 9:00, bez údaja 10:00, dobrá 11:00, zhoršená 12:00, dobrá 13:00, zlá 14:00–15:00, dobrá 16:00$/);
  // Every span names its hours, level and cause when pointed at - the narrow ones without a word too.
  assert.deepEqual([...part.matchAll(/<rect class="sk-vspan sk-v-[a-z]+" x="[\d.]+" y="16"[^>]*><title>([^<]+)<\/title><\/rect>/g)].map((m) => m[1]), [
    "Viditeľnosť 9:00: dobrá",
    "Viditeľnosť 10:00: bez údaja",
    "Viditeľnosť 11:00: dobrá",
    "Viditeľnosť 12:00: zhoršená · v okolí opar",
    "Viditeľnosť 13:00: dobrá",
    "Viditeľnosť 14:00–15:00: zlá · v okolí hmla",
    "Viditeľnosť 16:00: dobrá",
  ]);
  // The hours' hover strips end above the strip, so pointing at a span shows its own name.
  const stripTop = Number(part.match(/<g transform="translate\(0,([\d.]+)\)"><text class="sk-ptitle" x="34" y="11">Viditeľnosť</)![1]);
  for (const m of part.matchAll(/<rect class="sk-hit" x="[\d.]+" y="([\d.]+)" width="[\d.]+" height="([\d.]+)"/g)) assert.ok(Number(m[1]) + Number(m[2]) <= stripTop + 16, `${m[1]} + ${m[2]} > ${stripTop}`);
  // The "now" line runs behind each word: drawn before the words, each on a plate of its span's shade.
  const strip = part.split(">Viditeľnosť</text>")[1];
  assert.ok(strip.indexOf("sk-nowline") < strip.indexOf("sk-vplate"));
  assert.equal([...strip.matchAll(/<rect class="sk-vplate (sk-v-[a-z]+)"/g)].length, 3);
  // The three shades are named in every tab (step 15: the row keeps its height when the day changes),
  // "bez údaja" with them when a day of the resort has an empty span.
  const far = weatherSnapshot({ now: (p, m, t) => ({ ...wetDay(p, m, t), precip: 0, levels: clear }), short: () => ({ vis: 24_000 }) });
  const farBlock = resortHtml(render.renderSki(far, at(10)));
  const farPart = viewOf(farBlock, 0);
  assert.match(farPart, /<text class="sk-vword sk-v-good" x="176\.0" y="\d+" text-anchor="middle">dobrá<\/text>/);
  for (const k of [0, 1, 2, 3]) assert.deepEqual(legendOf(viewOf(farBlock, k)).map((x) => x[1]), ["dobrá", "zhoršená", "zlá", "bez údaja"], String(k));
  // "Now" at 12:30 crosses the word in the middle: its plate (5 letters) covers the line there.
  const across = viewOf(resortHtml(render.renderSki(far, at(12) + 30 * 60_000)), 0).split(">Viditeľnosť</text>")[1];
  assert.match(across, /<line class="sk-nowline" x1="176\.0" x2="176\.0" y1="16" y2="34"\/><rect class="sk-vplate sk-v-good" x="161\.0" y="19" width="30\.0" height="12" rx="2"\/><text class="sk-vword sk-v-good" x="176\.0"/);
  // An older snapshot without the lines' cloud and metres: empty, never "dobrá".
  const older = { ...far, horizons: { ...far.horizons, now: { ...far.horizons.now, resorts: far.horizons.now.resorts.map((r) => ({ ...r, liftHourly: { ...(r as unknown as { liftHourly: LiftHourly }).liftHourly, topInCloud: undefined, visibilityM: undefined } })) } } };
  const olderPart = viewOf(resortHtml(render.renderSki(older, at(10))), 0);
  assert.deepEqual([...olderPart.matchAll(/<rect class="sk-vspan (sk-v-[a-z]+)" x="[\d.]+" y="\d+" width="[\d.]+" height="18"/g)].map((m) => m[1]), ["sk-v-none"]);
  assert.match(olderPart, />bez údaja<\/text>/);
  // Without the visibility in the config there is no strip, in any tab.
  const off = { ...far, config: { ...cfg, weather: { ...cfg.weather, visibility: undefined } } };
  for (const k of [0, 1, 2, 3]) assert.doesNotMatch(viewOf(resortHtml(render.renderSki(off, at(10))), k), /Viditeľnosť|sk-v-|viditeľnosť/);
  // The cloud cover's strip does not depend on it.
  assert.deepEqual(rowsOf(viewOf(resortHtml(render.renderSki(off, at(10))), 0)).slice(-1), ["Oblačnosť"]);
});

test("pásik oblačnosti: celková oblačnosť bunky po hodinách, štyri stupne podľa hraníc oblohy; slovo v úseku, kde sa zmestí, percentá v popise úseku a hodiny; chýbajúca hodina je prázdna", () => {
  // The levels are the sky's (cfg.weather.sky: to 20, 60 and 90 %), from the cell's total cloud cover alone.
  assert.deepEqual([0, 20, 21, 60, 61, 90, 91, 100].map((c) => cloudLevel(c, cfg)), ["clear", "clear", "partly", "partly", "cloudy", "cloudy", "overcast", "overcast"]);
  assert.equal(cloudLevel(null, cfg), null);
  assert.equal(cloudLevel(undefined, cfg), null);
  const render = clientRender();
  // 9:00 clear, 10:00 missing, 11:00 and 12:00 partly, 13:00 cloudy, 14:00 and 15:00 overcast, 16:00 clear.
  const cover = (t: number) => (t === at(10) ? null : t === at(11) ? 30 : t === at(12) ? 55 : t === at(13) ? 70 : t === at(14) ? 95 : t === at(15) ? 100 : t === at(16) ? 10 : 5);
  const snap = weatherSnapshot({ now: (p, m, t) => ({ ...wetDay(p, m, t), precip: 0, sky: cover(t) }), short: outlook });
  const block = resortHtml(render.renderSki(snap, at(10) + 20 * 60_000));
  const part = viewOf(block, 0);
  // The strip stands over the visibility's, under the rows.
  assert.deepEqual(rowsOf(part).slice(-2), ["Oblačnosť", "Viditeľnosť"]);
  const strip = part.split(">Oblačnosť</text>")[1].split(">Viditeľnosť</text>")[0];
  // One span per run of a level, each over the time its stamps stand for, 2 apart where two meet.
  assert.deepEqual([...strip.matchAll(/<rect class="sk-vspan (sk-c-[a-z]+)" x="([\d.]+)" y="16" width="([\d.]+)" height="18"/g)].map((m) => [m[1], m[2], m[3]]), [
    ["sk-c-clear", "34.0", "19.3"],
    ["sk-c-none", "55.3", "38.6"],
    ["sk-c-partly", "95.9", "79.1"],
    ["sk-c-cloudy", "177.0", "38.6"],
    ["sk-c-overcast", "217.6", "79.1"],
    ["sk-c-clear", "298.7", "19.3"],
  ]);
  // A word where it fits - two hours hold "polojasno" and "zamračené", an hour or half of one holds none.
  assert.deepEqual([...strip.matchAll(/<text class="sk-vword (sk-c-[a-z]+)"[^>]*>([^<]+)</g)].map((m) => [m[1], m[2]]), [["sk-c-partly", "polojasno"], ["sk-c-overcast", "zamračené"]]);
  // So the title row names the four shades, in every tab, and the empty span while a day of the resort has one.
  const legendOf = (view: string) => [...view.split(">Oblačnosť</text>")[1].split(">Viditeľnosť</text>")[0].matchAll(/<rect class="sk-vspan (sk-c-[a-z]+)" x="[\d.]+" y="[\d.]+" width="10" height="9" rx="2"\/><text class="sk-tick"[^>]*>([^<]+)</g)].map((m) => [m[1], m[2]]);
  for (const k of [0, 1, 2, 3]) assert.deepEqual(legendOf(viewOf(block, k)), [["sk-c-clear", "jasno"], ["sk-c-partly", "polojasno"], ["sk-c-cloudy", "oblačno"], ["sk-c-overcast", "zamračené"], ["sk-c-none", "bez údaja"]], String(k));
  const whole = resortHtml(render.renderSki(weatherSnapshot({ now: wetDay, short: outlook }), at(10)));
  for (const k of [0, 1, 2, 3]) assert.deepEqual(legendOf(viewOf(whole, k)).map((x) => x[1]), ["jasno", "polojasno", "oblačno", "zamračené"], String(k));
  // Every span names its hours, its word and the model's own numbers when pointed at.
  assert.deepEqual([...strip.matchAll(/<rect class="sk-vspan sk-c-[a-z]+" x="[\d.]+" y="16"[^>]*><title>([^<]+)<\/title><\/rect>/g)].map((m) => m[1]), [
    `Oblačnosť 9:00: jasno (5${NBSP}%)`,
    "Oblačnosť 10:00: bez údaja",
    `Oblačnosť 11:00–12:00: polojasno (30 až 55${NBSP}%)`,
    `Oblačnosť 13:00: oblačno (70${NBSP}%)`,
    `Oblačnosť 14:00–15:00: zamračené (95 až 100${NBSP}%)`,
    `Oblačnosť 16:00: jasno (10${NBSP}%)`,
  ]);
  // The hour's tooltip and the chart's label say the same; a missing hour is a dash, never "jasno".
  assert.ok(part.includes(`· bez zrážok · oblačnosť 70${NBSP}% (oblačno) · viditeľnosť `));
  assert.ok(part.includes(`<title>10:00 · teplota −6${NBSP}°C · vietor 8${NBSP}km/h, nárazy 10${NBSP}km/h · bez zrážok · oblačnosť – · viditeľnosť `));
  assert.match(labelOf(part), /; oblačnosť jasno 9:00, bez údaja 10:00, polojasno 11:00–12:00, oblačno 13:00, zamračené 14:00–15:00, jasno 16:00; viditeľnosť /);
  // The "now" line runs through the strip, behind its words.
  assert.match(strip, /<line class="sk-nowline" x1="88\.1" x2="88\.1" y1="16" y2="34"\/>/);
  assert.ok(strip.indexOf("sk-nowline") < strip.indexOf("sk-vplate"));
});

test("stránka, prašan: značka so šancou len pod menom strediska, malá šanca a suchý deň bez zmienky; staré dáta a sezóna", () => {
  const render = clientRender();
  // 20 mm at -5 °C at 03:00: 14 cm in the powder window, dry snow.
  const powder = render.renderSki(snapshotFor((p, _m, t) => (p === TOP && t === at(3) ? { precip: 20 } : {})), at(10));
  assert.match(resortHtml(powder), /<p class="sk-flag"><b class="sk-alert">POWDER ALERT<\/b> dnes · piatok 15\. 1\.: prašan do rána \d+ % – okolo \d+, až \d+ cm, suchý<\/p>/);
  // Nothing about powder in the chart or on its tabs (step 14d): the headline under the resort's name is its only place.
  assert.doesNotMatch(resortHtml(powder).split('<h3 class="sk-vh">Graf dňa</h3>')[1], /sk-alert|sk-dhpowder|[Pp]rašan/);
  // A smaller fall: no flag, and no word of powder in the resort's block.
  const some = render.renderSki(snapshotFor((p, _m, t) => (p === TOP && t === at(3) ? { precip: 8 } : {})), at(10));
  assert.doesNotMatch(some, /class="sk-flag"|class="sk-alert"/);
  assert.doesNotMatch(resortHtml(some), /sk-dhpowder|[Pp]rašan do rána/);
  const fresh = render.renderSki(snapshotFor(), at(10));
  assert.doesNotMatch(fresh, /class="sk-alert"|class="sk-dhpowder"|class="sk-flag"/);
  // The third day's flag is POZOR; the headline names the first flagged day. The day tabs say nothing
  // of powder, so a later day's chance is the headline's alone.
  const later = render.renderSki(snapshotFor(() => ({}), undefined, DAY, { short: (p, _m, t) => (p === TOP && (t === at(3, addDays(DAY, 2)) || t === at(3, addDays(DAY, 4))) ? { precip: 40 } : {}) }), at(10));
  assert.match(resortHtml(later), /<p class="sk-flag"><b class="sk-alert">POWDER POZOR<\/b> nedeľa 17\. 1\.: prašan do rána/);
  assert.doesNotMatch(resortHtml(later).split('<h3 class="sk-vh">Graf dňa</h3>')[1], /sk-dhpowder|sk-alert|[Pp]rašan/);
  // Older data are named as such once their first day is over - by the calendar (step 15): the evening
  // of that day, after the lifts have closed, is still drawn from that day's data.
  assert.doesNotMatch(fresh, /staršie/);
  assert.doesNotMatch(render.renderSki(snapshotFor(), at(23)), /staršie/);
  assert.match(render.renderSki(snapshotFor(), at(0, addDays(DAY, 1)) + 60_000), /<p class="sk-warn">Tieto dáta sú staršie a začínajú dňom, ktorý už je za nami\. Nové sa načítajú samy\.<\/p>/);
  assert.match(render.renderSki(snapshotFor(), at(10, addDays(DAY, 1))), /staršie/);
  // A snapshot made in the evening starts with tomorrow: nothing old about it that evening or the next day.
  const eveningSnap = snapshotFor(() => ({}), at(18));
  assert.equal(eveningSnap.firstDate, addDays(DAY, 1));
  for (const t of [at(18) + 60_000, at(10, addDays(DAY, 1)), at(20, addDays(DAY, 1))]) assert.doesNotMatch(render.renderSki(eveningSnap, t), /staršie/);
  assert.match(render.renderSki(eveningSnap, at(1, addDays(DAY, 2))), /staršie/);
  // Outside a resort's usual season the block says so; inside it does not.
  assert.doesNotMatch(fresh, /mimo sezóny/);
  const may = render.renderSki(snapshotFor(() => ({}), undefined, "2027-05-01"), at(10, "2027-05-01"));
  assert.match(may, /<p class="sk-season">mimo sezóny \(bežne od 5\. 12\. do 6\. 4\.\)<\/p>/);
  assert.match(may, /mimo sezóny \(bežne od 22\. 11\. do 26\. 4\.\)/);
});

// ---------------------------------------------------------------------------
// What the resorts report: open lifts and pistes, snow report (step 11c)
// ---------------------------------------------------------------------------

/** intermaps' feed in the shape of 9 Dec 2026, cut down to what the page reads. */
function liftsFeed(lifts: string[], slopes: string[], lastUpdate: unknown = "2027-01-15T04:05:17") {
  const items = (statuses: string[], kind: string) => statuses.map((status, i) => ({ id: `${kind}_${i}`, type: 31, status, subtitle: kind, popup: { status, title: `${kind} ${i}` } }));
  return { lifts: items(lifts, "L"), slopes: items(slopes, "R"), routes: [], pois: {}, lookup: {}, lastUpdate };
}

/** One resort block of Kärnten Werbung's snow report overview, in the markup of 9 Dec 2026. */
function snowBlock(id: number, name: string, rows: [string, string][], heights: [string, string][], state = "ok") {
  const cell = ([label, value]: [string, string]) => `<div class="small-6 columns text-right">${label}</div>\n<div class="small-6 columns">${value}</div>\n`;
  const height = ([label, value]: [string, string]) => `<div class="small-5 medium-4 columns">\n${label}\n</div>\n<div class="small-7 medium-8 columns">\n${value}\n</div>\n`;
  return (
    `<div class="small-12 medium-6 large-4 columns block resortid${id} ${state}">\n<div data-equalizer-watch class="tabular block-inner">\n<div class="row">\n` +
    `<div class="columns small-12">\n<h3>${name}\n<em class="icon-ok"></em>\n</h3>\n</div>\n${rows.map(cell).join("")}</div>\n` +
    `<div class="row">\n<div class="columns small-12">\n<h4>Schneehöhe</h4>\n</div>\n${heights.map(height).join("")}</div>\n` +
    `<div class="details-button">\n<a href="/service/wetter/schneeberichte?resortId=${id}&amp;type=2002" data-ajax-open="snowReportDetail-${id}" class="btn btn-white">Details <em class="chevron-right"></em></a>\n</div>\n</div>\n</div>\n` +
    `<div id="snowReportDetail-${id}" class="reveal" aria-labelledby="${name}"><article></article></div>\n`
  );
}
const SNOW_PAGE =
  `<main><article><h2>Schneeberichte <span class="date">15. Jänner 2027</span></h2><div class="row" data-equalizer>\n` +
  snowBlock(45, "Bad Kleinkirchheim", [["Letzter Schneefall:", "2027-01-12 00:00:00"], ["Zuletzt geändert:", "2027-01-15 04:04:32"]], [["Am Berg:", "80"], ["Im Tal:", "40"], ["", ""]]) +
  snowBlock(197, "Gerlitzen Alpe", [["Zuletzt geändert:", "2027-01-15 08:34:37"]], [["Am Berg:", "999"], ["Im Tal:", "998"]]) +
  snowBlock(318, "Hochrindl / Sirnitz / Deutsch Griffen", [["Letzter Schneefall:", "2027-01-13 00:00:00"], ["Zuletzt geändert:", "2027-01-14 18:32:21"]], [["Am Berg:", "20"], ["Im Tal:", ""], ["Im Ort:", "5"]], "not-ok") +
  snowBlock(152, "Turracher Höhe", [["Zuletzt geändert:", "2027-01-13 11:16:31"]], []) +
  `</div></article></main>`;

const BKK = cfg.resorts[0];
const FALKERT = cfg.resorts[1];
const TURRACH = cfg.resorts[2];
const HOCHRINDL = cfg.resorts[3];

test("hlásenia: adresa mapy strediska; počty otvorených lanoviek a zjazdoviek, neznámy stav nie je zatvorené; čas zmeny je miestny", () => {
  assert.equal(liftsUrl(cfg, BKK), "https://winter.intermaps.com/bad_kleinkirchheim/data?lang=de");
  assert.equal(liftsUrl(cfg, TURRACH), "https://winter.intermaps.com/turracher_hoehe/data?lang=de");
  const off = { ...cfg, operations: { ...cfg.operations, lifts: { ...cfg.operations.lifts, enabled: false } } };
  assert.equal(liftsUrl(off, BKK), null);
  const st = parseLifts(liftsFeed(["open", "open", "closed", "closed_outoforder", "unknown", "novy_stav"], ["open", "open_ungroomed", "in_preparation", "in_preparation", "closed"]), tz);
  assert.deepEqual(st.lifts, { open: 2, total: 6, preparing: 0, unknown: 2 });
  assert.deepEqual(st.slopes, { open: 2, total: 5, preparing: 2, unknown: 0 });
  // 04:05:17 in Vienna in January is 03:05:17 UTC, in July 02:05:17 UTC.
  assert.equal(st.updatedAtMs, Date.parse("2027-01-15T03:05:17Z"));
  assert.equal(localStampMs("2027-07-15 04:05:17", tz), Date.parse("2027-07-15T02:05:17Z"));
  assert.equal(localStampMs("2027-01-15T04:05", tz), Date.parse("2027-01-15T03:05:00Z"));
  for (const bad of [null, undefined, "", "včera", "15.01.2027 04:05", "2027-01-15T25:00:00", 1796699117]) assert.equal(localStampMs(bad, tz), null, String(bad));
  assert.equal(parseLifts(liftsFeed(["open"], [], null), tz).updatedAtMs, null);
  // Another shape is an error, never "nothing runs".
  for (const bad of [null, {}, { lifts: [] }, { lifts: {}, slopes: [] }, liftsFeed([], ["open"])]) assert.throws(() => parseLifts(bad, tz), /intermaps/);
});

test("snehová správa: výška hore a dole, posledné sneženie a čas zmeny z bloku strediska; prázdna hodnota je null, cudzie strediská sa nečítajú", () => {
  const snow = parseSnowReport(SNOW_PAGE, cfg);
  assert.deepEqual(Object.keys(snow).sort(), [BKK.id, HOCHRINDL.id, TURRACH.id].sort());
  assert.deepEqual(snow[BKK.id], { mountainCm: 80, valleyCm: 40, lastSnowDate: "2027-01-12", updatedAtMs: Date.parse("2027-01-15T03:04:32Z") });
  // "Im Tal:" without a value must not borrow the next label or the village's 5 cm.
  assert.deepEqual(snow[HOCHRINDL.id], { mountainCm: 20, valleyCm: null, lastSnowDate: "2027-01-13", updatedAtMs: Date.parse("2027-01-14T17:32:21Z") });
  assert.deepEqual(snow[TURRACH.id], { mountainCm: null, valleyCm: null, lastSnowDate: null, updatedAtMs: Date.parse("2027-01-13T10:16:31Z") });
  // Falkert is not in the overview at all.
  assert.equal(FALKERT.operations.kaerntenId, null);
  assert.equal(snow[FALKERT.id], undefined);
  // A value that is not a depth is dropped, a page without resort blocks is an error.
  assert.equal(parseSnowReport(SNOW_PAGE.replace("\n80\n", "\nk. A.\n"), cfg)[BKK.id].mountainCm, null);
  assert.throws(() => parseSnowReport("<html><body>Wartung</body></html>", cfg), /žiadny blok/);
});

/** What a full fetch gives on the test day. */
function operationsFor(): NonNullable<Operations> {
  const status = {
    [BKK.id]: parseLifts(liftsFeed([...Array(7).fill("open"), ...Array(16).fill("closed")], [...Array(10).fill("open"), ...Array(27).fill("closed")]), tz),
    [FALKERT.id]: parseLifts(liftsFeed(Array(3).fill("closed"), Array(8).fill("closed"), "2026-10-22T06:15:56"), tz),
    [HOCHRINDL.id]: parseLifts(liftsFeed(["open", "unknown", ...Array(6).fill("closed")], [...Array(3).fill("open"), ...Array(8).fill("in_preparation")], "2027-01-14T18:34:39"), tz),
  };
  return buildOperations(cfg, status, parseSnowReport(SNOW_PAGE, cfg)) as NonNullable<Operations>;
}

test("hlásenia: čo sa nenačítalo, ostáva zo staršej snímky; vypnutý zdroj svoju časť zahodí; nič nie je null", () => {
  const first = operationsFor();
  assert.equal(first.resorts[TURRACH.id].status, null);
  assert.equal(first.resorts[FALKERT.id].snow, null);
  assert.equal(buildOperations(cfg, {}, {}), null);
  assert.equal(buildOperations(cfg, null, null), null);
  // A refresh that got only Turracher Höhe's lifts keeps everything else as it was.
  const turrach = parseLifts(liftsFeed(["open", "open"], ["open"]), tz);
  const next = buildOperations(cfg, { [TURRACH.id]: turrach }, null, first) as NonNullable<Operations>;
  assert.deepEqual(next.resorts[TURRACH.id].status, turrach);
  assert.deepEqual(next.resorts[BKK.id], first.resorts[BKK.id]);
  assert.deepEqual(next.resorts[HOCHRINDL.id].snow, first.resorts[HOCHRINDL.id].snow);
  // A newer report replaces the older one.
  const bkk = parseLifts(liftsFeed(["open"], ["open"]), tz);
  assert.deepEqual((buildOperations(cfg, { [BKK.id]: bkk }, null, first) as NonNullable<Operations>).resorts[BKK.id].status, bkk);
  // Switching a source off removes what it gave, also from an earlier snapshot.
  const noSnow = { ...cfg, operations: { ...cfg.operations, snow: { ...cfg.operations.snow, enabled: false } } };
  const without = buildOperations(noSnow, null, null, first) as NonNullable<Operations>;
  assert.equal(without.resorts[BKK.id].snow, null);
  assert.deepEqual(without.resorts[BKK.id].status, first.resorts[BKK.id].status);
  // The snapshot carries it as it is, or null.
  assert.deepEqual(snapshotFor(() => ({}), undefined, DAY, {}, null, first).operations, first);
  assert.equal(snapshotFor().operations, null);
});

test("hlásenia, generátor: jedna požiadavka na stredisko a jedna na prehľad snehu; zlyhanie nechá staršie hlásenie a nikdy nehodí chybu", async (t) => {
  const calls: string[] = [];
  let answer: (url: string) => Response = () => new Response("", { status: 503 });
  t.mock.method(globalThis, "fetch", async (url: string | URL) => {
    calls.push(String(url));
    return answer(String(url));
  });
  t.mock.method(console, "warn", () => {});
  answer = (url) => {
    if (url === cfg.operations.snow.url) return new Response(SNOW_PAGE, { status: 200 });
    if (url === liftsUrl(cfg, HOCHRINDL)) return new Response("{}", { status: 200 });
    if (url === liftsUrl(cfg, TURRACH)) return new Response("nie", { status: 404 });
    return Response.json(liftsFeed(["open", "closed"], ["open", "open", "closed"]));
  };
  const ops = (await fetchOperations(cfg)) as NonNullable<Operations>;
  assert.deepEqual(calls, [...cfg.resorts.map((r) => liftsUrl(cfg, r)), cfg.operations.snow.url]);
  assert.deepEqual(ops.resorts[BKK.id].status?.lifts, { open: 1, total: 2, preparing: 0, unknown: 0 });
  assert.equal(ops.resorts[BKK.id].snow?.mountainCm, 80);
  assert.equal(ops.resorts[HOCHRINDL.id].status, null, "iný tvar odpovede nie je hlásenie");
  assert.equal(ops.resorts[TURRACH.id].status, null);
  assert.equal(ops.resorts[HOCHRINDL.id].snow?.mountainCm, 20);
  // Everything down: the earlier reports stay; with none, null.
  answer = () => new Response("", { status: 503 });
  assert.deepEqual(await fetchOperations(cfg, ops), ops);
  assert.equal(await fetchOperations(cfg), null);
  // A source switched off is not asked at all.
  calls.length = 0;
  const off = { ...cfg, operations: { lifts: { ...cfg.operations.lifts, enabled: false }, snow: { ...cfg.operations.snow, enabled: false } } };
  assert.equal(await fetchOperations(off, ops), null);
  assert.deepEqual(calls, []);
});

test("stránka, hlásenie strediska: riadok na údaj, názov vľavo a hodnota vpravo, nadpis len pre čítačky – počty z počtu, sneh na kopci a v údolí; odkazy s mapou strediska ako obyčajné linky hneď pod grafom; chýbajúce hlásenie nie je nula", () => {
  const render = clientRender();
  const ops = operationsFor();
  const snap = snapshotFor(() => ({}), undefined, DAY, {}, null, ops);
  const html = render.renderSki(snap, at(10));
  const report = (index: number, from = html) => resortHtml(from, index).split('<dl class="sk-rep">')[1].split("</dl>")[0];
  const row = (block: string, label: string) => block.split(`<div><dt>${label}</dt> `)[1].split("</div>")[0];
  // The report stands right under the resort's name, a row per value - its heading is for screen
  // readers only (step 18d) - straight ahead of the chart (step 18). The resort's links are plain
  // links right under the chart (step 18d; buttons under the name in step 15), ahead of the days' notes.
  const block0 = resortHtml(html, 0);
  assert.ok(block0.includes('</h2><h3 class="sk-vh">Stredisko hlási</h3><dl class="sk-rep"><div><dt>Lanovky</dt> <dd>'), "hlásenie hneď pod menom");
  assert.match(block0, new RegExp(`</div></div></div><p class="sk-links"><a href="[^"]+" target="_blank" rel="noopener">Snehová správa</a><a href="[^"]+" target="_blank" rel="noopener">Webkamera</a><a href="[^"]+" target="_blank" rel="noopener" title="[^"]+">Mapa lanoviek</a></p>(<div class="sk-days sk-notes"><p class="sk-day sk-day\\d|<h3>Webkamery|</section>)`));
  const styled = renderSkiPage(snapshotFor());
  const css = styled.slice(styled.indexOf("<style>"), styled.indexOf("</style>"));
  assert.doesNotMatch(css.match(/\.sk-links a \{[^}]*\}/)![0], /border|background|text-decoration: none/);
  // Step 18e (the owner): the links' two rows on a phone stand close; an hour of the chart lights up
  // only under a mouse, never after a tap; what a later day's dots are is said in "Použité dáta".
  assert.match(css, /\.sk-links a \{[^}]*min-height: 32px;/);
  assert.match(css, /@media \(hover: hover\) \{ \.sk-hit:hover \{ fill: var\(--lift\); \} \}/);
  assert.equal([...css.matchAll(/\.sk-hit:hover/g)].length, 1);
  assert.match(styled, /<p>Neskoršie dni sú z modelu ECMWF IFS, ktorý časť hodnôt dáva len každé tri hodiny\. Na čiarach sú vtedy body a hodiny medzi nimi sa nedopočítavajú\.<\/p>/);
  assert.match(css, /\.sk-rep dt, \.sk-rep dd \{[^}]*border-top: 1px solid var\(--hairline\);/);
  assert.doesNotMatch(css, /\.sk-rep dt::after/);
  assert.ok(block0.includes('</dd></div></dl><h3 class="sk-vh">Graf dňa</h3>'), "hlásenie strediska je hneď pred grafom");
  assert.doesNotMatch(html, /sk-pair|Počasie teraz/);
  assert.equal([...html.matchAll(/<h3 class="sk-vh">Stredisko hlási<\/h3>/g)].length, R);
  assert.doesNotMatch(html, /<h3>Stredisko hlási/);
  assert.equal([...html.matchAll(/<p class="sk-links">/g)].length, R);
  const bkk = report(0);
  assert.equal(row(bkk, "Lanovky"), "<dd><b>7</b> z 23</dd>");
  assert.equal(row(bkk, "Zjazdovky"), "<dd><b>10</b> z 37</dd>");
  assert.equal(row(bkk, "Sneh"), `<dd>na${NBSP}kopci${NBSP}<b>80${NBSP}cm</b> · v${NBSP}údolí${NBSP}<b>40${NBSP}cm</b></dd>`);
  // The resort's own two heights, in its report's words - not this page's stations, and not "hore".
  assert.doesNotMatch(bkk, /hore|dole/);
  assert.equal(row(bkk, "Naposledy snežilo"), `<dd>ut 12.${NBSP}1.</dd>`);
  // No source line under the table (step 12a): the resort's map is among its links, the rest in the footer.
  assert.doesNotMatch(html, /naposledy zmenené|<p class="sk-src">Zdroj: lanovky/);
  for (const r of cfg.resorts) assert.ok(html.includes(`<a href="https://winter.intermaps.com/${r.operations.intermaps}" target="_blank" rel="noopener" title="Interaktívna mapa strediska (intermaps)">Mapa lanoviek</a></p>`), r.name);
  // Falkert: not in the snow overview, so no snow row.
  const falkert = report(1);
  assert.equal(row(falkert, "Lanovky"), "<dd><b>0</b> z 3</dd>");
  assert.doesNotMatch(falkert, /Sneh podľa strediska|Kärnten Werbung/);
  // Turracher Höhe: no lift report this time, a snow report without depths.
  const turrach = report(2);
  assert.equal(row(turrach, "Lanovky a zjazdovky"), `<dd><span class="sk-none">bez hlásenia</span></dd>`);
  assert.doesNotMatch(turrach, /v prevádzke|<b>0<\/b>/);
  assert.equal(row(turrach, "Sneh"), `<dd><span class="sk-none">výšku neuvádza</span></dd>`);
  // Hochrindl: what is being prepared and what the feed does not know are named; one depth only.
  const hochrindl = report(3);
  assert.equal(row(hochrindl, "Lanovky"), "<dd><b>1</b> z 8 <small>1 bez údaja</small></dd>");
  assert.equal(row(hochrindl, "Zjazdovky"), "<dd><b>3</b> z 11 <small>8 sa pripravuje</small></dd>");
  assert.equal(row(hochrindl, "Sneh"), `<dd>na${NBSP}kopci${NBSP}<b>20${NBSP}cm</b></dd>`);
  // A snapshot without any report still says so for every resort.
  const none = render.renderSki(snapshotFor(), at(10));
  assert.equal([...none.matchAll(/<dl class="sk-rep">/g)].length, R);
  assert.equal([...none.matchAll(/bez hlásenia/g)].length, 2 * R - 1);
  // The footer names both sources; a source switched off disappears from the block - its heading too - and the footer.
  const page = renderSkiPage(snap);
  assert.match(page, /<p>Hlásenia stredísk: lanovky a zjazdovky z interaktívnych máp stredísk \(<a href="https:\/\/www\.intermaps\.com\/"[^>]*>intermaps<\/a>\); výška snehu zo snehových správ stredísk \(<a href="https:\/\/www\.kaernten\.at\/service\/wetter\/schneeberichte"[^>]*>Kärnten Werbung<\/a>\)\./);
  const offCfg = { ...cfg, operations: { lifts: { ...cfg.operations.lifts, enabled: false }, snow: { ...cfg.operations.snow, enabled: false } } };
  const off = renderSkiPage({ ...snap, config: offCfg });
  // With both of the resort's sources off the table is the avalanche row alone, under its own heading.
  const offMain = off.replace(/<script[\s\S]*?<\/script>/g, "");
  assert.doesNotMatch(offMain, /Stredisko hlási|intermaps|Kärnten Werbung|Hlásenia stredísk|v prevádzke|Sneh podľa strediska|bez hlásenia/);
  assert.equal(offMain.split('<h3 class="sk-vh">Lavíny</h3><dl class="sk-rep">').length - 1, R);
  const liftsOnly = render.renderSki({ ...snap, config: { ...cfg, operations: { ...cfg.operations, snow: { ...cfg.operations.snow, enabled: false } } } }, at(10));
  assert.match(report(0, liftsOnly), /<b>7<\/b> z 23/);
  assert.doesNotMatch(report(0, liftsOnly), /Sneh podľa strediska|Kärnten Werbung/);
});

test("otvorená stránka: obnova načíta lanovky znova z prehliadača, snehovú správu nechá; zlyhaná mapa nechá staršie hlásenie", async () => {
  const ops = operationsFor();
  const stale = snapshotFor(() => ({}), at(10), DAY, {}, null, ops);
  const ok = (data: unknown) => ({ ok: true, status: 200, json: async () => data });
  const range = (key: HorizonKey) => requestDates(cfg, key, DAY);
  const answers = new Map<string, unknown>([
    [horizonUrl(cfg, "now", DAY), response(range("now").startDate, range("now").endDate)],
    [horizonUrl(cfg, "short", DAY), response(range("short").startDate, range("short").endDate)],
    [liftsUrl(cfg, BKK) as string, liftsFeed(Array(20).fill("open"), Array(30).fill("open"), "2027-01-15T11:30:00")],
    [liftsUrl(cfg, TURRACH) as string, liftsFeed(["open", "closed"], ["open"], "2027-01-15T11:31:00")],
    [liftsUrl(cfg, FALKERT) as string, { message: "Wartung" }],
  ]);
  const page = bootPage(stale, at(12), async (url) => (answers.has(url) ? ok(answers.get(url)) : { ok: false, status: 404, json: async () => ({}) }));
  for (let i = 0; i < 20; i++) await page.settle();
  assert.equal(page.el("sk-status").hidden, true, String(page.el("sk-status").textContent));
  for (const r of cfg.resorts) assert.equal(page.calls.filter((u) => u === liftsUrl(cfg, r)).length, 1, r.id);
  assert.ok(!page.calls.includes(cfg.operations.snow.url), "prehľad snehu prehliadač nečíta");
  // The ten-day ensemble is no longer drawn, so the page does not download it (step 11e).
  assert.deepEqual(page.calls.filter((u) => u.includes("open-meteo.com") && !u.includes("/meta.json")).sort(), [horizonUrl(cfg, "now", DAY), horizonUrl(cfg, "short", DAY), levelsUrl(cfg, "short", DAY)].sort());
  assert.ok(!page.calls.some((u) => u.startsWith("https://ensemble-api.open-meteo.com/")));
  // A chart behind each of the four day tabs of every resort (step 15).
  assert.equal([...String(page.el("sk-main").innerHTML).matchAll(/<svg class="sk-svg sk-liftsvg"/g)].length, 4 * R);
  const html = String(page.el("sk-main").innerHTML);
  const report = (index: number) => resortHtml(html, index).split('<dl class="sk-rep">')[1].split("</dl>")[0];
  assert.match(report(0), /<b>20<\/b> z 20/);
  assert.match(report(0), /na\u00a0kopci\u00a0<b>80\u00a0cm<\/b>/);
  // Falkert's feed answered in another shape, Hochrindl's not at all: both keep what the snapshot had.
  assert.match(report(1), /<b>0<\/b> z 3/);
  assert.match(report(3), /<b>1<\/b> z 8/);
  // Turracher Höhe had no report and now has one.
  assert.match(report(2), /<b>1<\/b> z 2/);
});

// ---------------------------------------------------------------------------
// Webcams (step 11d)
// ---------------------------------------------------------------------------

test("stránka, webkamery: v konfigurácii vypnuté; po zapnutí dva obrázky na stredisko podľa podmienok poskytovateľa – odkaz na kameru, pomer 16:9, zdroj ako odkaz; inak len odkaz", () => {
  const render = clientRender();
  // Switched off in the config since step 12c (the owner's decision): the page as published has no
  // block, no image and no credit - the links at the bottom of each resort stay.
  assert.equal(cfg.webcams.enabled, false);
  const published = renderSkiPage(snapshotFor()).replace(/<script[\s\S]*?<\/script>/g, "");
  assert.doesNotMatch(published, /<h3>Webkamery<\/h3>|<img|foto-webcam|Obrázky webkamier/);
  assert.equal([...published.matchAll(/>Webkamera<\/a>/g)].length, R);
  // Switched on, the images come back as the provider's conditions ask.
  const snap = { ...snapshotFor(), config: { ...cfg, webcams: { ...cfg.webcams, enabled: true } } };
  const html = render.renderSki(snap, at(10));
  const cams = (index: number, from = html) => resortHtml(from, index).split("<h3>Webkamery</h3>")[1].split("</section>")[0];
  // At the end of the block, after the chart (step 14).
  assert.ok(resortHtml(html, 0).indexOf("<h3>Webkamery</h3>") > resortHtml(html, 0).indexOf('<div class="sk-wx">'));
  const figures = [...html.matchAll(/<figure class="sk-cam">(.*?)<\/figure>/g)].map((m) => m[1]);
  assert.equal(figures.length, cfg.resorts.reduce((n, r) => n + r.webcams.length, 0));
  assert.equal(figures.length, 6);
  for (const r of cfg.resorts) {
    assert.ok(r.webcams.length === 0 || r.webcams.length === 2, r.name);
    for (const c of r.webcams) {
      const page = `https://www.foto-webcam.eu/webcam/${c.id}/`;
      const fig = figures.find((f) => f.includes(`href="${page}"`));
      assert.ok(fig, c.id);
      // The whole image is the link to the camera's own page - the provider's first condition.
      assert.match(fig, new RegExp(`^<a href="${page}" target="_blank" rel="noopener"><img [^>]*></a><figcaption>`));
      assert.ok(fig.includes(`src="${page}current/720.jpg"`), c.id);
      assert.ok(fig.includes(`srcset="${page}current/400.jpg 400w, ${page}current/720.jpg 720w"`), c.id);
      // 16:9 by its own numbers, so the browser neither stretches nor crops it.
      assert.match(fig, / width="720" height="405" /);
      assert.ok(fig.includes(`alt="Webkamera ${r.name}: ${c.label}"`), c.id);
      assert.ok(fig.includes(`<figcaption>${c.label} · ${String(c.elevation)}${NBSP}m</figcaption>`), c.id);
      assert.match(c.id, /^[a-z0-9-]+$/);
    }
  }
  // The source is named as a readable, clickable link under every set of images.
  const credit = `Zdroj: <a href="https://www.foto-webcam.eu/" target="_blank" rel="noopener">www.foto-webcam.eu</a></p>`;
  assert.equal(html.split(credit).length - 1, cfg.resorts.filter((r) => r.webcams.length > 0).length);
  assert.ok(cams(0).includes(credit));
  // Nothing in the page's styles may crop or reshape the image.
  const page = renderSkiPage(snap);
  const css = page.split("<style>")[1].split("</style>")[0];
  assert.match(css, /\.sk-cam img \{[^}]*width: 100%; height: auto; aspect-ratio: 16 \/ 9;/);
  assert.doesNotMatch(css, /object-fit|object-position/);
  assert.match(page, /<p>Obrázky webkamier: <a href="https:\/\/www\.foto-webcam\.eu\/"[^>]*>www\.foto-webcam\.eu<\/a>\.<\/p>/);
  // Hochrindl's cameras may not be embedded: one line with the resort's own webcam page, no image.
  const hochrindl = cams(3);
  assert.doesNotMatch(hochrindl, /<img|<figure|foto-webcam/);
  assert.ok(hochrindl.includes(`<a href="${HOCHRINDL.links.webcam}" target="_blank" rel="noopener">otvoriť webkamery strediska</a>`));
});

// ---------------------------------------------------------------------------
// Cleaning up after the new interface (step 11e)
// ---------------------------------------------------------------------------

test("snímka bez výhľadu: horizont len pre log môže chýbať a stránka sa nakreslí rovnako; kreslený horizont chýbať nesmie", () => {
  assert.deepEqual(pageHorizonKeys(cfg), ["now", "short"]);
  assert.equal(cfg.horizons.long.logOnly, true);
  const range = (key: HorizonKey) => requestDates(cfg, key, DAY);
  const data = (key: HorizonKey, members = 1) => response(range(key).startDate, range(key).endDate, () => ({}), members);
  const drawn = { now: { data: data("now"), meta: null }, short: { data: data("short"), meta: null } };
  const full = buildSkiSnapshot({ ...drawn, long: { data: data("long", cfg.horizons.long.expectedMembers), meta: null } }, cfg, at(10));
  const lean = buildSkiSnapshot(drawn, cfg, at(10));
  assert.deepEqual(Object.keys(full.horizons), ["now", "short", "long"]);
  assert.deepEqual(Object.keys(lean.horizons), ["now", "short"]);
  assert.deepEqual(lean.horizons.now, full.horizons.now);
  assert.deepEqual(lean.horizons.short, full.horizons.short);
  const render = clientRender();
  assert.equal(render.renderSki(lean, at(10)), render.renderSki(full, at(10)));
  assert.equal(snapshotStale(lean, at(10) + 5 * 60_000, cfg.clientRefreshMinutes), false);
  assert.throws(() => buildSkiSnapshot({ now: drawn.now, long: full && { data: data("long", cfg.horizons.long.expectedMembers), meta: null } }, cfg, at(10)));
});

test("poradie stredísk pre vetu hore: najprv prevádzka, potom verdikt dňa, otvorené zjazdovky len keď ich hlásia všetky, šanca na dobrý deň, slabší náraz; zhoda je zhoda", () => {
  type E = Parameters<typeof rankResorts>[0][number];
  const e = (id: string, o: Partial<E> = {}): E => ({ id, status: "good", goodPct: 50, maxGustKmh: 20, liftsOpen: 5, slopesOpen: 10, inSeason: true, ...o });
  // A resort that reports no lift running never wins, however good its weather; without a report the season decides.
  assert.deepEqual(rankResorts([e("a", { liftsOpen: 0, goodPct: 99 }), e("b", { status: "fair" })]), { kind: "best", best: ["b"], ranked: ["b"] });
  assert.deepEqual(rankResorts([e("a", { liftsOpen: null, inSeason: false, goodPct: 99 }), e("b", { status: "fair" })]).best, ["b"]);
  assert.deepEqual(rankResorts([e("a", { liftsOpen: null, slopesOpen: null, inSeason: true, goodPct: 99 }), e("b")]).best, ["a"]);
  // A resort that reports lifts running counts outside its usual season too: the report is the fact.
  assert.deepEqual(rankResorts([e("a", { inSeason: false, goodPct: 60 }), e("b")]).best, ["a"]);
  // The verdict comes before everything else: a good day with three pistes beats a fair one with forty.
  assert.deepEqual(rankResorts([e("big", { status: "fair", slopesOpen: 40, goodPct: 90 }), e("small", { slopesOpen: 3, goodPct: 10 })]).ranked, ["small", "big"]);
  assert.deepEqual(rankResorts([e("a", { status: "bad" }), e("b", { status: "fair" }), e("c", { status: "good" })]).ranked, ["c", "b", "a"]);
  // The same verdict: more open pistes, whatever the chance says.
  assert.deepEqual(rankResorts([e("a", { slopesOpen: 3, goodPct: 80 }), e("b", { slopesOpen: 21, goodPct: 30 })]).best, ["b"]);
  // One resort does not report its pistes: an unknown count is never a zero, so the pistes decide nothing.
  assert.deepEqual(rankResorts([e("a", { slopesOpen: 3, goodPct: 80 }), e("b", { slopesOpen: 21, goodPct: 30 }), e("c", { slopesOpen: null, goodPct: 50 })]).ranked, ["a", "c", "b"]);
  // Then the chance of a good day, then the weaker strongest gust; an unknown one after every known one.
  assert.deepEqual(rankResorts([e("a", { goodPct: 40 }), e("b", { goodPct: 41 }), e("c", { goodPct: null })]).ranked, ["b", "a", "c"]);
  assert.deepEqual(rankResorts([e("a", { maxGustKmh: 30 }), e("b", { maxGustKmh: 25 }), e("c", { maxGustKmh: null })]).ranked, ["b", "a", "c"]);
  // Equal on every key: a tie, named as one - the order of the list decides nothing.
  assert.deepEqual(rankResorts([e("a"), e("b"), e("c", { goodPct: 10 })]), { kind: "tie", best: ["a", "b"], ranked: ["a", "b", "c"] });
  assert.deepEqual(rankResorts([e("b"), e("a")]).best, ["b", "a"]);
  // The first place itself is a bad day: nothing to recommend.
  assert.deepEqual(rankResorts([e("a", { status: "bad", maxGustKmh: 70 }), e("b", { status: "bad", maxGustKmh: 65 })]), { kind: "allBad", best: ["b"], ranked: ["b", "a"] });
  // Nobody runs; somebody runs but no day has a verdict (a missing input is not a good day).
  assert.deepEqual(rankResorts([e("a", { liftsOpen: 0 }), e("b", { liftsOpen: null, inSeason: false })]), { kind: "closed", best: [], ranked: [] });
  assert.deepEqual(rankResorts([e("a", { status: null }), e("b", { liftsOpen: 0 })]), { kind: "unknown", best: [], ranked: [] });
  assert.deepEqual(rankResorts([]), { kind: "closed", best: [], ranked: [] });
  // The usual season, over the new year; a resort without one is always in it.
  const r = { season: { opens: "12-05", closes: "04-06" } };
  assert.deepEqual(["2026-12-04", "2026-12-05", "2027-01-15", "2027-04-06", "2027-04-07"].map((d) => inSeason(r, d)), [false, true, true, true, false]);
  assert.equal(inSeason({}, "2027-07-01"), true);
});

test("stránka, odporúčanie v hlavičke: Odporúčané a meno najlepšieho strediska na najbližší deň lanoviek, bez vysvetlenia; meno otvára záložku strediska; zhoda, zlé podmienky všade a žiadna prevádzka sa povedia", () => {
  const render = clientRender();
  const tabLink = (r: { id: string; shortName: string }) => `<label for="sk-t-${r.id}">${r.shortName}</label>`;
  // Point 2r is a resort's top station, 2r + 1 its base. Gusts of 45 km/h everywhere but at Turracher Höhe.
  const windy: Fill = (p) => (Math.floor(p / 2) === 2 ? {} : { gust: 45 });
  // Every resort reports: Turracher Höhe 10 of 16 lifts and 21 of 40 pistes.
  const allReport = (): NonNullable<Operations> => {
    const ops = operationsFor();
    return { ...ops, resorts: { ...ops.resorts, [TURRACH.id]: { ...ops.resorts[TURRACH.id], status: parseLifts(liftsFeed([...Array(10).fill("open"), ...Array(6).fill("closed")], [...Array(21).fill("open"), ...Array(19).fill("closed")]), tz) } } } as NonNullable<Operations>;
  };
  // The one resort with a better verdict wins.
  const best = snapshotFor(windy, undefined, DAY, {}, null, operationsFor());
  assert.equal(render.renderPick(best, at(10)), `Odporúčané: ${tabLink(TURRACH)}`);
  // It stands in the header, on the title's row; the page's body has no sentence and no reason of its own.
  const page = renderSkiPage(best);
  assert.ok(page.includes(`<div class="sk-headrow"><h1>Lyžiarske podmienky</h1><p class="sk-pick" id="sk-pick">Odporúčané: ${tabLink(TURRACH)}</p></div>`));
  assert.doesNotMatch(page.slice(page.indexOf("<body>"), page.indexOf("<footer>")), /sk-answer|sk-why|Dnes je najlepšie|v prevádzke \d+ z \d+ lanoviek/);
  // The same weather everywhere and every resort reporting: the most open pistes decide. Falkert
  // reports no lift running and is never named.
  assert.equal(render.renderPick(snapshotFor(() => ({}), undefined, DAY, {}, null, allReport()), at(10)), `Odporúčané: ${tabLink(TURRACH)}`);
  // A fair day wins when nothing is better.
  assert.equal(render.renderPick(snapshotFor(() => ({ gust: 45 }), undefined, DAY, {}, null, allReport()), at(10)), `Odporúčané: ${tabLink(TURRACH)}`);
  // Nothing sets the resorts apart (no reports, the same verdict, chance and gusts): all are named. The
  // calibrated chance differs by resort even in the same weather, so the tie is set here.
  const level = snapshotFor();
  for (const r of level.horizons.now.resorts) (r.days[0] as { goodPct: number | null }).goodPct = 50;
  assert.equal(render.renderPick(level, at(10)), `Odporúčané: ${tabLink(BKK)}, ${tabLink(FALKERT)}, ${tabLink(TURRACH)} alebo ${tabLink(HOCHRINDL)}`);
  // Gusts over 60 km/h everywhere: no resort is recommended, in a few words why.
  assert.equal(render.renderPick(snapshotFor(() => ({ gust: 70 }), undefined, DAY, {}, null, allReport()), at(10)), "Odporúčané: žiadne, všade zlé podmienky");
  // No resort reports a lift running.
  const shut = operationsFor();
  for (const id of Object.keys(shut.resorts)) shut.resorts[id] = { ...shut.resorts[id], status: parseLifts(liftsFeed(Array(3).fill("closed"), Array(8).fill("closed")), tz) };
  assert.equal(render.renderPick(snapshotFor(() => ({}), undefined, DAY, {}, null, shut), at(10)), "Odporúčané: žiadne, lanovky nikde nejazdia");
  // After the lifts close the next lift day is tomorrow, and the line says so.
  assert.equal(render.renderPick(snapshotFor(windy, at(16) + 60_000, addDays(DAY, 1), {}, null, operationsFor()), at(17)), `Odporúčané na zajtra: ${tabLink(TURRACH)}`);
  // Older data read two days later: the line is still about the reader's day, from the day the data
  // hold for it; read after their last day there is no line.
  assert.equal(render.renderPick(best, at(10, addDays(DAY, 2))), `Odporúčané: ${tabLink(TURRACH)}`);
  assert.equal(render.renderPick(best, at(10, addDays(DAY, 9))), "");
  // No verdict for any resort (the gusts are missing): no line, rather than a guess.
  assert.equal(render.renderPick(snapshotFor(() => ({ gust: null })), at(10)), "");
  // With the resorts' lift source switched off the report decides nothing: the weather alone does.
  const offCfg = { ...cfg, operations: { ...cfg.operations, lifts: { ...cfg.operations.lifts, enabled: false } } };
  const shutOff = { ...snapshotFor(windy, undefined, DAY, {}, null, shut), config: offCfg };
  assert.equal(render.renderPick(shutOff, at(10)), `Odporúčané: ${tabLink(TURRACH)}`);
});
