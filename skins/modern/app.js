/* weewx-modern-skin: the web app.
 *
 * Everything is drawn here from the JSON files weewx writes in data/:
 *   live.json            every archive interval: now, today, last 6 h by
 *                        record, last 48 h in 5-minute buckets
 *   month-YYYY-MM.json   a month by the hour
 *   year-YYYY.json       a year by the day, plus its records
 *   meta.json            the station, units, all-time records, which month
 *                        and year files exist
 * Charts pick the finest of those that covers the range on screen.
 */
'use strict';
(function () {
  // ---------------------------------------------------------------- helpers
  const D = document;
  const $ = (sel, root) => (root || D).querySelector(sel);
  const SVGNS = 'http://www.w3.org/2000/svg';

  function el(tag, attrs, ...kids) {
    const node = D.createElement(tag);
    setAttrs(node, attrs);
    for (const kid of kids.flat()) if (kid != null && kid !== false) node.append(kid);
    return node;
  }
  function sv(tag, attrs, ...kids) {
    const node = D.createElementNS(SVGNS, tag);
    setAttrs(node, attrs);
    for (const kid of kids.flat()) if (kid != null && kid !== false) node.append(kid);
    return node;
  }
  function setAttrs(node, attrs) {
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'text') node.textContent = v;
      else if (k === 'class') node.setAttribute('class', v);
      else if (k === 'style' && typeof v === 'object') Object.assign(node.style, v);
      else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v === true ? '' : v);
    }
  }
  const cssVar = (name) => getComputedStyle(D.documentElement).getPropertyValue(name).trim();
  const isNum = (v) => typeof v === 'number' && isFinite(v);
  const sum = (a) => a.reduce((s, v) => (isNum(v) ? s + v : s), 0);
  const mean = (a) => { const n = a.filter(isNum); return n.length ? sum(n) / n.length : null; };
  const maxOf = (a) => { let m = null; for (const v of a) if (isNum(v) && (m == null || v > m)) m = v; return m; };
  const minOf = (a) => { let m = null; for (const v of a) if (isNum(v) && (m == null || v < m)) m = v; return m; };

  // Numbers: a real minus sign, and "–" for no data.
  function fmt(v, digits) {
    if (!isNum(v)) return '–';
    const s = v.toFixed(digits == null ? 1 : digits);
    return s.startsWith('-') && Number(s) !== 0 ? '−' + s.slice(1) : s.replace(/^-/, '');
  }
  function signed(v, digits) {
    if (!isNum(v)) return '–';
    const s = fmt(Math.abs(v), digits);
    return Number(s) === 0 ? '±' + s : (v > 0 ? '+' : '−') + s;
  }

  // ---------------------------------------------------------------- state
  const S = {
    meta: null,
    live: null,
    tz: undefined,
    units: {},
    view: null,
    params: {},
    groups: {},
  };

  const DIGITS = { outTemp: 1, dewpoint: 1, appTemp: 1, outHumidity: 0, barometer: 1, windSpeed: 1, windGust: 1, windDir: 0, rain: 1, rainRate: 1, radiation: 0, UV: 1, ET: 2, inTemp: 1, inHumidity: 0, dayRain: 1, dayET: 1 };
  const unitOf = (obs) => S.units[obs.replace(/_(min|max)$/, '')] || '';
  function withUnit(v, obs, digits) {
    const u = unitOf(obs);
    const d = digits == null ? DIGITS[obs.replace(/_(min|max)$/, '')] ?? 1 : digits;
    if (!isNum(v)) return '–';
    if (!u) return fmt(v, d);
    return u.startsWith('°') ? fmt(v, d) + u : fmt(v, d) + ' ' + u;
  }

  // Unit conversions for the few things defined in SI terms.
  function toMs(v) {
    const u = S.units.windSpeed;
    if (!isNum(v)) return v;
    if (u === 'km/h') return v / 3.6;
    if (u === 'mph') return v * 0.44704;
    if (/kn|knot/.test(u || '')) return v * 0.514444;
    return v;
  }
  const fromMs = (v) => {
    const u = S.units.windSpeed;
    if (u === 'km/h') return v * 3.6;
    if (u === 'mph') return v / 0.44704;
    if (/kn|knot/.test(u || '')) return v / 0.514444;
    return v;
  };
  const isFahrenheit = () => /F/.test(S.units.outTemp || '');
  const toC = (v) => (isNum(v) && isFahrenheit() ? (v - 32) * 5 / 9 : v);
  const fromC = (v) => (isFahrenheit() ? v * 9 / 5 + 32 : v);
  const toHpa = (v) => (isNum(v) && /inHg/.test(S.units.barometer || '') ? v * 33.8639 : v);
  const toMm = (v) => (isNum(v) && /in/.test(S.units.rain || '') ? v * 25.4 : v);

  // ---------------------------------------------------------------- dates
  // All times are shown in the station's time zone (skin.conf), 24 h, day/month.
  const dtfCache = new Map();
  function dtf(opts) {
    const key = JSON.stringify(opts);
    if (!dtfCache.has(key)) dtfCache.set(key, new Intl.DateTimeFormat('en-GB', Object.assign({ timeZone: S.tz }, opts)));
    return dtfCache.get(key);
  }
  const fTime = (ts) => dtf({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(ts * 1000);
  // With seconds, where the data has them (highs, lows and records come from
  // the 2-second loop packets).
  const fTimeS = (ts) => dtf({ hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).format(ts * 1000);
  const fDayShort = (ts) => dtf({ weekday: 'short', day: '2-digit', month: '2-digit' }).format(ts * 1000).replace(',', '');
  const fDate = (ts) => dtf({ day: '2-digit', month: '2-digit', year: 'numeric' }).format(ts * 1000);
  const fDateShort = (ts) => dtf({ day: '2-digit', month: '2-digit' }).format(ts * 1000);
  const fDayMonth = (ts) => dtf({ day: 'numeric', month: 'long' }).format(ts * 1000);
  const fMonthYear = (ts) => dtf({ month: 'short', year: 'numeric' }).format(ts * 1000);
  const fDateTime = (ts) => fDate(ts) + ' ' + fTimeS(ts);

  // Calendar fields of a timestamp, in the station's time zone.
  function dayInfo(ts) {
    const p = {};
    for (const part of dtf({ year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(ts * 1000)) p[part.type] = part.value;
    const y = +p.year, m = +p.month, d = +p.day;
    const utc = Date.UTC(y, m - 1, d);
    return {
      y, m, d, hour: +p.hour,
      ym: p.year + '-' + p.month,
      md: p.month + '-' + p.day,
      doy: Math.round((utc - Date.UTC(y, 0, 1)) / 86400000),
      wd: (new Date(utc).getUTCDay() + 6) % 7, // Monday = 0
    };
  }
  const DAY = 86400, WEEK = 7 * DAY, MONTH = 30.44 * DAY;
  // Midnight of a local date (the day may overflow: 0 or 35 is fine).
  function localMidnight(y, m, d) {
    const t = Date.UTC(y, m - 1, d) / 1000;
    const h = dayInfo(t).hour; // that UTC midnight seen locally
    const sameDay = dayInfo(t).d === new Date(t * 1000).getUTCDate();
    return sameDay ? t - h * 3600 : t + (24 - h) * 3600;
  }
  // Sunrise and sunset (unix seconds) on the day around a moment, at a place:
  // the usual sunrise equation, good to a minute or two.
  function sunTimes(ts, lat, lon) {
    const rad = Math.PI / 180;
    const n = Math.round(ts / 86400 + 2440587.5 - 2451545 + 0.0008);
    const jStar = n - lon / 360;
    const m = (357.5291 + 0.98560028 * jStar) % 360;
    const c = 1.9148 * Math.sin(m * rad) + 0.02 * Math.sin(2 * m * rad) + 0.0003 * Math.sin(3 * m * rad);
    const lambda = (m + c + 180 + 102.9372) % 360;
    const transit = 2451545 + jStar + 0.0053 * Math.sin(m * rad) - 0.0069 * Math.sin(2 * lambda * rad);
    const sinDec = Math.sin(lambda * rad) * Math.sin(23.44 * rad);
    const cosDec = Math.cos(Math.asin(sinDec));
    const cosW = (Math.sin(-0.833 * rad) - Math.sin(lat * rad) * sinDec) / (Math.cos(lat * rad) * cosDec);
    if (cosW >= 1 || cosW <= -1) return null; // polar night or day
    const w = Math.acos(cosW) / rad;
    const toUnix = (j) => (j - 2440587.5) * 86400;
    return [toUnix(transit - w / 360), toUnix(transit + w / 360)];
  }
  // Day of year in a non-leap year, so the same date lines up across years.
  function mdDoy(md) {
    const [m, d] = md.split('-').map(Number);
    return Math.round((Date.UTC(2001, m - 1, Math.min(d, m === 2 ? 28 : d)) - Date.UTC(2001, 0, 1)) / 86400000);
  }
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  // ---------------------------------------------------------------- data
  const fileCache = new Map();
  // Finished months and years never change: keep them. The current ones are
  // rewritten hourly: refetch after 10 minutes.
  function getJSON(path, maxAge) {
    const hit = fileCache.get(path);
    if (hit && (maxAge == null || Date.now() - hit.at < maxAge)) return hit.p;
    const p = fetch(path, { cache: 'no-cache' }).then((r) => {
      if (!r.ok) throw new Error(path + ': HTTP ' + r.status);
      return r.json();
    });
    fileCache.set(path, { p, at: Date.now() });
    p.catch(() => fileCache.delete(path));
    return p;
  }
  function currentYm() { return dayInfo(S.live.generated).ym; }
  function currentY() { return String(dayInfo(S.live.generated).y); }
  const monthFile = (ym) => getJSON('data/month-' + ym + '.json', ym === currentYm() ? 600000 : null);
  const yearFile = (y) => getJSON('data/year-' + y + '.json', String(y) === currentY() ? 600000 : null);
  const allYears = () => Promise.all(S.meta.years.map((y) => yearFile(y).then((data) => [y, data]))).then((list) => Object.fromEntries(list));

  // Concatenate column sets ({t: [...], key: [...]}) in time order.
  function concatCols(sets) {
    const out = { t: [] };
    const keys = new Set();
    sets.forEach((s) => Object.keys(s).forEach((k) => Array.isArray(s[k]) && keys.add(k)));
    keys.forEach((k) => { out[k] = []; });
    for (const s of sets) {
      const n = s.t.length;
      for (const k of keys) {
        const col = s[k];
        for (let i = 0; i < n; i++) out[k].push(col ? col[i] : null);
      }
    }
    return out;
  }
  function sliceCols(cols, from, to) {
    const t = cols.t;
    let a = 0, b = t.length;
    while (a < b && t[a] < from) a++;
    while (b > a && t[b - 1] > to) b--;
    const out = {};
    for (const k of Object.keys(cols)) if (Array.isArray(cols[k])) out[k] = cols[k].slice(a, b);
    return out;
  }

  const RES_LABEL = { minute: 'every record', five: '5-minute averages', hour: 'hourly averages', day: 'daily values' };

  // The data for a time range, at the finest resolution that covers it.
  async function loadRange(from, to) {
    const span = to - from;
    const recent = S.live.recent, two = S.live.two_days;
    if (span <= 6 * 3600 + 60 && from >= recent.t[0] - 60) return { res: 'minute', cols: sliceCols(recent, from, to) };
    if (span <= 2 * 86400 + 900 && from >= two.t[0] - 300) return { res: 'five', cols: sliceCols(two, from, to) };
    if (span <= 75 * 86400) {
      const wanted = [];
      const first = dayInfo(Math.max(from, S.meta.first));
      for (let y = first.y, m = first.m; ; m === 12 ? (y++, m = 1) : m++) {
        const ym = y + '-' + String(m).padStart(2, '0');
        if (ym > dayInfo(to).ym) break;
        if (S.meta.months.includes(ym)) wanted.push(ym);
      }
      const months = await Promise.all(wanted.map((ym) => monthFile(ym).then((f) => f.series)));
      let cols = concatCols(months);
      // The current month is rewritten hourly: finish it with the 5-minute data.
      const last = cols.t.length ? cols.t[cols.t.length - 1] : 0;
      if (to > last + 3600) cols = concatCols([cols, sliceCols(two, last + 3600, to)]);
      return { res: 'hour', cols: sliceCols(cols, from, to) };
    }
    const years = [];
    for (let y = dayInfo(Math.max(from, S.meta.first)).y; y <= dayInfo(to).y; y++) if (S.meta.years.includes(String(y))) years.push(String(y));
    const files = await Promise.all(years.map((y) => yearFile(y).then((f) => f.series)));
    return { res: 'day', cols: sliceCols(concatCols(files), from - 86400, to) };
  }

  // ---------------------------------------------------------------- charts
  // Each panel: what to draw for fine data (records, 5 min, hours) and for
  // daily data, where a day has a high, a low and an average.
  const COMPASS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  const compass = (deg) => (isNum(deg) ? COMPASS[Math.round(deg / 22.5) % 16] : '–');

  const PANELS = {
    temp: {
      title: 'Temperature',
      fine: [{ key: 'outTemp', label: 'Outside', color: '--temp', width: 2.5, fill: true }],
      day: [
        { key: 'outTemp_max', label: 'High', color: '--temp', width: 1.5, band: 'outTemp_min' },
        { key: 'outTemp_min', label: 'Low', color: '--dew', width: 1.5 },
        { key: 'outTemp', label: 'Average', color: '--feels', width: 1, dash: [4, 4] },
      ],
    },
    // The temperature again, against what it feels like and the dew point.
    dew: {
      title: 'Dew point and feels like',
      fine: [
        { key: 'outTemp', label: 'Outside', color: '--temp', width: 1.5 },
        { key: 'dewpoint', label: 'Dew point', color: '--dew', width: 2, fill: true },
        { key: 'appTemp', label: 'Feels like', color: '--feels', width: 1, dash: [4, 4] },
      ],
      day: [
        { key: 'outTemp', label: 'Outside', color: '--temp', width: 1.5 },
        { key: 'dewpoint', label: 'Dew point', color: '--dew', width: 2, fill: true },
        { key: 'appTemp_min', label: 'Coldest feel', color: '--feels', width: 1, dash: [4, 4] },
      ],
    },
    hum: {
      title: 'Humidity',
      fine: [{ key: 'outHumidity', label: 'Outside', color: '--hum', width: 2, fill: true }],
      day: [
        { key: 'outHumidity_max', label: 'High', color: '--hum', width: 0, band: 'outHumidity_min' },
        { key: 'outHumidity', label: 'Average', color: '--hum', width: 1.5 },
        { key: 'outHumidity_min', label: 'Low', color: '--hum', width: 0 },
      ],
      clamp: [0, 100],
    },
    press: {
      title: 'Barometer',
      fine: [{ key: 'barometer', label: 'Sea level', color: '--press', width: 2.5, fill: true }],
      day: [
        { key: 'barometer_max', label: 'High', color: '--press', width: 0, band: 'barometer_min' },
        { key: 'barometer', label: 'Average', color: '--press', width: 1.5 },
        { key: 'barometer_min', label: 'Low', color: '--press', width: 0 },
      ],
    },
    wind: {
      title: 'Wind',
      fine: [
        { key: 'windSpeed', label: 'Average', color: '--wind', width: 2, fill: true },
        { key: 'windGust', label: 'Gusts', color: '--gust', width: 1 },
        { key: 'windDir', label: 'From', color: '--muted', points: true, scale: 'dir' },
      ],
      day: [
        { key: 'windSpeed', label: 'Average', color: '--wind', width: 2, fill: true },
        { key: 'windGust', label: 'Strongest gust', color: '--gust', width: 1.5 },
        { key: 'windDir', label: 'Mostly from', color: '--muted', points: true, scale: 'dir' },
      ],
      zero: true,
    },
    rain: {
      title: 'Rain',
      fine: [{ key: 'rain', label: 'Rain', color: '--rain', bars: true }],
      day: [{ key: 'rain', label: 'Rain', color: '--rain', bars: true }],
      zero: true, total: 'rain', amount: true,
    },
    solar: {
      title: 'Solar radiation',
      fine: [{ key: 'radiation', label: 'Radiation', color: '--sun', width: 2, fill: true }],
      day: [
        { key: 'radiation_max', label: 'Peak', color: '--sun', width: 2 },
        { key: 'radiation', label: 'Average', color: '--sun', dash: [4, 3], fill: true },
      ],
      zero: true,
    },
    uv: {
      title: 'UV index',
      fine: [{ key: 'UV', label: 'UV', color: '--uv', width: 2, fill: true }],
      day: [{ key: 'UV', label: 'Daily max', color: '--uv', width: 2, fill: true }],
      zero: true,
    },
    et: {
      title: 'ET (evapotranspiration)',
      fine: [{ key: 'ET', label: 'ET', color: '--et', bars: true }],
      day: [{ key: 'ET', label: 'ET', color: '--et', bars: true }],
      zero: true, total: 'ET', amount: true,
    },
    indoor: {
      title: 'Indoors',
      fine: [
        { key: 'inTemp', label: 'Temperature', color: '--intemp', width: 2, fill: true },
        { key: 'inHumidity', label: 'Humidity', color: '--inhum', width: 2, scale: 'pct' },
      ],
      day: [
        { key: 'inTemp_max', label: 'High', color: '--intemp', width: 0, band: 'inTemp_min' },
        { key: 'inTemp', label: 'Temperature', color: '--intemp', width: 1.5 },
        { key: 'inTemp_min', label: 'Low', color: '--intemp', width: 0 },
        { key: 'inHumidity', label: 'Humidity', color: '--inhum', width: 2, scale: 'pct' },
      ],
    },
  };

  const RANGES = [
    { id: '6h', label: '6 h', span: 6 * 3600 },
    { id: '24h', label: '24 h', span: 86400 },
    { id: '48h', label: '48 h', span: 2 * 86400 },
    { id: '7d', label: '7 d', span: 7 * 86400 },
    { id: '30d', label: '30 d', span: 30 * 86400 },
    { id: '1y', label: '1 y', span: 365 * 86400 },
    { id: 'all', label: 'All', span: null },
  ];

  // Slanted labels, as on neowx: a short day name and the date ("Su 20")
  // at midnight, the time in between.
  const fDayTick = (ts) => dtf({ weekday: 'short' }).format(ts * 1000).slice(0, 2) + ' ' + String(dayInfo(ts).d).padStart(2, '0');
  function tickLabel(ts, incr) {
    if (incr < 86400) {
      const t = fTime(ts);
      return t === '00:00' ? fDayTick(ts) : t;
    }
    if (incr < 28 * 86400) return fDayTick(ts);
    // Months: the short name, and the year at January, so they fit.
    if (incr < 360 * 86400) return dayInfo(ts).m === 1 ? String(dayInfo(ts).y) : dtf({ month: 'short' }).format(ts * 1000);
    return String(dayInfo(ts).y);
  }
  function legendTime(ts, res) {
    if (ts == null) return '';
    if (res === 'day') return dtf({ weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' }).format(ts * 1000).replace(',', '');
    if (res === 'hour') return fDayShort(ts) + ' ' + fTime(ts) + '–' + fTime(ts + 3600);
    return fDayShort(ts) + ' ' + fTime(ts);
  }
  const alpha = (color, a) => (/^#[0-9a-f]{6}$/i.test(color) ? color + a : color);

  const NO_TAIL = new Set(['rain', 'ET']);
  // Axis widths shared by all charts ("1046 mbar", "30 km/h"; "100%", "NNW").
  // On a phone every pixel counts: narrower axes, and no empty room on the
  // right when a chart has no right-hand axis.
  const PCT_SPLITS = [0, 20, 40, 60, 80, 100];
  // Same breakpoints as app.css: the two-column chart grid, and phones.
  const TWO_COLUMNS = matchMedia('(min-width: 1100px)');
  const PHONE = matchMedia('(max-width: 760px)');
  const axisLeft = () => (PHONE.matches ? 38 : 52);
  const axisRight = (used) => (PHONE.matches ? (used ? 30 : 6) : 40);
  // The live end of the data: the last packet, else the last record.
  const liveEnd = () => Math.max(S.live.generated, S.loop ? S.loop.dateTime : 0);

  // A round step for about 4 to 6 ticks, and the range snapped to it.
  // Of the round steps giving 3 to 6 intervals, the one that wastes least
  // room around the data.
  function niceRange(min, max, clamp) {
    let span = max - min;
    if (!(span > 0)) { span = Math.max(Math.abs(max) * 0.1, 1); min -= span / 2; max += span / 2; }
    const mag = Math.pow(10, Math.floor(Math.log10(span / 4)));
    let best = null;
    for (const m of [0.1, 0.2, 0.25, 0.5, 1, 2, 2.5, 5, 10, 20]) {
      const step = m * mag;
      const lo = Math.floor(min / step + 1e-9) * step, hi = Math.ceil(max / step - 1e-9) * step;
      const n = Math.round((hi - lo) / step);
      if (n < 3 || n > 6) continue;
      if (!best || hi - lo < best[1] - best[0]) best = [lo, hi, step];
    }
    if (!best) { const step = span / 4; best = [min, max, step]; }
    let [lo, hi, step] = best;
    if (clamp) { lo = Math.max(lo, clamp[0]); hi = Math.min(hi, clamp[1]); }
    return [lo, hi, step];
  }

  function showLatest(u) {
    const t = u.data[0];
    if (!t || !t.length) return;
    let i = t.length - 1;
    while (i > 0 && u.data.slice(1).every((s) => !isNum(s[i]))) i--;
    u.setLegend({ idx: i }, false);
  }

  // A stack of charts sharing a time range and a cursor (hover one, read all).
  class ChartGroup {
    constructor(name, containers, opts) {
      this.name = name;
      this.containers = containers; // [{el, panels: [...]}]
      this.opts = opts || {};
      this.plots = [];
      this.res = null;
      this.range = { preset: this.opts.preset || '24h', from: null, to: null };
      this.syncKey = 'wx-' + name;
      this.controls = [...D.querySelectorAll('[data-range-controls="' + name + '"]')];
      this.navs = [...D.querySelectorAll('[data-range-nav="' + name + '"]')];
      this.buildControls();
      const ro = new ResizeObserver(() => this.resize());
      containers.forEach((c) => ro.observe(c.el));
    }

    buildControls() {
      for (const box of this.controls) {
        box.replaceChildren();
        const seg = el('div', { class: 'seg', role: 'group', 'aria-label': 'Time range' },
          RANGES.map((r) => el('button', { type: 'button', 'data-range': r.id, text: r.label, onclick: () => this.setPreset(r.id) })));
        const back = el('button', { type: 'button', class: 'btn', 'aria-label': 'Earlier', text: '←', onclick: () => this.shift(-1) });
        const fwd = el('button', { type: 'button', class: 'btn', 'aria-label': 'Later', text: '→', onclick: () => this.shift(1) });
        const now = el('button', { type: 'button', class: 'btn', text: 'Now', onclick: () => this.setPreset(this.lastPreset || '24h') });
        box.append(seg, back, fwd, now);
      }
      for (const nav of this.navs) {
        nav.replaceChildren(
          el('button', { type: 'button', class: 'btn', 'data-dir': '-1', text: '← Earlier', onclick: () => this.shift(-1) }),
          el('span', { class: 'what' }),
          el('button', { type: 'button', class: 'btn', 'data-dir': '1', text: 'Later →', onclick: () => this.shift(1) }));
      }
    }
    syncControls() {
      const live = this.range.preset != null;
      for (const box of this.controls) {
        box.querySelectorAll('[data-range]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.range === this.range.preset)));
        const [back, fwd, now] = box.querySelectorAll('.btn');
        back.disabled = this.range.from <= S.meta.first;
        fwd.disabled = live;
        now.disabled = live;
      }
      for (const nav of this.navs) {
        nav.querySelector('[data-dir="-1"]').disabled = this.range.from <= S.meta.first;
        nav.querySelector('[data-dir="1"]').disabled = live;
        nav.querySelector('.what').textContent = this.title();
      }
    }

    // Live ranges end now and follow new data; others are fixed.
    resolve() {
      if (this.range.preset) {
        const r = RANGES.find((x) => x.id === this.range.preset);
        const to = liveEnd();
        return { from: r.span ? to - r.span : S.meta.first, to };
      }
      return { from: this.range.from, to: this.range.to };
    }
    setPreset(id) {
      this.range = { preset: id };
      this.lastPreset = id;
      this.onChange();
    }
    setFixed(from, to) {
      this.range = { preset: null, from: Math.max(Math.floor(from), S.meta.first), to: Math.min(Math.ceil(to), S.live.generated) };
      this.onChange();
    }
    shift(dir) {
      const { from, to } = this.resolve();
      const span = to - from;
      const nf = from + dir * span, nt = to + dir * span;
      if (nt >= S.live.generated && this.lastPreset) { this.setPreset(this.lastPreset); return; }
      this.setFixed(nf, nt);
    }
    onChange() {
      if (this.opts.onRange) this.opts.onRange(this);
      this.refresh();
    }

    title() {
      const { from, to } = this.resolve();
      if (this.range.preset === 'all') return 'Since ' + fDate(S.meta.first);
      if (this.range.preset) {
        const r = RANGES.find((x) => x.id === this.range.preset);
        return 'Last ' + ({ '6h': '6 hours', '24h': '24 hours', '48h': '48 hours', '7d': '7 days', '30d': '30 days', '1y': 'year' })[r.id];
      }
      const span = to - from;
      const day = (ts) => dtf({ weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' }).format(ts * 1000).replace(',', '');
      if (span <= 2 * 86400) return day(from) + ' ' + fTime(from) + ' → ' + day(to) + ' ' + fTime(to);
      return day(from) + ' → ' + day(to);
    }

    async refresh() {
      const { from, to } = this.resolve();
      this.from = from;
      this.to = to;
      this.syncControls();
      const token = (this.token = {});
      const { res, cols } = await loadRange(from, to);
      if (token !== this.token) return; // a newer request won
      this.draw(res, cols, from, to);
      if (this.opts.onDrawn) this.opts.onDrawn(this, res);
    }

    draw(res, cols, from, to) {
      const kind = res === 'day' ? 'day' : 'fine';
      if (this.kind !== kind || !this.plots.length) this.build(kind, res);
      this.res = res;
      this.cols = cols;
      const shown = this.tailed(cols);
      for (const p of this.plots) {
        const data = this.plotData(p, shown, cols);
        p.u.setData(data, false);
        p.u.setScale('x', { min: from, max: to });
        showLatest(p.u);
        this.updateTitle(p, cols);
      }
    }

    plotData(p, shown, cols) {
      if (PANELS[p.id].amount) return this.amounts(p, cols);
      return [shown.t, ...p.series.map((s) => shown[s.key] || shown.t.map(() => null))];
    }

    // Amounts (rain, ET) summed into buckets wide enough to read as bars,
    // about 10 px each at least: 15 minutes over a few hours, hours over a
    // day, days over a month, months over a year. Buckets follow local time.
    amounts(p, cols) {
      const span = this.to - this.from;
      const plotWidth = Math.max(200, ((p.box && p.box.clientWidth) || 600) - axisLeft() - axisRight(true));
      const maxBars = Math.max(8, Math.floor(plotWidth / 10));
      const minStep = this.res === 'day' ? DAY : this.res === 'hour' ? 3600 : 900;
      const steps = [900, 1800, 3600, 3 * 3600, 6 * 3600, DAY, WEEK, MONTH].filter((s) => s >= minStep);
      const step = steps.find((s) => span / s <= maxBars) || MONTH;
      const keyOf = (ts) => {
        if (step < 3600) return Math.floor(ts / step) * step;
        const d = dayInfo(ts);
        const hourStart = ts - (ts % 3600);
        if (step < DAY) return hourStart - (d.hour % (step / 3600)) * 3600;
        if (step === DAY) return localMidnight(d.y, d.m, d.d);
        if (step === WEEK) return localMidnight(d.y, d.m, d.d - d.wd);
        return localMidnight(d.y, d.m, 1);
      };
      const t = [], vals = p.series.map(() => []);
      cols.t.forEach((ts, i) => {
        const k = keyOf(ts);
        if (!t.length || t[t.length - 1] !== k) { t.push(k); vals.forEach((v) => v.push(null)); }
        p.series.forEach((s, j) => {
          const v = cols[s.key] && cols[s.key][i];
          if (isNum(v)) vals[j][vals[j].length - 1] = (vals[j][vals[j].length - 1] || 0) + v;
        });
      });
      this.amountStep = step;
      return [t, ...vals];
    }

    // A range that ends now: after the last average, the 1-minute records
    // and then the loop packets, so the line reaches the present and moves
    // with every packet. Not for amounts (rain, ET): a packet's rain next
    // to a 5-minute total would mislead.
    tailed(cols) {
      if (!this.range.preset || this.res === 'day' || !cols.t.length) return cols;
      const keys = Object.keys(cols).filter((k) => k !== 't');
      const last = cols.t[cols.t.length - 1];
      const t = [], vals = Object.fromEntries(keys.map((k) => [k, []]));
      const add = (ts, get) => {
        // A hole of more than 5 minutes (station down): break the line.
        const prev = t.length ? t[t.length - 1] : last;
        if (ts - prev > 300) { t.push(prev + 1); keys.forEach((k) => vals[k].push(null)); }
        t.push(ts);
        keys.forEach((k) => vals[k].push(NO_TAIL.has(k) ? null : get(k)));
      };
      const rec = S.live.recent;
      for (let i = 0; i < rec.t.length; i++) if (rec.t[i] > last) add(rec.t[i], (k) => (rec[k] ? rec[k][i] : null));
      const after = t.length ? t[t.length - 1] + 60 : last;
      for (const p of S.loopBuf) {
        if (p.dateTime <= after) continue;
        add(p.dateTime, (k) => (k === 'windDir' && !(p.windSpeed > 0) ? null : isNum(p[k]) ? p[k] : null));
      }
      if (!t.length) return cols;
      const out = { t: cols.t.concat(t) };
      keys.forEach((k) => { out[k] = cols[k].concat(vals[k]); });
      return out;
    }
    // A new packet: redraw the tail (no new data to fetch). Not while the
    // pointer is on a chart, so the readout under it doesn't jump.
    drawTail() {
      if (!this.cols || !this.range.preset || this.name !== S.view) return;
      if (this.plots.some((p) => p.u.cursor.left >= 0)) return;
      const { from, to } = this.resolve();
      const shown = this.tailed(this.cols);
      for (const p of this.plots) {
        p.u.setData(this.plotData(p, shown, this.cols), false);
        p.u.setScale('x', { min: from, max: to });
        showLatest(p.u);
      }
    }

    updateTitle(p, cols) {
      const panel = PANELS[p.id];
      if (!panel.total) return;
      const total = sum(cols[panel.total] || []);
      p.totalEl.textContent = withUnit(total, panel.total) + ' over this range';
    }

    build(kind, res) {
      this.plots.forEach((p) => p.u.destroy());
      this.plots = [];
      this.kind = kind;
      for (const c of this.containers) {
        c.el.replaceChildren();
        for (const id of c.panels) this.plots.push(this.makePlot(c.el, id, kind));
      }
    }

    makePlot(container, id, kind) {
      const panel = PANELS[id];
      const series = panel[kind];
      const group = this;
      // Axis text a shade darker than the muted grey, grid lines a bit firmer.
      const ink2 = cssVar('--chart-ink'), grid = cssVar('--chart-grid');
      const axisFont = '12px Inter, ui-sans-serif, system-ui, sans-serif';
      const labelFont = '600 12px Inter, ui-sans-serif, system-ui, sans-serif';
      const mainObs = series[0].key;
      const totalEl = el('span', { class: 'total' });
      const head = el('div', { class: 'chart-title' }, el('b', { text: panel.title }), totalEl);
      const box = el('div', { class: 'chart' });
      container.append(el('div', { class: 'chart-wrap', id: 'chart-' + this.name + '-' + id }, head, box));

      // The vertical range starts and ends on a round tick (75, 80 ... 90 %),
      // and the grid uses the same step: the bottom edge is a grid line.
      const scales = { x: { time: true }, y: {} };
      let yStep = 1;
      scales.y.range = (u, min, max) => {
        if (panel.range) { yStep = (panel.range[1] - panel.range[0]) / 4; return panel.range; }
        if (min == null || max == null) { yStep = 0.25; return [0, 1]; }
        if (panel.zero) min = 0;
        const [lo, hi, step] = niceRange(min, panel.zero ? Math.max(max, 1) : max, panel.clamp);
        yStep = step;
        return [lo, hi];
      };
      const axes = [
        {
          // No vertical grid lines, as on neowx: the time axis is enough.
          // Slanted labels, each anchored to a short tick.
          stroke: ink2, font: axisFont, grid: { show: false }, ticks: { show: true, size: 4, stroke: ink2, width: 1 },
          rotate: 40, size: 54, space: 36,
          border: { show: true, stroke: ink2, width: 1 },
          values: (u, splits, ai, space, incr) => splits.map((ts) => tickLabel(ts, incr)),
        },
        {
          // uPlot centres the labels on their line, so the lowest one runs
          // into the time axis: it draws them invisibly here and drawYLabels
          // paints them just above their line instead.
          stroke: 'transparent', font: axisFont, grid: { stroke: grid, width: 1 }, ticks: { show: false },
          border: { show: true, stroke: ink2, width: 1 },
          // The same width on every chart, so their grids line up.
          size: axisLeft(),
          splits: (u, ai, min, max) => {
            const out = [];
            for (let v = min; v <= max + yStep / 1e6; v += yStep) out.push(Math.round(v / yStep) * yStep);
            return out;
          },
          // Plain numbers, with as many decimals as the spacing needs
          // (22.0, 22.5); the unit sits once at the top, as on sofaskin.
          values: (u, splits) => {
            const step = splits.length > 1 ? Math.abs(splits[1] - splits[0]) : 1;
            let d = 0;
            while (d < 3 && Math.abs(step * 10 ** d - Math.round(step * 10 ** d)) > 1e-6) d++;
            yLabels = splits.map((v) => [v, fmt(v, d)]);
            return yLabels.map((l) => l[1]);
          },
        },
      ];
      // Night, day and twilight behind the plot, as on sofaskin, over ranges
      // short enough for the days to show.
      const night = cssVar('--chart-night'), day = cssVar('--chart-day'), dusk = cssVar('--chart-dusk');
      const drawSky = (uu) => {
        const st = S.meta && S.meta.station;
        const { min, max } = uu.scales.x;
        if (!st || !isNum(st.latitude) || !isNum(min) || max - min > 15 * DAY) return;
        const ctx = uu.ctx, { left, top, width, height } = uu.bbox;
        const xOf = (t) => uu.valToPos(t, 'x', true);
        const tw = 2400; // the twilight on each side, in seconds
        ctx.save();
        ctx.beginPath();
        ctx.rect(left, top, width, height);
        ctx.clip();
        ctx.fillStyle = night;
        ctx.fillRect(left, top, width, height);
        for (let t = min - DAY; t < max + DAY; t += DAY) {
          const sun = sunTimes(t, st.latitude, st.longitude);
          if (!sun) continue;
          const a = xOf(sun[0] - tw), b = xOf(sun[1] + tw);
          if (b < left || a > left + width || !(b > a)) continue;
          const g = ctx.createLinearGradient(a, 0, b, 0), edge = (2 * tw) / (sun[1] - sun[0] + 2 * tw);
          g.addColorStop(0, night);
          g.addColorStop(edge / 2, dusk);
          g.addColorStop(edge, day);
          g.addColorStop(1 - edge, day);
          g.addColorStop(1 - edge / 2, dusk);
          g.addColorStop(1, night);
          ctx.fillStyle = g;
          ctx.fillRect(a, top, b - a, height);
        }
        ctx.restore();
      };
      let yLabels = [];
      const yUnit = unitOf(mainObs);
      const drawYLabels = (uu) => {
        const ctx = uu.ctx, r = devicePixelRatio || 1;
        ctx.save();
        ctx.font = axisFont.replace(/^(\d+)px/, (m, n) => n * r + 'px');
        ctx.fillStyle = ink2;
        ctx.textAlign = 'right';
        ctx.textBaseline = 'bottom';
        const x = uu.bbox.left - 6 * r;
        for (const [v, text] of yLabels) ctx.fillText(text, x, uu.valToPos(v, 'y', true) - 1 * r);
        // The unit a space after the top number ("13 °C"). It sits above the
        // plot, so it can run past the axis without touching it.
        const unitY = uu.bbox.top - 1 * r;
        if (yUnit) { ctx.textAlign = 'left'; ctx.fillText(yUnit, x + 4 * r, unitY); }
        // A percentage axis on the right, drawn the same way, mirrored.
        if (uu.scales.pct) {
          const xr = uu.bbox.left + uu.bbox.width;
          ctx.textAlign = 'left';
          for (const v of PCT_SPLITS) ctx.fillText(String(v), xr + 6 * r, uu.valToPos(v, 'pct', true) - 1 * r);
          ctx.textAlign = 'right';
          ctx.fillText('%', xr + 2 * r, unitY);
        }
        ctx.restore();
      };
      if (series.some((s) => s.scale === 'dir')) {
        scales.dir = { range: [0, 360] };
        axes.push({ scale: 'dir', side: 1, stroke: ink2, font: axisFont, grid: { show: false }, ticks: { show: false }, size: axisRight(true),
          splits: () => [0, 90, 180, 270, 360], values: (u, splits) => splits.map((v) => ['N', 'E', 'S', 'W', 'N'][v / 90]) });
      }
      if (series.some((s) => s.scale === 'pct')) {
        scales.pct = { range: [0, 100] };
        // Drawn by drawYLabels, above their line like the left ones.
        axes.push({ scale: 'pct', side: 1, stroke: 'transparent', font: axisFont, grid: { show: false }, ticks: { show: false }, size: axisRight(true),
          splits: () => PCT_SPLITS, values: (u, splits) => splits.map((v) => String(v)) });
      }

      // Amount bars cover their own buckets: give each bar's time range.
      const amountTime = (ts) => {
        if (ts == null) return '';
        const st = group.amountStep || 3600;
        if (st === MONTH) return dtf({ month: 'long', year: 'numeric' }).format(ts * 1000);
        if (st === WEEK) return 'Week of ' + fDayShort(ts) + '/' + dayInfo(ts).y;
        if (st >= 86400) return dtf({ weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' }).format(ts * 1000).replace(',', '');
        return fDayShort(ts) + ' ' + fTime(ts) + '–' + fTime(ts + st);
      };
      // No right-hand axis: keep its room anyway on wider screens, so every
      // plot area has the same left and right edges.
      if (axes.length === 2) axes.push({ side: 1, scale: 'y', show: true, size: axisRight(false), grid: { show: false }, ticks: { show: false }, values: () => [] });
      const uSeries = [{ value: (u, ts) => (panel.amount ? amountTime(ts) : legendTime(ts, group.res)) }];
      for (const s of series) {
        const color = cssVar(s.color) || s.color;
        const conf = {
          label: s.label,
          scale: s.scale || 'y',
          stroke: s.width === 0 ? alpha(color, '00') : color,
          width: s.width === 0 ? 1 : s.width || 1.5,
          spanGaps: false,
          points: { show: false },
          value: (u, v) => (s.scale === 'dir' ? (isNum(v) ? compass(v) + ' ' + fmt(v, 0) + '°' : '–') : withUnit(v, s.key)),
        };
        if (s.dash) conf.dash = s.dash;
        // Shade below the curve, fading downwards.
        if (s.fill) {
          conf.fill = (uu) => {
            // Before the first layout the plot box has no size yet.
            if (!isFinite(uu.bbox.top) || !(uu.bbox.height > 0)) return alpha(color, '22');
            const g = uu.ctx.createLinearGradient(0, uu.bbox.top, 0, uu.bbox.top + uu.bbox.height);
            g.addColorStop(0, alpha(color, '55'));
            g.addColorStop(1, alpha(color, '05'));
            return g;
          };
          conf.fillTo = (uu, si) => uu.scales[uu.series[si].scale].min;
        }
        // Amounts: outlined bars with a light fill.
        if (s.bars) {
          conf.paths = uPlot.paths.bars({ size: [0.8, 60], align: 1 });
          conf.fill = alpha(color, '33');
          conf.width = 2;
        }
        if (s.points) {
          conf.paths = () => null;
          conf.points = { show: true, size: 2.5, width: 0, fill: alpha(color, '66'), stroke: alpha(color, '66') };
        }
        uSeries.push(conf);
      }

      // Shaded band between a daily high and low.
      const bands = [];
      series.forEach((s, i) => {
        if (!s.band) return;
        const j = series.findIndex((x) => x.key === s.band);
        if (j >= 0) bands.push({ series: [i + 1, j + 1], fill: alpha(cssVar(s.color), '2e') });
      });
      const width = Math.max(box.clientWidth, 280);
      const u = new uPlot({
        width,
        // Two per row: the same height for all, so the rows line up.
        // The same height for every chart and screen: on a phone a chart
        // is as tall as on a desktop, and an empty one (no rain) isn't
        // smaller than the others.
        height: this.opts.tall ? 260 : 240,
        tzDate: (ts) => (S.tz ? uPlot.tzDate(new Date(ts * 1e3), S.tz) : new Date(ts * 1e3)),
        scales, axes, series: uSeries, bands,
        // Room above the top line for its label and unit.
        padding: [16, 0, 0, 0],
        legend: { live: true },
        cursor: {
          sync: { key: this.syncKey },
          drag: { x: true, y: false, setScale: false },
          points: { size: 6 },
        },
        select: { show: true },
        hooks: {
          drawClear: [drawSky],
          draw: [drawYLabels],
          // Away from the cursor, the legend shows the latest values.
          setCursor: [(uu) => { if (uu.cursor.idx == null) showLatest(uu); }],
          setSelect: [(uu) => {
            const w = uu.select.width;
            if (w > 8) {
              const a = uu.posToVal(uu.select.left, 'x');
              const b = uu.posToVal(uu.select.left + w, 'x');
              group.setFixed(a, b);
            }
            uu.setSelect({ left: 0, width: 0, top: 0, height: 0 }, false);
          }],
        },
      }, [[]].concat(series.map(() => [])), box);
      this.enablePan(u);
      return { id, u, series, totalEl, box, mainObs };
    }

    // Pan: drag the time axis, or ⌘/Ctrl/Alt-drag the chart. All charts
    // follow the pointer; the data for the new range loads on release.
    enablePan(u) {
      const axis = u.root.querySelector('.u-axis');
      if (axis) axis.classList.add('pan');
      const start = (e, fromAxis) => {
        if (e.button !== 0 || (!fromAxis && !(e.metaKey || e.ctrlKey || e.altKey))) return;
        e.preventDefault();
        e.stopPropagation();
        const x0 = e.clientX, { from, to } = this.resolve(), width = u.bbox.width / devicePixelRatio;
        let shift = 0;
        D.body.classList.add('panning');
        const move = (ev) => {
          shift = Math.round(-((ev.clientX - x0) / width) * (to - from));
          const end = Math.min(to + shift, S.live.generated);
          const begin = end - (to - from);
          for (const p of this.plots) p.u.setScale('x', { min: begin, max: end });
        };
        const up = () => {
          D.removeEventListener('mousemove', move);
          D.removeEventListener('mouseup', up);
          D.body.classList.remove('panning');
          if (Math.abs(shift) < 1) return;
          const end = Math.min(to + shift, S.live.generated);
          if (end >= S.live.generated && this.lastPreset) this.setPreset(this.lastPreset);
          else this.setFixed(end - (to - from), end);
        };
        D.addEventListener('mousemove', move);
        D.addEventListener('mouseup', up);
      };
      // Capture on the root, so uPlot's own drag-to-zoom never starts.
      u.root.addEventListener('mousedown', (e) => start(e, axis && axis.contains(e.target)), true);
    }

    resize() {
      for (const p of this.plots) {
        const w = p.box.clientWidth;
        if (w > 0 && Math.abs(w - p.u.width) > 2) p.u.setSize({ width: w, height: p.u.height });
      }
    }
    rebuild() { this.kind = null; return this.refresh(); }
  }

  // ---------------------------------------------------------------- Now
  function sparkPath(values, w, h, lo, hi) {
    const n = values.length;
    if (n < 2) return '';
    const vals = values.filter(isNum);
    if (!vals.length) return '';
    lo = lo ?? Math.min(...vals);
    hi = hi ?? Math.max(...vals);
    if (hi - lo < 1e-9) { hi = lo + 1; }
    let d = '', pen = false;
    values.forEach((v, i) => {
      if (!isNum(v)) { pen = false; return; }
      const x = (i / (n - 1)) * w, y = h - 2 - ((v - lo) / (hi - lo)) * (h - 4);
      d += (pen ? 'L' : 'M') + x.toFixed(1) + ',' + y.toFixed(1);
      pen = true;
    });
    return d;
  }
  // Amounts as small rectangles: the 5-minute values summed by the hour,
  // with a gap between bars.
  function sparkBars(values, w, h, per) {
    per = per || 12;
    const sums = [];
    for (let i = 0; i < values.length; i += per) {
      const chunk = values.slice(i, i + per).filter(isNum);
      sums.push(chunk.length ? chunk.reduce((a, b) => a + b, 0) : null);
    }
    const n = sums.length, hi = maxOf(sums) || 1, slot = w / n, gap = Math.min(slot * 0.3, 4);
    let d = '';
    sums.forEach((v, i) => {
      if (!isNum(v) || v <= 0) return;
      const bh = Math.max((v / hi) * (h - 2), 2);
      d += 'M' + (i * slot + gap / 2).toFixed(1) + ',' + h + 'v' + (-bh).toFixed(1) + 'h' + (slot - gap).toFixed(1) + 'v' + bh.toFixed(1) + 'Z';
    });
    return d;
  }
  function spark(values, colorVar, opts) {
    opts = opts || {};
    const w = 300, h = 36;
    const color = 'var(' + colorVar + ')';
    const svg = sv('svg', { class: 'spark', viewBox: '0 0 ' + w + ' ' + h, preserveAspectRatio: 'none', 'aria-hidden': 'true' });
    if (opts.bars) svg.append(sv('path', { d: sparkBars(values, w, h), fill: color, 'fill-opacity': '0.35', stroke: color, 'stroke-width': '1.5', 'vector-effect': 'non-scaling-stroke' }));
    else {
      const d = sparkPath(values, w, h, opts.lo, opts.hi);
      if (opts.fill && d) svg.append(sv('path', { d: d + 'L' + w + ',' + h + 'L0,' + h + 'Z', fill: color, 'fill-opacity': '0.15', stroke: 'none' }));
      svg.append(sv('path', { d, fill: 'none', stroke: color, 'stroke-width': '2', 'vector-effect': 'non-scaling-stroke' }));
    }
    return svg;
  }

  const BEAUFORT = [[0.5, 'calm'], [1.6, 'light air'], [3.4, 'light breeze'], [5.5, 'gentle breeze'], [8, 'moderate breeze'], [10.8, 'fresh breeze'], [13.9, 'strong breeze'], [17.2, 'near gale'], [20.8, 'gale'], [24.5, 'strong gale'], [28.5, 'storm'], [32.7, 'violent storm'], [Infinity, 'hurricane']];
  function beaufort(speed) {
    const ms = toMs(speed);
    if (!isNum(ms)) return null;
    const i = BEAUFORT.findIndex(([lim]) => ms < lim);
    return { force: i, name: BEAUFORT[i][1] };
  }
  // WMO wording for the 3-hour pressure tendency.
  function pressureTrend(delta) {
    if (!isNum(delta)) return null;
    const d = Math.abs(toHpa(delta));
    const word = d < 0.1 ? 'steady' : d < 1.6 ? 'slowly' : d < 3.6 ? '' : d < 6 ? 'fast' : 'very fast';
    if (word === 'steady') return 'steady';
    return (delta > 0 ? 'rising' : 'falling') + (word ? ' ' + word : '');
  }
  function uvRisk(uv) {
    if (!isNum(uv)) return '';
    return uv < 3 ? 'low' : uv < 6 ? 'moderate' : uv < 8 ? 'high' : uv < 11 ? 'very high' : 'extreme';
  }

  function tile(chart, name, value, unit, subs, sparkNode, extra) {
    return el('button', { type: 'button', class: 'tile', 'data-chart': chart, title: 'Show the chart', onclick: () => showChart(chart) },
      el('div', { class: 'name' }, el('span', { text: name }), extra || el('span', { class: 'go', 'aria-hidden': 'true', text: '↓' })),
      el('div', { class: 'value' }, value, unit ? el('span', { class: 'unit', text: unit }) : null),
      subs.filter(Boolean).map((s) => (typeof s === 'string' ? el('div', { class: 'sub', text: s }) : s)),
      sparkNode);
  }
  function compassIcon(deg) {
    const svg = sv('svg', { class: 'compass', width: '40', height: '40', viewBox: '0 0 56 56', role: 'img', 'aria-label': isNum(deg) ? 'Wind from ' + compass(deg) : 'No wind direction' },
      sv('circle', { cx: 28, cy: 28, r: 25, fill: 'none', stroke: 'var(--line)', 'stroke-width': 2 }),
      sv('text', { x: 28, y: 11, 'text-anchor': 'middle', 'font-size': 9, fill: 'var(--muted)', text: 'N' }));
    const needle = sv('path', { class: 'needle', d: 'M28 12 L35 32 L28 27 L21 32 Z', fill: 'var(--wind)' });
    needle.style.transform = 'rotate(' + ((deg || 0) + 180) + 'deg)';
    needle.style.visibility = isNum(deg) ? 'visible' : 'hidden';
    needle.dataset.angle = String((deg || 0) + 180);
    svg.append(needle);
    return svg;
  }

  // The last 24 hours of the 5-minute series.
  function last24(key) {
    const two = S.live.two_days;
    const from = S.live.generated - 86400;
    const out = [];
    for (let i = 0; i < two.t.length; i++) if (two.t[i] >= from) out.push(two[key][i]);
    return out;
  }
  // The 5-minute value nearest to a moment.
  function valueAt(key, ts) {
    const two = S.live.two_days;
    let best = null, dist = Infinity;
    for (let i = 0; i < two.t.length; i++) {
      const d = Math.abs(two.t[i] + 150 - ts);
      if (d < dist && isNum(two[key][i])) { dist = d; best = two[key][i]; }
    }
    return dist <= 900 ? best : null;
  }

  // From a tile to its chart on the Now page, opening "more" if it's there.
  function showChart(id) {
    const target = () => D.getElementById('chart-now-' + id);
    const more = $('#now-more');
    if (target() && more.contains(target()) && !more.open) more.open = true;
    requestAnimationFrame(() => {
      const node = target();
      if (!node) return;
      const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
      node.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
      node.classList.remove('flash');
      void node.offsetWidth; // restart the animation
      node.classList.add('flash');
      setTimeout(() => node.classList.remove('flash'), 1500);
    });
  }

  // A value the loop packets keep up to date (see applyLoop).
  function live(key, v, digits) {
    const d = digits ?? DIGITS[key] ?? 1;
    return el('span', { 'data-live': key, 'data-digits': String(d), 'data-v': isNum(v) ? String(v) : null, text: fmt(v, d) });
  }
  function liveU(key, v) {
    return el('span', { 'data-live': key, 'data-unit': '1', 'data-v': isNum(v) ? String(v) : null, text: withUnit(v, key) });
  }
  const setWhen = (ts) => { $('#now-when').textContent = dtf({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(ts * 1000) + ', ' + fTimeS(ts); };

  function renderNow() {
    const L = S.live, c = L.current, today = L.today;
    const tUnit = S.units.outTemp || '';

    setWhen(L.generated);
    $('#now-temp').replaceChildren(live('outTemp', c.outTemp), el('span', { class: 'unit', text: tUnit }));
    $('#now-feels').replaceChildren(liveU('appTemp', c.appTemp));
    $('#now-dew').replaceChildren(liveU('dewpoint', c.dewpoint));

    const chips = [];
    const tr = L.trend.outTemp_1h;
    if (isNum(tr)) {
      const a = Math.abs(tr);
      chips.push(a < 0.3 ? el('span', { class: 'chip', text: '→ Steady over the last hour' })
        : el('span', { class: 'chip ' + (tr > 0 ? 'warm' : 'cold'), text: (tr > 0 ? '↑ Up ' : '↓ Down ') + fmt(a, 1) + '° in the last hour' }));
    }
    const yday = valueAt('outTemp', L.generated - 86400);
    if (isNum(yday) && isNum(c.outTemp)) {
      const d = c.outTemp - yday;
      chips.push(Math.abs(d) < 0.5 ? el('span', { class: 'chip', text: 'Same as yesterday at ' + fTime(L.generated) })
        : el('span', { class: 'chip ' + (d > 0 ? 'warm' : 'cold'), text: fmt(Math.abs(d), 1) + '° ' + (d > 0 ? 'warmer' : 'colder') + ' than yesterday at ' + fTime(L.generated) }));
    }
    $('#now-chips').replaceChildren(...chips);

    const lo = today.outTemp.min, hi = today.outTemp.max;
    $('#now-lo').replaceChildren('Today low ', el('b', { class: 'lo', text: withUnit(lo, 'outTemp') }), isNum(lo) ? ' at ' + fTimeS(today.outTemp.mintime) : '');
    $('#now-hi').replaceChildren('high ', el('b', { class: 'hi', text: withUnit(hi, 'outTemp') }), isNum(hi) ? ' at ' + fTimeS(today.outTemp.maxtime) : '');
    const pos = isNum(lo) && isNum(hi) && hi > lo ? ((c.outTemp - lo) / (hi - lo)) * 100 : 50;
    $('#now-mark').style.left = Math.min(Math.max(pos, 0), 100) + '%';

    // Tiles
    const tiles = [];
    const humTrend = L.trend.outHumidity_1h;
    tiles.push(tile('hum', 'Humidity', live('outHumidity', c.outHumidity), ' %', [
      el('div', { class: 'sub' }, 'Dew point ', liveU('dewpoint', c.dewpoint)),
      isNum(humTrend) && humTrend !== 0 ? signed(humTrend, 0) + ' % in the last hour' : 'Steady over the last hour',
    ], spark(last24('outHumidity'), '--hum', { fill: true })));

    const pt = L.trend.barometer_3h;
    const ptWords = pressureTrend(pt);
    tiles.push(tile('press', 'Barometer', live('barometer', c.barometer), ' ' + (S.units.barometer || ''), [
      el('div', { class: 'sub' + (ptWords && /fast/.test(ptWords) ? ' good' : ''), text: (pt > 0 ? '↑ ' : pt < 0 ? '↓ ' : '→ ') + signed(pt, 1) + ' in 3 h · ' + ptWords }),
      'Today ' + fmt(today.barometer.min, 1) + ' – ' + fmt(today.barometer.max, 1),
    ], spark(last24('barometer'), '--press', { fill: true })));

    const bf = beaufort(c.windSpeed);
    tiles.push(tile('wind', 'Wind', [live('windSpeed', c.windSpeed), el('span', { class: 'unit' }, '\u202f' + (S.units.windSpeed || '') + ' ', el('span', { 'data-live-dir': '', text: c.windSpeed > 0 ? c.windDirCompass || compass(c.windDir) : '' }))], null, [
      el('div', { class: 'sub' }, 'Gusts ', liveU('windGust', c.windGust)),
      bf ? 'Beaufort ' + bf.force + ' · ' + bf.name : '',
      'Max ' + withUnit(today.windGust.max, 'windGust') + (isNum(today.windGust.max) ? ' at ' + fTime(today.windGust.maxtime) : ''),
    ], spark(last24('windSpeed'), '--wind', { lo: 0, fill: true }), compassIcon(c.windSpeed > 0 ? c.windDir : null)));

    tiles.push(tile('rain', 'Rain today', live('dayRain', today.rain.sum), ' ' + (S.units.rain || ''), [
      el('div', { class: 'sub' }, 'Rate ', liveU('rainRate', c.rainRate)),
      'Yesterday ' + withUnit(L.totals.rain_yesterday, 'rain'),
      'Month ' + fmt(L.totals.rain_month, 1) + ' · year ' + withUnit(L.totals.rain_year, 'rain', 0),
    ], spark(last24('rain'), '--rain', { bars: true })));

    tiles.push(tile('solar', 'Sun', live('radiation', c.radiation), ' ' + (S.units.radiation || ''), [
      el('div', { class: 'sub' }, 'UV ', live('UV', c.UV), isNum(c.UV) ? ' · ' + uvRisk(c.UV) : ''),
      'Peak ' + withUnit(today.radiation.max, 'radiation') + ' · UV ' + fmt(today.UV.max, 1),
    ], spark(last24('radiation'), '--sun', { lo: 0, fill: true })));

    // Not live: the console's own daily ET (dayET in loop packets) doesn't
    // match weewx's, which the charts and history use.
    tiles.push(tile('et', 'ET', fmt(today.ET.sum, 1), ' ' + (S.units.ET || ''), [
      'Lost to evaporation today',
      'Month ' + fmt(L.totals.ET_month, 0) + ' · year ' + withUnit(L.totals.ET_year, 'ET', 0),
    ], spark(last24('ET'), '--et', { bars: true })));

    const it = L.trend.inTemp_1h;
    tiles.push(tile('indoor', 'Indoor temperature', live('inTemp', c.inTemp), S.units.inTemp || '', [
      'Today ' + withUnit(today.inTemp.min, 'inTemp') + ' – ' + withUnit(today.inTemp.max, 'inTemp'),
      isNum(it) && Math.abs(it) >= 0.2 ? signed(it, 1) + '° in the last hour' : (isNum(c.inTemp) && isNum(c.outTemp) ? fmt(Math.abs(c.inTemp - c.outTemp), 1) + '° ' + (c.inTemp >= c.outTemp ? 'warmer' : 'cooler') + ' than outside' : ''),
    ], spark(last24('inTemp'), '--intemp', { fill: true })));

    tiles.push(tile('indoor', 'Indoor humidity', live('inHumidity', c.inHumidity), ' %', [
      'Today ' + fmt(today.inHumidity.min, 0) + ' – ' + fmt(today.inHumidity.max, 0) + ' %',
      isNum(c.inHumidity) ? (c.inHumidity < 30 ? 'Dry air' : c.inHumidity > 60 ? 'Humid air' : 'Comfortable') : '',
    ], spark(last24('inHumidity'), '--inhum', { fill: true })));

    $('#now-tiles').replaceChildren(...tiles);
    renderSky();
    drawStrip();
    // The archive record is older than the last packet: put the packet back.
    if (S.loop && S.loop.dateTime > L.generated) applyLoop(S.loop, true);
  }

  // ---------------------------------------------------------------- loop
  // The latest LOOP packet (bin/user/modern_live.py writes data/loop.json
  // every couple of seconds), applied to the Now page in place.
  // The temperature card's strip: the last 6 hours of records, then the
  // loop packets that came after the last one.
  const STRIP_SPAN = 6 * 3600;
  function drawStrip() {
    const svg = $('#now-strip');
    const r = S.live.recent;
    const pts = r.t.map((t, i) => [t + 60, r.outTemp[i]]).filter(([, v]) => isNum(v));
    const lastRec = pts.length ? pts[pts.length - 1][0] : 0;
    for (const p of S.loopBuf || []) if (p.dateTime > lastRec && isNum(p.outTemp)) pts.push([p.dateTime, p.outTemp]);
    const end = pts.length ? pts[pts.length - 1][0] : 0;
    const t0 = end - STRIP_SPAN;
    while (pts.length && pts[0][0] < t0) pts.shift();
    if (pts.length < 2) { svg.replaceChildren(); $('#now-strip-range').textContent = ''; return; }
    const vals = pts.map(([, v]) => v);
    let lo = Math.min(...vals), hi = Math.max(...vals);
    if (hi - lo < 0.4) { const mid = (hi + lo) / 2; lo = mid - 0.2; hi = mid + 0.2; }
    const x = (t) => ((t - t0) / STRIP_SPAN) * 300, y = (v) => 40 - ((v - lo) / (hi - lo)) * 36;
    const d = pts.map(([t, v], i) => (i ? 'L' : 'M') + x(t).toFixed(1) + ',' + y(v).toFixed(1)).join('');
    const [lt, lv] = pts[pts.length - 1];
    svg.replaceChildren(
      sv('path', { d: d + 'L' + x(lt).toFixed(1) + ',44L' + x(pts[0][0]).toFixed(1) + ',44Z', fill: 'var(--temp)', 'fill-opacity': '0.1' }),
      sv('path', { d, fill: 'none', stroke: 'var(--temp)', 'stroke-width': '2', 'vector-effect': 'non-scaling-stroke' }),
      sv('circle', { cx: x(lt).toFixed(1), cy: y(lv).toFixed(1), r: 3, fill: 'var(--temp)' }));
    $('#now-strip-range').textContent = withUnit(Math.min(...vals), 'outTemp') + ' – ' + withUnit(Math.max(...vals), 'outTemp');
  }

  function applyLoop(pkt, quiet) {
    const first = !S.loop;
    S.loop = pkt;
    const lastBuf = S.loopBuf[S.loopBuf.length - 1];
    if (!lastBuf || pkt.dateTime > lastBuf.dateTime) {
      S.loopBuf.push(pkt);
      while (S.loopBuf.length && S.loopBuf[0].dateTime < pkt.dateTime - 900) S.loopBuf.shift();
    }
    quiet = quiet || first;
    D.querySelectorAll('[data-live]').forEach((node) => {
      const key = node.dataset.live, v = pkt[key];
      if (!isNum(v)) return;
      const text = node.dataset.unit ? withUnit(v, key) : fmt(v, +node.dataset.digits);
      if (node.textContent === text) return;
      const old = parseFloat(node.dataset.v);
      node.textContent = text;
      node.dataset.v = String(v);
      if (!quiet && isFinite(old) && v !== old) {
        node.classList.remove('up', 'down');
        void node.offsetWidth; // restart the animation
        node.classList.add(v > old ? 'up' : 'down');
      }
    });
    // Wind direction: the needle turns the short way round.
    const calm = !(pkt.windSpeed > 0) || !isNum(pkt.windDir);
    D.querySelectorAll('[data-live-dir]').forEach((n) => { n.textContent = calm ? '' : compass(pkt.windDir); });
    D.querySelectorAll('.needle').forEach((n) => {
      n.style.visibility = calm ? 'hidden' : 'visible';
      if (calm) return;
      const cur = parseFloat(n.dataset.angle) || 0;
      const delta = ((((pkt.windDir + 180 - cur) % 360) + 540) % 360) - 180;
      n.dataset.angle = String(cur + delta);
      n.style.transform = 'rotate(' + (cur + delta) + 'deg)';
    });
    // Where the temperature sits in today's range.
    const lo = Math.min(S.live.today.outTemp.min, pkt.outTemp), hi = Math.max(S.live.today.outTemp.max, pkt.outTemp);
    if (isNum(pkt.outTemp) && hi > lo) $('#now-mark').style.left = ((pkt.outTemp - lo) / (hi - lo)) * 100 + '%';
    // The bucket tipped.
    if (!quiet && pkt.rain > 0) {
      const rainTile = $('.tile[data-chart="rain"]');
      if (rainTile) {
        const drops = el('span', { class: 'drops', 'aria-hidden': 'true' },
          [18, 42, 63, 85].map((left, i) => el('i', { style: { left: left + '%', animationDelay: i * 0.12 + 's' } })));
        rainTile.append(drops);
        setTimeout(() => drops.remove(), 1600);
      }
    }
    drawStrip();
    setWhen(pkt.dateTime);
    if (!quiet) {
      const dot = $('#live-status .dot');
      dot.classList.remove('beat');
      void dot.offsetWidth;
      dot.classList.add('beat');
    }
    Object.values(S.groups).forEach((g) => g.drawTail());
    renderStatus();
  }

  let loopTimer = null;
  async function loopPoll() {
    clearTimeout(loopTimer);
    let delay = 2000;
    if (D.visibilityState === 'visible' && (S.view === 'now' || S.view === 'charts') && !S.paused) {
      try {
        const r = await fetch('data/loop.json', { cache: 'no-cache' });
        if (r.status === 404) delay = 300000; // no live service on this station
        else if (!r.ok) delay = 10000;
        else {
          const pkt = await r.json();
          const fresh = Date.now() / 1000 - pkt.dateTime < 60;
          if (fresh && (!S.loop || pkt.dateTime > S.loop.dateTime)) applyLoop(pkt);
          if (!fresh) { S.loop = null; delay = 10000; }
        }
      } catch (e) {
        delay = 10000;
      }
    } else delay = 5000;
    loopTimer = setTimeout(loopPoll, delay);
  }

  function renderSky() {
    const a = S.live.almanac, now = S.live.generated;
    const box = el('div', { class: 'sky' });
    if (isNum(a.sunrise) && isNum(a.sunset)) {
      const day = a.sunset - a.sunrise;
      const yday = isNum(a.sunset_yesterday) ? a.sunset_yesterday - a.sunrise_yesterday : null;
      const frac = (now - a.sunrise) / day;
      const W = 240, H = 110, x0 = 30, x1 = 210, base = 88;
      const svg = sv('svg', { class: 'sun-path', viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': 'Sunrise ' + fTime(a.sunrise) + ', sunset ' + fTime(a.sunset) },
        sv('line', { x1: 8, y1: base, x2: W - 8, y2: base, stroke: 'var(--line)', 'stroke-width': 1.5 }),
        sv('path', { d: 'M' + x0 + ' ' + base + ' Q' + (x0 + x1) / 2 + ' 0 ' + x1 + ' ' + base, fill: 'none', stroke: 'var(--sun)', 'stroke-width': 2, 'stroke-dasharray': '4 4' }),
        sv('text', { x: x0, y: 104, 'text-anchor': 'middle', 'font-size': 11, fill: 'var(--muted)', text: fTime(a.sunrise) }),
        sv('text', { x: x1, y: 104, 'text-anchor': 'middle', 'font-size': 11, fill: 'var(--muted)', text: fTime(a.sunset) }));
      if (frac >= 0 && frac <= 1) {
        // On the quadratic curve: x linear in the parameter, y = base - 2*(base)*f*(1-f)*... (peak at y 44)
        const x = x0 + (x1 - x0) * frac, y = base - 4 * (base / 2) * frac * (1 - frac);
        svg.append(sv('circle', { cx: x.toFixed(1), cy: y.toFixed(1), r: 8, fill: 'var(--sun)' }));
      }
      const dh = Math.floor(day / 3600), dm = Math.round((day % 3600) / 60);
      let change = '';
      if (isNum(yday)) {
        const s = Math.round(day - yday);
        const m = Math.floor(Math.abs(s) / 60), r = Math.abs(s) % 60;
        change = (s >= 0 ? ' · +' : ' · −') + (m ? m + ' min ' : '') + r + ' s on yesterday';
      }
      box.append(svg, el('div', { class: 'small', text: dh + ' h ' + String(dm).padStart(2, '0') + ' of daylight' + change }));
    }
    const f = Number(a.moon_fullness);
    if (isNum(f)) {
      const lit = f / 100, rx = Math.abs(2 * lit - 1) * 40;
      const waning = /waning|last/i.test(a.moon_phase || '');
      const moon = sv('svg', { width: 56, height: 56, viewBox: '0 0 100 100', role: 'img', 'aria-label': 'Moon: ' + a.moon_phase + ', ' + f + '% lit' },
        sv('circle', { cx: 50, cy: 50, r: 40, fill: '#343A40' }));
      if (lit > 0.01) {
        const d = lit >= 0.99 ? 'M50 10 A40 40 0 1 1 49.9 10 Z'
          : 'M50 10 A40 40 0 0 1 50 90 A' + rx.toFixed(1) + ' 40 0 0 ' + (lit > 0.5 ? 1 : 0) + ' 50 10 Z';
        moon.append(sv('path', { d, fill: '#F1F3F5', transform: waning ? 'translate(100 0) scale(-1 1)' : null }));
      }
      box.append(el('div', { class: 'sky-row' }, moon,
        el('div', { class: 't' }, el('b', { text: a.moon_phase }), el('span', { class: 'small muted', text: f + '% lit' }))));
    }
    $('#sky').replaceChildren(box);
  }

  // "Typical" for a date: the average high and low over the previous years,
  // within 3 days either side.
  function typicalFor(years, md) {
    const target = mdDoy(md);
    const highs = [], lows = [];
    const thisYear = currentY();
    for (const [y, f] of Object.entries(years)) {
      if (y === thisYear) continue;
      const s = f.series;
      for (let i = 0; i < s.t.length; i++) {
        const info = dayInfo(s.t[i] + 43200);
        let diff = Math.abs(mdDoy(info.md) - target);
        diff = Math.min(diff, 365 - diff);
        if (diff <= 3) {
          if (isNum(s.outTemp_max[i])) highs.push(s.outTemp_max[i]);
          if (isNum(s.outTemp_min[i])) lows.push(s.outTemp_min[i]);
        }
      }
    }
    return { hi: mean(highs), lo: mean(lows), years: Object.keys(years).filter((y) => y !== thisYear) };
  }

  async function renderNowHistory() {
    const years = await allYears();
    const today = dayInfo(S.live.generated);
    const typ = typicalFor(years, today.md);
    if (isNum(typ.hi)) {
      const ys = typ.years;
      $('#now-typical').textContent = 'Typical around ' + fDayMonth(S.live.generated) + ' (' + ys[0] + '–' + ys[ys.length - 1] + '): high ' + withUnit(typ.hi, 'outTemp') + ', low ' + withUnit(typ.lo, 'outTemp');
    }

    // This day, every year
    const rows = [];
    for (const y of Object.keys(years).sort()) {
      const s = years[y].series;
      for (let i = 0; i < s.t.length; i++) {
        if (dayInfo(s.t[i] + 43200).md === today.md) {
          rows.push({ y, hi: s.outTemp_max[i], lo: s.outTemp_min[i], rain: s.rain[i], t: s.t[i] });
          break;
        }
      }
    }
    $('#thisday-title').textContent = fDayMonth(S.live.generated) + ', every year';
    const lo = Math.floor(minOf(rows.map((r) => r.lo)) ?? 0), hi = Math.ceil(maxOf(rows.map((r) => r.hi)) ?? 1);
    const span = Math.max(hi - lo, 1);
    const list = rows.map((r) => {
      const isToday = r.y === String(today.y);
      const left = isNum(r.lo) ? ((r.lo - lo) / span) * 100 : 0;
      const width = isNum(r.hi) && isNum(r.lo) ? ((r.hi - r.lo) / span) * 100 : 0;
      return el('a', { class: 'row' + (isToday ? ' today' : ''), href: '#charts?from=' + r.t + '&to=' + (r.t + 86400), style: { textDecoration: 'none', color: 'inherit' },
        title: r.y + ': high ' + withUnit(r.hi, 'outTemp') + ', low ' + withUnit(r.lo, 'outTemp') + ', rain ' + withUnit(r.rain, 'rain') },
        el('span', { text: isToday ? 'Today' : r.y }),
        el('div', { class: 'track' }, isNum(r.hi) ? el('div', { class: 'bar', style: { left: left + '%', width: Math.max(width, 1.5) + '%' } }) : null),
        el('span', { class: 'rain', text: isNum(r.rain) && r.rain > 0 ? withUnit(r.rain, 'rain') : '–' }));
    });
    $('#thisday').replaceChildren(...list,
      el('div', { class: 'axis' }, el('span', { text: fmt(lo, 0) + '°' }), el('span', { text: fmt((lo + hi) / 2, 0) + '°' }), el('span', { text: fmt(hi, 0) + '°' })));
  }

  // Wind rose: how often the wind came from each direction, by strength.
  const ROSE_PERIODS = [{ id: '7d', label: '7 d', days: 7 }, { id: '30d', label: '30 d', days: 30 }, { id: '1y', label: '1 y', days: 365 }];
  let rosePeriod = '30d';
  async function renderRose() {
    const p = ROSE_PERIODS.find((x) => x.id === rosePeriod);
    const to = S.live.generated, from = to - p.days * 86400;
    const { cols } = await loadRange(from, to);
    const classesMs = [1.5, 3.3, 5.5, 7.9, Infinity];
    const colors = ['#A5D8FF', '#4DABF7', '#1C7ED6', '#1864AB', '#0B3D6E'];
    const bins = Array.from({ length: 16 }, () => [0, 0, 0, 0, 0]);
    let calm = 0, total = 0;
    for (let i = 0; i < cols.t.length; i++) {
      const sp = toMs(cols.windSpeed[i]), dir = cols.windDir[i];
      if (!isNum(sp)) continue;
      total++;
      if (sp < 0.5 || !isNum(dir)) { calm++; continue; }
      bins[Math.round(dir / 22.5) % 16][classesMs.findIndex((l) => sp < l)]++;
    }
    const R = 100, C = 115;
    const maxBin = Math.max(...bins.map((b) => sum(b)), 1);
    const svg = sv('svg', { viewBox: '0 0 230 230', role: 'img', 'aria-label': 'Wind rose for the last ' + p.label });
    for (const r of [R / 3, (2 * R) / 3, R]) svg.append(sv('circle', { cx: C, cy: C, r, fill: 'none', stroke: 'var(--grid)' }));
    bins.forEach((b, k) => {
      let acc = 0;
      b.forEach((n, ci) => {
        if (!n) return;
        const r0 = (acc / maxBin) * R, r1 = ((acc + n) / maxBin) * R;
        acc += n;
        const a0 = ((k * 22.5 - 9) * Math.PI) / 180, a1 = ((k * 22.5 + 9) * Math.PI) / 180;
        const pt = (r, a) => (C + r * Math.sin(a)).toFixed(1) + ',' + (C - r * Math.cos(a)).toFixed(1);
        svg.append(sv('path', { d: 'M' + pt(r0, a0) + ' L' + pt(r1, a0) + ' A' + r1.toFixed(1) + ',' + r1.toFixed(1) + ' 0 0 1 ' + pt(r1, a1) + ' L' + pt(r0, a1) + ' A' + r0.toFixed(1) + ',' + r0.toFixed(1) + ' 0 0 0 ' + pt(r0, a0) + 'Z', fill: colors[ci] }));
      });
    });
    [['N', C, 10], ['E', 226, C + 4], ['S', C, 228], ['W', 4, C + 4]].forEach(([t, x, y]) =>
      svg.append(sv('text', { x, y, 'text-anchor': t === 'E' ? 'end' : t === 'W' ? 'start' : 'middle', 'font-size': 11, fill: 'var(--muted)', text: t })));
    $('#rose').replaceChildren(svg);
    const unit = S.units.windSpeed || 'm/s';
    const edges = [0.5, ...classesMs.slice(0, 4)].map((v) => fmt(fromMs(v), unit === 'm/s' ? 1 : 0));
    const legend = colors.map((col, i) => el('span', {}, el('i', { style: { background: col } }), i < 4 ? edges[i] + '–' + edges[i + 1] : '> ' + edges[4]));
    legend.push(el('span', { text: unit + ' · calm ' + (total ? Math.round((calm / total) * 100) : 0) + '%' }));
    const seg = el('div', { class: 'seg', role: 'group', 'aria-label': 'Wind rose period' },
      ROSE_PERIODS.map((x) => el('button', { type: 'button', 'aria-pressed': String(x.id === rosePeriod), text: x.label, onclick: () => { rosePeriod = x.id; renderRose(); } })));
    $('#rose-period').replaceChildren(seg);
    $('#rose-legend').replaceChildren(...legend);
  }

  // ---------------------------------------------------------------- History
  const MEASURES = [
    { id: 'high', label: 'High', key: 'outTemp_max', kind: 'temp' },
    { id: 'low', label: 'Low', key: 'outTemp_min', kind: 'temp' },
    { id: 'rain', label: 'Rain', key: 'rain', kind: 'rain' },
    { id: 'gust', label: 'Gusts', key: 'windGust', kind: 'wind' },
    { id: 'sun', label: 'Sun', key: 'radiation_max', kind: 'sun' },
  ];
  let measure = 'high';
  function scaleFor(kind) {
    if (kind === 'temp') return {
      steps: [-5, 0, 5, 10, 15, 20, 25, 30, 35].map(fromC),
      colors: ['#1864AB', '#4DABF7', '#A5D8FF', '#DEE2E6', '#FFE8CC', '#FFC078', '#FF922B', '#E8590C', '#C92A2A', '#862E0B'],
      digits: 0, unit: S.units.outTemp,
    };
    if (kind === 'rain') return { steps: [0.2, 1, 3, 6, 10, 20].map((v) => (/in/.test(S.units.rain || '') ? v / 25.4 : v)), colors: ['var(--chip)', '#D0EBFF', '#A5D8FF', '#74C0FC', '#339AF0', '#1C7ED6', '#1864AB'], digits: 1, unit: S.units.rain };
    if (kind === 'wind') return { steps: [5, 8, 11, 14, 17, 20].map(fromMs), colors: ['var(--chip)', '#C3FAE8', '#96F2D7', '#38D9A9', '#12B886', '#087F5B', '#0B4F3C'], digits: 0, unit: S.units.windGust };
    return { steps: [100, 250, 400, 600, 800, 1000], colors: ['#495057', '#868E96', '#FFE066', '#FCC419', '#FAB005', '#F59F00', '#E67700'], digits: 0, unit: S.units.radiation };
  }
  const colorIn = (scale, v) => scale.colors[scale.steps.filter((s) => v >= s).length];

  async function renderHistory() {
    const years = await allYears();
    const ylist = Object.keys(years).sort();
    const year = S.params.year && years[S.params.year] ? S.params.year : currentY();
    const f = years[year], s = f.series;
    const isCurrent = year === currentY();
    $('#history-title').textContent = isCurrent ? year + ', so far' : year;
    $('#history-years').replaceChildren(...ylist.map((y) => el('button', { type: 'button', 'aria-pressed': String(y === year), text: y, onclick: () => { location.hash = '#history?year=' + y; } })));

    // Summary cards
    const recs = f.records;
    const hot = s.outTemp_max.filter((v) => isNum(v) && toC(v) >= 30).length;
    const warm = s.outTemp_max.filter((v) => isNum(v) && toC(v) >= 25).length;
    const frost = s.outTemp_min.filter((v) => isNum(v) && toC(v) < 0).length;
    const rainy = s.rain.filter((v) => isNum(v) && toMm(v) >= 1).length;
    const missing = s.t.filter((t, i) => !isNum(s.outTemp_max[i])).length;
    // Typical rain to this point of the year: monthly averages of complete years.
    const monthly = monthlyRain(years);
    const lastDay = dayInfo(s.t[s.t.length - 1] + 43200);
    let typical = 0;
    for (let m = 1; m <= 12; m++) {
      if (!isCurrent || m < lastDay.m) typical += monthly.avg[m - 1] || 0;
      else if (m === lastDay.m) typical += (monthly.avg[m - 1] || 0) * (lastDay.d / new Date(Date.UTC(+year, m, 0)).getUTCDate());
    }
    const rainTotal = sum(s.rain);
    const pct = typical ? Math.round((rainTotal / typical) * 100) : null;
    const stat = (label, valNode, cls, d, dcls) => el('div', { class: 'card stat' }, el('div', { class: 'label', text: label }), el('div', { class: 'v ' + (cls || '') }, valNode), el('div', { class: 'd ' + (dcls || ''), text: d }));
    $('#history-summary').replaceChildren(
      stat('Hottest', withUnit(recs.outTemp_max.value, 'outTemp'), 'hot', recs.outTemp_max.time ? 'on ' + fDate(recs.outTemp_max.time) + ' at ' + fTimeS(recs.outTemp_max.time) : ''),
      stat('Coldest', withUnit(recs.outTemp_min.value, 'outTemp'), 'cold', recs.outTemp_min.time ? 'on ' + fDate(recs.outTemp_min.time) + ' at ' + fTimeS(recs.outTemp_min.time) : ''),
      stat('Rain', [fmt(rainTotal, 0), el('span', { class: 'unit', text: ' ' + (S.units.rain || '') })], '', pct != null ? pct + ' % of a typical ' + (isCurrent ? 'year to date' : 'year') : '', pct != null && (pct < 75 || pct > 125) ? 'warn' : ''),
      stat('Days', [String(warm), el('span', { class: 'unit', text: ' ≥ 25°C' })], '', hot + ' days ≥ 30°C · ' + frost + ' frosty · ' + rainy + ' with rain' + (missing ? ' · ' + missing + ' without data' : ''), missing ? 'warn' : ''));

    // Calendar heatmap
    const m = MEASURES.find((x) => x.id === measure);
    $('#calendar-measures').replaceChildren(...MEASURES.map((x) => el('button', { type: 'button', 'aria-pressed': String(x.id === measure), text: x.label, onclick: () => { measure = x.id; renderHistory(); } })));
    const scale = scaleFor(m.kind);
    const jan1 = dayInfo(Date.UTC(+year, 0, 1, 12) / 1000);
    const offset = jan1.wd;
    const cal = el('div', { class: 'cal' });
    ['Mon', '', 'Wed', '', 'Fri', '', 'Sun'].forEach((w, i) => cal.append(el('span', { class: 'wlabel', text: w, style: { gridRow: String(i + 2), gridColumn: '1' } })));
    for (let mo = 0; mo < 12; mo++) {
      const doy = Math.round((Date.UTC(+year, mo, 1) - Date.UTC(+year, 0, 1)) / 86400000);
      cal.append(el('span', { class: 'mlabel', text: MONTHS[mo], style: { gridColumn: String(Math.floor((doy + offset) / 7) + 2) + ' / span 3', gridRow: '1' } }));
    }
    const byDoy = new Map();
    s.t.forEach((t, i) => byDoy.set(dayInfo(t + 43200).doy, i));
    const ndays = (Date.UTC(+year + 1, 0, 1) - Date.UTC(+year, 0, 1)) / 86400000;
    for (let doy = 0; doy < ndays; doy++) {
      const col = Math.floor((doy + offset) / 7) + 2, row = ((doy + offset) % 7) + 2;
      const i = byDoy.get(doy);
      const style = { gridColumn: String(col), gridRow: String(row) };
      if (i == null) { cal.append(el('span', { class: 'gap', style })); continue; }
      const v = s[m.key][i];
      const date = fDate(s.t[i] + 43200);
      if (!isNum(v)) { cal.append(el('span', { class: 'day none', style, title: date + ': no data' })); continue; }
      style.background = colorIn(scale, v);
      cal.append(el('button', { type: 'button', class: 'day', style, title: date + ': ' + withUnit(v, m.key), 'aria-label': date + ', ' + m.label.toLowerCase() + ' ' + withUnit(v, m.key),
        onclick: () => { location.hash = '#charts?from=' + s.t[i] + '&to=' + (s.t[i] + 86400); } }));
    }
    $('#calendar').replaceChildren(cal);
    // Cells as large as the card allows, 10 to 22 px.
    const avail = $('.calendar-wrap').clientWidth - 40;
    cal.style.setProperty('--cell', Math.max(10, Math.min(22, Math.floor(avail / 54) - 3)) + 'px');
    const legend = scale.colors.map((col, i) => {
      const lo = i === 0 ? null : scale.steps[i - 1], hi = scale.steps[i];
      const lab = lo == null ? '< ' + fmt(hi, scale.digits) : hi == null ? '≥ ' + fmt(lo, scale.digits) : fmt(lo, scale.digits) + '–' + fmt(hi, scale.digits);
      return el('span', {}, el('i', { style: { background: col } }), lab);
    });
    $('#calendar-legend').replaceChildren(...legend, el('span', { text: scale.unit || '' }), el('span', { style: { marginLeft: 'auto' }, text: 'Pick a day to open its charts' }));

    renderMonthCharts(years, year);
    renderRainYears(years);
  }

  function monthlyRain(years) {
    const per = Array.from({ length: 12 }, () => []);
    const byYear = {};
    const first = dayInfo(S.meta.first);
    const cur = dayInfo(S.live.generated);
    for (const [y, f] of Object.entries(years)) {
      const s = f.series;
      const tot = new Array(12).fill(0), has = new Array(12).fill(false);
      s.t.forEach((t, i) => {
        const m = dayInfo(t + 43200).m - 1;
        if (isNum(s.rain[i])) { tot[m] += s.rain[i]; has[m] = true; }
      });
      byYear[y] = tot.map((v, i) => (has[i] ? v : null));
      // Only complete months make the average.
      tot.forEach((v, i) => {
        const ym = y + '-' + String(i + 1).padStart(2, '0');
        if (has[i] && ym !== first.ym && ym !== cur.ym) per[i].push(v);
      });
    }
    return { avg: per.map(mean), byYear };
  }

  function barChart(groups, opts) {
    // groups: [{label, bars: [{lo, hi, color, title}]}], drawn as columns.
    const W = 640, H = 220, padL = 36, padB = 22, padT = 8;
    const all = groups.flatMap((g) => g.bars.flatMap((b) => [b.lo, b.hi])).filter(isNum);
    const rawLo = opts.zero ? 0 : Math.min(...all), rawHi = Math.max(...all);
    const step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500].find((st) => (rawHi - rawLo) / st <= 5) || 1000;
    const lo = Math.floor(rawLo / step) * step;
    let hi = Math.ceil(rawHi / step) * step;
    if (!(hi > lo)) hi = lo + step;
    const y = (v) => padT + (H - padT - padB) * (1 - (v - lo) / (hi - lo));
    const svg = sv('svg', { viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': opts.label });
    for (let v = lo; v <= hi + 1e-9; v += step) {
      svg.append(sv('line', { x1: padL, x2: W, y1: y(v), y2: y(v), stroke: 'var(--grid)' }),
        sv('text', { x: padL - 6, y: y(v) + 4, 'text-anchor': 'end', 'font-size': 11, fill: 'var(--muted)', text: fmt(v, 0) }));
    }
    const gw = (W - padL) / groups.length;
    groups.forEach((g, gi) => {
      const n = g.bars.length, bw = Math.min((gw * 0.7) / n, 18);
      const x0 = padL + gi * gw + (gw - bw * n) / 2;
      g.bars.forEach((b, bi) => {
        if (!isNum(b.hi)) return;
        const top = y(b.hi), bottom = y(isNum(b.lo) ? b.lo : lo);
        svg.append(sv('rect', { x: x0 + bi * bw, y: top, width: bw - 2, height: Math.max(bottom - top, 1.5), rx: 2, fill: b.color }, sv('title', { text: b.title })));
      });
      svg.append(sv('text', { x: padL + gi * gw + gw / 2, y: H - 6, 'text-anchor': 'middle', 'font-size': 11, fill: 'var(--muted)', text: g.label }));
    });
    return el('div', { class: 'bars-chart' }, svg);
  }

  function renderMonthCharts(years, year) {
    const s = years[year].series;
    const per = (src, key) => {
      const out = Array.from({ length: 12 }, () => []);
      src.t.forEach((t, i) => out[dayInfo(t + 43200).m - 1].push(src[key][i]));
      return out.map(mean);
    };
    const hiY = per(s, 'outTemp_max'), loY = per(s, 'outTemp_min');
    const allHi = Array.from({ length: 12 }, () => []), allLo = Array.from({ length: 12 }, () => []);
    for (const [y, f] of Object.entries(years)) {
      if (y === year) continue;
      per(f.series, 'outTemp_max').forEach((v, i) => isNum(v) && allHi[i].push(v));
      per(f.series, 'outTemp_min').forEach((v, i) => isNum(v) && allLo[i].push(v));
    }
    const avgHi = allHi.map(mean), avgLo = allLo.map(mean);
    $('#tmonth-legend').replaceChildren(el('span', { style: { color: 'var(--temp)' }, text: '■ ' }), year + ' average low → high  ', el('span', { style: { color: 'var(--line)' }, text: '■ ' }), 'other years');
    $('#temp-months').replaceChildren(barChart(MONTHS.map((mo, i) => ({
      label: mo,
      bars: [
        { lo: avgLo[i], hi: avgHi[i], color: 'var(--line)', title: mo + ', other years: ' + withUnit(avgLo[i], 'outTemp') + ' → ' + withUnit(avgHi[i], 'outTemp') },
        { lo: loY[i], hi: hiY[i], color: 'var(--temp)', title: mo + ' ' + year + ': ' + withUnit(loY[i], 'outTemp') + ' → ' + withUnit(hiY[i], 'outTemp') },
      ],
    })), { label: 'Average daily low and high by month' }));

    const rain = monthlyRain(years);
    const ry = rain.byYear[year];
    $('#rmonth-legend').replaceChildren(el('span', { style: { color: 'var(--rain)' }, text: '■ ' }), year + '  ', el('span', { style: { color: 'var(--line)' }, text: '■ ' }), 'average');
    $('#rain-months').replaceChildren(barChart(MONTHS.map((mo, i) => ({
      label: mo,
      bars: [
        { lo: 0, hi: rain.avg[i], color: 'var(--line)', title: mo + ', average: ' + withUnit(rain.avg[i], 'rain', 0) },
        { lo: 0, hi: ry[i], color: 'var(--rain)', title: mo + ' ' + year + ': ' + withUnit(ry[i], 'rain', 1) },
      ],
    })), { zero: true, label: 'Rain by month' }));
    const dry = MONTHS.filter((mo, i) => isNum(ry[i]) && isNum(rain.avg[i]) && ry[i] < rain.avg[i] * 0.3);
    const wet = MONTHS.filter((mo, i) => isNum(ry[i]) && isNum(rain.avg[i]) && ry[i] > rain.avg[i] * 1.8);
    const notes = [];
    if (dry.length) notes.push('Much drier than usual: ' + dry.join(', ') + '.');
    if (wet.length) notes.push('Much wetter than usual: ' + wet.join(', ') + '.');
    $('#rain-months-note').textContent = notes.join(' ');
  }

  function renderRainYears(years) {
    const first = dayInfo(S.meta.first), cur = dayInfo(S.live.generated);
    const rows = Object.keys(years).sort().map((y) => ({ y, total: sum(years[y].series.rain), partial: y === String(first.y) || y === String(cur.y) }));
    const full = rows.filter((r) => !r.partial).map((r) => r.total);
    const avg = mean(full);
    const max = Math.max(...rows.map((r) => r.total), avg || 0) * 1.05;
    $('#rain-years').replaceChildren(el('div', { class: 'yearbars' }, rows.map((r) => el('div', { class: 'row' },
      el('a', { href: '#history?year=' + r.y, text: r.y }),
      el('div', { class: 'track' },
        el('div', { class: 'fill' + (r.partial ? ' partial' : ''), style: { width: (r.total / max) * 100 + '%' } }),
        isNum(avg) ? el('div', { class: 'avg', title: 'Average of complete years: ' + withUnit(avg, 'rain', 0), style: { left: (avg / max) * 100 + '%' } }) : null),
      el('span', { class: 'val', text: withUnit(r.total, 'rain', 0) + (r.partial ? (r.y === String(cur.y) ? ' so far' : ' from ' + fDateShort(S.meta.first)) : '') }))),
    el('div', { class: 'small muted', text: 'The black mark is the average of complete years: ' + withUnit(avg, 'rain', 0) + '.' })));
  }

  // ---------------------------------------------------------------- Records
  const RECORDS = [
    ['outTemp_max', 'Highest temperature', 'outTemp'],
    ['outTemp_min', 'Lowest temperature', 'outTemp'],
    ['windGust_max', 'Strongest gust', 'windGust'],
    ['rain_maxsum', 'Wettest day', 'rain', 'day'],
    ['rainRate_max', 'Highest rain rate', 'rainRate'],
    ['barometer_max', 'Highest barometer', 'barometer'],
    ['barometer_min', 'Lowest barometer', 'barometer'],
    ['outHumidity_min', 'Driest air', 'outHumidity'],
    ['radiation_max', 'Strongest sun', 'radiation'],
    ['UV_max', 'Highest UV', 'UV'],
    ['inTemp_max', 'Warmest indoors', 'inTemp'],
    ['inTemp_min', 'Coolest indoors', 'inTemp'],
  ];
  const isSuspect = (key, v) => {
    const obs = key.replace(/_(max|min|maxsum)$/, '');
    const lim = S.meta.suspect && S.meta.suspect[obs];
    return isNum(lim) && isNum(v) && v > lim;
  };
  const lowerIsRecord = (key) => /_min$/.test(key);

  async function renderRecords() {
    const years = await allYears();
    const ylist = Object.keys(years).sort();
    $('#records-title').textContent = 'Station records since ' + fDate(S.meta.first);
    const head = el('thead', {}, el('tr', {}, el('th', { scope: 'col', style: { width: '40%' }, text: 'Record' }), el('th', { scope: 'col', class: 'num', style: { width: '25%' }, text: 'Value' }), el('th', { scope: 'col', style: { width: '35%' }, text: 'When' })));
    const body = el('tbody');
    for (const [key, label, obs, kind] of RECORDS) {
      let r = S.meta.records[key];
      if (!r || !isNum(r.value)) continue;
      // A reading past the suspect limit is a glitch (sensor maintenance,
      // a stuck bucket...): the record is the best credible value instead,
      // from the yearly records.
      if (isSuspect(key, r.value)) {
        r = null;
        for (const y of ylist) {
          const yr = years[y].records[key];
          if (yr && isNum(yr.value) && !isSuspect(key, yr.value) && (!r || yr.value > r.value)) r = yr;
        }
        if (!r) continue;
      }
      const when = kind === 'day' ? fDate(r.time + 43200) : fDateTime(r.time);
      body.append(el('tr', {}, el('th', { scope: 'row', text: label }), el('td', { class: 'num', text: withUnit(r.value, obs) }),
        el('td', {}, el('a', { href: '#charts?from=' + (r.time - 43200) + '&to=' + (r.time + 43200), text: when }))));
    }
    $('#records-all').replaceChildren(head, body);

    // Year by year, best of each column highlighted.
    const cols = [['outTemp_max', 'High'], ['outTemp_min', 'Low'], ['windGust_max', 'Gust'], ['rain_maxsum', 'Wettest day'], ['rainRate_max', 'Rain rate'], ['barometer_max', 'Barometer max'], ['barometer_min', 'Barometer min'], ['radiation_max', 'Sun'], ['UV_max', 'UV']];
    const obsOf = Object.fromEntries(RECORDS.map(([k, , o]) => [k, o]));
    const best = {};
    for (const [k] of cols) {
      for (const y of ylist) {
        const v = years[y].records[k] && years[y].records[k].value;
        if (!isNum(v) || isSuspect(k, v)) continue;
        if (best[k] == null || (lowerIsRecord(k) ? v < best[k] : v > best[k])) best[k] = v;
      }
    }
    const yhead = el('thead', {}, el('tr', {}, el('th', { scope: 'col', text: 'Year', style: { width: '8%' } }), el('th', { scope: 'col', class: 'num', text: 'Rain', style: { width: '10%' } }),
      cols.map(([, l]) => el('th', { scope: 'col', class: 'num', text: l, style: { width: (82 / cols.length).toFixed(1) + '%' } }))));
    const ybody = el('tbody', {}, ylist.slice().reverse().map((y) => el('tr', {},
      el('th', { scope: 'row' }, el('a', { href: '#history?year=' + y, text: y })),
      el('td', { class: 'num', text: withUnit(sum(years[y].series.rain), 'rain', 0) }),
      cols.map(([k]) => {
        const r = years[y].records[k];
        const v = r && r.value;
        if (isSuspect(k, v)) return el('td', { class: 'num muted', title: 'Ignored a suspect ' + withUnit(v, obsOf[k]) + ' on ' + fDateTime(r.time), text: '–' });
        return el('td', { class: 'num' + (v === best[k] ? ' best' : ''), title: r && r.time ? fDateTime(r.time) : '', text: withUnit(v, obsOf[k]) });
      }))));
    $('#records-years').replaceChildren(yhead, ybody);
  }

  // ---------------------------------------------------------------- NOAA
  async function renderNoaa() {
    const list = $('#noaa-list');
    const file = S.params.f;
    const byYear = {};
    for (const ym of S.meta.months) (byYear[ym.slice(0, 4)] = byYear[ym.slice(0, 4)] || []).push(ym);
    list.replaceChildren(...Object.keys(byYear).sort().reverse().map((y) => el('div', { class: 'y' },
      el('a', { class: 'year', href: '#noaa?f=NOAA-' + y, 'aria-current': String(file === 'NOAA-' + y), text: y }),
      byYear[y].map((ym) => el('a', { href: '#noaa?f=NOAA-' + ym, 'aria-current': String(file === 'NOAA-' + ym), text: MONTHS[+ym.slice(5) - 1] })))));
    if (!file || !/^NOAA-\d{4}(-\d{2})?$/.test(file)) return;
    const pre = $('#noaa-text');
    pre.textContent = 'Loading…';
    try {
      const r = await fetch('NOAA/' + file + '.txt', { cache: 'no-cache' });
      pre.textContent = r.ok ? await r.text() : 'Not found.';
    } catch (e) {
      pre.textContent = 'Could not load it: ' + e.message;
    }
  }

  // ---------------------------------------------------------------- views
  const VIEWS = ['now', 'charts', 'history', 'records', 'noaa'];
  function parseHash() {
    const h = location.hash.replace(/^#/, '');
    const [view, query] = h.split('?');
    return { view: VIEWS.includes(view) ? view : 'now', params: Object.fromEntries(new URLSearchParams(query || '')) };
  }

  async function route() {
    const { view, params } = parseHash();
    S.view = view;
    S.params = params;
    for (const v of VIEWS) $('#view-' + v).hidden = v !== view;
    D.querySelectorAll('.tabs a').forEach((a) => a.setAttribute('aria-current', a.dataset.view === view ? 'page' : 'false'));
    try {
      if (view === 'now') {
        S.groups.now.resize();
        if (!S.groups.now.plots.length) await S.groups.now.refresh();
      } else if (view === 'charts') {
        const g = S.groups.charts;
        if (params.from && params.to) g.setFixed(+params.from, +params.to);
        else if (!g.plots.length) await g.refresh();
        else g.resize();
      } else if (view === 'history') await renderHistory();
      else if (view === 'records') await renderRecords();
      else if (view === 'noaa') await renderNoaa();
    } catch (e) {
      console.error(e);
    }
  }

  // ---------------------------------------------------------------- live
  // How long ago, to the second while it's recent.
  function ago(seconds) {
    const s = Math.max(0, Math.round(seconds));
    if (s < 120) return s + ' s ago';
    if (s < 3600) return Math.round(s / 60) + ' min ago';
    if (s < 86400 * 2) return Math.round(s / 3600) + ' h ago';
    return Math.round(s / 86400) + ' days ago';
  }

  // A reading is stamped with the end of its archive interval, and weewx
  // publishes it a little later (archive_delay, then the reports): show both
  // when it's from and how long ago the file appeared.
  function renderStatus() {
    if (!S.live) return;
    const now = Date.now() / 1000;
    const box = $('#live-status');
    box.classList.toggle('paused', !!S.paused);
    if (S.paused) {
      box.classList.remove('stale');
      $('.text', box).textContent = 'Paused at ' + fTimeS(liveEnd());
      return;
    }
    if (S.loop && now - S.loop.dateTime < 60) {
      box.classList.remove('stale');
      $('.text', box).textContent = 'Live · ' + fTimeS(S.loop.dateTime) + ' · ' + ago(now - S.loop.dateTime);
      return;
    }
    const stale = now - S.live.generated > 5 * 60;
    box.classList.toggle('stale', stale);
    $('.text', box).textContent = stale
      ? 'No new data since ' + fDayShort(S.live.generated) + ' ' + fTime(S.live.generated) + ' · ' + ago(now - S.live.generated)
      : 'Live · ' + fTimeS(S.live.generated) + ' reading · updated ' + ago(now - S.published);
  }

  async function fetchLive() {
    const r = await fetch('data/live.json', { cache: 'no-cache' });
    if (!r.ok) throw new Error('live.json: HTTP ' + r.status);
    const live = await r.json();
    const modified = Date.parse(r.headers.get('Last-Modified') || '') / 1000;
    return { live, published: isFinite(modified) ? Math.max(modified, live.generated) : live.generated };
  }

  // Poll just after the next file should appear: one archive interval after
  // this one, plus the lag we saw between a reading's time and its file.
  // Too early: try again every 5 s.
  async function poll() {
    let delay = 60000;
    try {
      const got = await fetchLive();
      const fresh = got.live.generated !== S.latest.live.generated;
      S.latest = got;
      if (!S.paused) commitLive();
      const g = got.live.generated;
      const due = (g + (got.live.interval || 1) * 60 + S.lag + 2) * 1000 - Date.now();
      delay = fresh || due > 0 ? Math.max(due, 3000) : 5000;
      // Station down: don't hammer the server.
      if (Date.now() / 1000 - g > 10 * 60) delay = 60000;
    } catch (e) {
      console.warn(e);
      delay = 30000;
    }
    renderStatus();
    setTimeout(poll, Math.min(delay, 120000));
  }

  // Show the newest live.json: the page, and the charts that end now.
  function commitLive() {
    const { live, published } = S.latest;
    // A new version of the app was deployed: load it.
    if (S.app && live.app && live.app !== S.app) { location.reload(); return; }
    if (live.generated === S.live.generated) return;
    S.live = live;
    S.published = published;
    S.lag = Math.min(Math.max(published - live.generated, 0), 120);
    renderNow();
    for (const g of Object.values(S.groups)) if (g.range.preset && g.plots.length) g.refresh();
  }

  function setPaused(paused) {
    S.paused = paused;
    const b = $('#live-pause');
    b.setAttribute('aria-pressed', String(paused));
    b.textContent = paused ? 'Resume' : 'Pause';
    b.title = paused ? 'Catch up and follow the station again' : 'Freeze the readings and charts';
    if (!paused) {
      commitLive();
      loopPoll();
    }
    renderStatus();
  }

  async function start() {
    S.meta = await getJSON('data/meta.json', 3600000);
    const first = await fetchLive();
    S.live = first.live;
    S.latest = first;
    S.loopBuf = [];
    S.app = first.live.app;
    S.published = first.published;
    S.lag = Math.min(Math.max(first.published - first.live.generated, 0), 120);
    S.tz = S.meta.timezone || undefined;
    S.units = S.meta.units;

    const st = S.meta.station;
    D.title = st.location + ' · weather';
    $('#station-name').textContent = st.location;
    $('#station-info').textContent = [st.hardware, fmt(Math.abs(st.latitude), 3) + '° ' + (st.latitude >= 0 ? 'N' : 'S'), fmt(Math.abs(st.longitude), 3) + '° ' + (st.longitude >= 0 ? 'E' : 'W'), st.altitude != null ? st.altitude + ' ' + (st.altitude_unit === 'meters' ? 'm' : st.altitude_unit) : null].filter(Boolean).join(' · ');
    $('#foot').textContent = 'Data since ' + fDate(S.meta.first) + ' · weewx ' + S.meta.weewx_version + ' · modern skin ' + S.meta.skin_version;

    renderNow();
    renderStatus();
    setInterval(renderStatus, 1000);

    S.groups.now = new ChartGroup('now', [
      { el: $('#now-charts'), panels: ['temp', 'rain', 'press', 'wind', 'hum', 'indoor'] },
      { el: $('#now-charts-more'), panels: ['dew', 'solar', 'uv', 'et'] },
    ], { preset: '24h', onRange: (g) => { $('#now-range-title').textContent = g.title(); } });
    S.groups.charts = new ChartGroup('charts', [
      { el: $('#charts-all'), panels: ['temp', 'rain', 'press', 'wind', 'hum', 'indoor', 'dew', 'solar', 'uv', 'et'] },
    ], {
      preset: '7d', tall: true,
      onRange: (g) => {
        const { from, to } = g.resolve();
        $('#charts-range-title').textContent = g.title();
        $('#pick-from').value = new Date(from * 1000).toISOString().slice(0, 10);
        $('#pick-to').value = new Date(to * 1000).toISOString().slice(0, 10);
      },
      onDrawn: (g, res) => { $('#charts-resolution').textContent = 'Showing ' + RES_LABEL[res] + ' · drag across a chart to zoom in'; },
    });
    S.groups.charts.opts.onRange(S.groups.charts);

    $('#hero-chart').addEventListener('click', () => showChart('temp'));
    const more = $('#now-more');
    more.open = localStorage.getItem('wx-more') === '1';
    more.addEventListener('toggle', () => {
      localStorage.setItem('wx-more', more.open ? '1' : '0');
      S.groups.now.resize();
    });
    $('#date-pick').addEventListener('submit', (e) => {
      e.preventDefault();
      const a = Date.parse($('#pick-from').value), b = Date.parse($('#pick-to').value);
      if (isFinite(a) && isFinite(b) && b >= a) S.groups.charts.setFixed(a / 1000, b / 1000 + 86400);
    });
    // One or two charts per row: rebuild them at their new size.
    const rebuildAll = () => Object.values(S.groups).forEach((g) => g.plots.length && g.rebuild());
    TWO_COLUMNS.addEventListener('change', rebuildAll);
    PHONE.addEventListener('change', rebuildAll);
    // Redraw charts when the colour scheme changes (their colours are read once).
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => Object.values(S.groups).forEach((g) => g.plots.length && g.rebuild()));

    window.addEventListener('hashchange', () => { route().then(() => { if (S.view === 'now') loopPoll(); }); });
    D.addEventListener('visibilitychange', () => { if (D.visibilityState === 'visible') loopPoll(); });
    loopPoll();
    $('#live-pause').addEventListener('click', () => setPaused(!S.paused));
    await route();
    renderNowHistory().catch((e) => console.warn(e));
    renderRose().catch((e) => console.warn(e));
    poll();
  }

  start().catch((e) => {
    console.error(e);
    $('#live-status .text').textContent = 'Could not load the station data.';
  });
})();
