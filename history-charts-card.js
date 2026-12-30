/* History Charts Card 0.1.0-beta.1
 * Day, week, month, year and compare charts for Home Assistant, with the chart types that Domoticz users know.
 * The code is our own: nothing of Domoticz or Highcharts is in it. MIT licence. */

export const VERSION = "0.1.0-beta.1";
const TYPE = "history-charts-card";
const HOUR = 3600000, DAY = 24 * HOUR, FIVE = 300000;
const LOG = 10; // lines before "Show more"
const MAX = 6; // entities

/* ---------- Words ---------- */

const NL = {
  "Day": "Dag", "Week": "Week", "Month": "Maand", "Year": "Jaar", "Compare": "Vergelijk", "Quarter": "Kwartaal",
  "Reset": "Herstel", "Loading…": "Laden…", "Table": "Tabel", "Chart": "Grafiek", "Time": "Tijd",
  "Lowest": "Laagste", "Average": "Gemiddeld", "Highest": "Hoogste", "Total": "Totaal", "Returned": "Teruggeleverd", "Per day": "Per dag",
  "Year before": "Jaar ervoor", "lowest to highest": "laagste tot hoogste", "Today": "Vandaag", "This month": "Deze maand", "This year": "Dit jaar", "Trend": "Trend",
  "Last 24 hours": "Laatste 24 uur", "Last 7 days": "Laatste 7 dagen", "Last month": "Laatste maand", "Last year": "Laatste jaar",
  "Layout": "Indeling", "All charts below each other": "Alle grafieken onder elkaar", "One chart, with buttons": "Eén grafiek, met knoppen", "Only with buttons.": "Alleen bij de indeling met knoppen.",
  "On": "Aan", "{n} times on": "{n} keer aan", "once on": "1 keer aan", "never on": "niet aan", "Log": "Logboek", "Show more": "Meer tonen", "Show less": "Minder tonen",
  "{h} h {m} min": "{h} u {m} min", "{m} min": "{m} min", "{s} s": "{s} s",
  "Choose a sensor or switch in the settings of this card.": "Kies een sensor of schakelaar in de instellingen van deze kaart.",
  "{e} does not exist in Home Assistant.": "{e} bestaat niet in Home Assistant.",
  "{e} has no numbers and cannot be on or off, so there is no chart for it.": "{e} heeft geen getallen en kan niet aan of uit, dus er is geen grafiek voor.",
  "{e} is another kind than the first one. Use a second card for it.": "{e} is een andere soort dan de eerste. Gebruik daarvoor een tweede kaart.",
  "The data could not be loaded.": "De gegevens konden niet worden geladen.",
  "No data in this period.": "Geen gegevens in deze periode.",
  "Home Assistant keeps no long-term data of this sensor, because it has no state class. Only the last 7 days work.": "Home Assistant bewaart van deze sensor geen langetermijngegevens, omdat hij geen state class heeft. Alleen de laatste 7 dagen werken.",
  "Sensors or switches": "Sensoren of schakelaars", "Returned to the grid": "Teruglevering", "Title": "Titel", "Start with": "Begin met", "Height of the chart": "Hoogte van de grafiek", "Group by": "Vergelijk per",
  "All of the same kind: temperature and humidity, meters, or switches.": "Allemaal van dezelfde soort: temperatuur en vocht, meters, of schakelaars.",
  "Only for meters. These bars go down.": "Alleen voor meters. Deze staven gaan naar beneden.",
};
export const words = NL;
const translate = (language, text, values = {}) => ((language || "").startsWith("nl") && NL[text] || text).replace(/\{(\w+)\}/g, (_, k) => values[k]);

/* ---------- Calculations, without a screen ---------- */

const formats = new Map();
const format = (language, options) => {
  const key = language + JSON.stringify(options);
  if (!formats.has(key)) formats.set(key, new Intl.DateTimeFormat(language, options));
  return formats.get(key);
};

/* The clock of the house: year, month, day and so on in its time zone. */
export function parts(ms, zone) {
  const p = {};
  for (const { type, value } of format("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" }).formatToParts(ms)) p[type] = Number(value);
  return p;
}
const offset = (ms, zone) => { const p = parts(ms, zone); return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000; };

/* The moment of a local date. Month and day may run over, like in Date. */
export function local(zone, year, month, day = 1, hour = 0) {
  const utc = Date.UTC(year, month - 1, day, hour), first = utc - offset(utc, zone);
  return utc - offset(first, zone);
}
export const shiftYears = (ms, years, zone) => { const p = parts(ms, zone); return local(zone, p.year + years, p.month, p.day, p.hour); };

/* The first moment that a view shows. */
export function startOf(view, now, zone, kind) {
  const p = parts(now, zone);
  switch (view) {
    case "day": return kind === "counter" ? Math.floor(now / HOUR) * HOUR - 23 * HOUR : now - DAY;
    case "week": return kind === "counter" ? Math.floor(now / HOUR) * HOUR - 167 * HOUR : kind === "measure" ? now - 7 * DAY : local(zone, p.year, p.month, p.day - 6);
    case "month": return local(zone, p.year, p.month, p.day - 30);
    case "year": return local(zone, p.year - 1, p.month, p.day + 1);
    default: return local(zone, 2000, 1);
  }
}

/* All bars of a meter view, also those without data. */
export function buckets(view, from, now, zone) {
  const list = [];
  for (let at = from; at <= now;) {
    list.push(at);
    const p = parts(at, zone);
    at = view === "day" || view === "week" ? at + HOUR : local(zone, p.year, p.month, p.day + 1);
  }
  return list;
}

/* In which bar a moment falls; -1 is before the first. */
export function bucketAt(list, ms) { let i = list.length - 1; while (i >= 0 && list[i] > ms) i--; return i; }

/* Round numbers for the axis. */
export function axis(low, high, zero, count = 4) {
  if (zero) { low = Math.min(0, low); high = Math.max(0, high); }
  if (low === high) { const room = zero ? 1 : Math.abs(low) * 0.05 || 1; high += room; if (!zero || low < 0) low -= room; }
  const rough = (high - low) / count, power = 10 ** Math.floor(Math.log10(rough)), step = [1, 2, 2.5, 5, 10].map(n => n * power).find(n => n >= rough * 0.999);
  const first = Math.floor(low / step + 1e-9), last = Math.ceil(high / step - 1e-9), digits = Math.max(0, -Math.floor(Math.log10(step) + 1e-9)) + (Math.abs(step / power - 2.5) < 0.01 ? 1 : 0);
  return { ticks: Array.from({ length: last - first + 1 }, (_, i) => Number(((first + i) * step).toFixed(10))), digits: Math.min(digits, 6) };
}

/* An axis on the right with as many lines as the one on the left. */
export function matching(low, high, count) {
  if (low === high) { low -= Math.abs(low) * 0.05 || 1; high += Math.abs(high) * 0.05 || 1; }
  const power = 10 ** Math.floor(Math.log10((high - low) / (count - 1)));
  for (const n of [1, 2, 2.5, 5, 10, 20, 25, 50]) {
    const step = n * power, first = Math.floor(low / step + 1e-9);
    if ((first + count - 1) * step >= high - step * 1e-9) return { ticks: Array.from({ length: count }, (_, i) => Number(((first + i) * step).toFixed(10))), digits: Math.min(6, Math.max(0, -Math.floor(Math.log10(step) + 1e-9)) + (n === 2.5 || (n === 25 && power < 1) ? 1 : 0)) };
  }
}

/* The straight line that fits best. */
export function trend(points) {
  if (points.length < 2) return null;
  const n = points.length, mx = points.reduce((a, p) => a + p[0], 0) / n, my = points.reduce((a, p) => a + p[1], 0) / n;
  let up = 0, down = 0; for (const [x, y] of points) { up += (x - mx) * (y - my); down += (x - mx) ** 2; }
  return down ? x => my + (up / down) * (x - mx) : null;
}

/* Moments for the time axis, on whole hours, days or months of the house. */
export function timeTicks(from, to, zone, room) {
  const least = (to - from) / Math.max(1, room), steps = [FIVE, 2 * FIVE, 6 * FIVE, HOUR, 2 * HOUR, 3 * HOUR, 6 * HOUR, 12 * HOUR], list = [];
  const step = steps.find(s => s >= least);
  if (step) {
    const shift = offset(from, zone);
    for (let at = Math.ceil((from + shift) / step) * step; at - shift <= to + 2 * HOUR; at += step) {
      const p = new Date(at), ms = local(zone, p.getUTCFullYear(), p.getUTCMonth() + 1, p.getUTCDate(), p.getUTCHours()) + p.getUTCMinutes() * 60000;
      if (ms >= from && ms <= to && ms !== list.at(-1)) list.push(ms);
    }
    return { unit: "hour", list };
  }
  const p = parts(from, zone), days = [1, 2, 7, 14].find(d => d * DAY >= least);
  if (days) { for (let i = 1, at; (at = local(zone, p.year, p.month, p.day + i)) <= to; i += days) list.push(at); return { unit: "day", list }; }
  const months = [1, 2, 3, 6].find(m => m * 30 * DAY >= least) || 12;
  for (let i = 1, at; (at = local(zone, p.year, p.month + i)) <= to; i += months) list.push(at);
  return { unit: "month", list };
}

