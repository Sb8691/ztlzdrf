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
import { fetchAvalanche, LOG_MONTHS, logDirFor, readSnapshot } from "./ski.js";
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
  horizonDates,
  horizonUrl,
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
  nightSnow,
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
  snowBetween,
  summarizeEnsemble,
  visibilityAt,
  visibilityOf,
} from "./ski-core.js";

/*
 * The algorithm behind the ski page. These tests pin the boundaries that decide a verdict: which
 * hours a lift day covers, where rain turns into snow, which side of each threshold a value lands
 * on, and what missing data does to a verdict and to a percentage.
 */

type Cfg = typeof SKI_CONFIG;
/** One pressure level of an hour: wind (km/h), cloud cover (%), height (m). */
type Level = { wind: number | null; cloud: number | null; height: number | null };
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
    out[`wind_speed_${hPa}hPa`] = hours.map((h) => h.levels?.[hPa]?.wind ?? null);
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
    hourly_units: { time: "unixtime", wind_speed_850hPa: "km/h", cloud_cover_850hPa: "%", geopotential_height_850hPa: "m" },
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
  const levels = (hPa: number[]) => hPa.flatMap((l) => [`wind_speed_${l}hPa`, `cloud_cover_${l}hPa`, `geopotential_height_${l}hPa`]).join(",");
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
  assert.equal(snap.version, 12);
  assert.equal(SKI_SNAPSHOT_VERSION, 12);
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
  assert.match(render.renderSki(snap, at(16, eve) + 45 * 60_000), /· správa na \S+ 9\. 2\., platí do dnes 17:00<\/small><\/dd>/);
  const late = render.renderSki(snap, at(17, eve) + 30 * 60_000);
  assert.doesNotMatch(late, /class="sk-lvl/);
  assert.doesNotMatch(late, /lawinen\.report\/bulletin/);
  assert.equal([...late.matchAll(/<small>správa nie je k dispozícii<\/small>/g)].length, cfg.resorts.length);
});

test("stránka: lavínový stupeň v riadku hodnôt s denným chodom, tendenciou a oblasťou, odkaz na správu; bez správy pomlčka s dôvodom", () => {
  const render = clientRender();
  const feb = parseAvalanche(bulletin("2026-02-10"), cfg, "2026-02-10");
  const page = renderSkiPage(snapshotFor(() => ({}), undefined, "2026-02-10", {}, feb));
  const html = mainOf(page);
  // The line under the row said the level a second time; since step 12c its words are in the tile.
  assert.doesNotMatch(html, /class="sk-ava"|lavínové nebezpečenstvo/);
  assert.equal([...html.matchAll(/href="https:\/\/lawinen\.report\/bulletin\/2026-02-10"/g)].length, cfg.resorts.length);
  assert.match(html, /lavínová správa včera 17:00/);
  assert.doesNotMatch(html, /nie je k dispozícii/);
  // The method text and the footer name the source and its licence.
  assert.match(html, /<b>Lavíny<\/b> sú stupeň 1 až 5 \(5 je najviac\)/);
  // One badge per resort in the row of key values; the top and the base each get their own only when
  // the bulletin rates their heights differently (step 12b). Bad Kleinkirchheim's base lies below
  // 1800 m and its top above, Falkert sits above 1800 m from its base up, Hochrindl's lifts end below
  // its region's 1900 m. Under the badge the tendency and the region (step 12c).
  const badge = (n: number) => `<b class="sk-lvl sk-lvl${n}">${n}</b>`;
  const fact = (value: string) => `<div><dt>Lavíny <small>stupeň 1–5</small></dt><dd>${value}</dd></div>`;
  assert.match(factOf(resortHtml(html, 0), "Lavíny"), new RegExp(`^<span class="sk-lvat">hore ${badge(3)}</span> <span class="sk-lvat">dole ${badge(1)}</span><small>ďalší deň bez zmeny · Nockberge [A-Za-zü]+</small>$`));
  assert.ok(resortHtml(html, 1).includes(fact(`${badge(3)} <span class="sk-lvword">zvýšené</span><small>ďalší deň bez zmeny · Nockberge Mitte</small>`)));
  assert.ok(resortHtml(html, 3).includes(fact(`${badge(1)} <span class="sk-lvword">nízke</span><small>ďalší deň bez zmeny · Gurktaler Alpen Süd</small>`)));
  assert.equal([...html.matchAll(/<dt>Lavíny <small>stupeň 1–5<\/small><\/dt>/g)].length, cfg.resorts.length);
  assert.match(page, /<a href="https:\/\/lawinenwarndienst\.ktn\.gv\.at\/" target="_blank" rel="noopener">Lawinenwarndienst Kärnten<\/a> v spoločnej správe <a href="https:\/\/lawinen\.report\/" target="_blank" rel="noopener">lawinen\.report<\/a> \(CC BY 4\.0\)/);
  // A daily course: morning, then afternoon with the treeline.
  const jan = parseAvalanche(bulletin("2026-01-25"), cfg, "2026-01-25");
  const janHtml = render.renderSki(snapshotFor(() => ({}), undefined, "2026-01-25", {}, jan), at(10, "2026-01-25"));
  assert.match(janHtml, /<span class="sk-lvat">hore <b class="sk-lvl sk-lvl1">1<\/b><span class="sk-arrow" aria-label="popoludní">→<\/span><b class="sk-lvl sk-lvl2">2<\/b><\/span>/);
  assert.match(janHtml, /<\/span><small>ďalší deň bez zmeny · [^<]+<\/small><\/dd>/);
  // Spring: a region the bulletin no longer names gets a dash with the reason, the others their level.
  const apr = parseAvalanche(bulletin("2026-04-20"), cfg, "2026-04-20");
  const aprHtml = render.renderSki(snapshotFor(() => ({}), undefined, "2026-04-20", {}, apr), at(10, "2026-04-20"));
  assert.equal([...aprHtml.matchAll(/<dd><span class="sk-none">–<\/span><small>pre túto oblasť správa nevyšla<\/small><\/dd>/g)].length, 2);
  assert.match(aprHtml, /<b class="sk-lvl sk-lvl1">1<\/b> <span class="sk-lvword">nízke<\/span><small>ďalší deň klesá · Nockberge Mitte<\/small>/);
  // After the lifts close the lift day is tomorrow, whose bulletin is not out before 17:00: today's is shown as such.
  const today = parseAvalanche({ bulletins: [{ regions: cfg.resorts.map((r) => ({ regionID: r.avalancheRegion, name: "R" })), dangerRatings: [{ mainValue: "moderate", validTimePeriod: "all_day" }], publicationTime: "2026-02-08T16:00:00Z", validTime: { startTime: "2026-02-08T16:00:00Z", endTime: "2026-02-09T16:00:00Z" }, tendency: [{ tendencyType: "increasing" }] }] }, cfg, "2026-02-09");
  const evening = at(16, "2026-02-09") + 30 * 60_000;
  const snap = snapshotFor(() => ({}), evening, "2026-02-10", {}, today);
  assert.equal(snap.firstDate, "2026-02-10");
  const lateHtml = render.renderSki(snap, evening);
  assert.match(lateHtml, /<b class="sk-lvl sk-lvl2">2<\/b> <span class="sk-lvword">mierne<\/span><small>ďalší deň stúpa · R · správa na \S+ 9\.\u00a02\., platí do dnes 17:00<\/small><\/dd>/);
  // No bulletin at all: a dash for the avalanche level with the reason, no badge, no bulletin link.
  const none = mainOf(renderSkiPage(snapshotFor()));
  assert.equal([...none.matchAll(/<dt>Lavíny <small>stupeň 1–5<\/small><\/dt><dd><span class="sk-none">–<\/span><small>správa nie je k dispozícii<\/small><\/dd>/g)].length, cfg.resorts.length);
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
function bootPage(snapshot: unknown, startMs: number, fetchImpl: (url: string, signal: AbortSignal) => Promise<unknown>) {
  const els = new Map<string, Record<string, unknown>>();
  const el = (id: string) => {
    if (!els.has(id)) els.set(id, { textContent: "", innerHTML: "", hidden: true, disabled: false, addEventListener() {} });
    return els.get(id)!;
  };
  el("sk-snapshot").textContent = JSON.stringify(snapshot);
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
  assert.equal(page.el("sk-refresh").disabled, false);
  // After a failure it waits ten minutes before trying again by itself.
  await page.minuteAt(at(16) + 5 * 60_000);
  assert.equal(page.calls.length, 1);
  await page.minuteAt(at(16) + 12 * 60_000);
  assert.equal(page.calls.length, 2);
  // A request that never answers is cut off after 45 s, and the button comes back.
  const hang = (_url: string, signal: AbortSignal) => new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(new Error("aborted"))));
  const stuck = bootPage(snapshotFor(), at(12), hang);
  await stuck.settle();
  assert.equal(stuck.calls.length, 1, "dáta z 10:00 sú o 12:00 staré");
  assert.equal(stuck.el("sk-refresh").disabled, true);
  await stuck.elapse(45_000);
  assert.equal(stuck.el("sk-refresh").disabled, false);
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
  const firstTop = html.split('<div class="sk-wx sk-today">')[1].match(/<path class="sk-line sk-top" d="([^"]+)"/)![1];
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
type LiftHourly = { timesMs: number[]; topTempC: (number | null)[]; baseTempC: (number | null)[]; windKmh: (number | null)[]; gustKmh: (number | null)[]; precipMm: (number | null)[]; snowCm: (number | null)[]; topInCloud: (boolean | null)[]; sky: (string | null)[]; cloudPct: (number | null)[]; sunS: (number | null)[]; visibilityM?: (number | null)[] };

