/** The word on every page. The dot of the İ lies in the D: nihan is what is hidden, -dar is who keeps it. */
export const brand =
  '<svg role="img" aria-label="Nihandar" viewBox="0 0 126 16" width="126" height="16"><path d="' +
  'M0 0H2.91L11 14.24V0H12V16H9.09L1 1.76V16H0ZM19 0H21.5V16H19ZM28 0H29V8H36.5V0H39V16H36.5V9H29V16H28ZM48.76 0H51' +
  '.46L57 16H54.3L52.57 11H46.56L45.07 16H44ZM49.34 1.66L46.86 10H52.22ZM62 0H64.91L73 14.24V0H74V16H71.09L63 1.76V' +
  '16H62ZM81 0H85.08C89.63 0 93 3.4 93 8C93 12.6 89.63 16 85.08 16H81ZM83.5 15H85.33C88.22 15 90.35 12.03 90.35 8C9' +
  '0.35 3.97 88.22 1 85.33 1H83.5ZM100.76 0H103.46L109 16H106.3L104.57 11H98.56L97.07 16H96ZM101.34 1.66L98.86 10H1' +
  '04.22ZM114 0H118.49C122.06 0 124.69 1.91 124.69 4.5C124.69 6.21 123.54 7.63 121.73 8.39L125.98 16H122.75L118.84 ' +
  '9H116.5V16H114ZM116.5 8H118.49C120.58 8 122.12 6.51 122.12 4.5C122.12 2.49 120.58 1 118.49 1H116.5Z' +
  '"/><circle cx="87" cy="8" r="1.6"/></svg><i>By Atelance</i>';

/** Inside HTML the drawing needs no namespace, and the document stays free of addresses. */
export const drawing = (svg) => svg.replace(/ xmlns="[^"]*"/g, '');
