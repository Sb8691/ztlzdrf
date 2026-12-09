/**
 * The ski-conditions page (src/ski-core.js): four resorts, each judged at its lowest lift valley
 * station ("base") and its highest lift top station ("top").
 *
 * Station positions are the OpenStreetMap aerialway nodes and the heights are those of the lift
 * stations (lift-world.info, cross-checked against EU-DEM/SRTM/ASTER/Copernicus on 2026-10-03) -
 * not the resorts' marketing ranges, which quote nearby summits no lift reaches (Falkert 2308 m,
 * Hochrindl Kruckenspitz 1886 m). The base is the lowest lift because that is where rain and soft
 * snow show first.
 *
 * Snow report links go to the resort's own lift/piste status where one exists, else to bergfex
 * (Falkert has none; Hochrindl's own page only links to bergfex).
 *
 * `season` is the usual operating season as the resorts announced it for 2025/26 (Bad Kleinkirchheim's
 * winter info sheet; bergfex for Turracher Höhe; austria.info for the opening days of Falkert and
 * Hochrindl, Hochrindl's ski-school listing for its closing; Falkert's closing is assumed). The page
 * only notes it - whether lifts run depends on snow, which the snow-cover gate judges (step 8).
 *
 * `avalancheRegion` is the EAWS micro-region the top station lies in (step 9): the ski terrain is up
 * there, and the Kärnten bulletin rates by micro-region. Found by point-in-polygon in the official
 * region geodata (regions.avalanches.org, 2026-10-16; `npm run regions` repeats the check, since the
 * polygons carry start and end dates). Turracher Höhe's valley station is already in Styria
 * (AT-06-18, a different service on a different platform); the page follows the top station.
 *
 * `operations` names the resort in the two sources of step 11c (9 Dec 2026): its path at
 * winter.intermaps.com (lifts and pistes) and its id in Kärnten Werbung's snow report overview (null
 * for Falkert, which the overview does not list).
 *
 * `webcams` are the cameras whose current image the page embeds (step 11d, 9 Dec 2026): two per resort
 * from foto-webcam.eu, one high and one low, with the camera's own height. Ids and heights from the
 * site's camera list (webcam/include/metadata.php, 9 Dec 2026). A resort without such cameras has an
 * empty list and keeps only its `links.webcam`.
 */
import { COVER_MODEL } from "./cover-model.js";
import { POWDER_MODEL } from "./powder-model.js";
import { QUALITY_MODEL } from "./quality-model.js";

export const SKI_RESORTS = [
  {
    id: "bad-kleinkirchheim",
    name: "Bad Kleinkirchheim / St. Oswald",
    /** The name on the jump links at the top of the page. */
    shortName: "Bad Kleinkirchheim",
    base: { name: "Sonnwiesenbahn I", latitude: 46.8116, longitude: 13.7727, elevation: 1017 },
    top: { name: "Kaiserburgbahn II", latitude: 46.7835, longitude: 13.8267, elevation: 2043 },
    links: {
      snowReport: "https://www.badkleinkirchheim.com/skigebiet/pisten-anlagen/",
      webcam: "https://www.badkleinkirchheim.com/info-kontakt/webcams/",
    },
    season: { opens: "12-05", closes: "04-06" },
    /** Nockberge Süd */
    avalancheRegion: "AT-02-04-02",
    operations: { intermaps: "bad_kleinkirchheim", kaerntenId: 45 as number | null },
    webcams: [
      { id: "kaiserburg", label: "Kaiserburg, horná stanica", elevation: 1910 },
      { id: "kaiserburg-tal", label: "Thermenschuss, dole v doline", elevation: 1084 },
    ],
  },
  {
    id: "falkert",
    name: "Falkert (Heidi Alm)",
    shortName: "Falkert",
    base: { name: "Falkertlift, dolná stanica", latitude: 46.8639, longitude: 13.8323, elevation: 1840 },
    top: { name: "Falkertlift, horná stanica", latitude: 46.8702, longitude: 13.8192, elevation: 2107 },
    links: {
      snowReport: "https://www.bergfex.at/falkert/schneebericht/",
      webcam: "https://www.heidialm.at/de/service/wetter-und-webcams",
    },
    season: { opens: "12-13", closes: "04-06" },
    /** Nockberge Mitte */
    avalancheRegion: "AT-02-04-01",
    operations: { intermaps: "falkert", kaerntenId: null as number | null },
    webcams: [
      { id: "falkert-nord", label: "Pohľad zhora na stredisko", elevation: 2145 },
      { id: "falkert", label: "Heidi Alm, pri vleku", elevation: 2000 },
    ],
  },
  {
    id: "turracher-hoehe",
    name: "Turracher Höhe",
    shortName: "Turracher Höhe",
    base: { name: "Turrachbahn", latitude: 46.9416, longitude: 13.8901, elevation: 1396 },
    top: { name: "Kornockbahn", latitude: 46.9156, longitude: 13.8559, elevation: 2197 },
    links: {
      snowReport: "https://www.turracherhoehe.at/de/winter/bahnen-und-pisten",
      webcam: "https://www.turracherhoehe.at/de/aktuelles/webcams",
    },
    season: { opens: "11-22", closes: "04-26" },
    /** Nockberge Mitte (Kornock); the Turrachbahn valley station is in Styria's AT-06-18 */
    avalancheRegion: "AT-02-04-01",
    operations: { intermaps: "turracher_hoehe", kaerntenId: 152 as number | null },
    webcams: [
      { id: "turrach-ost", label: "Hirschkogel, pohľad na východ", elevation: 1900 },
      { id: "turrach-west", label: "Weitentallift, pohľad na jazero", elevation: 1855 },
    ],
  },
  {
    id: "hochrindl",
    name: "Hochrindl",
    shortName: "Hochrindl",
    base: { name: "Sonnenlift", latitude: 46.85, longitude: 13.978, elevation: 1476 },
    top: { name: "Kruckenlift", latitude: 46.8389, longitude: 13.9695, elevation: 1832 },
    links: {
      snowReport: "https://www.bergfex.at/hochrindl/schneebericht/",
      webcam: "https://www.hochrindl.at/webcams/",
    },
    season: { opens: "12-06", closes: "03-15" },
    /** Gurktaler Alpen Süd */
    avalancheRegion: "AT-02-05-02",
    operations: { intermaps: "hochrindl", kaerntenId: 318 as number | null },
    /** Hochrindl's cameras are PanoCloud panoramas with no permission for third-party pages: link only. */
    webcams: [] as { id: string; label: string; elevation: number }[],
  },
];