/* Monthly numbers to one line per year. Averages count the days of each month. */
export function compare(rows, group, zone, average, now = Date.now()) {
  const years = new Map(), size = { year: 12, quarter: 3, month: 1 }[group], begin = Math.min(...rows.filter(r => r.value != null).map(r => r.start)), today = parts(now, zone);
  for (const { start, value } of rows) {
    if (value == null) continue;
    const p = parts(start + 12 * HOUR, zone), slot = group === "year" ? 0 : group === "quarter" ? Math.floor((p.month - 1) / 3) : p.month - 1, weight = average ? new Date(Date.UTC(p.year, p.month, 0)).getUTCDate() : 1;
    if (!years.has(p.year)) years.set(p.year, new Map());
    const year = years.get(p.year), cell = year.get(slot) || { sum: 0, weight: 0, months: new Set(), cut: false };
    cell.sum += value * weight; cell.weight += weight; cell.months.add(p.month); year.set(slot, cell);
    if (start === begin || (p.year === today.year && p.month === today.month)) cell.cut = true; // the first and the last month are not whole
  }
  return [...years].sort(([a], [b]) => a - b).map(([year, cells]) => ({ year, whole: Array.from({ length: 12 / size }, (_, i) => { const c = cells.get(i); return Boolean(c) && !c.cut && c.months.size === size; }), values: Array.from({ length: 12 / size }, (_, i) => { const c = cells.get(i); return c ? (average ? c.sum / c.weight : c.sum) : null; }) }));
}

const OFF = new Set(["off", "closed", "locked", "idle", "standby", "not_home", "docked", "disarmed", "below_horizon"]);
const NOTHING = new Set(["unavailable", "unknown", "", undefined, null]);
export const active = state => (NOTHING.has(state) ? null : !OFF.has(state));

/* The history of a switch as pieces, one for each change. */
export function pieces(rows, from, to) {
  const list = [];
  for (const { s, lu, lc } of rows || []) {
    const at = Math.max(from, (lc ?? lu) * 1000), last = list.at(-1);
    if (last && last.state === s) continue;
    if (last) last.to = Math.max(last.from, at);
    list.push({ state: s, on: active(s), from: at, to, changed: (lc ?? lu) * 1000 > from });
  }
  return list.filter(p => p.to > p.from);
}

/* How long and how often on, between two moments. */
export function usage(list, from, to) {
  let time = 0, times = 0;
  for (const p of list) if (p.on) { time += Math.max(0, Math.min(to, p.to) - Math.max(from, p.from)); if (p.changed && p.from >= from && p.from < to) times++; }
  return { time, times };
}

const SWITCHES = new Set(["automation", "binary_sensor", "cover", "device_tracker", "fan", "humidifier", "input_boolean", "light", "lock", "media_player", "person", "remote", "schedule", "siren", "sun", "switch", "vacuum", "valve"]);
export function kindOf(id, state, meta) {
  if (SWITCHES.has(id.split(".")[0])) return "switch";
  const { state_class: cls, unit_of_measurement: unit } = state?.attributes || {};
  if (meta?.has_sum || cls === "total" || cls === "total_increasing") return "counter";
  return meta || cls || unit != null || (state && !NOTHING.has(state.state) && Number.isFinite(Number(state.state))) ? "measure" : null;
}

/* ---------- Drawing ---------- */

const SVG = "http://www.w3.org/2000/svg";
/* Makes an element. Text always goes in as text, never as HTML. */
function el(tag, props = {}, ...children) {
  const node = tag.startsWith("svg:") ? document.createElementNS(SVG, tag.slice(4)) : document.createElement(tag);
  for (const [key, value] of Object.entries(props)) if (value != null && value !== false) key.startsWith("on") ? node.addEventListener(key.slice(2), value) : key === "style" ? Object.assign(node.style, value) : node.setAttribute(key, value === true ? "" : value);
  node.append(...children.flat().filter(c => c != null && c !== false));
  return node;
}

const PALETTE = ["#4269d0", "#f4bd4a", "#ff725c", "#6cc5b0", "#a463f2", "#ff8ab7"];
const color = i => `var(--graph-color-${i + 1}, var(--color-${i + 1}, ${PALETTE[i % PALETTE.length]}))`;
const METER = { energy: "var(--energy-grid-consumption-color, #488fc2)", gas: "var(--energy-gas-color, #8e021b)", water: "var(--energy-water-color, #00bcd4)" };
const RETURN = "var(--energy-grid-return-color, #8353d1)";
const TREND = "var(--primary-text-color)", PAST = "var(--secondary-text-color)";
const ACTIVE = "var(--state-active-color, #ffc107)";

const CSS = `
:host { display: block; }
ha-card { height: 100%; box-sizing: border-box; padding: 16px; color: var(--primary-text-color); overflow: visible; }
.head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; }
button { font: inherit; color: inherit; background: none; border: 0; padding: 0; cursor: pointer; text-align: start; }
button:focus-visible, svg:focus-visible { outline: 2px solid var(--primary-color); outline-offset: 2px; border-radius: 6px; }
.title { font-size: var(--ha-font-size-l, 16px); font-weight: var(--ha-font-weight-medium, 500); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.now { font-size: var(--ha-font-size-l, 16px); white-space: nowrap; }
.soft { color: var(--secondary-text-color); font-size: 12px; }
.bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 4px 8px; margin: 0 0 8px; }
.name { font-weight: 500; font-size: 14px; } .tabs { margin-top: 12px; }
.section { margin-top: 16px; padding-top: 12px; border-top: 1px solid var(--divider-color); } .tabs + .section { border: 0; margin-top: 0; padding-top: 4px; }
.tiles { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
.tile { flex: 1 1 90px; text-align: center; padding: 10px 8px; border-radius: 10px; background: var(--secondary-background-color); }
.big { font-size: 20px; font-weight: 500; line-height: 28px; }
.group { display: flex; flex-wrap: wrap; gap: 2px; }
.pill { font-size: 13px; line-height: 20px; padding: 6px 9px; border-radius: 16px; color: var(--secondary-text-color); }
.pill:hover { background: var(--secondary-background-color); }
.pill[aria-pressed=true] { background: var(--primary-color); color: var(--text-primary-color, #fff); }
.small .pill { padding: 4px 8px; font-size: 12px; }
.small .pill[aria-pressed=true] { background: var(--secondary-background-color); color: var(--primary-text-color); }
.body { position: relative; }
.panel + .panel { margin-top: 12px; }
svg { display: block; width: 100%; touch-action: pan-y; user-select: none; -webkit-user-select: none; }
svg text { fill: var(--secondary-text-color); font-size: 11px; font-variant-numeric: tabular-nums; }
.grid { stroke: var(--divider-color); stroke-width: 1; }
.zero { stroke: var(--secondary-text-color); stroke-width: 1; opacity: .6; }
.cross { stroke: var(--secondary-text-color); stroke-width: 1; }
.cross.wide { stroke: none; fill: var(--secondary-text-color); opacity: .12; }
.dot { stroke: var(--ha-card-background, var(--card-background-color, #fff)); stroke-width: 2; }
.legend { display: flex; flex-wrap: wrap; gap: 4px 14px; margin-top: 6px; }
.legend button, .legend span.item { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; min-height: 24px; }
.legend button[aria-pressed=false] { opacity: .45; }
.key { display: inline-block; width: 12px; height: 10px; border-radius: 3px; flex: none; }
.key.line { height: 0; border-radius: 0; border-top: 2px solid; background: none !important; }
.key.dash { border-top-style: dashed; }
.facts { display: flex; flex-wrap: wrap; gap: 4px 20px; margin-top: 8px; }
.facts b { font-weight: 500; color: var(--primary-text-color); font-size: 14px; margin-inline-start: 4px; }
.tip { position: absolute; z-index: 5; pointer-events: none; background: var(--ha-card-background, var(--card-background-color, #fff)); border: 1px solid var(--divider-color); border-radius: 8px; box-shadow: 0 2px 8px rgba(0,0,0,.25); padding: 8px 10px; font-size: 12px; max-width: 240px; }
.tip div { display: flex; align-items: center; gap: 6px; line-height: 18px; }
.tip b { font-weight: 500; font-size: 13px; }
.note { margin: 12px 0 0; padding: 10px 12px; border-radius: 8px; background: var(--secondary-background-color); font-size: 13px; line-height: 18px; }
.empty { display: grid; place-items: center; min-height: 120px; }
.scroll { max-height: 320px; overflow: auto; }
table { border-collapse: collapse; width: 100%; font-size: 12px; font-variant-numeric: tabular-nums; }
th, td { text-align: end; padding: 5px 6px; border-bottom: 1px solid var(--divider-color); }
th { font-weight: 500; } th:first-child, td:first-child { text-align: start; }
.log { margin-top: 16px; padding-top: 12px; border-top: 1px solid var(--divider-color); } .log td { white-space: nowrap; } .log td:nth-child(2) { white-space: normal; width: 100%; } .log td:first-child { padding-inline-start: 0; } .log td:nth-child(2) { text-align: start; }
.spot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-inline-end: 6px; background: var(--disabled-color, #bdbdbd); }
`;

