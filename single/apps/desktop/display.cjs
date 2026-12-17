// Windows reports device-independent pixels, excluding the taskbar and title bar.
// Only shrink the renderer when the usable window falls below the compact till.
function terminalZoom(width, height) {
  if (width <= 0 || height <= 0) return 1;
  return Math.min(1, width / 800, height / 600);
}
module.exports = { terminalZoom };
