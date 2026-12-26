// Loaded into `next build` / `next start` by stack.sh (NODE_OPTIONS --require):
// moves this process's Date by a fixed offset and leaves TLS on the real time.
const offset = Number(process.env.SHOTS_CLOCK_OFFSET || 0) * 1000;
if (offset) {
  const Real = Date;
  const now = () => Real.now() + offset;
  class Shifted extends Real {
    constructor(...args) {
      if (args.length === 0) super(now());
      else super(...args);
    }
    static now() {
      return now();
    }
    // Own members, because Next copies this class without what it inherits.
    static parse(text) {
      return Real.parse(text);
    }
    static UTC(...args) {
      return Real.UTC(...args);
    }
  }
  globalThis.Date = Shifted;
}