const VIEWS = [["day", "Day"], ["week", "Week"], ["month", "Month"], ["year", "Year"], ["compare", "Compare"]];
const TITLES = { day: "Last 24 hours", week: "Last 7 days", month: "Last month", year: "Last year", compare: "Compare" };
const GROUPS = [["month", "Month"], ["quarter", "Quarter"], ["year", "Year"]];
const NO_LONG = "Home Assistant keeps no long-term data of this sensor, because it has no state class. Only the last 7 days work.";
const Base = globalThis.HTMLElement ?? class {};

export class HistoryChartsCard extends Base {
  constructor() {
    super();
    this.attachShadow({ mode: "open" }).append(el("style", {}, CSS)); // the style first: without it the card has no width
    this.run = 0; this.sections = [];
  }

  static getConfigForm() {
    const t = text => translate(document.documentElement.lang || navigator.language, text), entity = extra => ({ entity: { multiple: true, ...extra } });
    const label = { entities: "Sensors or switches", return_entities: "Returned to the grid", title: "Title", layout: "Layout", default_view: "Start with", height: "Height of the chart", compare_by: "Group by" };
    const help = { entities: "All of the same kind: temperature and humidity, meters, or switches.", return_entities: "Only for meters. These bars go down.", default_view: "Only with buttons." };
    const choice = options => ({ select: { mode: "dropdown", options: options.map(([value, text]) => ({ value, label: t(text) })) } });
    return {
      schema: [
        { name: "entities", required: true, selector: entity({ filter: [...SWITCHES, "sensor", "number", "input_number", "counter"].map(domain => ({ domain })) }) },
        { name: "return_entities", selector: entity({ filter: [{ domain: "sensor" }] }) },
        { name: "title", selector: { text: {} } },
        { name: "layout", selector: choice([["all", "All charts below each other"], ["tabs", "One chart, with buttons"]]) },
        { type: "grid", name: "", schema: [{ name: "default_view", selector: choice(VIEWS) }, { name: "compare_by", selector: choice(GROUPS) }] },
        { name: "height", selector: { number: { min: 120, max: 600, step: 10, mode: "slider", unit_of_measurement: "px" } } },
      ],
      computeLabel: field => (label[field.name] ? t(label[field.name]) : undefined),
      computeHelper: field => (help[field.name] ? t(help[field.name]) : undefined),
      assertConfig: config => { if ([...[config.entities || []].flat(), ...[config.return_entities || []].flat()].some(e => typeof e !== "string")) throw new Error("Names and colours per entity are set in YAML."); },
    };
  }

  static getStubConfig(hass) {
    const of = cls => Object.values(hass.states).find(s => s.attributes.device_class === cls && s.attributes.state_class)?.entity_id;
    return { entities: [of("temperature") || of("energy") || of("power")].filter(Boolean) };
  }

  setConfig(config) {
    const list = value => [value ?? []].flat().map(e => (typeof e === "string" ? { entity: e } : e)), known = VIEWS.map(([v]) => v);
    const entities = [...list(config.entity), ...list(config.entities)], back = list(config.return_entities), views = [config.views ?? []].flat();
    for (const e of [...entities, ...back]) if (!e || typeof e.entity !== "string" || !e.entity.includes(".")) throw new Error("Every entity needs an id, like sensor.living_room_temperature");
    if (entities.length + back.length > MAX) throw new Error(`Use at most ${MAX} entities in one card`);
    if (config.layout && !["all", "tabs"].includes(config.layout)) throw new Error("layout can be: all, tabs");
    if (config.default_view && !known.includes(config.default_view)) throw new Error(`default_view can be: ${known.join(", ")}`);
    if (views.some(v => !known.includes(v))) throw new Error(`views can have: ${known.join(", ")}`);
    if (config.compare_by && !GROUPS.some(([g]) => g === config.compare_by)) throw new Error("compare_by can be: month, quarter, year");
    if (config.height != null && !(Number(config.height) >= 80 && Number(config.height) <= 1000)) throw new Error("height is a number of pixels between 80 and 1000");
    Object.assign(this, { config, entities, back, choice: views, tabs: config.layout === "tabs", view: config.default_view || views[0] || "day", meta: null, kind: null, error: null, more: false, tiles: null, sections: [] });
    this.run++;
    if (this.hass_) this.load();
  }

  set hass(hass) {
    const old = this.hass_; this.hass_ = hass;
    if (!this.entities) return;
    if (!old || !this.asked) { if (this.isConnected) this.load(); return; }
    const changed = [...this.entities, ...this.back].some(e => old.states[e.entity] !== hass.states[e.entity]);
    if (old.connected === false && hass.connected) this.load();
    else if (changed && (this.kind === "switch" || Date.now() - this.asked > FIVE)) this.load();
    else if (changed) this.paintHead();
    else if (old.locale !== hass.locale || old.language !== hass.language) this.load();
  }
  get hass() { return this.hass_; }

  connectedCallback() {
    this.sizes = new ResizeObserver(([entry]) => { const width = Math.floor(entry.contentRect.width); if (width && width !== this.width) { this.width = width; this.paint(); } });
    this.sizes.observe(this);
    this.timer = setInterval(() => { if (!document.hidden && this.hass_) this.load(); }, FIVE);
    if (this.hass_ && this.entities) this.load();
  }
  disconnectedCallback() { this.sizes?.disconnect(); clearInterval(this.timer); }
  getCardSize() { return this.tabs ? 6 : 18; }
  getGridOptions() { return { columns: this.tabs ? 12 : "full", min_columns: 6, rows: "auto" }; }

  /* ---------- Small helpers ---------- */

  get language() { return this.hass_?.locale?.language || this.hass_?.language || "en"; }
  get zone() { return this.hass_?.config?.time_zone || "UTC"; }
  get ids() { return this.entities.map(e => e.entity); }
  t(text, values) { return translate(this.language, text, values); }
  name(e) { return e.name || this.hass_.states[e.entity]?.attributes.friendly_name || e.entity; }
  unit(id) { return this.hass_.states[id]?.attributes.unit_of_measurement ?? this.meta?.[id]?.display_unit_of_measurement ?? this.meta?.[id]?.statistics_unit_of_measurement ?? ""; }
  number(value, digits) {
    const how = { comma_decimal: "en-US", decimal_comma: "de", space_comma: "fr" }[this.hass_.locale?.number_format] || this.language;
    return value.toLocaleString(how, { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: this.hass_.locale?.number_format !== "none" });
  }
  value(value, unit, digits) { return value == null ? "–" : `${this.number(value, digits)}${unit ? (unit === "%" ? "%" : ` ${unit}`) : ""}`; }
  digits(values) { const real = values.filter(v => v != null), top = real.reduce((a, b) => Math.max(a, Math.abs(b)), 0); return top >= 1000 || real.every(v => Math.abs(v - Math.round(v)) < 1e-6) ? 0 : top >= 10 ? 1 : top >= 1 ? 2 : 3; }
  date(ms, options) { const hours = { 12: { hour12: true }, 24: { hourCycle: "h23" } }[this.hass_.locale?.time_format] || {}; return format(this.language, { timeZone: this.zone, ...options, ...(options.hour ? hours : {}) }).format(ms); }
  clock(ms) { return this.date(ms, { hour: "2-digit", minute: "2-digit" }); }
  lasts(ms) { const s = Math.round(ms / 1000), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return h ? this.t("{h} h {m} min", { h, m }) : m ? this.t("{m} min", { m }) : this.t("{s} s", { s }); }
  tick(ms, unit) {
    const p = parts(ms, this.zone);
    if (unit === "hour") return p.hour === 0 && p.minute === 0 ? this.date(ms, { weekday: "short", day: "numeric" }) : this.clock(ms);
    return this.date(ms, unit === "day" ? { day: "numeric", month: "short" } : p.month === 1 ? { month: "short", year: "numeric" } : { month: "short" });
  }
  meterColor(id) { return METER[this.hass_.states[id]?.attributes.device_class] || color(0); }
  stateText(id, state) { const obj = this.hass_.states[id]; try { return (obj && this.hass_.formatEntityState?.(obj, state)) || state; } catch { return state; } }

  /* ---------- Data ---------- */

  get views() {
    const fits = VIEWS.map(([v]) => v).filter(v => this.kind !== "switch" || v === "day" || v === "week");
    if (this.choice.length) return fits.filter(v => this.choice.includes(v));
    return this.tabs || this.kind === "switch" ? fits : fits.filter(v => v !== "day"); // the last 7 days hold the last 24 hours too
  }

