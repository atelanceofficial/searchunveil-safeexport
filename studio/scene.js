// The three transparent renders share one camera. Move them independently so
// their registration and reflected light still line up when the stack closes.
const hero = document.querySelector('#hero');
const assembly = hero.querySelector('.assembly');
const layers = [...assembly.querySelectorAll('img')];
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const finePointer = matchMedia('(hover: hover) and (pointer: fine)');
export const motionEnabled = () => !reduced.matches && !hero.classList.contains('paused');
const canMove = () => motionEnabled() && !hero.classList.contains('out-of-view');

let frame;
let response = [];
function resetPosition() {
  cancelAnimationFrame(frame);
  assembly.style.rotate = '';
  for (const layer of layers) layer.style.removeProperty('--drift');
}
function center() {
  resetPosition();
  for (const animation of response) animation.cancel();
  response = [];
}

hero.addEventListener('pointermove', (event) => {
  if (!finePointer.matches || !canMove()) return;
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(() => {
    const rect = hero.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width - 0.5;
    const y = (event.clientY - rect.top) / rect.height - 0.5;
    assembly.style.rotate = `${-y} ${x} 0 ${Math.hypot(x, y) * 8}deg`;
    layers.forEach((layer, i) => layer.style.setProperty('--drift', `${(i - 1) * x * 7}px`));
  });
});
hero.addEventListener('pointerleave', resetPosition);
document.querySelector('#motion').addEventListener('click', center);
reduced.addEventListener('change', center);
new IntersectionObserver(([entry]) => {
  hero.classList.toggle('out-of-view', !entry.isIntersecting);
  if (!entry.isIntersecting) center();
}).observe(hero);

export function signalSuccess() {
  if (!canMove()) return;
  for (const animation of response) animation.cancel();
  response = layers.map((layer, i) =>
    layer.animate(
      [
        { translate: '0 0' },
        { translate: `0 ${(i - 1) * 9}%`, offset: 0.25 },
        { translate: `0 ${(1 - i) * 2.4}%`, offset: 0.58 },
        { translate: '0 0' },
      ],
      { duration: 850, easing: 'ease-in-out' },
    ),
  );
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
