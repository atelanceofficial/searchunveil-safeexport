const UNITS = ['KB', 'MB', 'GB', 'TB', 'PB'];

/** For table cells: always a unit, always up to three decimals, so a column of sizes stays comparable. */
export function sizeOf(bytes) {
  let unit = 0;
  let value = bytes;
  while (value >= 1e6 && unit < UNITS.length - 1) {
    unit++;
    value = Math.round(bytes / 1e3 ** unit);
  }
  return String(value / 1e3).replace('.', ',') + ' ' + UNITS[unit];
}

/** For reading: as short as it can be. */
export function sizeText(bytes) {
  if (bytes < 1000) return bytes + ' bayt';
  let unit = 0;
  let value = bytes;
  while (value >= 1e6 && unit < UNITS.length - 1) value = Math.round(bytes / 1e3 ** ++unit);
  const shown = value / 1e3;
  return (shown >= 100 ? Math.round(shown) : Math.round(shown * 10) / 10).toString().replace('.', ',') + ' ' + UNITS[unit];
}
