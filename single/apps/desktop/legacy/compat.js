if (!Uint8Array.fromBase64)
  Uint8Array.fromBase64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
if (!Uint8Array.prototype.toBase64)
  Uint8Array.prototype.toBase64 = function () {
    let s = '';
    for (let i = 0; i < this.length; i += 16384)
      s += String.fromCharCode(...this.subarray(i, i + 16384));
    return btoa(s);
  };
if (!AbortSignal.any)
  AbortSignal.any = function (signals) {
    const controller = new AbortController();
    const abort = (e) => controller.abort(e.target.reason);
    for (const signal of signals) {
      if (signal.aborted) {
        controller.abort(signal.reason);
        break;
      }
      signal.addEventListener('abort', abort, { once: true, signal: controller.signal });
    }
    return controller.signal;
  };
