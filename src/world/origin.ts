/**
 * GPUs work in 32-bit floats, which get visibly coarse a few kilometres out.
 * Everything is drawn relative to this point, which jumps to the bird now and then.
 */
export class FloatingOrigin {
  x = 0;
  z = 0;
  constructor(private readonly limit = 500) {}

  /** Returns true when the origin moved and every placed object must follow. */
  follow(x: number, z: number): boolean {
    if (Math.abs(x - this.x) < this.limit && Math.abs(z - this.z) < this.limit) return false;
    this.set(x, z);
    return true;
  }

  set(x: number, z: number): void {
    this.x = Math.round(x);
    this.z = Math.round(z);
  }
}
