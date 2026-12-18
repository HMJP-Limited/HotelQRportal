import { expect, type Page, type WebSocketRoute } from '@playwright/test';

export async function soundFixture(page: Page) {
  await page.addInitScript(() => {
    // Staff alerts use decoded WAV files. Guest alerts still use synthesized notes.
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      start.apply(this, args);
      if (this.buffer?.length) {
        const data = document.documentElement.dataset;
        data.testTones = String(Number(data.testTones ?? 0) + 1);
      }
    };
    const original = AudioContext.prototype.createOscillator;
    AudioContext.prototype.createOscillator = function () {
      const root = document.documentElement;
      root.dataset.testNotes = String(Number(root.dataset.testNotes ?? 0) + 1);
      return original.call(this);
    };
  });
  const sockets = new Set<Pick<WebSocketRoute, 'send'>>();
  // Simulate Engine.IO long polling on the same origin as guest checkout.
  const packets: string[] = [];
  const polling = {
    send: (message: string | Buffer) => {
      packets.push(String(message));
    },
  };
  await page.route('**/socket.io/guest?*', async (route) => {
    const req = route.request();
    const response = (body: string) => route.fulfill({ contentType: 'text/plain', body });
    if (req.method() === 'POST') {
      const message = req.postData() ?? '';
      if (message.startsWith('40/realtime,')) {
        sockets.add(polling);
        packets.push('40/realtime,{"sid":"test"}');
      }
      if (message.startsWith('41')) sockets.delete(polling);
      return response('ok');
    }
    if (!new URL(req.url()).searchParams.has('sid'))
      return response(
        '0' +
          JSON.stringify({ sid: 'test', upgrades: [], pingInterval: 60000, pingTimeout: 60000 }),
      );
    if (!packets.length) await new Promise((resolve) => setTimeout(resolve, 80));
    return response(packets.shift() ?? '6');
  });
  await page.routeWebSocket('**/socket.io/**', (socket) => {
    socket.send(
      '0' + JSON.stringify({ sid: 'test', upgrades: [], pingInterval: 60000, pingTimeout: 60000 }),
    );
    socket.onMessage((data) => {
      if (typeof data === 'string' && data.startsWith('40/realtime,')) {
        sockets.add(socket);
        socket.send('40/realtime,{"sid":"test"}');
      }
    });
    socket.onClose(() => sockets.delete(socket));
  });
  return {
    async emit(type: string, event: object) {
      await expect.poll(() => sockets.size).toBeGreaterThan(0);
      for (const socket of sockets) socket.send('42/realtime,' + JSON.stringify([type, event]));
    },
    tones: () => page.evaluate(() => Number(document.documentElement.dataset.testTones ?? 0)),
    notes: () => page.evaluate(() => Number(document.documentElement.dataset.testNotes ?? 0)),
  };
}
