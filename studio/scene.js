// Deterministic paths keep the scene still when reduced motion is requested.
const sky = document.querySelector('#sky');
const svg = (tag, attributes) => {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  sky.append(node);
  return node;
};
let seed = 13;
function random() {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
}
for (let i = 0; i < 280; i++) {
  const x = random() * 960,
    y = random() * 300;
  const r = random() ** 4 * 1.5 + 0.35;
  svg('circle', {
    cx: x,
    cy: y,
    r,
    fill: i % 2 ? '#58bfff' : '#a4afff',
    opacity: random() * 0.9,
    class: r > 1.6 ? 'spark' : '',
  });
}
for (let i = 0; i < 44; i++) {
  const t = i / 43;
  const d = `M-30 ${70 + 340 * t} C260 ${-70 + 490 * t},330 ${400 - 300 * t},565 ${173 - 55 * t}
    S810 ${-50 + 340 * t},990 ${48 + 130 * t}`;
  svg('path', {
    d,
    fill: 'none',
    stroke: 'url(#stream)',
    'stroke-width': 0.7,
    opacity: 0.2 + Math.sin(t * Math.PI * 3) ** 4 * 0.56,
    'stroke-dasharray': i % 3 ? '1 4' : 'none',
  });
  if (i % 4 === 0)
    svg('path', {
      d,
      fill: 'none',
      stroke: 'url(#stream)',
      'stroke-width': 2,
      'stroke-dasharray': '3 26 1 49 16 430',
      class: 'flow',
    }).style.animationDelay = -i * 0.7 + 's';
}
for (let i = 0; i < 8; i++) {
  svg('ellipse', {
    cx: 636,
    cy: 248,
    rx: 108 + i * 24,
    ry: 19 + i * 6,
    fill: 'none',
    stroke: '#599bff',
    opacity: 0.85 - i * 0.1,
    'stroke-width': i === 1 ? 2 : 0.75,
    'stroke-dasharray': i % 2 ? 'none' : '2 5',
  });
}

const hero = document.querySelector('#hero');
const shield = hero.querySelector('.shield');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const finePointer = matchMedia('(hover: hover) and (pointer: fine)');
const canMove = () => !reduced.matches && !hero.classList.contains('paused');

// Tilt the glass independently of its vertical float. Avoid a permanent rAF loop.
let frame;
function center() {
  cancelAnimationFrame(frame);
  shield.style.rotate = '';
  sky.style.translate = '';
}
hero.addEventListener('pointermove', (event) => {
  if (!finePointer.matches || !canMove()) return;
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(() => {
    const rect = hero.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width - 0.5;
    const y = (event.clientY - rect.top) / rect.height - 0.5;
    shield.style.rotate = `${-y} ${x} 0 ${Math.hypot(x, y) * 17}deg`;
    sky.style.translate = `${-x * 8}px ${-y * 5}px`;
  });
});
hero.addEventListener('pointerleave', center);
document.querySelector('#motion').addEventListener('click', center);
reduced.addEventListener('change', center);
new IntersectionObserver(([entry]) => {
  hero.classList.toggle('out-of-view', !entry.isIntersecting);
}).observe(hero);

export function signalSuccess() {
  if (!canMove()) return;
  shield.animate(
    [
      { scale: 1 },
      { scale: 0.95, offset: 0.18 },
      { scale: 1.07, offset: 0.48, filter: 'drop-shadow(0 0 24px #48dfff) brightness(1.32)' },
      { scale: 1 },
    ],
    { duration: 720, easing: 'ease-out' },
  );
  hero.querySelector('.beam').animate(
    [
      { opacity: 1, scale: 1 },
      { opacity: 0, scale: 1.9 },
    ],
    { duration: 850, easing: 'ease-out' },
  );
}