  async load() {
    if (!this.hass_) return;
    const run = ++this.run, now = Date.now(); this.asked = now; this.busy = true; this.error = null;
    if (!this.entities.length) this.error = this.t("Choose a sensor or switch in the settings of this card.");
    try {
      const all = [...this.ids, ...this.back.map(e => e.entity)];
      if (!this.meta && all.length) {
        const found = await this.hass_.callWS({ type: "recorder/get_statistics_metadata", statistic_ids: all });
        if (run !== this.run) return;
        this.meta = Object.fromEntries(found.map(m => [m.statistic_id, m]));
      }
      this.error ||= this.check(all);
    } catch (error) { if (run !== this.run) return; console.warn(TYPE, error); this.error = this.t("The data could not be loaded."); this.asked = 0; }
    if (this.error) { this.busy = false; this.sections = []; this.paint(); return; }
    const views = this.views; if (!views.includes(this.view)) this.view = views[0];
    const wanted = this.tabs ? [this.view].filter(Boolean) : views;
    if (this.sections.map(s => s.view).join() !== wanted.join()) { this.sections = wanted.map(v => new Section(this, v)); this.paint(); }
    await Promise.all([this.kind === "counter" ? this.loadTiles(now, run) : null, ...this.sections.map(s => s.load(now))]);
    if (run !== this.run) return;
    this.busy = false; this.paint();
  }

  check(all) {
    this.kind = null;
    for (const id of all) {
      const state = this.hass_.states[id], meta = this.meta[id];
      if (!state && !meta) return this.t("{e} does not exist in Home Assistant.", { e: id });
      const kind = kindOf(id, state, meta);
      if (!kind) return this.t("{e} has no numbers and cannot be on or off, so there is no chart for it.", { e: id });
      this.kind ??= kind;
      if (kind !== this.kind || (kind === "counter" && this.unit(id) !== this.unit(all[0]))) return this.t("{e} is another kind than the first one. Use a second card for it.", { e: id });
    }
    if (this.back.length && this.kind !== "counter") return this.t("{e} is another kind than the first one. Use a second card for it.", { e: this.back[0].entity });
    return null;
  }

  stats(ids, period, types, from, to) {
    ids = ids.filter(id => this.meta[id]);
    return ids.length ? this.hass_.callWS({ type: "recorder/statistics_during_period", start_time: new Date(from).toISOString(), ...(to ? { end_time: new Date(to).toISOString() } : {}), statistic_ids: ids, period, types }) : {};
  }
  history(ids, from, to) {
    return ids.length ? this.hass_.callWS({ type: "history/history_during_period", start_time: new Date(from).toISOString(), end_time: new Date(to).toISOString(), entity_ids: ids, minimal_response: true, no_attributes: true, significant_changes_only: false }) : {};
  }
  /* What a meter did in the hour that is not finished yet. */
  async fresh(ids, now) {
    const rows = await this.stats(ids, "5minute", ["change"], Math.floor(now / HOUR) * HOUR);
    return id => (rows[id] || []).reduce((sum, r) => sum + (r.change || 0), 0);
  }

  /* Today, this month and this year. */
  async loadTiles(now, run) {
    const back = this.back.map(e => e.entity), all = [...this.ids, ...back], p = parts(now, this.zone);
    try {
      const [rows, recent] = await Promise.all([this.stats(all, "day", ["change"], local(this.zone, p.year, 1)), this.fresh(all, now)]);
      if (run !== this.run) return;
      const sum = (ids, from) => { const v = ids.flatMap(id => (rows[id] || []).filter(r => r.start >= from && r.change != null).map(r => r.change).concat(recent(id) || [])); return v.length ? v.reduce((a, b) => a + b, 0) : null; };
      this.tiles = [["Today", local(this.zone, p.year, p.month, p.day)], ["This month", local(this.zone, p.year, p.month)], ["This year", local(this.zone, p.year, 1)]].map(([text, from]) => ({ text, used: sum(this.ids, from), back: back.length ? sum(back, from) : null }));
    } catch (error) { console.warn(TYPE, error); }
  }

  /* ---------- Screen ---------- */

  paint() {
    if (!this.width || !this.hass_ || !this.config) return;
    const focus = this.shadowRoot.activeElement?.dataset?.key, card = el("ha-card"), t = (...a) => this.t(...a);
    this.headNode = el("div", { class: "head" }); this.tilesNode = el("div", { class: "tiles" }); card.append(this.headNode);
    if (this.error) card.append(el("p", { class: "note", role: "alert" }, this.error));
    else {
      if (this.tiles) {
        const unit = this.unit(this.ids[0]);
        card.append(el("div", { class: "tiles" }, this.tiles.map(x => el("div", { class: "tile" }, el("div", { class: "soft" }, t(x.text)), el("div", { class: "big" }, this.value(x.used, unit, this.digits([x.used]))), x.back == null ? null : el("div", { class: "soft" }, `${t("Returned")} ${this.value(x.back, unit, this.digits([x.back]))}`)))));
      }
      if (this.tabs && this.kind) card.append(el("div", { class: "group tabs", role: "group" }, VIEWS.filter(([v]) => this.views.includes(v)).map(([v, text]) => pill(v, t(text), this.view === v, () => { this.view = v; this.load(); }))));
      if (!this.sections.length) card.append(el("div", { class: "empty soft" }, t("Loading…")));
      for (const s of this.sections) { s.paint(); card.append(s.node); }
      for (const note of new Set(this.sections.map(s => s.data?.note).filter(Boolean))) card.append(el("p", { class: "note" }, note));
      const log = this.kind === "switch" && this.sections.at(-1)?.data?.log; if (log?.length) card.append(this.logNode(log));
    }
    this.shadowRoot.replaceChildren(el("style", {}, CSS), card);
    this.paintHead();
    for (const s of this.sections) s.paintHover();
    if (focus) [...this.shadowRoot.querySelectorAll("[data-key]")].find(n => n.dataset.key === focus)?.focus({ preventScroll: true });
  }

  paintHead() {
    if (!this.headNode) return;
    const first = this.entities[0], show = (this.kind === "counter" ? [] : this.entities.slice(0, 2)).map(e => this.hass_.states[e.entity]).filter(Boolean);
    this.headNode.replaceChildren(
      el("button", { class: "title", type: "button", "data-key": "title", onclick: () => first && this.dispatchEvent(new CustomEvent("hass-more-info", { bubbles: true, composed: true, detail: { entityId: first.entity } })) }, this.config.title || (first ? this.name(first) : "")),
      el("span", { class: "now" }, show.map(s => this.hass_.formatEntityState?.(s) ?? `${s.state} ${s.attributes.unit_of_measurement ?? ""}`).join(" · ")));
  }

