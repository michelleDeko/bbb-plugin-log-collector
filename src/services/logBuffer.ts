/** Bounded FIFO buffer: oldest entries are dropped once the cap is reached. */
export class RingBuffer<T> {
  private items: T[] = [];

  private capacity: number;

  private dropped = 0;

  private pushed = 0;

  constructor(capacity: number) {
    this.capacity = capacity;
  }

  push(item: T): void {
    this.items.push(item);
    this.pushed += 1;
    if (this.items.length > this.capacity) {
      this.items.splice(0, this.items.length - this.capacity);
      this.dropped += 1;
    }
  }

  setCapacity(capacity: number): void {
    if (capacity > 0) {
      this.capacity = capacity;
      if (this.items.length > capacity) {
        this.dropped += this.items.length - capacity;
        this.items.splice(0, this.items.length - capacity);
      }
    }
  }

  clear(): void {
    this.items = [];
    this.dropped = 0;
    this.pushed = 0;
  }

  toArray(): T[] {
    return this.items.slice();
  }

  /**
   * The entries pushed after the buffer had seen `count` pushes in total
   * (see pushedCount), as far as they are still in the buffer.
   */
  since(count: number): T[] {
    const fresh = this.pushed - count;
    if (fresh <= 0) return [];
    return this.items.slice(Math.max(0, this.items.length - fresh));
  }

  get size(): number {
    return this.items.length;
  }

  get droppedCount(): number {
    return this.dropped;
  }

  /** Total number of push() calls, including dropped entries. */
  get pushedCount(): number {
    return this.pushed;
  }

  get limit(): number {
    return this.capacity;
  }
}
