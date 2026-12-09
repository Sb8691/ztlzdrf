import type { SkiConfig } from "./config.js";
import { buildOperations, liftsUrl, localStampMs, parseLifts } from "./ski-core.js";

/**
 * What the resorts report (step 11c, METODIKA §4.10), fetched by the generator: open lifts and pistes
 * from intermaps (one small JSON per resort) and the snow depth of the resorts' snow reports from
 * Kärnten Werbung's overview (one HTML page for all of Carinthia). Both are extras: a failure leaves
 * the earlier report in place and never costs the forecast.
 */

export type Operations = ReturnType<typeof buildOperations>;
export type LiftStatus = ReturnType<typeof parseLifts>;

/** Snow depth "Am Berg" and "Im Tal" as the resort reported it (cm, null when the report has none),
 * the day of the last snowfall and when the resort last changed the report. */
export type SnowReport = NonNullable<NonNullable<Operations>["resorts"][string]["snow"]>;

/**
 * The snow reports of our resorts from the overview page. Each resort is one block
 * `<div class="… block resortid45 …">` with label and value in neighbouring cells ("Am Berg:" then
 * "80"); a label without a value is simply absent. A resort whose block is missing is left out, and a
 * page without any resort block throws - a redesign must show as a missing report, not as no snow.
 */
export function parseSnowReport(html: string, cfg: SkiConfig): Record<string, SnowReport> {
  const blocks = new Map<number, string[]>();
  for (const part of html.split(/(?=<div class="[^"]*\bblock resortid\d+)/).slice(1)) {
    const head = /^<div class="[^"]*\bblock resortid(\d+)\b/.exec(part);
    if (!head) continue;
    const body = part.split('<div class="details-button">')[0];
    const cells = body
      .replace(/<[^>]*>/g, "\n")
      .split("\n")
      .map((t) => t.trim())
      .filter(Boolean);
    blocks.set(Number(head[1]), cells);
  }
  if (blocks.size === 0) throw new Error("prehľad snehových správ nemá žiadny blok strediska");
  const out: Record<string, SnowReport> = {};
  for (const r of cfg.resorts) {
    const cells = r.operations.kaerntenId === null ? undefined : blocks.get(r.operations.kaerntenId);
    if (!cells) continue;
    const after = (label: string): string | null => {
      const i = cells.indexOf(label);
      const value = i >= 0 ? cells[i + 1] : undefined;
      return value && !value.endsWith(":") ? value : null;
    };
    const cm = (label: string): number | null => {
      const value = after(label);
      return value !== null && /^\d{1,3}$/.test(value) ? Number(value) : null;
    };
    const lastSnow = /^(\d{4}-\d\d-\d\d)\b/.exec(after("Letzter Schneefall:") ?? "");
    out[r.id] = {
      mountainCm: cm("Am Berg:"),
      valleyCm: cm("Im Tal:"),
      lastSnowDate: lastSnow ? lastSnow[1] : null,
      updatedAtMs: localStampMs(after("Zuletzt geändert:"), cfg.timezone),
    };
  }
  return out;
}

const TIMEOUT_MS = 20_000;

async function get(url: string): Promise<Response> {
  const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  return res;
}

const reason = (err: unknown) => (err instanceof Error ? err.message : String(err));

/**
 * One request per resort to intermaps and one to the snow report overview, one attempt each: these
 * are other people's servers asked as a favour, and the next run comes in a few hours. Whatever fails
 * keeps its earlier report (`earlier`, from the stored snapshot).
 */
export async function fetchOperations(cfg: SkiConfig, earlier: Operations = null): Promise<Operations> {
  const status: Record<string, LiftStatus> = {};
  for (const r of cfg.resorts) {
    const url = liftsUrl(cfg, r);
    if (!url) continue;
    try {
      status[r.id] = parseLifts(await (await get(url)).json(), cfg.timezone);
    } catch (err) {
      console.warn(`Prevádzku strediska ${r.id} sa nepodarilo načítať (${reason(err)}) – ostáva staršie hlásenie, ak je.`);
    }
  }
  let snow: Record<string, SnowReport> = {};
  if (cfg.operations.snow.enabled) {
    try {
      snow = parseSnowReport(await (await get(cfg.operations.snow.url)).text(), cfg);
    } catch (err) {
      console.warn(`Snehové správy sa nepodarilo načítať (${reason(err)}) – ostávajú staršie, ak sú.`);
    }
  }
  return buildOperations(cfg, status, snow, earlier);
}