/** A snapshot from responses that carry the weather columns of every resort's two stations. */
function weatherSnapshot(opts: { now?: Fill; short?: Fill; levels?: unknown; fetchedAtMs?: number } = {}) {
  const range = (key: HorizonKey) => requestDates(cfg, key, DAY);
  const data = (key: HorizonKey, fill: Fill | undefined) => response(range(key).startDate, range(key).endDate, fill ?? (() => ({})), 1);
  return buildSkiSnapshot(
    {
      now: { data: data("now", opts.now), meta: null },
      short: { data: data("short", opts.short), meta: null, levels: opts.levels ?? null },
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

test("hodinové čiary: teplota hore a dole, vietor vo výške vrcholu z hladín, nárazy, sneh alebo dážď, oblak, obloha a slnko pre každú hodinu", () => {
  const L = liftHourlyOf(weatherSnapshot({ now: wetDay }));
  assert.deepEqual([lineAt(L, "topTempC", at(11)), lineAt(L, "baseTempC", at(11))], [-6, 3]);
  // Wind between the levels around the top station (2043 m), not the cell's 10 m wind; the gust is the cell's.
  assert.deepEqual([lineAt(L, "windKmh", at(11)), lineAt(L, "gustKmh", at(11))], [31, 10]);
  // The cell's 1 mm is snow at the cold top: 0.7 cm.
  assert.deepEqual([lineAt(L, "precipMm", at(11)), lineAt(L, "snowCm", at(11)), lineAt(L, "snowCm", at(10))], [1, 0.7, 0]);
  // The top is in cloud; a dry hour there is "fog", a wet one "snow". The cell's cloud cover and sunshine as they came.
  assert.deepEqual([lineAt(L, "topInCloud", at(10)), lineAt(L, "sky", at(10)), lineAt(L, "sky", at(11))], [true, "fog", "snow"]);
  assert.deepEqual([lineAt(L, "cloudPct", at(10)), lineAt(L, "sunS", at(10))], [50, 3600]);
});

test("deň v hlavičke grafu: rozpätie teplôt a najsilnejší vietor z hodín, ktoré graf kreslí; sneh, dážď, slnko a obloha z hodín prevádzky", () => {
  const d = dayOf(weatherSnapshot({ now: wetDay }));
  const hrs = liftHoursOf(cfg.resorts[0], cfg);
  assert.deepEqual([d.openMs, d.closeMs, d.hours], [at(hrs.open), at(hrs.close), hrs.close - hrs.open]);
  assert.equal(d.complete, true);
  assert.deepEqual([d.topTemp, d.baseTemp], [{ min: -6, max: -6 }, { min: 3, max: 3 }]);
  assert.deepEqual([d.windKmh, d.gustKmh], [31, 10]);
  // 3 wet hours at the cold top: 2.1 cm of snow, no rain; the night's 2 mm is not the day's.
  assert.deepEqual([d.snowCm, d.rainMm], [2.1, 0]);
  assert.equal(d.sunHours, hrs.close - hrs.open);
  assert.equal(d.sky, "snow");
  // Warm at the top as well: the same 3 mm are rain.
  const warm = dayOf(weatherSnapshot({ now: (p, m, t) => ({ ...wetDay(p, m, t), temp: 4 }) }));
  assert.deepEqual([warm.snowCm, warm.rainMm, warm.sky], [0, 3, "rain"]);
});

test("deň v hlavičke grafu sa volá po zrážkach od dvoch mokrých hodín, po oblaku od štyroch hodín v ňom, inak po oblačnosti", () => {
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

test("hodinové čiary bez hladín: vietor z 10 m a žiadny oblak; chýbajúca hodina necháva hodnotu dňa prázdnu, nie nulovú ani užšiu", () => {
  const noLevels = weatherSnapshot({ now: (p) => ({ temp: tempOf(p), wind: 8, sky: 100 }) });
  const L = liftHourlyOf(noLevels);
  assert.deepEqual([lineAt(L, "windKmh", at(11)), lineAt(L, "topInCloud", at(11)), lineAt(L, "sky", at(11))], [8, null, "overcast"]);
  assert.equal(dayOf(noLevels).sky, "overcast");
  // Nothing asked for at all (the verification stations' request): no wind, no sky, but the temperature stays.
  const bare = dayOf(weatherSnapshot({ now: (p) => ({ temp: tempOf(p) }) }));
  assert.deepEqual([bare.windKmh, bare.sky, bare.topTemp], [null, null, { min: -6, max: -6 }]);
  assert.equal(bare.complete, true, "deň bez vetra a oblohy je stále celý: teploty, zrážky a nárazy má");
  const gap = dayOf(weatherSnapshot({ now: (p, _m, t) => ({ ...wetDay(p, 0, t), ...(p === TOP && t === at(12) ? { temp: null } : {}), ...(t === at(14) ? { precip: null } : {}) }) }));
  assert.deepEqual([gap.complete, gap.topTemp, gap.snowCm, gap.rainMm, gap.sky], [false, null, null, null, null]);
  assert.deepEqual([gap.baseTemp, gap.windKmh, gap.gustKmh, gap.sunHours], [{ min: 3, max: 3 }, 31, 10, 7]);
  // No lines at all: every value null.
  const none = liftDay({ timesMs: [] } as unknown as LiftHourly, DAY, cfg.resorts[0], cfg);
  assert.deepEqual([none.complete, none.topTemp, none.gustKmh, none.snowCm, none.sky], [false, null, null, null, null]);
});

test("IFS berie hladiny z druhej odpovede; pokazená odpoveď stojí len hladiny", () => {
  const range = requestDates(cfg, "short", DAY);
  const ifsLevels = (): Record<number, Level> => ({ 925: { height: 800, wind: 5, cloud: 0 }, 850: { height: 1500, wind: 20, cloud: 40 }, 700: { height: 3000, wind: 60, cloud: 100 } });
  const short: Fill = (p) => ({ temp: tempOf(p), wind: 8, sky: 50 });
  const snap = weatherSnapshot({ now: wetDay, short, levels: levelsResponse(range.startDate, range.endDate, ifsLevels, 2 * R) });
  assert.equal(snap.horizons.now.levelsFrom, "icon_d2");
  assert.equal(snap.horizons.short.levelsFrom, "ecmwf_ifs025");
  assert.equal(snap.horizons.long.levelsFrom, null);
  // 2043 m between 850 hPa (1500 m, 20 km/h) and 700 hPa (3000 m, 60 km/h); cloud there 62 % - not in cloud.
  const L = liftHourlyOf(snap, 0, "short");
  const t = at(11, addDays(DAY, 1));
  assert.deepEqual([lineAt(L, "windKmh", t), lineAt(L, "topInCloud", t), lineAt(L, "sky", t)], [34, false, "partly"]);
  assert.deepEqual([dayOf(snap, addDays(DAY, 1), "short").windKmh, dayOf(snap, addDays(DAY, 4), "short").sky], [34, "partly"]);
  // No answer, an error body or an answer with the wrong number of points: 10 m wind, nothing else lost.
  for (const levels of [null, { error: true, reason: "x" }, levelsResponse(range.startDate, range.endDate, ifsLevels, 3 * R)]) {
    const s = weatherSnapshot({ now: wetDay, short, levels });
    assert.equal(s.horizons.short.levelsFrom, null);
    const B = liftHourlyOf(s, 0, "short");
    assert.deepEqual([lineAt(B, "windKmh", t), lineAt(B, "topInCloud", t), lineAt(B, "topTempC", t)], [8, null, -6]);
  }
  // A unit other than the verified one is a changed API, in either response.
  const bad = levelsResponse(range.startDate, range.endDate, ifsLevels, 2 * R);
  bad[0].hourly_units.wind_speed_850hPa = "m/s";
  assert.equal(weatherSnapshot({ short, levels: bad }).horizons.short.levelsFrom, null);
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
  assert.deepEqual(top.windKmh.slice(0, 2), [31, 31]);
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
/** "Dnes" of a resort block (step 14b): its chart, up to the heading of "Predpoveď". */
const todayOf = (block: string) => block.split('<div class="sk-wx sk-today">')[1].split("<h3><span>Predpoveď")[0];
/** A chart of a resort block: 1 is "Dnes", 3 and 5 the views of "Predpoveď" (step 14b) - from its first line to its source line. */
const viewOf = (block: string, n = 1) => (n === 1 ? todayOf(block) : block.split(`<div class="sk-view sk-view${n}">`)[1].split(/<div class="sk-view sk-view\d">|<h3>Webkamery|<p class="sk-links">|<\/section>/)[0]);
/** The days of a view of "Predpoveď" as its first row's axis names them (step 14b): "H" for an hourly day,
 * "S" for a summary ("výhľad" over its name) - with the day of the month: ["H:16", "S:17"]. */
const daysOf = (view: string) => {
  const names = [...view.matchAll(/<text class="sk-daytick" x="([\d.]+)"[^>]*>([^<]+)<\/text>/g)].map((m) => [m[1], m[2]]);
  const first = names.slice(0, names.length / rowsOf(view).length);
  const tags = new Set([...view.matchAll(/<text class="sk-sumtag" x="([\d.]+)"/g)].map((m) => m[1]));
  return first.map(([x, name]) => `${tags.has(x) ? "S" : "H"}:${name.match(/(\d+)\.\u00a0\d+\.$/)![1]}`);
};
/** The titles of a view's rows. */
const rowsOf = (view: string) => [...view.matchAll(/<text class="sk-ptitle"[^>]*>([^<]+)</g)].map((m) => m[1]);

test("stránka: jeden stĺpec na stredisko – meno, hlásenie vedľa počasia teraz, Dnes, Predpoveď s prepínačom, odkazy; žiadna tabuľka dní, stred ani 10-dňový výhľad; odkazy len na strediská a zdroje", () => {
  const page = renderSkiPage(weatherSnapshot({ now: wetDay }));
  const html = mainOf(page);
  const count = (re: RegExp) => [...html.matchAll(re)].length;
  assert.equal(count(/<section class="sk-resort"/g), R);
  assert.equal(count(/<dl class="sk-facts">/g), R);
  // "Dnes" is one chart without a switch; "Predpoveď" has two views, each its own chart, the switch's
  // labels in its heading (step 14b).
  assert.equal(count(/<div class="sk-wx sk-today">/g), R);
  assert.equal(count(/<div class="sk-wx">/g), R);
  for (const n of [3, 5]) assert.equal(count(new RegExp(`<div class="sk-view sk-view${n}">`, "g")), R);
  assert.equal(count(/sk-view1/g), 0);
  assert.equal(count(/<svg class="sk-svg sk-liftsvg"/g), 3 * R);
  assert.equal(count(new RegExp(`<h3><span>Predpoveď</span><span class="sk-switch"><label for="sk-w3">3${NBSP}dni</label><label for="sk-w5">5${NBSP}dní</label></span></h3>`, "g")), R);
  assert.match(html, /<input class="sk-viewsw" type="radio" name="sk-view" id="sk-w3" value="3" aria-label="Predpoveď: 3 dni" checked><input class="sk-viewsw" type="radio" name="sk-view" id="sk-w5" value="5" aria-label="Predpoveď: 5 dní">/);
  // The order in a block (step 14b): the name, the resort's report (no heading) beside "now", "Dnes",
  // "Predpoveď", the links last.
  const block = resortHtml(html);
  const order = ["<h2>", '<div class="sk-pair">', '<table class="sk-lv sk-rep">', "<h3>Počasie teraz", "<h3><span>Dnes", '<div class="sk-wx sk-today">', "<h3><span>Predpoveď", '<div class="sk-wx">', '<p class="sk-links">', "</section>"].map((x) => block.indexOf(x));
  assert.ok(order.every((x, i) => x >= 0 && (i === 0 || x > order[i - 1])), String(order));
  // What step 14b took off: the heading of the report, the lift hours by the heading, the night's line and the model line under "Dnes".
  assert.doesNotMatch(html, /Stredisko hlási<\/h3>|Počas prevádzky|<small>prevádzka|sk-night"|Nočný sneh hore:|Graf a nočný sneh/);
  // What step 14 took off the page: the forecast table with its middle station and the model's snow
  // depth, the hourly five days behind a fold, the right column.
  assert.doesNotMatch(html, /sk-days|sk-daysw|sk-hourly|sk-col"|Predpoveď na|pokrývka|>stred<|stredná stanica/);
  // What the owner took off the page on 9 Dec 2026.
  assert.doesNotMatch(html, /dobré \d+ %|sk-prob|sk-share|Výhľad na|Bez snehu|scenár/);
  assert.match(html, /Počasie teraz a hodinové dni: DWD ICON-D2 2,2 km · súhrny ďalších dní: ECMWF IFS 9 km/);
  assert.match(html, /Ako čítať tabuľky\?/);
  assert.match(html, /POWDER ALERT<\/b> svieti od 20 % na prvé 2 dni/);
  const allowed = new Set(["https://open-meteo.com/", "https://data.hub.geosphere.at/", "https://ehyd.gv.at/", cfg.avalanche.provider.url, cfg.avalanche.site.url, cfg.operations.lifts.home, cfg.operations.snow.url, cfg.webcams.provider.url, ...cfg.resorts.flatMap((r) => [r.links.snowReport, r.links.webcam, `https://winter.intermaps.com/${r.operations.intermaps}`, ...r.webcams.map((c) => `https://www.foto-webcam.eu/webcam/${c.id}/`)])]);
  const markup = page.replace(/<script type="module">[\s\S]*?<\/script>/, "");
  const hrefs = [...markup.matchAll(/<(?:a|link) [^>]*?href="([^"]+)"/g)].map((m) => m[1].replace(/&amp;/g, "&"));
  for (const href of hrefs) assert.ok(allowed.has(href), `neočakávaný odkaz ${href}`);
  for (const r of cfg.resorts) {
    assert.ok(hrefs.includes(r.links.snowReport), `${r.name}: snehová správa`);
    assert.ok(hrefs.includes(r.links.webcam), `${r.name}: webkamera`);
  }
  // Every pictogram a cell refers to is defined once at the top.
  for (const id of new Set([...html.matchAll(/<use href="#(sk-i-[a-z]+)"/g)].map((m) => m[1]))) assert.ok(html.includes(`<symbol id="${id}"`), id);
  // The page's stylesheet shows the checked view only, and marks its label - without a script.
  const style = page.slice(page.indexOf("<style>"), page.indexOf("</style>"));
  for (const n of [3, 5]) {
    assert.ok(style.includes(`#sk-w${n}:not(:checked) ~ .sk-grid .sk-view${n}`), `pohľad ${n}: skrytie`);
    assert.ok(style.includes(`#sk-w${n}:checked ~ .sk-grid label[for="sk-w${n}"]`), `pohľad ${n}: zvolený`);
    assert.ok(style.includes(`#sk-w${n}:focus-visible ~ .sk-grid label[for="sk-w${n}"]`), `pohľad ${n}: klávesnica`);
  }
  assert.ok(!style.includes("#sk-w1"));
});

test("stránka, záložky: tlačidlo na stredisko, otvorené je prvé alebo zvolené; pravidlá štýlu skryjú ostatné aj bez skriptu", () => {
  const snap = weatherSnapshot({ now: wetDay });
  const render = clientRender();
  const tabs = (html: string) => [...html.matchAll(/<input class="sk-tabsw" type="radio" name="sk-tab" id="sk-t-([a-z-]+)" value="([a-z-]+)"( checked)?>/g)];
  const first = render.renderSki(snap, at(10));
  // One radio button per resort, in the order of the config, ahead of the tabs and of the resorts.
  assert.deepEqual(tabs(first).map((m) => m[1]), cfg.resorts.map((r) => r.id));
  assert.deepEqual(tabs(first).map((m) => m[2]), cfg.resorts.map((r) => r.id));
  assert.deepEqual(tabs(first).map((m) => !!m[3]), cfg.resorts.map((_, i) => i === 0));
  assert.ok(first.lastIndexOf('class="sk-tabsw"') < first.indexOf('<div class="sk-tabs">'));
  assert.ok(first.indexOf('<div class="sk-tabs">') < first.indexOf('<div class="sk-grid">'));
  const bar = first.slice(first.indexOf('<div class="sk-tabs">'), first.indexOf('<div class="sk-grid">'));
  assert.equal(bar, `<div class="sk-tabs">${cfg.resorts.map((r) => `<label for="sk-t-${r.id}">${r.shortName}</label>`).join("")}</div>`);
  // Every resort is still in the page - the stylesheet hides the ones whose tab is not open.
  for (const r of cfg.resorts) assert.ok(first.includes(`<section class="sk-resort" id="sk-r-${r.id}">`), r.name);
  // The reader's tab survives a re-render; an id the config does not know falls back to the first.
  const other = render.renderSki(snap, at(10), { resort: cfg.resorts[2].id });
  assert.deepEqual(tabs(other).map((m) => !!m[3]), cfg.resorts.map((_, i) => i === 2));
  const unknown = render.renderSki(snap, at(10), { resort: "nikde" });
  assert.deepEqual(tabs(unknown).map((m) => !!m[3]), cfg.resorts.map((_, i) => i === 0));
  // The forecast's view and the tab are independent choices; a view the page does not have - "Dnes" of
  // step 14 among them - falls back to 3 days.
  const both = render.renderSki(snap, at(10), { chart: 5, resort: cfg.resorts[1].id });
  assert.match(both, /id="sk-w5" value="5" aria-label="Predpoveď: 5 dní" checked>/);
  assert.deepEqual(tabs(both).map((m) => !!m[3]), cfg.resorts.map((_, i) => i === 1));
  for (const chart of [1, 4]) assert.match(render.renderSki(snap, at(10), { chart }), /id="sk-w3" value="3" aria-label="Predpoveď: 3 dni" checked>/);
  assert.equal([...first.matchAll(/ checked>/g)].length, 2, "jeden zvolený pohľad a jedna otvorená záložka");
  // The generated page carries the three rules of every resort: hide, open tab, keyboard focus.
  const page = renderSkiPage(snap);
  const style = page.slice(page.indexOf("<style>"), page.indexOf("</style>"));
  for (const r of cfg.resorts) {
    assert.ok(style.includes(`input[id="sk-t-${r.id}"]:not(:checked) ~ .sk-grid [id="sk-r-${r.id}"] { display: none; }`), `${r.name}: skrytie`);
    assert.ok(style.includes(`input[id="sk-t-${r.id}"]:checked ~ .sk-tabs label[for="sk-t-${r.id}"] {`), `${r.name}: otvorená záložka`);
    assert.ok(style.includes(`input[id="sk-t-${r.id}"]:focus-visible ~ .sk-tabs label[for="sk-t-${r.id}"] {`), `${r.name}: klávesnica`);
  }
  assert.ok(!page.includes("sk-nav"));
  // Nothing stands between the header and the tabs; the model runs are named in the explanation.
  assert.ok(first.indexOf('<input class="sk-tabsw"') < first.search(/<p[ >]/), "pred záložkami nie je žiadny odsek");
  assert.match(first, /Táto stránka je z behov: Počasie teraz a hodinové dni: DWD ICON-D2 2,2 km · súhrny ďalších dní: ECMWF IFS 9 km\.<\/p>/);
});

/** "Počasie teraz" of a resort block: its heading's note and its tiles. */
const weatherPart = (block: string) => block.split("<h3>Počasie teraz")[1].split("</dl>")[0];
/** One key value of the row, by its label: what stands in its <dd>. */
const factOf = (block: string, label: string) => block.split(`<dt>${label}`)[1].split("<dd>")[1].split("</dd>")[0];
/** Whether a tile carries the warning background (step 14: whenever its value is past a limit). */
const overOf = (block: string, label: string) => new RegExp(`<div class="sk-over"><dt>${label}`).test(block);

test("stránka, teraz: riadok hodnôt pre hodinu modelu najbližšiu k času čítania – hore a dole, bez stredu; hodnota za hranicou je podfarbená so slovom prečo; staré dáta sa priznajú", () => {
  const render = clientRender();
  const snap = weatherSnapshot({ now: wetDay, fetchedAtMs: at(10) });
  const r0 = cfg.resorts[0];
  // 10:00: dry, the top in cloud. Top and base with their heights, no middle station.
  const ten = weatherPart(resortHtml(render.renderSki(snap, at(10) + 20 * 60_000)));
  assert.match(ten, /^ <small>model pre dnes 10:00<\/small><\/h3><dl class="sk-facts">/);
  assert.ok(ten.includes(`<div><dt>Hore <small>${r0.top.elevation}${NBSP}m</small></dt><dd>−6${NBSP}°C</dd></div>`));
  assert.ok(ten.includes(`<div class="sk-over"><dt>Dole <small>${r0.base.elevation}${NBSP}m</small></dt><dd>3${NBSP}°C<small>nad nulou</small></dd></div>`));
  assert.ok(ten.includes(`<div><dt>Vietor hore</dt><dd>31${NBSP}km/h<small>nárazy do 10${NBSP}km/h</small></dd></div>`));
  assert.match(factOf(ten, "Obloha a zrážky"), /<use href="#sk-i-fog"\/><\/svg>hmla<\/span><small>bez zrážok<\/small>$/);
  assert.equal(overOf(ten, "Obloha a zrážky"), false);
  // The top in cloud: poor visibility, marked like a warm base (step 13).
  assert.ok(ten.includes(`<div class="sk-over"><dt>Viditeľnosť hore</dt><dd>zlá<small>hore v oblaku</small></dd></div>`));
  // Six tiles; the visibility between the sky and the avalanche level (the owner's wish).
  assert.deepEqual([...ten.matchAll(/<dt>([^<]+)/g)].map((m) => m[1].trim()), ["Hore", "Dole", "Vietor hore", "Obloha a zrážky", "Viditeľnosť hore", "Lavíny"]);
  assert.doesNotMatch(ten, /stred|<table/);
  // Taken off the page on 9 Dec 2026 (step 12a): the model's snow depth read as a contradiction of the
  // resort's own report next to it.
  assert.doesNotMatch(ten, /Nový sneh za 24|Sneh podľa modelu/);
  // 10:40 is nearer to the 11:00 hour, a wet one: one sky for the resort - snow at the top - with the rain at the base noted.
  const eleven = weatherPart(resortHtml(render.renderSki(snap, at(10) + 40 * 60_000)));
  assert.match(eleven, /model pre dnes 11:00/);
  assert.match(factOf(eleven, "Obloha a zrážky"), new RegExp(`sneží</span><small>0,7${NBSP}cm snehu za hodinu · dole dážď</small>$`));
  assert.equal(overOf(eleven, "Obloha a zrážky"), false, "sneh hore nie je za hranicou");
  // Read long after the last hour the snapshot carries: that hour, named as old.
  const late = resortHtml(render.renderSki(snap, at(10, addDays(DAY, 1))));
  assert.match(late, /<h3>Počasie teraz <small>posledná hodina v dátach včera 22:00<\/small><\/h3>/);
  // The base is marked only above 0 °C: exactly zero is not.
  const frozen = weatherPart(resortHtml(render.renderSki(weatherSnapshot({ now: (p, m, t) => ({ ...wetDay(p, m, t), temp: p === BASE ? 0 : tempOf(p) }) }), at(10))));
  assert.ok(frozen.includes(`<div><dt>Dole <small>${r0.base.elevation}${NBSP}m</small></dt><dd>0${NBSP}°C</dd></div>`));
  assert.doesNotMatch(frozen, /nad nulou/);
  // Past the other limits (step 14): the top above 0 °C, gusts over 40 km/h with what that means, rain at the top.
  const warm = weatherPart(resortHtml(render.renderSki(weatherSnapshot({ now: (p, m, t) => ({ ...wetDay(p, m, t), temp: p === TOP ? 2 : 5, gust: 45 }) }), at(10) + 40 * 60_000)));
  assert.ok(warm.includes(`<div class="sk-over"><dt>Hore <small>${r0.top.elevation}${NBSP}m</small></dt><dd>2${NBSP}°C<small>nad nulou</small></dd></div>`));
  assert.ok(warm.includes(`<div class="sk-over"><dt>Vietor hore</dt><dd>31${NBSP}km/h<small>nárazy do 45${NBSP}km/h · veterno</small></dd></div>`));
  assert.equal(overOf(warm, "Obloha a zrážky"), true);
  assert.match(factOf(warm, "Obloha a zrážky"), new RegExp(`prší</span><small>1${NBSP}mm za hodinu</small>$`));
  const gustTile = (g: number) => weatherPart(resortHtml(render.renderSki(weatherSnapshot({ now: (p, m, t) => ({ ...wetDay(p, m, t), gust: g }) }), at(10))));
  assert.equal(factOf(gustTile(65), "Vietor hore"), `31${NBSP}km/h<small>nárazy do 65${NBSP}km/h · lanovky môžu stáť</small>`);
  assert.equal(overOf(gustTile(65), "Vietor hore"), true);
  // Exactly on the limit is not over it.
  assert.equal(factOf(gustTile(40), "Vietor hore"), `31${NBSP}km/h<small>nárazy do 40${NBSP}km/h</small>`);
  assert.equal(overOf(gustTile(40), "Vietor hore"), false);
});

test("viditeľnosť hore: zlá v oblaku, pri hustom sneženiu a pod 1 km, zhoršená pri slabšom sneženiu a pod 5 km, inak dobrá; chýbajúci údaj nikdy nedá „dobrá“", () => {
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
  const tile = (nowMs: number, s: unknown = snap) => factOf(weatherPart(resortHtml(render.renderSki(s, nowMs))), "Viditeľnosť hore");
  assert.equal(tile(at(10)), "zhoršená<small>v okolí opar</small>");
  // 11:00 snows 0.7 cm at the top and the cell is under 1 km: poor, the snow named first.
  assert.equal(tile(at(11)), "zlá<small>husté sneženie</small>");
  // Without the IFS metres the tile is a dash, never "dobrá".
  const noMetres = weatherSnapshot({ now: (p, m, t) => ({ ...wetDay(p, m, t), levels: clear }) });
  assert.equal(tile(at(10), noMetres), `<span class="sk-none">–</span>`);
  // Good: clear at the top, no snow, far sight.
  const far = weatherSnapshot({ now: (p, m, t) => ({ ...wetDay(p, m, t), precip: 0, levels: clear }), short: () => ({ vis: 24_000 }) });
  assert.equal(tile(at(10), far), "dobrá");
  assert.match(mainOf(renderSkiPage(far)), /<p><b>Viditeľnosť hore<\/b> je odhad z modelov, nie meranie\. <b>Zlá<\/b>, keď je horná stanica v oblaku/);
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


test("hodinové čiary na čas prevádzky: od poludnia predošlého dňa po koniec dňa za posledným, v oboch deterministických horizontoch; nočný sneh je súčet od záverečnej po otvorenie a medzera ho nezmenší", () => {
  const snap = weatherSnapshot({ now: wetDay });
  const L = liftHourlyOf(snap);
  assert.equal(L.timesMs[0], at(13, addDays(DAY, -1)));
  assert.equal(L.timesMs[L.timesMs.length - 1], at(23, addDays(DAY, 1)));
  const i = (ms: number) => L.timesMs.indexOf(ms);
  assert.deepEqual([L.topTempC[i(at(11))], L.baseTempC[i(at(11))], L.windKmh[i(at(11))], L.gustKmh[i(at(11))], L.precipMm[i(at(11))], L.snowCm[i(at(11))]], [-6, 3, 31, 10, 1, 0.7]);
  // IFS's lines (step 14) reach through the day after its fifth (step 14b: "Predpoveď" starts the day
  // after the lift day) - the request's extra day, which ends at 23:00.
  const S = liftHourlyOf(snap, 0, "short");
  assert.equal(S.timesMs[0], at(13, addDays(DAY, -1)));
  assert.equal(S.timesMs[S.timesMs.length - 1], at(23, addDays(DAY, cfg.horizons.short.days)));
  assert.equal(S.timesMs.length, 11 + 24 * (cfg.horizons.short.days + 1));
  assert.ok(dayOf(snap, addDays(DAY, cfg.horizons.short.days), "short").topTemp);
  assert.equal((snap.horizons.long.resorts[0] as { liftHourly?: unknown }).liftHourly, undefined);
  // The night before DAY: 16:00 the day before to 09:00, with 2 mm at 03:00 as 1.4 cm of snow at the top.
  assert.deepEqual(nightSnow(L, DAY, cfg.resorts[0], cfg), { fromMs: at(16, addDays(DAY, -1)), toMs: at(9), cm: 1.4 });
  // The lift day's own snow is not the night's; the hour ending at the opening still is.
  assert.equal(snowBetween(L, at(9), at(16)), 2.1);
  assert.equal(nightSnow(L, addDays(DAY, 1), cfg.resorts[0], cfg).cm, 0);
  const edge = liftHourlyOf(weatherSnapshot({ now: (p, m, t) => ({ ...wetDay(p, m, t), precip: t === at(9) || t === at(16, addDays(DAY, -1)) ? 1 : 0 }) }));
  assert.equal(nightSnow(edge, DAY, cfg.resorts[0], cfg).cm, 0.7);
  // Lifts that close at 16:30 and open at 8:30: the hours from 16:00 to 08:00 count.
  const own = { ...cfg.resorts[0], liftHours: { open: 8.5, close: 16.5 } };
  assert.deepEqual(nightSnow(L, DAY, own, cfg), { fromMs: at(16, addDays(DAY, -1)) + 30 * 60_000, toMs: at(8) + 30 * 60_000, cm: 1.4 });
  // A missing hour of the night is no smaller sum, and a night outside the lines is none at all.
  const gap = liftHourlyOf(weatherSnapshot({ now: (p, m, t) => ({ ...wetDay(p, m, t), ...(p === TOP && t === at(22, addDays(DAY, -1)) ? { precip: null } : {}) }) }));
  assert.equal(nightSnow(gap, DAY, cfg.resorts[0], cfg).cm, null);
  assert.equal(nightSnow(L, addDays(DAY, -1), cfg.resorts[0], cfg).cm, null);
  assert.equal(snowBetween(null, at(9), at(16)), null);
  // Warm at the top: the same water is rain, no snow.
  const warm = liftHourlyOf(weatherSnapshot({ now: (p, m, t) => ({ ...wetDay(p, m, t), temp: 2 }) }));
  assert.equal(nightSnow(warm, DAY, cfg.resorts[0], cfg).cm, 0);
});

test("stránka, Dnes: jeden panel na hodiny prevádzky strediska s čiarou teraz a bez súhrnu dňa nad ním, sneh a dážď v jednom riadku Zrážky v mm len keď padajú, čísla snehu v cm, bez značky nočného snehu; po záverečnej Zajtra", () => {
  const render = clientRender();
  const snap = weatherSnapshot({ now: wetDay });
  const part = (nowMs: number, s: unknown = snap, resort = 0) => viewOf(resortHtml(render.renderSki(s, nowMs), resort), 1);
  const heading = (nowMs: number, s: unknown = snap, resort = 0) => resortHtml(render.renderSki(s, nowMs), resort).split('<div class="sk-wx sk-today">')[0].split("<h3>").at(-1)!;
  const nightMarks = (view: string) => [...view.matchAll(/<text class="(sk-nightmark[^"]*)" x="([\d.]+)" y="\d+" text-anchor="([a-z]+)"><title>([^<]+)<\/title>([^<]+)<\/text>/g)].map((m) => ({ cls: m[1], x: m[2], anchor: m[3], tip: m[4], text: m[5] }));
  const dash = `${NBSP}–${NBSP}`;
  const ten = part(at(10) + 20 * 60_000);
  // The heading names the day (step 14b), nothing else; no line of the night's snow over the chart, the
  // night is over at 10:20.
  assert.equal(heading(at(10)), `<span>Dnes <small>15.${NBSP}1. · hore, 2043${NBSP}m</small></span></h3>`);
  assert.ok(ten.startsWith(`<div class="sk-scroll">`));
  // No head over the chart (step 14d, the owner: the day's tiles are gone).
  assert.doesNotMatch(ten, /sk-dh|sk-facts|<dl/);
  assert.deepEqual(nightMarks(ten), []);
  const label = ten.match(/<svg class="sk-svg sk-liftsvg" viewBox="[^"]+" role="img" aria-label="([^"]+)"/)![1];
  assert.equal(label, `${cfg.resorts[0].name}, dnes · piatok 15.${NBSP}1., prevádzka 9:00${dash}16:00: teplota hore −6${NBSP}°C; dole (1017${NBSP}m) celý deň nad nulou, do 3${NBSP}°C; vietor hore do 31${NBSP}km/h; nárazy do 10${NBSP}km/h; nový sneh hore 2,1${NBSP}cm; viditeľnosť hore zlá 9:00–16:00`);
  // Three rows - what falls at the cold top is snow, in centimetres - and the visibility strip; the
  // axis runs from opening to closing with a label per hour.
  assert.deepEqual(rowsOf(ten), ["Teplota (°C)", "Vietor (km/h)", "Zrážky (mm za hodinu)", "Viditeľnosť"]);
  // The top station is in cloud all day: one span over the whole axis, named with its cause.
  assert.deepEqual([...ten.matchAll(/<rect class="sk-vspan (sk-v-[a-z]+)" x="([\d.]+)" y="16" width="([\d.]+)"/g)].map((m) => [m[1], m[2], m[3]]), [["sk-v-poor", "34.0", "284.0"]]);
  assert.match(ten, /<text class="sk-vword sk-v-poor" x="176\.0" y="\d+" text-anchor="middle">zlá · hore v oblaku<\/text>/);
  assert.deepEqual([...ten.matchAll(/<text class="sk-tick" x="[\d.]+" y="\d+" text-anchor="(?:start|middle)">(\d+:00)</g)].map((m) => m[1]), ["9:00", "10:00", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00"]);
  // The top's temperature alone (step 14e), the gusts' thin edge and the mean wind as lines over the eight
  // stamps 9:00-16:00, and the 0 °C line.
  const paths = [...ten.matchAll(/<path class="sk-line (sk-[a-z]+)" d="([^"]+)"/g)].map((m) => [m[1], m[2].split(/[ML]/).length - 1]);
  assert.deepEqual(paths, [["sk-top", 8], ["sk-gust", 8], ["sk-mean", 8]]);
  assert.equal([...ten.matchAll(/<line class="sk-ref sk-zero"/g)].length, 1);
  // The gust limits (step 14): dashed lines in the plot, their numbers on the axis, their meaning in the
  // key over the row - nothing written into the plot where the gusts' edge could cross it.
  assert.deepEqual([...ten.matchAll(/<text class="sk-tick sk-reftick"[^>]*>(\d+)</g)].map((m) => m[1]), [String(cfg.rules.gustFairKmh), String(cfg.rules.gustBadKmh)]);
  assert.ok(ten.includes(`<line class="sk-ref" x1="157.8" x2="167.8" y1="8.0" y2="8.0"/><text class="sk-tick" x="171.8" y="11">${cfg.rules.gustFairKmh} veterno</text>`));
  assert.ok(ten.includes(`<text class="sk-tick" x="247.8" y="11">${cfg.rules.gustBadKmh} lanovky môžu stáť</text>`));
  assert.doesNotMatch(ten, /sk-reflabel/);
  // The wind's two lines are named where they end, in the margin right of the plot (x 318 to 360), the
  // mean wind's name the stronger: the mean wind (31) above the gusts (10) here, as the model gives
  // them - so the band between them is empty and nothing is amber.
  assert.deepEqual([...ten.matchAll(/<text class="sk-endlabel (sk-[a-z]+)" x="322" y="([\d.]+)">([^<]+)</g)].map((m) => [m[1], m[3]]).sort(), [["sk-soft", "nárazy"], ["sk-strong", "priemer"]]);
  const endY = (word: string) => Number(ten.match(new RegExp(`<text class="sk-endlabel sk-[a-z]+" x="322" y="([\\d.]+)">${word}<`))![1]);
  assert.ok(endY("priemer") < endY("nárazy"));
  assert.doesNotMatch(ten, /class="sk-band/);
  // One bar per snowy hour, 1 mm of water (0.7 cm of snow) each; each as wide as its hour (284 units over 7 hours, less the gap).
  const bars = [...ten.matchAll(/<rect class="sk-bar (sk-[a-z]+)" x="([\d.]+)" y="[\d.]+" width="([\d.]+)"/g)].map((m) => [m[1], m[2], m[3]]);
  assert.deepEqual(bars, [["sk-snow", "75.6", "38.6"], ["sk-snow", "116.1", "38.6"], ["sk-snow", "156.7", "38.6"]]);
  assert.doesNotMatch(ten, /sk-dry|sk-rain/);
  // The snow row is lower than the temperature and the wind (step 14).
  const rowHeight = (title: string) => Number(ten.split(`>${title}</text>`)[1].match(/<line class="sk-gridline" x1="[\d.]+" x2="[\d.]+" y1="([\d.]+)"/)![1]) - 16;
  assert.ok(rowHeight("Zrážky (mm za hodinu)") < rowHeight("Teplota (°C)") * 0.75);
  // The "now" line at 10:20, a third into the second hour, in every panel and the strip. The hours run
  // along the top (step 14d): their row first, the word "teraz" under it over its line, then the panels.
  assert.equal([...ten.matchAll(/<line class="sk-nowline" x1="88\.1" x2="88\.1"/g)].length, 4);
  assert.match(ten, /<text class="sk-nowlabel" x="88\.1" y="23" text-anchor="middle">teraz<\/text>/);
  assert.deepEqual([...ten.matchAll(/<text class="sk-tick" x="[\d.]+" y="(\d+)" text-anchor="(?:start|middle)">\d+:00</g)].map((m) => m[1]), Array(8).fill("9"));
  assert.ok(ten.includes(`<g transform="translate(0,26)"><text class="sk-ptitle" x="34" y="11">Teplota (°C)</text>`));
  // One strip per stamp that names the hour's values.
  assert.equal([...ten.matchAll(/<rect class="sk-hit"/g)].length, 8);
  assert.ok(ten.includes(`<title>11:00 · teplota hore −6${NBSP}°C · vietor 31${NBSP}km/h, nárazy 10${NBSP}km/h · nový sneh 0,7${NBSP}cm (1${NBSP}mm) · viditeľnosť zlá: hore v oblaku</title>`));
  assert.ok(ten.includes(`<title>10:00 · teplota hore −6${NBSP}°C · vietor 31${NBSP}km/h, nárazy 10${NBSP}km/h · bez zrážok · viditeľnosť zlá: hore v oblaku</title>`));
  // Only the top station is drawn (step 14e): no legend of the stations, no line of the base.
  assert.doesNotMatch(ten, /sk-legend|sk-base|>hore 2043|sk-warm/);
  // No model line under "Dnes" (step 14b): the chart ends the section.
  assert.ok(ten.endsWith(`</svg></div></div></div>`));

  // Before the lifts open: the same day, no "now" line - and no mark of the night's snow (step 14e, the
  // owner: "Dnes" has none; "Predpoveď" keeps them).
  const early = part(at(7));
  assert.ok(heading(at(7)).startsWith("<span>Dnes "));
  assert.deepEqual(nightMarks(early), []);
  assert.match(early.match(/aria-label="([^"]+)"/)![1], new RegExp(`prevádzka 9:00${dash}16:00: teplota hore`));
  assert.doesNotMatch(early, /sk-nowl/);
  // With no "now" line the panels start right under the hours' row.
  assert.ok(early.includes(`<g transform="translate(0,14)"><text class="sk-ptitle" x="34" y="11">Teplota (°C)</text>`));
  // Once the lifts have closed the chart shows tomorrow - also on a page that has not been refreshed
  // yet; tomorrow is dry here.
  const closed = part(at(16));
  assert.equal(heading(at(16)), `<span>Zajtra <small>16.${NBSP}1. · hore, 2043${NBSP}m</small></span></h3>`);
  assert.match(closed.match(/aria-label="([^"]+)"/)![1], /, zajtra · sobota 16\./);
  assert.deepEqual(nightMarks(closed), []);
  // A dry day has no precipitation row: two charts and one line of text under them.
  assert.doesNotMatch(closed, /sk-nowl|sk-bar/);
  assert.deepEqual(rowsOf(closed), ["Teplota (°C)", "Vietor (km/h)", "Viditeľnosť"]);
  assert.ok(closed.endsWith(`</svg></div></div><p class="sk-dry">Zrážky počas prevádzky: žiadne</p></div>`));
  assert.match(closed.match(/aria-label="([^"]+)"/)![1], /; bez zrážok; viditeľnosť hore zlá 9:00–16:00$/);
  assert.ok(heading(at(16) - 60_000).startsWith("<span>Dnes "));
  // A snapshot made in the evening starts with tomorrow by itself.
  const evening = weatherSnapshot({ now: (p, m, t) => ({ ...wetDay(p, m, t), precip: t === at(22) ? 5 : t === at(12, addDays(DAY, 1)) ? 0.5 : 0, temp: p === TOP && t >= at(0, addDays(DAY, 1)) ? 2 : tempOf(p) }), fetchedAtMs: at(18) });
  assert.equal(evening.firstDate, addDays(DAY, 1));
  const tomorrow = part(at(18) + 60_000, evening);
  assert.ok(heading(at(18) + 60_000, evening).startsWith("<span>Zajtra "));
  // The night ahead (5 mm at 22:00 at −6 °C) has no mark in "Zajtra" either.
  assert.deepEqual(nightMarks(tomorrow), []);
  // Above the snow limit at the top the hour's bar is rain, blue in the same row; the head marks the warm
  // top and the rain as the tiles do.
  assert.deepEqual([...tomorrow.matchAll(/<rect class="sk-bar (sk-[a-z]+)"/g)].map((m) => m[1]), ["sk-rain"]);
  assert.deepEqual(rowsOf(tomorrow), ["Teplota (°C)", "Vietor (km/h)", "Zrážky (mm za hodinu)", "Viditeľnosť"]);
  assert.match(tomorrow.match(/aria-label="([^"]+)"/)![1], new RegExp(`; dážď hore 0,5${NBSP}mm; viditeľnosť hore zlá 9:00–16:00$`));
  assert.ok(tomorrow.includes(`· dážď 0,5${NBSP}mm · viditeľnosť zlá: hore v oblaku</title>`));
  // The morning after, read from the same snapshot: the night is over, no mark - "Zrážky" is there for
  // the day's rain alone, with no snow in its legend.
  const after = part(at(10, addDays(DAY, 1)), evening);
  assert.deepEqual(nightMarks(after), []);
  assert.deepEqual([...after.matchAll(/<rect class="sk-bar (sk-[a-z]+)( sk-swatch)?"/g)].map((m) => m[1] + (m[2] ? " (legenda)" : "")), ["sk-rain (legenda)", "sk-rain"]);

  // Before the opening: whatever the night held - nothing, a trace, a missing hour - "Dnes" has no mark.
  const nightOf = (fill: Fill) => nightMarks(part(at(7), weatherSnapshot({ now: fill }))).map((m) => [m.cls, m.text]);
  assert.deepEqual(nightOf((p, m, t) => ({ ...wetDay(p, m, t), precip: t === at(3) ? 0 : wetDay(p, m, t).precip })), []);
  assert.deepEqual(nightOf((p, m, t) => ({ ...wetDay(p, m, t), precip: t === at(3) ? 0.5 : wetDay(p, m, t).precip })), []);
  assert.deepEqual(nightOf((p, m, t) => ({ ...wetDay(p, m, t), ...(p === TOP && t === at(2) ? { precip: null } : {}) })), []);
  // A gap in the lift hours breaks the line, and the label leaves out what it cannot sum.
  const gap = part(at(10), weatherSnapshot({ now: (p, m, t) => ({ ...wetDay(p, m, t), ...(p === TOP && t === at(12) ? { temp: null, precip: null } : {}) }) }));
  assert.equal(gap.match(/<path class="sk-line sk-top" d="([^"]+)"/)![1].split("M").length - 1, 2);
  assert.doesNotMatch(gap.match(/aria-label="([^"]+)"/)![1], /zrážk/);
  // A resort with hours of its own: its axis, its label, its day; the others keep the shared hours.
  const own = { ...snap, config: { ...cfg, resorts: cfg.resorts.map((r, i) => (i === 0 ? { ...r, liftHours: { open: 8.5, close: 16.5 } } : r)) } };
  assert.match(part(at(10), own).match(/aria-label="([^"]+)"/)![1], new RegExp(`prevádzka 8:30${dash}16:30:`));
  assert.match(part(at(10), own, 1).match(/aria-label="([^"]+)"/)![1], new RegExp(`prevádzka 9:00${dash}16:00:`));
  assert.ok(heading(at(16) + 20 * 60_000, own).startsWith("<span>Dnes "));
  assert.ok(heading(at(16) + 20 * 60_000, own, 1).startsWith("<span>Zajtra "));
  // A snapshot without the lines (an older one) says so instead of drawing empty charts.
  const bare = { ...snap, horizons: { ...snap.horizons, now: { ...snap.horizons.now, resorts: snap.horizons.now.resorts.map((r) => ({ ...r, liftHourly: undefined })) } } };
  assert.ok(part(at(10), bare).includes("Hodinové hodnoty na čas prevádzky nie sú k dispozícii."));
});

test("stránka, Dnes len horná stanica: výška v nadpise, čiara teploty jantárová presne od priesečníka s nulou, veta o doline len keď je dole nad nulou", () => {
  const render = clientRender();
  // The eight stamps 9:00-16:00 of the top and of the base, a dry day.
  const snapOf = (top: (number | null)[], base: (number | null)[]) =>
    weatherSnapshot({
      now: (p, m, t) => {
        const k = Math.round((t - at(9)) / 3_600_000);
        const own = k >= 0 && k <= 7 ? (p === TOP ? top[k] : p === BASE ? base[k] : undefined) : undefined;
        return { ...wetDay(p, m, t), precip: 0, ...(own !== undefined ? { temp: own } : {}) };
      },
    });
  const dayOf = (top: (number | null)[], base: (number | null)[], nowMs = at(10)) => viewOf(resortHtml(render.renderSki(snapOf(top, base), nowMs)), 1);
  const labelOf = (view: string) => view.match(/aria-label="([^"]+)"/)![1];
  const linesOf = (view: string) => Object.fromEntries([...view.matchAll(/<path class="sk-line (sk-top|sk-warm|sk-base)" d="([^"]+)"/g)].map((m) => [m[1], m[2]]));
  const valleyOf = (view: string) => [...view.matchAll(/<text class="sk-valley"[^>]*>([^<]+)</g)].map((m) => m[1]).join(" ");
  const cold = [-3, -3, -3, -2, -2, -3, -4, -4];
  const mild = [3, 3, 3, 3, 3, 3, 3, 3];

  // The heading says whose values these are, once; the rows' titles go without "hore".
  const block = resortHtml(render.renderSki(snapOf(cold, mild), at(10)));
  assert.equal(block.split('<div class="sk-wx sk-today">')[0].split("<h3>").at(-1), `<span>Dnes <small>15.${NBSP}1. · hore, 2043${NBSP}m</small></span></h3>`);
  assert.doesNotMatch(viewOf(block, 1), /meran/i);
  assert.deepEqual(rowsOf(dayOf(cold, mild)), ["Teplota (°C)", "Vietor (km/h)", "Viditeľnosť"]);
  assert.ok(dayOf(cold, mild).includes(`<p class="sk-dry">Zrážky počas prevádzky: žiadne</p>`));

  // The top under 0 °C all day: one blue line over the eight stamps, nothing amber; the axis follows
  // the top alone (the base's +3 is not on it) and still holds the 0 °C line.
  const frozen = dayOf(cold, mild);
  assert.deepEqual(Object.keys(linesOf(frozen)), ["sk-top"]);
  assert.equal(linesOf(frozen)["sk-top"].split(/[ML]/).length - 1, 8);
  assert.equal(linesOf(frozen)["sk-top"].split("M").length - 1, 1);
  const tempTicks = (view: string) => [...view.split(">Teplota (°C)</text>")[1].split("</g>")[0].matchAll(/<text class="sk-tick" x="30" y="[\d.]+" text-anchor="end">([^<]+)</g)].map((m) => m[1]);
  assert.deepEqual(tempTicks(frozen), ["−4", "−2", "0"]);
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
  assert.match(labelOf(thaw), new RegExp(`: teplota hore −3 až 2${NBSP}°C, nad nulou 13:00–14:00; dole \\(1017${NBSP}m\\) celý deň nad nulou, do 3${NBSP}°C; vietor hore`));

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
  assert.match(labelOf(partly), new RegExp(`; dole \\(1017${NBSP}m\\) nad nulou 11:00${NBSP}–${NBSP}15:00, do 3${NBSP}°C; vietor hore`));
  assert.equal(valleyOf(dayOf(cold, [1, -1, -1, 1, 1, -1, -1, -1])), `dole (1017${NBSP}m) nad nulou 9:00, 12:00${NBSP}–${NBSP}13:00, do 1${NBSP}°C`);
  for (const base of [[-2, -2, -1, -1, -1, -2, -2, -3], [0, 0, 0, 0, 0, 0, 0, -1]]) {
    const none = dayOf(cold, base);
    assert.doesNotMatch(none, /sk-valley/);
    assert.doesNotMatch(labelOf(none), /dole/);
  }
  // The sentence stands under the temperature row, over the wind's.
  assert.ok(frozen.indexOf('class="sk-valley"') > frozen.indexOf(">Teplota (°C)<") && frozen.indexOf('class="sk-valley"') < frozen.indexOf(">Vietor (km/h)<"));
  // After the close the same for tomorrow.
  const closed = resortHtml(render.renderSki(snapOf(cold, mild), at(16) + 60_000));
  assert.equal(closed.split('<div class="sk-wx sk-today">')[0].split("<h3>").at(-1), `<span>Zajtra <small>16.${NBSP}1. · hore, 2043${NBSP}m</small></span></h3>`);
  assert.deepEqual(rowsOf(viewOf(closed, 1)).slice(0, 2), ["Teplota (°C)", "Vietor (km/h)"]);
  assert.doesNotMatch(viewOf(closed, 1), /sk-base|sk-legend/);
});

test("stránka, počas prevádzky: priemerný vietor je čiara, nárazy pás nad ňou, nad 40 km/h jantárový a nad 60 km/h oranžový", () => {
  const render = clientRender();
  // At the top: gusts 30 at 9:00 up to 70 at noon, none at 15:00, 20 at 16:00 - the mean wind at the
  // station's height is 31 all day. Snow from 10:00 to 12:00, rain at 13:00 and 14:00 (+2 °C); the
  // base at 3 °C gets rain.
  const gusts: Record<number, number | null> = { 9: 30, 10: 45, 11: 61, 12: 70, 13: 50, 14: 35, 15: null, 16: 20 };
  const hourOf = (t: number) => (t - at(0)) / HOUR_MS;
  const stormy: Fill = (p, m, t) => ({
    ...wetDay(p, m, t),
    precip: t === at(3) ? 2 : t >= at(10) && t <= at(14) ? 1 : 0,
    ...(p === TOP ? { temp: t === at(13) || t === at(14) ? 2 : -2 } : {}),
    ...(p === TOP && t >= at(9) && t <= at(16) ? { gust: gusts[hourOf(t)] } : {}),
  });
  const snap = weatherSnapshot({ now: stormy });
  const block = resortHtml(render.renderSki(snap, at(10) + 20 * 60_000));
  const part = viewOf(block, 1);
  // One path per zone of the band between the mean wind and the gusts, under the limits' dashed lines.
  const zones = [...part.matchAll(/<path class="sk-band (sk-[a-z0-9]+)" d="([^"]+)"/g)].map((m) => [m[1], m[2]]);
  assert.deepEqual(zones.map((z) => z[0]), ["sk-gust", "sk-warn1", "sk-warn2"]);
  const zone = (cls: string) => zones.find((z) => z[0] === cls)![1];
  // The scale runs 0-75 km/h over 74 units from y 16; an hour is 40.6 units from x 34. Above 60: from
  // 10:56 (where the gusts pass 60) to 61 at 11:00, 70 at noon, back at 60 at 12:30.
  assert.ok(zone("sk-warn2").includes("L112.6,30.8L115.1,29.8L155.7,20.9L176.0,30.8"), zone("sk-warn2"));
  // Between the limits: 45 at 10:00, capped at 60, then 50 at 13:00 down to 40 at 13:40.
  assert.ok(zone("sk-warn1").includes("L74.6,45.6"), zone("sk-warn1"));
  assert.ok(zone("sk-warn1").includes("L196.3,40.7L223.3,50.5"), zone("sk-warn1"));
  // Below 40 from the mean wind (31, y 59.4) up: empty at 9:00, where the gust (30) is under the mean
  // wind, opening as it passes it; the hour without a gust breaks the band, and 16:00 alone has none.
  const calm = zone("sk-gust");
  assert.ok(calm.startsWith("M34.0,59.4L36.7,59.4L61.0,50.5L74.6,50.5"), calm);
  assert.ok(calm.includes("L236.9,55.5"), calm);
  assert.equal(calm.split("M").length - 1, 1);
  assert.doesNotMatch(calm, /277\.4|318\.0/);
  // The gusts' thin edge breaks at the missing hour; the mean wind stays whole and is drawn last.
  const lines = [...part.matchAll(/<path class="sk-line (sk-[a-z]+)" d="([^"]+)"/g)].map((m) => [m[1], m[2].split("M").length - 1]);
  assert.deepEqual(lines.filter(([c]) => c === "sk-gust" || c === "sk-mean"), [["sk-gust", 2], ["sk-mean", 1]]);
  // The zones lie under the limits' lines.
  assert.ok(part.indexOf('class="sk-band sk-warn2"') < part.indexOf('<line class="sk-ref" x1="34.0" x2="318.0" y1="30.8"'));
  // In words: the hours over each limit, with what it means.
  const label = part.match(/aria-label="([^"]+)"/)![1];
  assert.ok(label.includes(`; nárazy do 70${NBSP}km/h, nad 40${NBSP}km/h (veterno) 10:00–13:00, nad 60${NBSP}km/h (lanovky môžu stáť) 11:00–12:00; nový sneh hore 2,1${NBSP}cm; dážď hore 2${NBSP}mm;`), label);
  // Snow and rain on one day: one row, named by its title.
  assert.deepEqual(rowsOf(part), ["Teplota (°C)", "Vietor (km/h)", "Zrážky (mm za hodinu)", "Viditeľnosť"]);
  assert.doesNotMatch(block, /sk-snowkey|sk-rainkey/);
  // One row "Zrážky" (step 14c): green snow bars and blue rain bars, with both named in its legend.
  assert.deepEqual([...part.matchAll(/<rect class="sk-bar (sk-[a-z]+)"/g)].map((m) => m[1]), ["sk-snow", "sk-snow", "sk-snow", "sk-rain", "sk-rain"]);
  assert.deepEqual([...part.matchAll(/<rect class="sk-bar (sk-[a-z]+) sk-swatch"[^>]*\/><text class="sk-tick"[^>]*>([^<]+)</g)].map((m) => [m[1], m[2]]), [["sk-snow", "sneh"], ["sk-rain", "dážď"]]);
  // Rain at the base and snow at the top in "now": the base is marked above 0 °C, the sky names both.
  const now = weatherPart(block);
  assert.ok(overOf(now, "Dole"));
  assert.ok(now.includes(`<small>0,7${NBSP}cm snehu za hodinu · dole dážď</small>`), now);
  // A day whose gusts stay under the mean wind and the first limit: no zone at all, nothing amber.
  assert.doesNotMatch(viewOf(resortHtml(render.renderSki(weatherSnapshot({ now: wetDay }), at(10))), 1), /sk-band/);
});

/** IFS days that differ from ICON-D2's: on the third day the top from −8 to −3 °C, 1 mm of snow at
 * 11:00, a gust of 65 km/h at noon and 1 mm more at 20:00 (the night's snow); on the fourth +2 °C at the
 * top with 2 mm of rain at 13:00 and a gust of 45; the base at +1 °C; the mean wind from 10 m, 20 km/h. */
const D2 = addDays(DAY, 2);
const D3 = addDays(DAY, 3);
const D4 = addDays(DAY, 4);
const outlook: Fill = (p, _m, t) => ({
  temp: p === BASE ? 1 : t === at(13, D2) ? -3 : t >= at(0, D3) && t < at(0, D4) ? 2 : -8,
  precip: p === TOP && (t === at(11, D2) || t === at(20, D2)) ? 1 : p === TOP && t === at(13, D3) ? 2 : 0,
  gust: p === TOP && t === at(12, D2) ? 65 : p === TOP && t === at(12, D3) ? 45 : 10,
  wind: 20,
  sky: 50,
});

test("predpoveď: dni po dni grafu Dnes vedľa seba na čas prevádzky so spoločnou stupnicou v riadku, noci sa nekreslia; hodinové dni, kým ICON-D2 pokrýva celý deň, potom súhrny z IFS – hranica podľa dát; pod každým riadkom časová os s dňami", () => {
  const render = clientRender();
  const snap = weatherSnapshot({ now: wetDay, short: outlook });
  const view = (n: number, nowMs = at(10) + 20 * 60_000, s: unknown = snap, width?: number) => viewOf(resortHtml(render.renderSki(s, nowMs, { width })), n);
  // From the day after "Dnes" (step 14b): ICON-D2 holds tomorrow whole, that is hourly, the rest summaries;
  // five days reach the day after IFS's fifth.
  assert.deepEqual(daysOf(view(3)), ["H:16", "S:17", "S:18"]);
  assert.deepEqual(daysOf(view(5)), ["H:16", "S:17", "S:18", "S:19", "S:20"]);
  // After the close "Dnes" is tomorrow and the forecast starts the day after - also on the page that has
  // not been refreshed; the snapshot's lines reach four of those five days, so the view shows four.
  assert.deepEqual(daysOf(view(3, at(16))), ["S:17", "S:18", "S:19"]);
  assert.deepEqual(daysOf(view(5, at(16))), ["S:17", "S:18", "S:19", "S:20"]);
  // Where the fine model ends comes from the data: a missing hour tomorrow makes tomorrow a summary,
  // and every day after a summary is one too.
  const holed = weatherSnapshot({ now: (p, m, t) => ({ ...wetDay(p, m, t), ...(p === TOP && t === at(12, addDays(DAY, 1)) ? { temp: null } : {}) }), short: outlook });
  assert.deepEqual(daysOf(view(3, at(10), holed)), ["S:16", "S:17", "S:18"]);
  // The source line names both models and which days come from which.
  assert.ok(view(5).includes(`<p class="sk-src">Hodinové dni (zajtra 16.${NBSP}1.): model ${cfg.horizons.now.label}. Súhrny (nedeľa 17.${NBSP}1., pondelok 18.${NBSP}1., utorok 19.${NBSP}1., streda 20.${NBSP}1.): model ${cfg.horizons.short.label} – menej presný výhľad. Nočný sneh je z modelu nasledujúceho dňa.</p>`));

  // No heads over the days (step 14b): like a meteogram every row has the time axis under it - the
  // hours, and the days' names, a summary's "výhľad" where an hourly day has its hours.
  const three = view(3);
  // "Predpoveď" keeps both stations (step 14e changed "Dnes" only): their key beside the temperature's title.
  assert.match(three, /<text class="sk-ptitle" x="34" y="11">Teplota \(°C\)<\/text><line class="sk-line sk-top" x1="[\d.]+" x2="[\d.]+" y1="8\.0" y2="8\.0"\/><text class="sk-tick" x="[\d.]+" y="11">hore 2043.m<\/text><line class="sk-line sk-base" x1="[\d.]+" x2="[\d.]+" y1="8\.0" y2="8\.0"\/><text class="sk-tick" x="[\d.]+" y="11">dole 1017.m<\/text>/);
  assert.match(three, /<path class="sk-line sk-base"/);
  assert.doesNotMatch(three, /sk-warm|sk-valley/);
  assert.doesNotMatch(three, /sk-dheads|sk-dh"/);
  const rows = rowsOf(three);
  assert.deepEqual(rows, ["Teplota (°C)", "Vietor hore (km/h)", "Zrážky (mm za hodinu)", "Viditeľnosť hore"]);
  const names = [...three.matchAll(/<text class="sk-daytick" x="[\d.]+" y="9" text-anchor="middle">([^<]+)<\/text>/g)].map((m) => m[1]);
  assert.deepEqual(names, rows.flatMap(() => [`Zajtra 16.${NBSP}1.`, `Ne 17.${NBSP}1.`, `Po 18.${NBSP}1.`]));
  assert.equal([...three.matchAll(/<text class="sk-sumtag" x="[\d.]+" y="-2" text-anchor="middle">výhľad<\/text>/g)].length, 2 * rows.length);
  // Each axis lies under its row: the row's plot, then the axis in a group of its own.
  const groups = [...three.matchAll(/<g transform="translate\(0,([\d.]+)\)">(.*?)<\/g>(?=<g transform|<text class="sk-nowlabel"|<rect class="sk-hit"|<\/svg>)/g)].map((m) => (m[2].startsWith('<text class="sk-ptitle"') ? "row" : m[2].includes("sk-daytick") ? "axis" : "?"));
  assert.deepEqual(groups, rows.flatMap(() => ["row", "axis"]));
  // A wide hourly day has its hours every two, the close last; a narrow one only the opening and the close.
  const hoursOf = (v: string) => [...v.matchAll(/<text class="sk-tick" x="[\d.]+" y="-2" text-anchor="(?:start|middle|end)">(\d+:00)</g)].map((m) => m[1]);
  assert.deepEqual(hoursOf(three), rows.flatMap(() => ["9:00", "11:00", "13:00", "16:00"]));
  const five = view(5);
  assert.deepEqual(hoursOf(five).slice(0, 2), ["9:00", "16:00"]);
  assert.equal(hoursOf(five).length, 2 * rowsOf(five).length);
  // A summary column (64 units on a phone) takes the short name of its day.
  assert.ok(five.includes(`>Ut 19.${NBSP}1.</text>`));

  // One panel per hourly day: its lines start at the opening and end at the close - no night between.
  const tops = three.match(/<path class="sk-line sk-top" d="([^"]+)"/)![1].split("M").slice(1);
  assert.equal(tops.length, 1);
  assert.equal(tops[0].split("L").length, 8, "8 hodín 9:00–16:00");
  // One axis per row on the left for all days (the same scale), and the limits run through every day.
  const temp = three.split(">Teplota (°C)</text>")[1].split("</g>")[0];
  const ticks = [...temp.matchAll(/<text class="sk-tick" x="30" [^>]*>([^<]+)</g)].map((m) => m[1]);
  assert.equal(new Set(ticks).size, ticks.length);
  assert.equal([...temp.matchAll(/<line class="sk-ref sk-zero"/g)].length, 3);
  const wind = three.split(">Vietor hore (km/h)</text>")[1].split("</g>")[0];
  assert.equal([...wind.matchAll(/<line class="sk-ref" x1="([\d.]+)" x2="([\d.]+)"/g)].filter((m) => Number(m[2]) - Number(m[1]) > 10).length, 2 * 3);
  // A summary column is narrower than an hourly day, behind it a muted plate in every row but the strip -
  // temperature, wind and "Zrážky" (step 14c: snow and rain in one row).
  const plates = [...three.matchAll(/<rect class="sk-sumbg" x="([\d.]+)" y="\d+" width="([\d.]+)"/g)];
  assert.equal(plates.length, 2 * 3);
  const hourlyWidth = Number(three.match(/<rect class="sk-vspan sk-v-poor" x="[\d.]+" y="16" width="([\d.]+)"/)![1]);
  assert.ok(Number(plates[0][2]) < hourlyWidth, `${plates[0][2]} < ${hourlyWidth}`);
  // Three days fit a phone, the hourly one wide enough for the strip's words; five scroll inside the
  // chart, not the page, their narrow hourly day without words - its spans keep their names when pointed at.
  assert.match(three, /<div class="sk-plot" style="width:360px">/);
  assert.match(three, /class="sk-vword/);
  assert.match(five, /<div class="sk-scroll"><div class="sk-plot sk-wide" style="width:\d+px">/);
  assert.doesNotMatch(five, /sk-vword/);
  assert.ok(five.includes(`<title>Viditeľnosť hore zajtra 16.${NBSP}1. 9:00–16:00: zlá · hore v oblaku</title>`));
  // Wide (1000 px): five days fit, the hourly day has every hour, the full names fit; "Dnes" stops at 640 px.
  const wide = view(5, at(10) + 20 * 60_000, snap, 1000);
  assert.match(wide, /<div class="sk-plot" style="width:1000px">/);
  assert.deepEqual(hoursOf(wide).slice(0, 8), ["9:00", "10:00", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00"]);
  assert.ok(wide.includes(`>Utorok 19.${NBSP}1.</text>`));
  assert.equal([...wide.matchAll(/class="sk-vword/g)].length, 1);
  assert.match(view(1, at(10), snap, 1000), /<div class="sk-plot" style="width:1000px">/);
  assert.match(view(3, at(10), snap, 1000), /<div class="sk-plot" style="width:1000px">/);

  // The night's snow between two days: a mark over the snow row, from the close to the opening, from the
  // following day's model; none for a night without snow (tonight, before the first day, here).
  const marks = [...five.matchAll(/<text class="sk-nightmark"[^>]*><title>([^<]+)<\/title>([^<]+)<\/text>/g)].map((m) => [m[2], m[1]]);
  assert.deepEqual(marks, [[`v noci +0,7${NBSP}cm`, `Nový sneh hore v noci pred dňom pondelok 18.${NBSP}1. (16:00–9:00): 0,7${NBSP}cm (1${NBSP}mm zrážok), model ${cfg.horizons.short.label}`]]);
  assert.ok(nightSnow(liftHourlyOf(snap, 0, "short"), D3, cfg.resorts[0], cfg).cm === 0.7);
  assert.match(five.match(/aria-label="([^"]+)"/)![1], new RegExp(`^${cfg.resorts[0].name}, predpoveď na 5 dní, prevádzka 9:00${NBSP}–${NBSP}16:00\\. Zajtra 16\\.${NBSP}1\\.: teplota hore`));
  assert.match(five.match(/aria-label="([^"]+)"/)![1], new RegExp(`Pondelok 18\\.${NBSP}1\\. \\(výhľad, súhrn z modelu ${cfg.horizons.short.label}\\): v noci pred týmto dňom nový sneh 0,7${NBSP}cm; teplota hore 2${NBSP}°C`));
  // Tonight's snow - which "Dnes" no longer says in a line - opens the forecast at its first day's left edge.
  const snowyNight = weatherSnapshot({ now: (p, m, t) => ({ ...wetDay(p, m, t), precip: t === at(3, addDays(DAY, 1)) ? 2 : wetDay(p, m, t).precip }), short: outlook });
  const first = [...view(3, at(10), snowyNight).matchAll(/<text class="sk-nightmark" x="([\d.]+)" y="\d+" text-anchor="([a-z]+)"><title>([^<]+)<\/title>([^<]+)<\/text>/g)].map((m) => [m[1], m[2], m[4]]);
  assert.deepEqual(first[0], ["34.0", "start", `v noci +1,4${NBSP}cm`]);
  assert.match(view(3, at(10), snowyNight).match(/aria-label="([^"]+)"/)![1], new RegExp(`Zajtra 16\\.${NBSP}1\\.: v noci pred týmto dňom nový sneh 1,4${NBSP}cm; teplota hore`));
  // "Dnes" read after the opening looks back on no night.
  assert.doesNotMatch(view(1), /sk-nightmark|sk-night"/);
  // Snow every night, four summary days after the close on a 320 px phone (266 px of chart): the
  // summary columns keep their least width and the chart scrolls; each word keeps clear of the one
  // before it (a letter about 5.6 units), the longer words where there is room.
  const nightly = weatherSnapshot({ now: wetDay, short: (p, m, t) => ({ ...outlook(p, m, t), ...(p === TOP && [2, 3, 4, 5].some((k) => t === at(3, addDays(DAY, k))) ? { precip: 3 } : {}) }) });
  assert.deepEqual(daysOf(view(5, at(16), nightly, 266)), ["S:17", "S:18", "S:19", "S:20"]);
  assert.match(view(5, at(16), nightly, 266), /<div class="sk-plot sk-wide" style="width:\d+px">/);
  const narrow = [...view(5, at(16), nightly, 266).matchAll(/<text class="sk-nightmark" x="([\d.]+)" y="\d+" text-anchor="([a-z]+)"><title>[^<]+<\/title>([^<]+)<\/text>/g)].map((m) => {
    const w = m[3].length * 5.6;
    const x = Number(m[1]);
    return m[2] === "start" ? [x, x + w] : [x - w / 2, x + w / 2];
  });
  assert.equal(narrow.length, 4);
  narrow.slice(1).forEach(([l], i) => assert.ok(l >= narrow[i][1], `${l} < ${narrow[i][1]}`));
});

test("súhrnné dni: rovnaké hranice a farby ako hodinové – teplota pásikom hore a dole s číslami, vietor stĺpcom po najsilnejší náraz, sneh a dážď stĺpcom so súčtom; viditeľnosť nie", () => {
  const snap = weatherSnapshot({ now: wetDay, short: outlook });
  const five = viewOf(resortHtml(clientRender().renderSki(snap, at(10) + 20 * 60_000, { chart: 5 })), 5);
  // No heads (step 14b): a summary day's numbers are in its marks and its tooltip; they are the day's lift
  // hours in IFS's lines.
  const d = liftDay(liftHourlyOf(snap, 0, "short"), D2, cfg.resorts[0], cfg);
  assert.deepEqual([d.topTemp, d.baseTemp, d.windKmh, d.gustKmh, d.snowCm, d.rainMm, d.sunHours, d.sky], [{ min: -8, max: -3 }, { min: 1, max: 1 }, 20, 65, 0.7, 0, 7, "partly"]);
  const sums = five.split('<g class="sk-sum">').slice(1).map((g) => g.split("</g>")[0]);
  // Per row and summary day: temperature, wind and "Zrážky" (empty when dry) - 3 rows × 4 days.
  assert.equal(sums.length, 3 * 4);
  const [t2, t3] = [sums[0], sums[1]];
  // Temperature: one bar at the top (blue) and one at the base (plum), the range's ends as numbers - one
  // number when the range is one value.
  assert.deepEqual([...t2.matchAll(/<rect class="sk-sbar (sk-[a-z]+)"/g)].map((m) => m[1]), ["sk-top", "sk-base"]);
  assert.deepEqual([...t2.matchAll(/<text class="sk-snum"[^>]*>([^<]+)</g)].map((m) => m[1]), ["−3", "−8", "1"]);
  assert.deepEqual([...t3.matchAll(/<text class="sk-snum"[^>]*>([^<]+)</g)].map((m) => m[1]), ["2", "1"]);
  // Wind: the mean wind's column up to 20, the gusts' part over it in the hourly band's colours - amber
  // over 40, orange over 60 - and the gust as a number.
  const [w2, w3, w4] = [sums[4], sums[5], sums[6]];
  assert.deepEqual([...w2.matchAll(/class="(sk-sbar sk-mean|sk-band sk-[a-z0-9]+)"/g)].map((m) => m[1]), ["sk-sbar sk-mean", "sk-band sk-gust", "sk-band sk-warn1", "sk-band sk-warn2"]);
  assert.deepEqual([...w3.matchAll(/class="sk-band (sk-[a-z0-9]+)"/g)].map((m) => m[1]), ["sk-gust", "sk-warn1"]);
  assert.deepEqual([...w4.matchAll(/class="sk-band (sk-[a-z0-9]+)"/g)].map((m) => m[1]), []);
  assert.deepEqual([w2, w3, w4].map((w) => w.match(/<text class="sk-snum"[^>]*>([^<]+)</)![1]), ["65", "45", "10"]);
  // The band's limits are the hourly days' limits: the warn zones start at the same heights as the dashed lines.
  const y40 = five.match(/<line class="sk-ref" x1="34\.0" x2="[\d.]+" y1="([\d.]+)"/)![1];
  assert.match(w2, new RegExp(`<path class="sk-band sk-warn1" d="M[\\d.]+,[\\d.]+L[\\d.]+,[\\d.]+L[\\d.]+,${y40.replace(".", "\\.")}`));
  // "Zrážky" (step 14c): one column per day in millimetres of water, light-blue snow or blue-green rain, its height
  // the mean per lift hour (the row's unit), its total as the number - the snow's in cm (step 14d).
  const [s2, s3] = [sums[8], sums[9]];
  assert.match(s2, new RegExp(`^<rect class="sk-bar sk-snow" x="[\\d.]+" y="[\\d.]+" width="14"[^>]*/><text class="sk-snum"[^>]*>0,7${NBSP}cm</text>$`));
  assert.match(s3, new RegExp(`^<rect class="sk-bar sk-rain" x="[\\d.]+" y="[\\d.]+" width="14"[^>]*/><text class="sk-snum"[^>]*>2${NBSP}mm</text>$`));
  // No visibility for a summary day: the strip covers the hourly day only.
  assert.equal([...five.matchAll(/<rect class="sk-vspan sk-v-[a-z]+" x="[\d.]+" y="16"/g)].length, 1);
  // Each summary column names its day when pointed at.
  assert.ok(five.includes(`<title>nedeľa 17.${NBSP}1. · výhľad, súhrn prevádzky z modelu ${cfg.horizons.short.label}: teplota hore −8 až −3${NBSP}°C, dole 1${NBSP}°C · vietor hore do 20${NBSP}km/h, nárazy do 65${NBSP}km/h (lanovky môžu stáť) · nový sneh 0,7${NBSP}cm · slnko 7${NBSP}h</title>`));
});

test("pásik viditeľnosti: po hodinách podľa pravidla dlaždice, rovnaký výsledok ako dlaždica; slovo v úseku, kde sa zmestí, inak pomenované odtiene; chýbajúca hodina je prázdna", () => {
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
  const part = viewOf(resortHtml(render.renderSki(snap, at(10) + 20 * 60_000)), 1);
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
  const legend = [...part.matchAll(/<rect class="sk-vspan (sk-v-[a-z]+)" x="[\d.]+" y="3"[^>]*\/><text class="sk-tick"[^>]*>([^<]+)</g)].map((m) => [m[1], m[2]]);
  assert.deepEqual(legend, [["sk-v-good", "dobrá"], ["sk-v-reduced", "zhoršená"], ["sk-v-poor", "zlá"], ["sk-v-none", "bez údaja"]]);
  // Each hour's tooltip names the level, the cause and the cell's distance.
  assert.ok(part.includes(`· bez zrážok · viditeľnosť dobrá (v okolí 24${NBSP}km)</title>`));
  assert.ok(part.includes(`· bez zrážok · viditeľnosť zhoršená: v okolí opar (3${NBSP}km)</title>`));
  assert.ok(part.includes(`· bez zrážok · viditeľnosť zlá: v okolí hmla (0,8${NBSP}km)</title>`));
  assert.ok(part.includes(`10:00 · teplota hore −6${NBSP}°C · vietor 31${NBSP}km/h, nárazy 10${NBSP}km/h · bez zrážok · viditeľnosť –</title>`));
  assert.match(part.match(/aria-label="([^"]+)"/)![1], /; viditeľnosť hore dobrá 9:00, bez údaja 10:00, dobrá 11:00, zhoršená 12:00, dobrá 13:00, zlá 14:00–15:00, dobrá 16:00$/);
  // Every span names its hours, level and cause when pointed at - the narrow ones without a word too.
  assert.deepEqual([...part.matchAll(/<rect class="sk-vspan sk-v-[a-z]+" x="[\d.]+" y="16"[^>]*><title>([^<]+)<\/title><\/rect>/g)].map((m) => m[1]), [
    "Viditeľnosť hore 9:00: dobrá",
    "Viditeľnosť hore 10:00: bez údaja",
    "Viditeľnosť hore 11:00: dobrá",
    "Viditeľnosť hore 12:00: zhoršená · v okolí opar",
    "Viditeľnosť hore 13:00: dobrá",
    "Viditeľnosť hore 14:00–15:00: zlá · v okolí hmla",
    "Viditeľnosť hore 16:00: dobrá",
  ]);
  // The hours' hover strips end above the strip, so pointing at a span shows its own name.
  const stripTop = Number(part.match(/<g transform="translate\(0,([\d.]+)\)"><text class="sk-ptitle" x="34" y="11">Viditeľnosť</)![1]);
  for (const m of part.matchAll(/<rect class="sk-hit" x="[\d.]+" y="([\d.]+)" width="[\d.]+" height="([\d.]+)"/g)) assert.ok(Number(m[1]) + Number(m[2]) <= stripTop + 16, `${m[1]} + ${m[2]} > ${stripTop}`);
  // The "now" line runs behind each word: drawn before the words, each on a plate of its span's shade.
  const strip = part.split(">Viditeľnosť</text>")[1];
  assert.ok(strip.indexOf("sk-nowline") < strip.indexOf("sk-vplate"));
  assert.equal([...strip.matchAll(/<rect class="sk-vplate (sk-v-[a-z]+)"/g)].length, 3);
  // All named: no shades in the title row.
  const far = weatherSnapshot({ now: (p, m, t) => ({ ...wetDay(p, m, t), precip: 0, levels: clear }), short: () => ({ vis: 24_000 }) });
  const farPart = viewOf(resortHtml(render.renderSki(far, at(10))), 1);
  assert.match(farPart, /<text class="sk-vword sk-v-good" x="176\.0" y="\d+" text-anchor="middle">dobrá<\/text>/);
  assert.doesNotMatch(farPart, /y="3" width="10"/);
  // "Now" at 12:30 crosses the word in the middle: its plate (5 letters) covers the line there.
  const across = viewOf(resortHtml(render.renderSki(far, at(12) + 30 * 60_000)), 1).split(">Viditeľnosť</text>")[1];
  assert.match(across, /<line class="sk-nowline" x1="176\.0" x2="176\.0" y1="16" y2="34"\/><rect class="sk-vplate sk-v-good" x="161\.0" y="19" width="30\.0" height="12" rx="2"\/><text class="sk-vword sk-v-good" x="176\.0"/);
  // An older snapshot without the lines' cloud and metres: empty, never "dobrá".
  const older = { ...far, horizons: { ...far.horizons, now: { ...far.horizons.now, resorts: far.horizons.now.resorts.map((r) => ({ ...r, liftHourly: { ...(r as unknown as { liftHourly: LiftHourly }).liftHourly, topInCloud: undefined, visibilityM: undefined } })) } } };
  const olderPart = viewOf(resortHtml(render.renderSki(older, at(10))), 1);
  assert.deepEqual([...olderPart.matchAll(/<rect class="sk-vspan (sk-v-[a-z]+)" x="[\d.]+" y="16"/g)].map((m) => m[1]), ["sk-v-none"]);
  assert.match(olderPart, />bez údaja<\/text>/);
  // Without the visibility in the config there is no strip.
  const off = { ...far, config: { ...cfg, weather: { ...cfg.weather, visibility: undefined } } };
  for (const n of [1, 3, 5]) assert.doesNotMatch(viewOf(resortHtml(render.renderSki(off, at(10))), n), /Viditeľnosť|sk-vspan|viditeľnosť/);
});

test("stránka, prašan: značka so šancou len pod menom strediska, malá šanca a suchý deň bez zmienky; staré dáta a sezóna", () => {
  const render = clientRender();
  // 20 mm at -5 °C at 03:00: 14 cm in the powder window, dry snow.
  const powder = render.renderSki(snapshotFor((p, _m, t) => (p === TOP && t === at(3) ? { precip: 20 } : {})), at(10));
  assert.match(resortHtml(powder), /<p class="sk-flag"><b class="sk-alert">POWDER ALERT<\/b> dnes · piatok 15\. 1\.: prašan do rána \d+ % – okolo \d+, až \d+ cm, suchý<\/p>/);
  // Nothing about powder in "Dnes" (step 14d): the headline under the resort's name is its only place.
  assert.doesNotMatch(viewOf(resortHtml(powder), 1), /sk-alert|sk-dhpowder|[Pp]rašan/);
  // A smaller fall: no flag, and no word of powder in the resort's block.
  const some = render.renderSki(snapshotFor((p, _m, t) => (p === TOP && t === at(3) ? { precip: 8 } : {})), at(10));
  assert.doesNotMatch(some, /class="sk-flag"|class="sk-alert"/);
  assert.doesNotMatch(resortHtml(some), /sk-dhpowder|[Pp]rašan do rána/);
  const fresh = render.renderSki(snapshotFor(), at(10));
  assert.doesNotMatch(fresh, /class="sk-alert"|class="sk-dhpowder"|class="sk-flag"/);
  // The third day's flag is POZOR; the headline names the first flagged day. "Predpoveď" has no heads
  // (step 14b), so a later day's chance is the headline's alone.
  const later = render.renderSki(snapshotFor(() => ({}), undefined, DAY, { short: (p, _m, t) => (p === TOP && (t === at(3, addDays(DAY, 2)) || t === at(3, addDays(DAY, 4))) ? { precip: 40 } : {}) }), at(10));
  assert.match(resortHtml(later), /<p class="sk-flag"><b class="sk-alert">POWDER POZOR<\/b> nedeľa 17\. 1\.: prašan do rána/);
  for (const n of [3, 5]) assert.doesNotMatch(viewOf(resortHtml(later), n), /sk-dhpowder|sk-alert/);
  assert.doesNotMatch(fresh, /staršie/);
  assert.match(render.renderSki(snapshotFor(), at(10, addDays(DAY, 1))), /staršie/);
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

test("stránka, hlásenie strediska: tabuľka hneď pod menom bez nadpisu – počty z počtu, sneh hore a dole, mapa strediska medzi odkazmi; chýbajúce hlásenie nie je nula", () => {
  const render = clientRender();
  const ops = operationsFor();
  const snap = snapshotFor(() => ({}), undefined, DAY, {}, null, ops);
  const html = render.renderSki(snap, at(10));
  const report = (index: number, from = html) => resortHtml(from, index).split('<table class="sk-lv sk-rep">')[1].split("<h3>Počasie")[0];
  const row = (block: string, label: string) => block.split(`<th scope="row">${label}</th>`)[1].split("</tr>")[0];
  // The first part of the block, right under the name, ahead of the model's "now" - without a heading
  // since step 14b; its caption names it for a screen reader.
  const block0 = resortHtml(html, 0);
  assert.ok(block0.indexOf('<div class="sk-pair"><div><table class="sk-lv sk-rep"><caption>') === block0.indexOf("</h2>") + 5, "hlásenie strediska hneď pod menom");
  assert.ok(block0.indexOf('<table class="sk-lv sk-rep">') < block0.indexOf("<h3>Počasie"), "hlásenie strediska je prvá časť bloku");
  assert.doesNotMatch(html, /Stredisko hlási/);
  const bkk = report(0);
  assert.equal(row(bkk, "Lanovky a vleky v prevádzke"), "<td><b>7</b> z 23</td>");
  assert.equal(row(bkk, "Otvorené zjazdovky"), "<td><b>10</b> z 37</td>");
  assert.equal(row(bkk, "Sneh podľa strediska"), `<td>hore <b>80${NBSP}cm</b> · dole <b>40${NBSP}cm</b></td>`);
  assert.equal(row(bkk, "Naposledy snežilo"), `<td>ut 12.${NBSP}1.</td>`);
  // No source line under the table (step 12a): the resort's map is among its links, the rest in the footer.
  assert.doesNotMatch(html, /naposledy zmenené|<p class="sk-src">Zdroj: lanovky/);
  for (const r of cfg.resorts) assert.ok(html.includes(`<a href="https://winter.intermaps.com/${r.operations.intermaps}" target="_blank" rel="noopener" title="Interaktívna mapa strediska (intermaps)">Mapa lanoviek</a></p>`), r.name);
  // Falkert: not in the snow overview, so no snow row.
  const falkert = report(1);
  assert.equal(row(falkert, "Lanovky a vleky v prevádzke"), "<td><b>0</b> z 3</td>");
  assert.doesNotMatch(falkert, /Sneh podľa strediska|Kärnten Werbung/);
  // Turracher Höhe: no lift report this time, a snow report without depths.
  const turrach = report(2);
  assert.equal(row(turrach, "Lanovky a zjazdovky"), `<td><span class="sk-none">bez hlásenia</span></td>`);
  assert.doesNotMatch(turrach, /v prevádzke|<b>0<\/b>/);
  assert.equal(row(turrach, "Sneh podľa strediska"), `<td><span class="sk-none">výšku neuvádza</span></td>`);
  // Hochrindl: what is being prepared and what the feed does not know are named; one depth only.
  const hochrindl = report(3);
  assert.equal(row(hochrindl, "Lanovky a vleky v prevádzke"), "<td><b>1</b> z 8 <small>1 bez údaja</small></td>");
  assert.equal(row(hochrindl, "Otvorené zjazdovky"), "<td><b>3</b> z 11 <small>8 sa pripravuje</small></td>");
  assert.equal(row(hochrindl, "Sneh podľa strediska"), `<td>hore <b>20${NBSP}cm</b></td>`);
  // A snapshot without any report still says so for every resort, and the method explains the block.
  const none = render.renderSki(snapshotFor(), at(10));
  assert.equal([...none.matchAll(/<table class="sk-lv sk-rep">/g)].length, R);
  assert.equal([...none.matchAll(/bez hlásenia/g)].length, 2 * R - 1);
  assert.match(none, /<b>Tabuľka pod menom strediska<\/b> nie je predpoveď/);
  // The footer names both sources; a source switched off disappears from the block, the method and the footer.
  const page = renderSkiPage(snap);
  assert.match(page, /<p>Hlásenia stredísk: lanovky a zjazdovky z interaktívnych máp stredísk \(<a href="https:\/\/www\.intermaps\.com\/"[^>]*>intermaps<\/a>\); výška snehu zo snehových správ stredísk \(<a href="https:\/\/www\.kaernten\.at\/service\/wetter\/schneeberichte"[^>]*>Kärnten Werbung<\/a>\)\./);
  const offCfg = { ...cfg, operations: { lifts: { ...cfg.operations.lifts, enabled: false }, snow: { ...cfg.operations.snow, enabled: false } } };
  const off = renderSkiPage({ ...snap, config: offCfg });
  assert.doesNotMatch(off.replace(/<script[\s\S]*?<\/script>/g, ""), /<table class="sk-lv sk-rep">|Tabuľka pod menom strediska|intermaps|Kärnten Werbung|Hlásenia stredísk/);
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
  assert.equal(3 * R, [...String(page.el("sk-main").innerHTML).matchAll(/<svg class="sk-svg sk-liftsvg"/g)].length);
  const html = String(page.el("sk-main").innerHTML);
  const report = (index: number) => resortHtml(html, index).split('<table class="sk-lv sk-rep">')[1].split("<h3>Počasie")[0];
  assert.match(report(0), /<b>20<\/b> z 20/);
  assert.match(report(0), /hore <b>80 cm<\/b>/);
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
