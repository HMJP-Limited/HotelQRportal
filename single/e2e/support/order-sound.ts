import { expect, type Page, type WebSocketRoute } from '@playwright/test';

export async function soundFixture(page: Page) {
  await page.addInitScript(() => {
    const original = AudioContext.prototype.createOscillator;
    AudioContext.prototype.createOscillator = function () {
      const root = document.documentElement;
      root.dataset.testNotes = String(Number(root.dataset.testNotes ?? 0) + 1);
      return original.call(this);
    };
  });
  const sockets = new Set<WebSocketRoute>();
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
    notes: () => page.evaluate(() => Number(document.documentElement.dataset.testNotes ?? 0)),
  };
}
