// Runs before everything else: closes what the policy of the page leaves open, then decides the theme before the first paint.
// No rule for scripts and requests covers WebRTC.
for (const name of ['RTCPeerConnection', 'webkitRTCPeerConnection']) Reflect.deleteProperty(window, name);
// The only code that may be loaded by address is a worker made on this page.
window.trustedTypes?.createPolicy('default', { createScriptURL: (url) => (url.startsWith('blob:') ? url : null) });

let saved = null;
try {
  saved = localStorage.getItem('nihandar-tema');
} catch {
  // Storage can be switched off; the system theme decides then.
}
const light = saved ? saved === 'light' : matchMedia('(prefers-color-scheme: light)').matches;
document.documentElement.dataset.theme = light ? 'light' : 'dark';
document.querySelector('meta[name="theme-color"]').content = light ? '#f8fafb' : '#07090b';

// A browser that is too old stops at the first word of the app it does not know, and leaves a page without a label.
addEventListener('DOMContentLoaded', () => {
  if ('ready' in document.documentElement.dataset && window.CompressionStream) return;
  const note = document.createElement('p');
  note.className = 'no-script';
  note.textContent = 'Bu tarayıcı Nihandar için eski. Güncel bir Chrome, Edge, Firefox ya da Safari ile açın. Dosyanız yine de bu cihazdan çıkmaz.';
  document.body.append(note);
});
