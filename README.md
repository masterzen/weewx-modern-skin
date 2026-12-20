# weewx-modern-skin

A [weewx](https://weewx.com) 5 skin built for speed and for charts you can
explore, like a monitoring dashboard:

- **Now:** the current readings with their trends ("+4.8 hPa in 3 h, rising
  fast", "2° colder than yesterday at this time"), today's range against
  what's typical for the date, tiles for humidity, pressure, wind, rain, sun
  and UV, evapotranspiration, indoor temperature and humidity, each with a
  24-hour sparkline.
- **Charts** that share one cursor: hover one and read them all at that time.
  Drag across any of them to zoom in, step back and forth in time, or pick
  dates. The resolution follows the range: every record over a few hours,
  5-minute averages over two days, hourly over weeks, daily over years.
- **History:** a year at a glance (hottest, coldest, rain against a typical
  year, hot, frosty and rainy days), a calendar of every day's high, low,
  rain, gusts or sun, months against the other years, rain year by year.
- **Records:** all-time and year by year. Readings above a limit you set
  (`[Extras] [[suspect]]`) are taken for sensor glitches and skipped: the
  record is the best credible value.
- **NOAA** monthly and yearly reports (the templates from weewx's Seasons
  skin).
- Phone-friendly, light and dark following the system, 24-hour clock and
  day/month dates, times in the station's time zone.

## How it works

weewx writes only a few JSON files, and a static page draws everything in the
browser with [uPlot](https://github.com/leeoniya/uPlot):

| File | Written | Holds |
|------|---------|-------|
| `data/live.json` | every archive interval | current, today, trends, almanac, last 6 h of records, last 48 h in 5-minute buckets |
| `data/month-YYYY-MM.json` | once for past months, hourly for the current one | the month by the hour |
| `data/year-YYYY.json` | once for past years, hourly for the current one | the year by the day, and its records |
| `data/meta.json` | hourly | station, units, all-time records, list of months and years |

The templates only ask weewx for database columns, which it aggregates in a
handful of SQL queries. A run takes about half a second on a ten-year MySQL
database; the first one, which writes every past month and year, a few
minutes.

Units, labels and formats come from your weewx configuration, as for any
skin.

## Install

    weectl extension install https://github.com/masterzen/weewx-modern-skin/archive/refs/heads/main.zip

It adds a `[[Modern]]` report writing to `public_html/modern`. Set the time
zone in `skins/modern/skin.conf` (`[Extras] timezone`).

The station needs the `appTemp` column for "feels like" (weewx's `wview`
schema has no `appTemp`; add it with `weectl database add-column appTemp`
and fill it with `weectl database calc-missing`).

## Develop

`dev/try-on-server.sh root@weewx-host` (or `WEEWX_HOST=...`) renders the skin once on a weewx host,
against its real database and configuration (read only), and brings the
output back; `dev/serve.sh` then serves the app locally from
`skins/modern`, so edits show on reload.

## License

GPL-3.0, like weewx: the NOAA templates come from weewx's Seasons skin.
uPlot is MIT (`skins/modern/vendor/uPlot.LICENSE`).
