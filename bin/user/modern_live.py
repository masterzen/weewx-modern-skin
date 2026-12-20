"""Live readings for weewx-modern-skin.

Writes the latest LOOP packet (every 2 seconds or so on a Vantage) to a small
JSON file the skin's Now page polls, converted to the units of the skin's
report so they match its charts.

    [Engine]
        [[Services]]
            report_services = weewx.engine.StdReport, user.modern_live.ModernLive

    [ModernLive]
        # The report whose units to use (its name under [StdReport]).
        report = Modern
        # Where to write. Default: data/loop.json in that report's HTML_ROOT.
        # A tmpfs (/run/...) spares the disk a write every 2 seconds.
        # loop_file = /run/weewx-live/loop.json
"""
import json
import logging
import os
import tempfile
import time

import weewx
import weewx.engine
import weewx.reportengine
import weewx.units

log = logging.getLogger(__name__)

VERSION = '0.1.0'

# Observation and number of decimals: what the Now page shows live.
FIELDS = {
    'outTemp': 1, 'appTemp': 1, 'dewpoint': 1, 'heatindex': 1, 'windchill': 1,
    'outHumidity': 0, 'barometer': 1,
    'windSpeed': 1, 'windDir': 0, 'windGust': 1, 'windGustDir': 0,
    'rain': 2, 'rainRate': 1, 'dayRain': 1,
    'radiation': 0, 'UV': 1, 'dayET': 2,
    'inTemp': 1, 'inHumidity': 0,
}


class ModernLive(weewx.engine.StdService):

    def __init__(self, engine, config_dict):
        super().__init__(engine, config_dict)
        conf = config_dict.get('ModernLive', {})
        report = conf.get('report', 'Modern')
        skin_dict = weewx.reportengine.build_skin_dict(config_dict, report)
        self.converter = weewx.units.Converter.fromSkinDict(skin_dict)
        self.loop_file = conf.get('loop_file') or os.path.join(
            _html_root(config_dict, report), 'data', 'loop.json')
        os.makedirs(os.path.dirname(self.loop_file), exist_ok=True)
        self.bind(weewx.NEW_LOOP_PACKET, self.new_loop_packet)
        log.info("ModernLive %s: writing loop packets to %s, units of report %s",
                 VERSION, self.loop_file, report)

    def new_loop_packet(self, event):
        packet = event.packet
        try:
            converted = self.converter.convertDict(packet)
            out = {'dateTime': packet['dateTime'], 'written': round(time.time(), 1)}
            for obs, digits in FIELDS.items():
                value = converted.get(obs)
                if isinstance(value, (int, float)):
                    out[obs] = round(value, digits)
            self._write(json.dumps(out, separators=(',', ':')))
        except Exception as e:  # never let the live file take weewxd down
            log.error("ModernLive: could not write %s: %s", self.loop_file, e)

    def _write(self, text):
        # Atomic: readers see the old file or the new one, never half of it.
        directory = os.path.dirname(self.loop_file)
        fd, tmp = tempfile.mkstemp(dir=directory, prefix='.loop-', suffix='.json')
        try:
            with os.fdopen(fd, 'w') as f:
                f.write(text)
            os.chmod(tmp, 0o644)
            os.replace(tmp, self.loop_file)
        except BaseException:
            try:
                os.unlink(tmp)
            except OSError:
                pass
            raise


def _html_root(config_dict, report):
    """HTML_ROOT of a report, as the report engine resolves it."""
    std_report = config_dict.get('StdReport', {})
    html_root = std_report.get(report, {}).get('HTML_ROOT', std_report.get('HTML_ROOT', 'public_html'))
    return os.path.join(config_dict.get('WEEWX_ROOT', ''), html_root)
