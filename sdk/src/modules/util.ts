/**
 * Small pieces the optional modules share.
 */

type Listener<T extends unknown[]> = (...args: T) => void;

/** A set of callbacks, each added with a function that takes it away again. */
export class Callbacks<T extends unknown[]> {
  private readonly list = new Set<Listener<T>>();

  add(callback: Listener<T>): () => void {
    this.list.add(callback);
    return () => {
      this.list.delete(callback);
    };
  }

  call(...args: T): void {
    for (const callback of [...this.list]) callback(...args);
  }

  /** As `call`, but a callback that throws keeps neither the others nor the caller from going on. */
  callSafely(...args: T): void {
    for (const callback of [...this.list]) {
      try {
        callback(...args);
      } catch (err) {
        console.error(err);
      }
    }
  }

  get size(): number {
    return this.list.size;
  }
}

/** Times over the last second, for a readout. */
export class LastSecond {
  private readonly times: number[] = [];
  private readonly values: Array<number | null> = [];

  /** Something happened at `time`; `value` null where it happened but does not count towards the average. */
  note(time: number, value: number | null = 0): void {
    this.times.push(time);
    this.values.push(value);
    while (this.times.length && this.times[0] < time - 1000) {
      this.times.shift();
      this.values.shift();
    }
  }

  /** How many a second, as of `now`. */
  rate(now: number): number {
    const recent = this.times.filter((t) => t >= now - 1000);
    return recent.length;
  }

  /** The average value. */
  average(): number {
    const counted = this.values.filter((v): v is number => v !== null);
    return counted.length ? counted.reduce((sum, v) => sum + v, 0) / counted.length : 0;
  }

  clear(): void {
    this.times.length = 0;
    this.values.length = 0;
  }
}