/**
 * Everything src/ski-core.js needs; embedded verbatim in the published page so a browser refresh
 * recomputes with exactly these settings.
 *
 * One model per horizon, so numbers from different models never sit side by side. The rules are a
 * deliberately transparent filter, not a guarantee: the models know nothing about grooming,
 * snowmaking or whether a resort is open, and their gust is the model cell's 10 m gust, not the
 * summit's.
 *
 * The first day runs on ICON-D2 since step 4 of the powder model (4 Oct 2026): it is the only
 * short-range model with a winter archive, so its POWDER_SNEH probability is verified (BSS 0.34 one
 * day ahead, METODIKA §4); AROME has no archive and cannot be checked.
 *
 * `levels` (step 11a) names the pressure levels a deterministic horizon reads the cloud at station
 * height from (until step 16 the mean wind too; that is the cell's 10 m wind now, like the gust). ICON-D2 carries them itself; Open-Meteo's 9 km IFS has none, so that
 * horizon asks the same model's 0.25° product for them (verified live 2026-12-09: ICON-D2 900, 850,
 * 800 and 700 hPa to 48 h; ecmwf_ifs025 925, 850 and 700 hPa; ecmwf_ifs none).
 *
 * `steps` and `levels.stepH` (step 15) say at which step a model itself gives its values, so the chart
 * of a day draws them at that step and leaves the hours in between alone. Open-Meteo answers every hour
 * for every model and fills the gaps itself, and its `temporal_resolution=native` says "hourly" for the
 * 9 km IFS all the way. Checked in the data on 9 Dec 2026: the 9 km IFS is hourly up to 90 hours after
 * its run and three-hourly from there on (past +90 h the visibility runs straight between the
 * three-hourly stamps and the precipitation comes in equal thirds; ECMWF documents the same step for its
 * high-resolution run, and six-hourly only past +144 h, beyond the days the page draws); the 0.25° IFS,
 * where the cloud at station height comes from, is three-hourly from the start (its
 * meta.json: temporal_resolution_seconds 10800). The three-hourly stamps are 00, 03, ... UTC. ICON-D2 is
 * hourly throughout and carries neither.
 */
