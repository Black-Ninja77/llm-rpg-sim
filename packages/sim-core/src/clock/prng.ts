/**
 * Deterministic seeded PRNG (mulberry32) with serializable state.
 * Zero external dependencies.
 */
export interface PrngState {
  seed: number;
}

export class SeededRng {
  private state: number;

  constructor(seed: number) {
    this.state = seed >>> 0;
  }

  /** Returns a float in [0, 1). */
  next(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(this.state ^ (this.state >>> 15), 1 | this.state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Returns an integer in [min, max] inclusive. */
  nextInt(min: number, max: number): number {
    if (max < min) {
      throw new Error(`Invalid nextInt range: [${min}, ${max}]`);
    }
    return min + Math.floor(this.next() * (max - min + 1));
  }

  /** Returns a serializable snapshot of the PRNG state. */
  getState(): PrngState {
    return { seed: this.state };
  }

  /** Restores a PRNG from a serialized state. */
  static fromState(state: PrngState): SeededRng {
    return new SeededRng(state.seed);
  }
}
