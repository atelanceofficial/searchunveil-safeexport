// Runs before everything else. No policy covers WebRTC, so the page gives it up.
for (const name of ['RTCPeerConnection', 'webkitRTCPeerConnection']) Reflect.deleteProperty(window, name);

// The theme is set before the first paint and follows the system from then on.
const light = matchMedia('(prefers-color-scheme: light)');
const follow = () => document.documentElement.setAttribute('data-theme', light.matches ? 'light' : 'dark');
follow();
light.addEventListener('change', follow);
