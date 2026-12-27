import type { Route } from './printing';

// Serial by default. Native direct printing also serializes access to shared hardware.
// Give preparation tickets priority, with a bounded wait for the guest receipt.
export class Spool {
  constructor(private parallel = false) {}
  // Route lanes run concurrently on Android. Native transport locks also cover shared backups.
  private independent = new Map<Route, Spool>();
  private lanes: Record<Route, Array<() => Promise<void>>> = { receipt: [], kitchen: [], bar: [] };
  private running = false;
  private next: 'kitchen' | 'bar' = 'kitchen';
  private burst = 0;
  private keys = new Set<string>();
  get busy() {
    return this.running || this.keys.size > 0;
  }
  has(key: string) {
    return this.keys.has(key);
  }
  enqueue<T>(route: Route, key: string, run: () => Promise<T>): Promise<T> {
    if (this.has(key)) return Promise.reject(Error('Already queued for printing.'));
    this.keys.add(key);
    if (this.parallel) {
      let lane = this.independent.get(route);
      if (!lane) {
        lane = new Spool();
        this.independent.set(route, lane);
      }
      return lane.enqueue(route, key, run).finally(() => this.keys.delete(key));
    }
    return new Promise<T>((resolve, reject) => {
      this.lanes[route].push(async () => {
        try {
          resolve(await run());
        } catch (e) {
          reject(e);
        } finally {
          this.keys.delete(key);
        }
      });
      if (!this.running) void this.drain();
    });
  }
  private async drain() {
    this.running = true;
    try {
      while (this.keys.size) {
        const { receipt, kitchen, bar } = this.lanes;
        if (receipt.length && (this.burst >= 3 || !(kitchen.length + bar.length))) {
          this.burst = 0;
          await receipt.shift()!();
        } else {
          const lane = this.lanes[this.next].length
            ? this.next
            : kitchen.length
              ? 'kitchen'
              : 'bar';
          this.next = lane === 'kitchen' ? 'bar' : 'kitchen';
          this.burst++;
          await this.lanes[lane].shift()!();
        }
      }
    } finally {
      this.running = false;
    }
  }
}
export const retryTime = (attempt: number, now = Date.now(), seconds = 30) =>
  now + Math.min(600000, seconds * 1000 * 2 ** Math.min(5, attempt - 1));
