const reduced = matchMedia('(prefers-reduced-motion: reduce)');
export const motionEnabled = () => !reduced.matches;

const easing = 'cubic-bezier(.22,.8,.28,1)';

export function signalImport() {
  if (!motionEnabled()) return;
  document.querySelector('.file-icon').animate(
    [
      { transform: 'translateY(8px) rotate(-9deg)', opacity: 0 },
      { transform: 'translateY(-2px) rotate(2deg)', opacity: 1, offset: 0.65 },
      { transform: 'none', opacity: 1 },
    ],
    { duration: 470, easing },
  );
  // The map is capped at 48 segments, regardless of file size.
  const segments = document.querySelectorAll('#protection-map i');
  segments.forEach((segment, index) => {
    segment.animate(
      [
        { scale: '1 .1', opacity: 0 },
        { scale: '1 1', opacity: 1 },
      ],
      {
        duration: 250,
        delay: (index * 210) / segments.length,
        fill: 'backwards',
        easing,
      },
    );
  });
}

// At export the two quotes briefly separate and close around the S again.
export function signalExport() {
  if (!motionEnabled()) return;
  for (const quote of document.querySelectorAll('.brand-mark .quote')) {
    const out = quote.classList.contains('opening') ? '-10px 5px' : '10px -5px';
    quote.animate([{ translate: '0 0' }, { translate: out, offset: 0.38 }, { translate: '0 0' }], {
      duration: 560,
      easing: 'ease-in-out',
    });
  }
}

// Follow the user's finger only from the sheet header. The form itself can
// still scroll on a short screen and changing a control never starts a drag.
export function enableSheetDrag(sheet) {
  const handle = document.querySelector('.setting-title');
  let start;
  let motion;
  function clear() {
    start = undefined;
    motion?.cancel();
    sheet.style.translate = '';
  }
  sheet.addEventListener('close', clear);
  handle.addEventListener('pointerdown', (event) => {
    if (!sheet.open || !event.isPrimary || event.button !== 0 || event.target.closest('button')) return;
    clear();
    start = event.clientY;
    handle.setPointerCapture(event.pointerId);
  });
  handle.addEventListener('pointermove', (event) => {
    if (start === undefined || !handle.hasPointerCapture(event.pointerId)) return;
    sheet.style.translate = `0 ${Math.max(0, event.clientY - start)}px`;
  });
  handle.addEventListener('pointerup', (event) => {
    if (start === undefined || !handle.hasPointerCapture(event.pointerId)) return;
    const y = Math.max(0, event.clientY - start);
    const close = y > Math.min(92, sheet.offsetHeight / 4);
    clear();
    if (!motionEnabled() || !y) {
      if (close) sheet.close();
      return;
    }
    motion = sheet.animate([{ translate: `0 ${y}px` }, { translate: close ? '0 100%' : '0 0' }], {
      duration: close ? 170 : 220,
      easing: 'cubic-bezier(.22,.8,.28,1)',
    });
    motion.onfinish = () => {
      if (close) sheet.close();
    };
  });
  handle.addEventListener('pointercancel', clear);
}