  logNode(log) {
    return el("div", { class: "log" }, el("div", { class: "name" }, this.t("Log")), el("div", { class: "scroll", tabindex: "0" }, el("table", {}, el("tbody", {}, log.slice(0, this.more ? 200 : LOG).map(p => el("tr", {},
      el("td", {}, this.date(p.from, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit" })),
      el("td", {}, el("i", { class: "spot", style: p.on ? { background: p.e.color || ACTIVE } : {} }), `${this.entities.length > 1 ? `${this.name(p.e)}: ` : ""}${this.stateText(p.e.entity, p.state)}`), el("td", {}, this.lasts(p.to - p.from))))))),
      log.length > LOG ? pill("more", this.t(this.more ? "Show less" : "Show more"), false, () => { this.more = !this.more; this.paint(); }) : null);
  }
}

const pill = (key, text, on, click) => el("button", { class: "pill", type: "button", "data-key": key, "aria-pressed": String(on), onclick: click }, text);

/* One chart of the card, with its own period, zoom and legend. */
class Section {
  constructor(card, view) {
    Object.assign(this, { card, view, group: card.config.compare_by || "month", zoom: null, hover: null, table: false, data: null, error: null, run: 0, drawn: [], choice: new Map() });
    this.node = el("section", { class: "section", "data-view": view });
  }
  t(...a) { return this.card.t(...a); }

  async load(now = Date.now()) {
    const run = ++this.run;
    try { const data = await this[this.card.kind](now); if (run !== this.run) return; this.data = data; this.error = null; }
    catch (error) { if (run !== this.run) return; console.warn(TYPE, error); this.error = this.t("The data could not be loaded."); this.card.asked = 0; }
  }

  /* Temperature, humidity, power and everything else that goes up and down. */
  async measure(now) {
    const { card, view } = this, { zone, ids, meta } = card, from = startOf(view, now, zone, "measure"), loose = ids.filter(id => !meta[id]), long = ["month", "year", "compare"].includes(view);
    const note = long && loose.length ? this.t(NO_LONG) : null, list = card.entities.map((e, i) => ({ ...e, color: e.color || color(i), unit: card.unit(e.entity) })), units = [...new Set(list.map(e => e.unit))];
    if (view === "compare") {
      const rows = await card.stats(ids, "month", ["mean"], from);
      return { note, panels: units.map(unit => { const first = list.find(e => e.unit === unit && rows[e.entity]) || list.find(e => e.unit === unit); return { units: [unit], ...this.years(card.name(first), compare((rows[first.entity] || []).map(r => ({ start: r.start, value: r.mean })), this.group, zone, true, now), true) }; }) };
    }
    // Two units share a chart, the second one on the right. More units get a chart each.
    const groups = units.length === 2 ? [units] : units.map(u => [u]), period = long ? "day" : "5minute", size = long ? DAY : FIVE, one = list.filter(e => e.unit === units[0]).length === 1 || units.length > 2;
    const [rows, raw, before] = await Promise.all([card.stats(ids, period, ["mean", "min", "max"], from), long ? {} : card.history(loose, from, now), long && one ? card.stats(ids, "day", ["mean"], shiftYears(from, -1, zone), shiftYears(now, -1, zone)) : {}]);
    return { note, panels: groups.map(group => {
      const series = [];
      for (const e of list.filter(e => group.includes(e.unit))) {
        const id = e.entity, side = group.indexOf(e.unit), base = { id, name: card.name(e), color: e.color, axis: side, type: "line" }, state = card.hass.states[id], live = !long && state && !NOTHING.has(state.state) && Number.isFinite(Number(state.state)) ? Number(state.state) : null;
        const main = !side && list.filter(x => x.unit === e.unit).length === 1; // only then a range, a trend and last year
        let points = [];
        if (raw[id]) {
          points = raw[id].map(r => [Math.max(from, r.lu * 1000), NOTHING.has(r.s) || !Number.isFinite(Number(r.s)) ? null : Number(r.s)]);
          if (points.length) points.push([now, points.at(-1)[1]]);
          series.push({ ...base, step: true, points });
        } else {
          const band = [];
          for (const r of rows[id] || []) {
            const at = r.start + (long ? 0 : size / 2);
            if (points.length && at - points.at(-1)[0] > size * 2.5) { points.push([at - size, null]); band.push([at - size, null, null]); }
            points.push([at, r.mean ?? null]); band.push([at, r.min ?? null, r.max ?? null]);
          }
          if (live != null && points.length && now - points.at(-1)[0] < size * 2.5) points.push([now, live]);
          if (main && long) series.push({ ...base, id: `${id} band`, name: this.t("lowest to highest"), type: "band", points: band });
          series.push({ ...base, points });
        }
        if (main && points.length > 2) series.push({ ...base, id: `${id} trend`, name: this.t("Trend"), color: TREND, dash: true, off: true, trend: id, points: [] });
        const past = main ? (before[id] || []).map(r => [shiftYears(r.start, 1, zone), r.mean ?? null]).filter(p => p[0] >= from && p[0] <= now) : [];
        if (past.length) series.push({ ...base, id: `${id} before`, name: this.t("Year before"), color: PAST, dash: true, off: true, points: past });
      }
      return { units: group, time: [from, now], series };
    }) };
  }

  /* Meters: electricity, gas, water, hours and other counters. */
  async counter(now) {
    const { card, view } = this, { zone, ids } = card, back = card.back.map(e => e.entity), all = [...new Set([...ids, ...back])], unit = card.unit(ids[0]), from = startOf(view, now, zone, "counter");
    const long = view === "month" || view === "year", period = { day: "hour", week: "hour", compare: "month" }[view] || "day", main = card.entities[0], paint = main.color || card.meterColor(ids[0]);
    const [rows, recent, before] = await Promise.all([card.stats(all, period, ["change"], from), card.fresh(all, now), long ? card.stats(ids, "day", ["change"], shiftYears(from, -1, zone), shiftYears(now, -1, zone)) : {}]);
    const note = all.some(id => !card.meta[id]) ? this.t(NO_LONG).split(". ")[0] + "." : null;
    if (view === "compare") {
      const p = parts(now, zone), months = ids.flatMap(id => (rows[id] || []).map(r => ({ start: r.start, value: r.change })).concat(recent(id) ? [{ start: local(zone, p.year, p.month), value: recent(id) }] : []));
      return { note, panels: [{ units: [unit], ...this.years(ids.length > 1 ? this.t("Total") : null, compare(months, this.group, zone, false, now), false) }] };
    }
    const slots = buckets(view, from, now, zone), fill = (id, sign) => { const v = slots.map(() => null); for (const r of rows[id] || []) { const i = bucketAt(slots, r.start); if (i >= 0 && r.change != null) v[i] = (v[i] || 0) + sign * r.change; } if (recent(id)) v[v.length - 1] = (v.at(-1) || 0) + sign * recent(id); return v; };
    const shade = (e, i) => (e.color ? 1 : [1, 0.55, 0.3][Math.min(i, 2)]);
    const series = [
      ...card.entities.map((e, i) => ({ id: e.entity, name: card.name(e), color: e.color || paint, opacity: shade(e, i), type: "bar", values: fill(e.entity, 1) })),
      ...card.back.map((e, i) => ({ id: `${e.entity} back`, name: card.name(e), color: e.color || RETURN, opacity: shade(e, i), type: "bar", back: true, values: fill(e.entity, -1) })),
    ];
    if (long) {
      series.push({ id: "trend", name: this.t("Trend"), color: TREND, type: "line", dash: true, off: true, trend: true, values: slots.map(() => null) });
      const past = slots.map(() => null);
      for (const id of ids) for (const r of before[id] || []) { const i = bucketAt(slots, shiftYears(r.start, 1, zone)); if (i >= 0 && r.change != null) past[i] = (past[i] || 0) + r.change; }
      if (past.some(v => v != null)) series.push({ id: "before", name: this.t("Year before"), color: PAST, type: "line", dash: true, off: true, values: past });
    }
    return { note, panels: [{ units: [unit], zero: true, series, slots, time: [from, now] }] };
  }

  /* A colour per year, that stays the same when a new year starts. */
  years(title, list, average) {
    const { group, card } = this, all = list.flatMap(y => y.values).filter(v => v != null), names = group === "quarter" ? ["Q1", "Q2", "Q3", "Q4"] : Array.from({ length: 12 }, (_, i) => local(card.zone, 2001, i + 1, 15));
    const flat = average && all.length && Math.min(...all) > Math.max(...all) * 0.9, type = flat ? "line" : "bar", paint = y => color(y.year % PALETTE.length); // air pressure as bars from zero says nothing
    if (group === "year") return { title, zero: !flat, percent: !average, change: true, labels: list.map(y => String(y.year)), names: list.map(y => String(y.year)), series: list.length ? [{ id: "years", name: title || this.t("Total"), color: color(0), colors: list.map(paint), type, marks: true, values: list.map(y => y.values[0]), whole: list.map(y => y.whole[0]) }] : [] };
    const label = how => (group === "month" ? names.map(ms => card.date(ms, { month: how })) : names);
    return { title, zero: !flat, percent: !average, side: true, labels: label("short"), names: label("long"), series: list.slice(-6).map(y => ({ id: String(y.year), name: String(y.year), color: paint(y), type, marks: true, values: y.values, whole: y.whole })) };
  }

  /* Lamps, switches, doors: when they were on. */
  async switch(now) {
    const { card, view } = this, { zone, ids } = card, from = startOf(view, now, zone, "switch"), rows = await card.history(ids, from, now), days = view === "week" && ids.length === 1;
    const lists = card.entities.map(e => ({ e, list: pieces(rows[e.entity], from, now) })), p = parts(from, zone), out = [];
    if (days) for (let i = 0; i < 7; i++) { const start = local(zone, p.year, p.month, p.day + i); out.unshift({ name: card.date(start + HOUR, { weekday: "short", day: "numeric" }), from: start, to: local(zone, p.year, p.month, p.day + i + 1), list: lists[0].list, color: lists[0].e.color, id: ids[0] }); }
    else for (const { e, list } of lists) out.push({ name: card.name(e), from, to: now, list, color: e.color, id: e.entity });
    return { rows: out, days, any: lists.some(l => l.list.length), log: lists.flatMap(({ e, list }) => list.filter(x => x.changed).map(x => ({ ...x, e }))).sort((a, b) => b.from - a.from) };
  }

  /* ---------- Screen ---------- */

  paint() {
    const { card, view, data, zoom } = this, t = (...a) => this.t(...a), again = change => () => { change(); this.hover = null; this.redraw(); }, extra = [], key = text => `${view} ${text}`;
    const time = data?.panels?.[0]?.time;
    if (view === "compare") for (const [g, text] of GROUPS) extra.push(pill(key(`by ${g}`), t(text), this.group === g, async () => { this.group = g; this.hover = null; await this.load(); this.redraw(); }));
    if (time) {
      const nl = card.language.startsWith("nl"), h = nl ? "u" : "h", m = nl ? "mnd" : "m", p = parts(time[1], card.zone), bars = card.kind === "counter";
      const back = { day: bars ? [[6, "h"], [12, "h"]] : [[1, "h"], [3, "h"], [6, "h"]], week: [...(bars ? [] : [[1, "h"], [3, "h"]]), [1, "d"], [3, "d"], [0, "today"]], month: [[1, "w"]], year: [[1, "w"], [2, "w"], [1, "m"], [3, "m"]] }[view];
      for (const [n, unit] of back) {
        const from = Math.max(time[0], unit === "h" ? time[1] - n * HOUR : unit === "today" ? local(card.zone, p.year, p.month, p.day) : unit === "m" ? local(card.zone, p.year, p.month - n, p.day) : unit === "d" ? time[1] - n * DAY : local(card.zone, p.year, p.month, p.day - n * 7 + 1));
        extra.push(pill(key(`zoom ${n}${unit}`), unit === "today" ? t("Today") : `${n}${{ h, d: "d", w: "w", m }[unit]}`, zoom?.[0] === from && zoom?.[1] === time[1], again(() => { this.zoom = [from, time[1]]; })));
      }
    }
    if (zoom) extra.push(pill(key("reset"), t("Reset"), false, again(() => { this.zoom = null; })));
    if (data?.panels) extra.push(pill(key("table"), t(this.table ? "Chart" : "Table"), false, again(() => { this.table = !this.table; })));
    this.body = el("div", { class: "body" }); this.drawn = [];
    this.node.replaceChildren(el("div", { class: "bar" }, el("div", { class: "name" }, card.tabs ? "" : t(TITLES[view])), el("div", { class: "group small", role: "group" }, extra)), this.body);
    if (this.error) this.body.append(el("p", { class: "note", role: "alert" }, this.error));
    if (data?.panels) for (const panel of data.panels) { const part = this.cut(panel); this.body.append(this.table ? this.tableNode(part) : this.panelNode(part)); }
    else if (data?.rows) this.body.append(this.switchNode(data));
    else if (!this.error) this.body.append(el("div", { class: "empty soft" }, t("Loading…")));
    this.tip = el("div", { class: "tip", hidden: true, role: "status" }); this.body.append(this.tip);
  }
  redraw() { const focus = this.card.shadowRoot.activeElement?.dataset?.key; this.paint(); this.paintHover(); if (focus) [...this.node.querySelectorAll("[data-key]")].find(n => n.dataset.key === focus)?.focus({ preventScroll: true }); }

  shown(panel) { return panel.series.filter(s => this.choice.get(s.id) ?? !s.off); }

  /* The part of the panel that the zoom shows, with the trend of that part. */
  cut(panel) {
    if (!panel.time) return panel;
    const [from, to] = this.zoom || panel.time;
    if (!panel.slots) {
      const series = panel.series.map(s => ({ ...s, points: s.points.filter((p, i, all) => (p[0] >= from && p[0] <= to) || (all[i + 1]?.[0] >= from && p[0] < from) || (all[i - 1]?.[0] <= to && p[0] > to)) }));
      for (const s of series) if (s.trend) { const own = series.find(x => x.id === s.trend).points.filter(p => p[0] >= from && p[0] <= to && p[1] != null), f = trend(own); s.points = f ? [own[0][0], own.at(-1)[0]].map(ms => [ms, f(ms)]) : []; }
      return { ...panel, time: [from, to], series };
    }
    const first = Math.max(0, bucketAt(panel.slots, from + 1)), last = bucketAt(panel.slots, to), slots = panel.slots.slice(first, last + 1), series = panel.series.map(s => ({ ...s, values: s.values.slice(first, last + 1) }));
    const { card, view } = this, name = ms => (view === "day" || view === "week" ? `${card.date(ms, { weekday: "short", day: "numeric", month: "short" })}, ${card.clock(ms)} – ${card.clock(ms + HOUR)}` : card.date(ms + 12 * HOUR, { weekday: "long", day: "numeric", month: "long", year: "numeric" }));
    const used = slots.map((_, i) => series.filter(s => s.type === "bar" && !s.back).reduce((sum, s) => (s.values[i] == null ? sum : (sum || 0) + s.values[i]), null)), given = series.filter(s => s.back).flatMap(s => s.values).reduce((a, b) => a - (b || 0), 0), filled = used.filter(v => v != null);
    for (const s of series) if (s.trend) { const f = trend(used.map((v, i) => [i, v]).filter(p => p[1] != null)); s.values = slots.map((_, i) => (f ? f(i) : null)); }
    const total = filled.reduce((a, b) => a + b, 0);
    return { ...panel, time: [from, to], slots, series, names: slots.map(name), facts: filled.length ? [["Total", total], ...(series.some(s => s.back) ? [["Returned", given]] : []), ...(view === "month" || view === "year" ? [["Per day", total / filled.length]] : [])] : [] };
  }

  /* Lowest, average and highest of what is visible. */
  facts(panel) {
    if (panel.facts || panel.labels) return panel.facts || [];
    const [from, to] = panel.time, inside = s => s.points.filter(p => p[0] >= from && p[0] <= to), out = [];
    for (const line of panel.series.filter(s => s.type === "line" && !s.dash)) {
      const p = inside(line), v = p.map(x => x[1]).filter(x => x != null); if (!v.length || panel.series.filter(s => s.type === "line" && !s.dash && s.axis === line.axis).length > 1) continue;
      const band = panel.series.find(s => s.id === `${line.id} band`), b = band ? inside(band).filter(x => x[1] != null && x[2] != null) : [];
      let sum = 0, time = 0; for (let i = 0; i < p.length - 1; i++) if (p[i][1] != null) { const d = p[i + 1][0] - p[i][0]; sum += p[i][1] * d; time += d; } // a value counts for as long as it lasts
      const list = [["Lowest", [...v, ...b.map(x => x[1])].reduce((a, c) => Math.min(a, c))], ["Average", time ? sum / time : v[0]], ["Highest", [...v, ...b.map(x => x[2])].reduce((a, c) => Math.max(a, c))]], digits = this.card.digits(list.map(f => f[1]));
      out.push(...list.map(([text, value]) => [text, value, panel.units[line.axis], digits]));
    }
    return out;
  }

  panelNode(panel) {
    const { card } = this, W = card.width - 34, H = Number(card.config.height) || 220, box = el("div", { class: "panel" }), series = this.shown(panel), { slots, labels, units } = panel, bars = series.filter(s => s.type === "bar"), lines = series.filter(s => s.type !== "bar");
    if (panel.title) box.append(el("div", { class: "soft" }, panel.title));
    if (!panel.series.some(s => (s.values || s.points.map(p => p[1])).some(v => v != null))) { box.append(el("div", { class: "empty soft" }, this.t("No data in this period."))); return box; }
    const count = slots?.length ?? labels?.length;
    const numbers = side => {
      const out = [];
      if (count == null) for (const s of series) { if (s.axis === side) for (const p of s.points) for (const v of p.slice(1)) out.push(v); }
      else if (panel.side || !panel.zero) for (const s of series) out.push(...s.values);
      else for (let i = 0; i < count; i++) { let up = 0, down = 0; for (const s of series) { const v = s.values[i]; if (s.type === "line") out.push(v); else if (v > 0) up += v; else down += v || 0; } out.push(up, down); }
      const real = out.filter(v => v != null && Number.isFinite(v)); return real.length ? [real.reduce((a, b) => Math.min(a, b)), real.reduce((a, b) => Math.max(a, b))] : [0, 1];
    };
    const scale = axis(...numbers(0), panel.zero), scales = [scale]; if (units.length > 1) scales.push(matching(...numbers(1), scale.ticks.length));
    const texts = scales.map(s => s.ticks.map(v => card.number(v, s.digits))), wide = i => Math.max(...texts[i].map(x => x.length)) * 6.6 + 8;
    const left = wide(0), right = W - (scales[1] ? wide(1) : 6), top = 20, bottom = H - 22, ys = scales.map(({ ticks }) => v => bottom - ((v - ticks[0]) / (ticks.at(-1) - ticks[0])) * (bottom - top)), y = ys[0];
    const svg = el("svg:svg", { viewBox: `0 0 ${W} ${H}`, height: H, tabindex: "0", role: "img", "data-key": `${this.view} chart ${units[0]}`, "aria-label": `${card.config.title || card.name(card.entities[0])}, ${this.t(TITLES[this.view])}` });
    scale.ticks.forEach((v, i) => svg.append(el("svg:line", { class: v === 0 && panel.zero ? "zero" : "grid", x1: left, x2: right, y1: y(v), y2: y(v) }), el("svg:text", { x: left - 6, y: y(v) + 4, "text-anchor": "end" }, texts[0][i])));
    scales[1]?.ticks.forEach((v, i) => svg.append(el("svg:text", { x: right + 6, y: ys[1](v) + 4 }, texts[1][i])));
    svg.append(el("svg:text", { x: 0, y: 9 }, units[0])); if (units[1]) svg.append(el("svg:text", { x: W, y: 9, "text-anchor": "end" }, units[1]));
    const slot = count ? (right - left) / count : 0, moments = count != null ? Array.from({ length: count }, (_, i) => i) : [...new Set(series.flatMap(s => s.points.filter(p => p[1] != null && p[0] >= panel.time[0] && p[0] <= panel.time[1]).map(p => p[0])))].sort((a, b) => a - b);
    const x = count != null ? i => left + (i + 0.5) * slot : ms => left + ((ms - panel.time[0]) / (panel.time[1] - panel.time[0])) * (right - left);
    if (labels) { const every = Math.max(1, Math.ceil((Math.max(...labels.map(l => l.length)) * 6.2 + 8) / slot)); labels.forEach((l, i) => { if ((count - 1 - i) % every === 0) svg.append(el("svg:text", { x: x(i), y: H - 6, "text-anchor": "middle" }, l)); }); }
    else {
      const hours = this.view === "day" || this.view === "week", end = slots ? slots.at(-1) + (hours ? HOUR : DAY) : panel.time[1], ticks = timeTicks(slots ? slots[0] - 1 : panel.time[0], end, card.zone, (right - left) / 66);
      if (slots && slots.length < 8 && !hours) { ticks.unit = "day"; ticks.list = slots; }
      for (const ms of ticks.list) {
        const i = slots ? bucketAt(slots, ms) : 0, at = !slots ? x(ms) : ms >= end ? right : hours ? left + (i + (ms - slots[i]) / HOUR) * slot : x(i), text = card.tick(ms, ticks.unit), half = text.length * 3;
        svg.append(el("svg:line", { class: "grid", x1: at, x2: at, y1: ticks.unit === "month" || this.view === "week" ? top : bottom, y2: bottom + 4 }));
        if (at - half >= 0 && at + half <= W) svg.append(el("svg:text", { x: at, y: H - 6, "text-anchor": "middle" }, text));
      }
    }
    const clip = `clip-${this.view}-${this.drawn.length}`, layer = el("svg:g", { "clip-path": `url(#${clip})` });
    svg.append(el("svg:clipPath", { id: clip }, el("svg:rect", { x: left, y: 0, width: Math.max(0, right - left), height: H })), layer);
    if (panel.side) {
      const room = Math.min(28 * bars.length, slot * 0.8), one = room / Math.max(1, bars.length);
      bars.forEach((s, k) => s.values.forEach((v, i) => { if (v) layer.append(this.bar(x(i) - room / 2 + k * one, Math.max(1, one - (one > 6 ? 2 : 1)), y(0), y(v), s, true)); }));
    } else if (bars.length) {
      const thick = Math.min(28, slot > 3 ? slot - Math.min(4, slot * 0.25) : Math.max(1, slot * 0.8));
      for (let i = 0; i < count; i++) {
        let up = 0, down = 0;
        for (const s of bars) { const v = s.values[i]; if (!v) continue; const start = v > 0 ? up : down, stop = start + v; if (v > 0) up = stop; else down = stop; layer.append(this.bar(x(i) - thick / 2, thick, y(start), y(stop), { ...s, color: s.colors?.[i] || s.color }, s === bars.findLast(b => Math.sign(b.values[i] || 0) === Math.sign(v)), start !== 0)); }
      }
    }
    for (const s of lines) { const points = s.points || s.values.map((v, i) => [i, v]), h = ys[s.axis || 0]; layer.append(...(s.type === "band" ? this.area(points, x, h, s) : this.line(points, x, h, s))); }
    const over = el("svg:g"); svg.append(over);
    const drawn = { panel, svg, over, x, ys, left, right, top, bottom, moments, W, slot }; this.drawn.push(drawn); this.pointer(drawn); box.append(svg);
    if (panel.series.length > 1) box.append(el("div", { class: "legend" }, panel.series.map(s => { const on = series.some(x => x.id === s.id); return el("button", { type: "button", "data-key": `${this.view} legend ${s.id}`, "aria-pressed": String(on), onclick: () => { this.choice.set(s.id, !on); this.hover = null; this.redraw(); } }, this.keyNode(s), s.name); })));
    const facts = this.facts(panel); if (facts.length) { box.append(el("div", { class: "facts soft" }, facts.map(([text, v, unit = units[0], own = card.digits([v])]) => el("span", {}, this.t(text), el("b", {}, card.value(v, unit, own)))))); }
    return box;
  }

  keyNode(s, i) { const paint = s.colors?.[i] || s.color; return s.type === "line" ? el("i", { class: `key line${s.dash ? " dash" : ""}`, style: { borderTopColor: paint } }) : el("i", { class: "key", style: { background: paint, opacity: s.type === "band" ? 0.25 : s.opacity ?? 1 } }); }

  /* A bar with a round end, away from zero. */
  bar(x, w, base, end, s, round, gap) {
    if (gap && Math.abs(end - base) > 3) base += end < base ? -1 : 1;
    const h = Math.abs(end - base), r = round ? Math.min(4, w / 3, h) : 0, d = end < base ? 1 : -1;
    return el("svg:path", { class: "mark", d: `M${x} ${base}V${end + d * r}Q${x} ${end} ${x + r} ${end}H${x + w - r}Q${x + w} ${end} ${x + w} ${end + d * r}V${base}Z`, style: { fill: s.color, fillOpacity: s.opacity ?? 1 } });
  }
  line(points, x, y, s) {
    let d = "", pen = false; const alone = [];
    points.forEach((p, i) => {
      if (p[1] == null) { pen = false; return; }
      const X = x(p[0]).toFixed(1), Y = y(p[1]).toFixed(1);
      d += pen && s.step ? `H${X}V${Y}` : `${pen ? "L" : "M"}${X} ${Y}`;
      if (!pen && points[i + 1]?.[1] == null) alone.push(p);
      pen = true;
    });
    return [el("svg:path", { d, style: { fill: "none", stroke: s.color, strokeWidth: "2", strokeLinejoin: "round", strokeLinecap: "round", strokeDasharray: s.dash ? "5 4" : "" } }), ...(s.marks ? points.filter(p => p[1] != null) : alone).map(p => el("svg:circle", { cx: x(p[0]), cy: y(p[1]), r: 3, style: { fill: s.colors?.[p[0]] || s.color } }))];
  }
  area(points, x, y, s) {
    const out = []; let run = [];
    const side = (list, k) => list.map(p => `${x(p[0]).toFixed(1)} ${y(p[k]).toFixed(1)}`).join("L"), done = () => { if (run.length > 1) out.push(el("svg:path", { d: `M${side(run, 2)}L${side(run.toReversed(), 1)}Z`, style: { fill: s.color, fillOpacity: 0.18 } })); run = []; };
    for (const p of points) if (p[1] == null || p[2] == null) done(); else run.push(p);
    done(); return out;
  }

  /* Pointing shows the values. Dragging with a mouse zooms in. */
  pointer(d) {
    const { svg, panel } = d, at = event => { const box = svg.getBoundingClientRect(); return ((event.clientX - box.left) / box.width) * d.W; }, inside = X => Math.max(d.left, Math.min(d.right, X));
    const nearest = X => { let best = null, gap = Infinity; for (const m of d.moments) { const g = Math.abs(d.x(m) - X); if (g < gap) { gap = g; best = m; } } return best; };
    const moment = (px, end) => { const part = (px - d.left) / (d.right - d.left); if (!panel.slots) return panel.time[0] + part * (panel.time[1] - panel.time[0]); const i = Math.max(0, Math.min(panel.slots.length - 1, Math.floor(part * panel.slots.length))); return end ? (panel.slots[i + 1] ?? panel.time[1] + 1) - 1 : panel.slots[i]; };
    let start = null;
    svg.addEventListener("pointerdown", event => { if (event.pointerType === "mouse" && panel.time && event.button === 0) { start = at(event); svg.setPointerCapture(event.pointerId); } else this.point(d, nearest(at(event))); });
    svg.addEventListener("pointermove", event => {
      const X = at(event);
      if (start != null && Math.abs(X - start) > 6) { this.hover = null; this.paintHover(); const a = inside(Math.min(start, X)), b = inside(Math.max(start, X)); d.over.replaceChildren(el("svg:rect", { class: "cross wide", x: a, y: d.top, width: Math.max(0, b - a), height: d.bottom - d.top })); return; }
      if (event.pointerType === "mouse" || event.buttons) this.point(d, nearest(X));
    });
    svg.addEventListener("pointerup", event => {
      if (start == null) return; const X = at(event), a = inside(Math.min(start, X)), b = inside(Math.max(start, X)); start = null; if (b - a < 12) return;
      const zoom = [moment(a), moment(b, true)], least = panel.slots ? 0 : ["day", "week"].includes(this.view) ? 3 * FIVE : 3 * DAY; this.hover = null;
      if (zoom[1] - zoom[0] >= least) { this.zoom = zoom; this.redraw(); } else this.paintHover();
    });
    svg.addEventListener("pointercancel", () => { start = null; this.point(d, null); });
    svg.addEventListener("pointerleave", event => { if (event.pointerType === "mouse" && start == null) this.point(d, null); });
    svg.addEventListener("blur", () => { if (this.keys) { this.keys = false; this.point(d, null); } });
    svg.addEventListener("keydown", event => {
      const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key]; if (event.key === "Escape") { this.point(d, null); return; } if (!step || !d.moments.length) return;
      event.preventDefault(); this.keys = true; const now = d.moments.indexOf(this.hover?.at);
      this.point(d, d.moments[now < 0 ? (step < 0 ? d.moments.length - 1 : 0) : Math.max(0, Math.min(d.moments.length - 1, now + step))]);
    });
  }
  point(d, at) { const next = at == null ? null : { unit: d.panel.units[0], at }; if (next?.at === this.hover?.at && next?.unit === this.hover?.unit) return; this.hover = next; this.paintHover(); }

  /* What every series says at one moment. */
  read(panel, series, at) {
    return series.map(s => {
      if (s.values) return { s, v: s.values[at] };
      let best = null;
      if (s.trend) { const [a, b] = s.points; return { s, v: a && at >= a[0] && at <= b[0] ? a[1] + ((b[1] - a[1]) * (at - a[0])) / (b[0] - a[0] || 1) : null }; }
      if (s.step) { for (const p of s.points) if (p[0] <= at) best = p; else break; } else for (const p of s.points) if (!best || Math.abs(p[0] - at) < Math.abs(best[0] - at)) best = p;
      const near = best && (s.step || Math.abs(best[0] - at) <= (["day", "week"].includes(this.view) ? FIVE : DAY));
      return { s, v: near ? best[1] : null, high: near && s.type === "band" ? best[2] : undefined };
    }).filter(r => r.v != null);
  }
  moment(panel, at) { return panel.names ? panel.names[at] : this.card.date(...(this.view === "day" || this.view === "week" ? [at, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }] : [at + HOUR, { weekday: "short", day: "numeric", month: "long", year: "numeric" }])); }

