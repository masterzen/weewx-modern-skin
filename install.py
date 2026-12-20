"""Installer for weewx-modern-skin.

    weectl extension install https://github.com/masterzen/weewx-modern-skin/archive/refs/heads/main.zip
"""
import os

from weecfg.extension import ExtensionInstaller

VERSION = '0.1.0'


def loader():
    return ModernSkinInstaller()


def _skin_files():
    """Every file of skins/modern, grouped by directory, as weectl wants them."""
    here = os.path.dirname(os.path.abspath(__file__))
    groups = []
    for root, _, files in os.walk(os.path.join(here, 'skins', 'modern')):
        rel = os.path.relpath(root, here)
        if files:
            groups.append((rel, sorted(os.path.join(rel, f) for f in files)))
    return sorted(groups)


class ModernSkinInstaller(ExtensionInstaller):
    def __init__(self):
        super().__init__(
            version=VERSION,
            name='modern',
            description='A fast, chart-first weewx skin: live dashboard, zoomable charts, history and records.',
            author='Brice Figureau',
            config={
                'StdReport': {
                    'Modern': {
                        'skin': 'modern',
                        'HTML_ROOT': 'public_html/modern',
                        'enable': 'true',
                    },
                },
                'ModernLive': {
                    'report': 'Modern',
                },
            },
            report_services='user.modern_live.ModernLive',
            files=[('bin/user', ['bin/user/modern_live.py'])] + _skin_files(),
        )
