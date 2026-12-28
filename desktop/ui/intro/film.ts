/** A film of 60 pictures a second in one piece, each made from the one before it, as `holy_intro.mp4` is. */
const RATE = 60;
/** So many pictures wait ready: enough for a stumble, and little memory. */
const AHEAD = 10;

/** Opens the film without a `<video>`: that one lives in the thread the app is loading in. */
export class Film {
  private readonly ready: VideoFrame[] = [];
  private readonly decoder: VideoDecoder;
  private fed = 0;
  private wake: (() => void) | null = null;

  private constructor(
    private readonly bytes: Uint8Array<ArrayBuffer>,
    private readonly sizes: number[],
    private place: number,
    setup: Uint8Array<ArrayBuffer>,
    onError: (error: Error) => void,
  ) {
    this.decoder = new VideoDecoder({
      output: (picture) => {
        this.ready.push(picture);
        this.wake?.();
      },
      error: onError,
    });
    const codec = `avc1.${[...setup.subarray(1, 4)].map((part) => part.toString(16).padStart(2, '0')).join('')}`;
    this.decoder.configure({ codec, description: setup });
  }

  static async open(address: string, onError: (error: Error) => void): Promise<Film> {
    const bytes = new Uint8Array(await (await fetch(address)).arrayBuffer());
    const view = new DataView(bytes.buffer);
    /** Where the inside of a box begins. */
    const inside = (name: string) => {
      for (let at = 4; at < bytes.length - 4; at++) {
        if ([...name].every((letter, index) => bytes[at + index] === letter.charCodeAt(0))) return at + 4;
      }
      throw new Error(`No ${name}`);
    };
    const [setup, table, chunks] = [inside('avcC'), inside('stsz'), inside('stco')];
    const count = view.getUint32(table + 8);
    const sizes = Array.from({ length: count }, (_, index) => view.getUint32(table + 12 + index * 4));
    const film = new Film(
      bytes,
      sizes,
      view.getUint32(chunks + 8),
      bytes.slice(setup, setup + view.getUint32(setup - 8) - 8),
      onError,
    );
    film.feed();
    const enough = Math.min(AHEAD, count) - 4;
    while (film.ready.length < enough) await new Promise<void>((resolve) => (film.wake = resolve));
    return film;
  }

  private feed() {
    while (
      this.fed < this.sizes.length &&
      this.decoder.state === 'configured' &&
      this.ready.length + this.decoder.decodeQueueSize < AHEAD
    ) {
      const size = this.sizes[this.fed]!;
      this.decoder.decode(
        new EncodedVideoChunk({
          type: this.fed === 0 ? 'key' : 'delta',
          timestamp: (this.fed * 1e6) / RATE,
          data: this.bytes.subarray(this.place, this.place + size),
        }),
      );
      this.place += size;
      this.fed++;
      if (this.fed === this.sizes.length) void this.decoder.flush().catch(() => undefined);
    }
  }

  /** The picture of a moment, if it is another one than the last time. The one who has asked closes it. */
  at(seconds: number): VideoFrame | null {
    let picture: VideoFrame | null = null;
    while (this.ready[0] && this.ready[0].timestamp <= seconds * 1e6 + 1000) {
      picture?.close();
      picture = this.ready.shift()!;
    }
    this.feed();
    return picture;
  }

  close() {
    this.ready.forEach((picture) => picture.close());
    if (this.decoder.state !== 'closed') this.decoder.close();
  }
}