  paintHover() {
    if (!this.tip) return;
    const { hover, tip, card } = this, mine = hover && this.drawn.find(d => d.panel.units[0] === hover.unit);
    if (!mine) { for (const d of this.drawn) d.over.replaceChildren(); tip.hidden = true; return; }
    const lines = [];
    for (const d of this.drawn) {
      const { panel } = d, rows = this.read(panel, this.shown(panel), hover.at), X = d.x(hover.at), marks = [];
      marks.push(d.slot ? el("svg:rect", { class: "cross wide", x: X - Math.max(d.slot, 3) / 2, y: d.top, width: Math.max(d.slot, 3), height: d.bottom - d.top }) : el("svg:line", { class: "cross", x1: X, x2: X, y1: d.top, y2: d.bottom }));
      if (!d.slot) for (const r of rows) if (r.s.type === "line") marks.push(el("svg:circle", { class: "dot", cx: X, cy: d.ys[r.s.axis || 0](r.v), r: 5, style: { fill: r.s.color } }));
      d.over.replaceChildren(...marks);
      rows.forEach((r, i) => {
        const unit = panel.units[r.s.axis || 0], digits = card.digits(rows.filter(x => (x.s.axis || 0) === (r.s.axis || 0)).flatMap(x => [x.v, x.high]));
        const before = panel.change ? { s: r.s, at: hover.at - 1 } : panel.side && i ? { s: rows[i - 1].s, at: hover.at } : null, earlier = before?.s.values[before.at];
        const part = earlier > 0 && panel.percent && before.s.whole[before.at] && r.s.whole[hover.at] ? Math.round(((r.v - earlier) / earlier) * 100) || 0 : null; // only whole periods can be compared
        lines.push(el("div", {}, this.keyNode(r.s, hover.at), el("b", {}, r.high === undefined ? card.value(r.s.back ? -r.v : r.v, unit, digits) : `${card.number(r.v, digits)} – ${card.value(r.high, unit, digits)}`), el("span", { class: "soft" }, r.s.name + (part == null ? "" : ` (${part > 0 ? "+" : ""}${card.number(part, 0)}%)`))));
      });
    }
    tip.replaceChildren(el("div", { class: "soft" }, this.moment(mine.panel, hover.at)), ...lines); tip.hidden = false;
    const X = mine.x(hover.at), box = mine.svg.getBoundingClientRect(), body = this.body.getBoundingClientRect(), wide = tip.offsetWidth, side = X + wide + 16 < mine.W ? X + 12 : X - wide - 12;
    tip.style.left = `${Math.max(0, Math.min(body.width - wide, side))}px`; tip.style.top = `${box.top - body.top - tip.offsetHeight + 8}px`; // above the chart, so it hides no data
  }

