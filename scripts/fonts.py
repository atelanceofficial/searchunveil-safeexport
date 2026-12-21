"""Regenerate the checked-in UI fonts with FontTools 4.61.1 and Brotli 1.2.1.

This optional maintainer step uses the upstream WOFF2 assets under the same
OFL terms. Normal builds need only Node. Data outside this set uses the
browser's system fallback without requesting more resources.
"""

from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont


ASSETS = Path(__file__).resolve().parents[1] / 'studio' / 'assets'
TURKISH = 'çÇöÖüÜıİşŞğĞâÂîÎûÛ'
DISPLAY = 'SafeExportGüvenli dışa aktarım.ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789' + TURKISH
BODY = ''.join(map(chr, range(32, 127))) + TURKISH + '€₺©®™°±×÷—–…“”‘’ · •→←−↑↓ ‰«»‹›àáéèñêô'
for path in sorted(ASSETS.glob('*-wght-normal.woff2')):
    font = TTFont(path, recalcTimestamp=False)
    title = path.name.startswith('space-grotesk')
    options = subset.Options()
    options.hinting = False
    options.layout_features = ['ccmp', 'locl', 'kern', 'liga', 'calt', 'rlig', 'tnum', 'mark', 'mkmk']
    entries = subset.Subsetter(options)
    entries.populate(text=DISPLAY if title else BODY)
    entries.subset(font)
    instantiateVariableFont(font, {'wght': (580, 700) if title else (400, 700)}, inplace=True)
    font.flavor = 'woff2'
    font.save(path.with_name(path.name.replace('-wght-normal', '-ui')))
