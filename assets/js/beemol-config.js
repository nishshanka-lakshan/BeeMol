// Loopback refers to the current user's computer. The launcher authorizes
// the exact frontend origin separately, from the user's private settings.
window.BEEMOL_LAUNCHER_ORIGIN = 'http://127.0.0.1:8787';
window.BEEMOL_LIVE_ORIGIN =
  ['http:', 'https:'].includes(location.protocol) &&
  ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)
    ? location.origin : null;