  tableNode(panel) {
    const { card } = this, series = panel.series.filter(s => !s.trend), moments = panel.names ? panel.names.map((_, i) => i) : [...new Set(series.filter(s => s.type === "line" && !s.dash).flatMap(s => s.points.filter(p => p[1] != null).map(p => p[0])))].sort((a, b) => a - b);
    const unit = s => panel.units[s.axis || 0], digits = new Map(panel.units.map(u => [u, card.digits(series.filter(s => unit(s) === u).flatMap(s => s.values || s.points.map(p => p[1])))]));
    const cell = r => { if (!r) return "–"; const n = digits.get(unit(r.s)); return r.high === undefined ? card.number(r.s.back ? -r.v : r.v, n) : `${card.number(r.v, n)} – ${card.number(r.high, n)}`; };
    return el("div", { class: "panel" }, panel.title ? el("div", { class: "soft" }, panel.title) : null, el("div", { class: "scroll", tabindex: "0" }, el("table", {},
      el("thead", {}, el("tr", {}, el("th", { scope: "col" }, this.t("Time")), series.map(s => el("th", { scope: "col" }, `${s.name}${unit(s) ? ` (${unit(s)})` : ""}`)))),
      el("tbody", {}, (panel.time ? moments.reverse().slice(0, 400) : moments).map(at => { const rows = this.read(panel, series, at); return el("tr", {}, el("td", {}, this.moment(panel, at)), series.map(s => el("td", {}, cell(rows.find(r => r.s === s))))); })))));
  }

