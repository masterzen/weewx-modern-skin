"""Run the skin once against a live weewx database, without touching its config.

Usage (as the weewx user, with weewx's Python on the path):

    run-report.py CONFIG SKIN_DIR OUT_DIR

The weewx configuration is read into memory and its reports replaced by one
report using SKIN_DIR, written to OUT_DIR. Nothing is written but OUT_DIR.
"""
import sys
import time

import weecfg
import weeutil.logger
import weewx
import weewx.manager
import weewx.reportengine
import weewx.station

config_file, skin_dir, out_dir = sys.argv[1:]
_, config_dict = weecfg.read_config(config_file)
weeutil.logger.setup('modern-dev', config_dict)

std_report = config_dict['StdReport']
for name in list(std_report.sections):
    if name != 'Defaults':
        del std_report[name]
# An absolute skin path wins over SKIN_ROOT in os.path.join.
std_report['Modern'] = {'skin': skin_dir, 'HTML_ROOT': out_dir, 'enable': 'true'}

stn_info = weewx.station.StationInfo(**config_dict['Station'])
binding = config_dict['StdArchive'].get('data_binding', 'wx_binding')
with weewx.manager.open_manager_with_config(config_dict, binding) as db_manager:
    ts = db_manager.lastGoodStamp()
    record = db_manager.getRecord(ts)

start = time.time()
weewx.reportengine.StdReportEngine(config_dict, stn_info, record=record, gen_ts=ts).run()
print(f"report took {time.time() - start:.1f}s")