export const SKI_CONFIG = {
  timezone: "Europe/Vienna",
  /** All four resorts run 09:00-16:00 (official for Bad Kleinkirchheim and Turracher Höhe; bergfex
   * and skiresort for Falkert and Hochrindl). These are the hours of every verdict and of the band in
   * the hourly chart. The lift-hours charts of step 12b read them per resort (liftHoursOf in
   * ski-core.js): a resort may carry its own `liftHours: { open: 8.5, close: 16 }` in local decimal
   * hours, which then moves only its charts, not the verdicts; none does today.
   * Without any hours at all those charts fall back to 08:00-17:00. */
  liftOpenHour: 9,
  liftCloseHour: 16,
  resorts: SKI_RESORTS,
  horizons: {
    now: { days: 1, model: "icon_d2", metaDomain: "dwd_icon_d2", label: "DWD ICON-D2 2,2 km", ensemble: false, levels: { model: null as string | null, hPa: [900, 850, 800, 700] } },
    short: {
      days: 5,
      model: "ecmwf_ifs",
      metaDomain: "ecmwf_ifs",
      label: "ECMWF IFS 9 km",
      ensemble: false,
      /** The model's own time step (modelStepH in ski-core.js): see the note above. */
      steps: { hourlyLeadH: 90, laterH: 3 },
      levels: { model: "ecmwf_ifs025" as string | null, hPa: [925, 850, 700], stepH: 3 },
    },
    long: {
      days: 10,
      model: "ecmwf_ifs025",
      metaDomain: "ecmwf_ifs025_ensemble",
      label: "ECMWF ENS 0,25°",
      ensemble: true,
      /**
       * Not drawn since step 11b: the generator still fetches it for the season log, the open page
       * leaves it out of its refresh (about 2.3 MB saved each time, step 11e).
       */
      logOnly: true,
      /** Control + 50 members, verified live 2026-10-03. */
      expectedMembers: 51,
    },
  },
  rules: {
    /** At or below this station temperature an hour's precipitation counts as snow, above as rain. */
    snowMaxTempC: 1,
    /** Open-Meteo's own snowfall ratio (7 cm of snow = 10 mm of water), so a cold station's snow
     * equals the API's snowfall field. */
    snowCmPerMm: 0.7,
    /** Fresh snow = the top station's snow in these hours before the lifts open plus the lift day. */
    freshSnowHours: 72,
    /** Fresh snow from here on adds the "prašan" tag; it never makes a day worse. */
    powderCm: 10,
    /** Rain at the base during lift hours: from rainBadMm the day is bad, from rainFairMm fair. */
    rainBadMm: 1,
    rainFairMm: 0.2,
    /** Strongest gust at the top during lift hours: above gustBadKmh lifts may stop (bad), above
     * gustFairKmh it is windy (fair). */
    gustBadKmh: 60,
    gustFairKmh: 40,
    /** At least this share of lift hours with the base above softSnowTempC = soft snow (fair). */
    softSnowTempC: 3,
    softSnowShare: 0.5,
    /** Less sunshine than this during lift hours = overcast, poorer visibility (fair). */
    minSunHours: 1,
  },
  /**
   * The weather at a resort's top and base station (step 11a; a middle station too until step 14). These are display choices, not verified
   * thresholds: an hour counts as wet from `precipMinMm` (0.1 mm named two hours of drizzle "rain"); a station is "in cloud" when the model's
   * cloud cover at its height (between pressure levels) reaches `inCloudPct`; otherwise the sky is
   * named from the cell's total cloud cover. A day is named after rain or snow from `wetHours` wet
   * lift hours, after cloud from `fogHours` lift hours in cloud. `currentHours` is how far past the
   * fetch the hourly lines behind "now" reach. The avalanche bulletin's "treeline" is taken as
   * `treelineM` (the Nockberge forest ends at about 1900-2000 m).
   */
  weather: {
    precipMinMm: 0.2,
    inCloudPct: 80,
    sky: { clearPct: 20, partlyPct: 60, cloudyPct: 90 },
    wetHours: 2,
    fogHours: 4,
    currentHours: 12,
    treelineM: 1900,
    /**
     * The visibility at the top station in "Počasie" (step 13, 9 Dec 2026; visibilityAt in the core):
     * poor in cloud, from `heavySnowCmH` of snow an hour (1 mm of water) or under `poorM`; reduced in
     * lighter snow or under `reducedM`; else good. The metres come from the `horizon` whose model has
     * a visibility on Open-Meteo (IFS 9 km; ICON-D2 has none, verified 9 Dec 2026). 1 km and 5 km are
     * the meteorological limits of fog and mist. Display thresholds, not verified against measurements.
     */
    visibility: { horizon: "short", poorM: 1000, reducedM: 5000, heavySnowCmH: 0.7 },
  },
  /** A generator run reuses a snapshot younger than this instead of re-fetching. */
  serverMinRefreshMinutes: 20,
  /** The open page refreshes itself at most this often, and only while it is visible. */
  clientRefreshMinutes: 60,
  /** The calibrated POWDER_SNEH model (src/powder-model.ts, METODIKA §4). */
  powder: POWDER_MODEL,
  /** Calibrated probabilities of the day rules, inversion and snow temperature (src/quality-model.ts, METODIKA §4.5). */
  quality: QUALITY_MODEL,
  /** The snow-cover precondition: ICON-D2 depth at the top station, calibrated against measured depth (src/cover-model.ts, METODIKA §4.7). */
  cover: COVER_MODEL,
  /**
   * The avalanche bulletin (step 9, METODIKA §4.8). Since winter 2025/26 Lawinenwarndienst Kärnten
   * issues it in the Euregio system (avalanche.report / lawinen.report), which publishes every bulletin
   * as CAAML v6 JSON under CC BY 4.0 with CORS open: one file per day and region set, the 17:00 edition
   * covering the next day from 17:00 to 17:00, an 08:00 update replacing the same file. The service's
   * own site has no machine-readable feed. Verified 2026-10-16; the 2025/26 files run 28 Nov - 1 May.
   */
  /**
   * What the resorts themselves report (step 11c, METODIKA §4.10): open lifts and pistes from the
   * interactive piste maps intermaps runs for all four resorts (JSON, CORS open), and the snow depth of
   * the resorts' snow reports from Kärnten Werbung's overview (HTML, no CORS: the generator only).
   * Neither source publishes a licence for reuse; the owner chose them on 9 Dec 2026 with the source
   * named and linked on the page and asked both for consent. Kärnten Werbung gave it by e-mail the
   * same day; intermaps has not answered yet. `enabled: false` takes a source off the page and stops
   * every request to it - the switch for a refusal.
   * Both sources stamp a report with the local time the resort last changed it, not with the time it
   * was last confirmed (9 Dec 2026: Bad Kleinkirchheim's lift status dated the day before while its
   * snow report was from that morning), so an old stamp does not mean a wrong state and the page shows
   * every report with its stamp instead of hiding old ones.
   */
  operations: {
    lifts: {
      enabled: true,
      /** Also fetched by the open page on a refresh (the feed allows any origin). */
      browser: true,
      name: "intermaps",
      home: "https://www.intermaps.com/",
      /** `{id}` is the resort's `operations.intermaps`. */
      url: "https://winter.intermaps.com/{id}/data?lang=de",
      site: "https://winter.intermaps.com/{id}",
    },
    snow: {
      enabled: true,
      name: "Kärnten Werbung",
      url: "https://www.kaernten.at/service/wetter/schneeberichte",
    },
  },
  /**
   * Webcam images (step 11d, METODIKA §4.11). foto-webcam.eu allows embedding the current image of a
   * camera on other pages (each camera's "Webcam-Infos", read 9 Dec 2026 for all six used here) on
   * three conditions the page keeps: a click on the image opens the camera's page, the image is shown
   * in its 16:9 shape, neither stretched nor cropped, and the source www.foto-webcam.eu is named
   * clearly as a clickable link. The images are loaded by the reader's browser straight from the
   * provider; nothing is copied or stored. `enabled: false` takes them off the page.
   */
  webcams: {
    /** Off since step 12c (9 Dec 2026, the owner's decision: the images made the page long); the
     * resorts' "Webkamera" links stay. Switching it on brings the images back as they were. */
    enabled: false,
    provider: { name: "www.foto-webcam.eu", url: "https://www.foto-webcam.eu/" },
    /** `{id}` is the camera's id. */
    page: "https://www.foto-webcam.eu/webcam/{id}/",
    /** `{width}` is one of the widths the provider offers; all are 16:9. */
    image: "https://www.foto-webcam.eu/webcam/{id}/current/{width}.jpg",
    widths: [400, 720],
  },
  avalanche: {
    /** `${base}/${date}/${date}_${set}_${lang}_CAAMLv6.json` */
    base: "https://static.avalanche.report/bulletins",
    set: "AT-02",
    lang: "de",
    /** The bulletin of a date for a reader, in the German interface: `${pageUrl}${date}`. */
    pageUrl: "https://lawinen.report/bulletin/",
    provider: { name: "Lawinenwarndienst Kärnten", url: "https://lawinenwarndienst.ktn.gv.at/" },
    site: { name: "lawinen.report", url: "https://lawinen.report/" },
    licence: "CC BY 4.0",
  },
};

export type SkiConfig = typeof SKI_CONFIG;