  switchNode(data) {
    const { card } = this, t = (...a) => this.t(...a), box = el("div", { class: "panel" }), W = card.width - 34;
    if (!data.any) { box.append(el("div", { class: "empty soft" }, t("No data in this period."))); return box; }
    const row = 34, H = data.rows.length * row + 20, svg = el("svg:svg", { viewBox: `0 0 ${W} ${H}`, height: H, role: "img", "aria-label": data.rows.map(r => `${r.name}: ${card.lasts(usage(r.list, r.from, r.to).time)}`).join(", ") });
    const show = (event, piece, id) => {
      this.tip.replaceChildren(el("div", {}, el("b", {}, card.stateText(id, piece.state)), el("span", { class: "soft" }, card.lasts(piece.to - piece.from))), el("div", { class: "soft" }, `${card.date(piece.from, { weekday: "short", hour: "2-digit", minute: "2-digit" })} – ${card.clock(piece.to)}`));
      this.tip.hidden = false; const body = this.body.getBoundingClientRect(); this.tip.style.left = `${Math.max(0, Math.min(body.width - this.tip.offsetWidth, event.clientX - body.left + 12))}px`; this.tip.style.top = `${event.clientY - body.top + 14}px`;
    };
    data.rows.forEach((r, i) => {
      const top = i * row, x = ms => ((ms - r.from) / (r.to - r.from)) * W, { time, times } = usage(r.list, r.from, r.to);
      svg.append(el("svg:text", { x: 0, y: top + 11 }, r.name), el("svg:text", { x: W, y: top + 11, "text-anchor": "end" }, `${card.lasts(time)} · ${times ? (times === 1 ? t("once on") : t("{n} times on", { n: times })) : time ? t("On").toLowerCase() : t("never on")}`));
      svg.append(el("svg:rect", { x: 0, y: top + 16, width: W, height: 12, rx: 3, style: { fill: "var(--divider-color)", fillOpacity: 0.5 } }));
      for (const p of r.list) {
        const a = Math.max(p.from, r.from), b = Math.min(p.to, r.to); if (b <= a || p.on == null) continue;
        svg.append(el("svg:rect", { x: x(a), y: top + 16, width: Math.max(p.on ? 1.5 : 0, x(b) - x(a)), height: 12, rx: Math.min(2, (x(b) - x(a)) / 3), style: { fill: p.on ? r.color || ACTIVE : "transparent" }, onpointermove: e => show(e, p, r.id), onpointerdown: e => show(e, p, r.id), onpointerleave: () => { this.tip.hidden = true; } }));
      }
    });
    const first = data.rows[0], scale = timeTicks(first.from, first.to, card.zone, W / 62);
    for (const ms of scale.list) { const at = ((ms - first.from) / (first.to - first.from)) * W; if (at > 14 && at < W - 14) svg.append(el("svg:text", { x: at, y: H - 5, "text-anchor": "middle" }, data.days ? card.clock(ms) : card.tick(ms, scale.unit))); }
    box.append(svg); return box;
  }
}

if (globalThis.customElements && !customElements.get(TYPE)) {
  customElements.define(TYPE, HistoryChartsCard);
  window.customCards = window.customCards || [];
  window.customCards.push({ type: TYPE, name: "History Charts Card", preview: true, description: "Day, week, month, year and compare charts, like in Domoticz.", documentationURL: "https://github.com/tlpeter/history-charts-card" });
}
