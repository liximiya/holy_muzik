/** Notices where somebody begins to sing a line: `Bands.kt` and `LineNet.kt`, at sixteen kilohertz. */
const RATE = 16000;
const SIZE = 1024;
const STEP = RATE / 50;
const COUNT = 20;
const WIDTH = COUNT * 2;
const CELLS = 24;
const REACH = [1, 2, 4, 8, 16, 32];
const HERTZ = [
  100, 200, 300, 400, 510, 630, 770, 920, 1080, 1270, 1480, 1720, 2000, 2320, 2700, 3150, 3700, 4400, 5300,
  6400, 7700,
];
const EDGES = HERTZ.map((hertz) => Math.ceil((hertz * SIZE) / RATE));

const wave = (work) => Float32Array.from({ length: SIZE }, (_, i) => work(i));
const bell = wave((i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (SIZE - 1)));
const cosines = wave((i) => Math.cos((2 * Math.PI * i) / SIZE));
const sines = wave((i) => -Math.sin((2 * Math.PI * i) / SIZE));
const places = Uint16Array.from({ length: SIZE }, (_, i) => {
  let turned = 0;
  for (let bit = 1; bit < SIZE; bit *= 2) turned = turned * 2 + (i & bit ? 1 : 0);
  return turned;
});

/** How loud each band of pitches is, fifty times a second: what both channels have in common, then their difference. */
function bandsOf(left, right) {
  const count = Math.max(0, Math.floor(left.length / STEP) + 1);
  const values = new Float32Array(count * WIDTH);
  const real = new Float32Array(SIZE);
  const imaginary = new Float32Array(SIZE);
  for (let time = 0; time < count; time++) {
    const from = time * STEP - SIZE / 2;
    for (let i = 0; i < SIZE; i++) {
      const at = from + i;
      const l = at >= 0 && at < left.length ? left[at] : 0;
      const r = right ? (at >= 0 && at < right.length ? right[at] : 0) : l;
      real[places[i]] = ((l + r) / 2) * bell[i];
      imaginary[places[i]] = ((l - r) / 2) * bell[i];
    }
    transform(real, imaginary);
    for (let band = 0; band < COUNT; band++) {
      let middle = 0;
      let difference = 0;
      for (let bin = EDGES[band]; bin < EDGES[band + 1]; bin++) {
        const other = SIZE - bin;
        const a = (real[bin] + real[other]) / 2;
        const b = (imaginary[bin] - imaginary[other]) / 2;
        const c = (imaginary[bin] + imaginary[other]) / 2;
        const d = (real[other] - real[bin]) / 2;
        middle += a * a + b * b;
        difference += c * c + d * d;
      }
      values[time * WIDTH + band] = middle;
      values[time * WIDTH + COUNT + band] = difference;
    }
  }
  return { values, count };
}

function transform(real, imaginary) {
  for (let half = 1; half < SIZE; half *= 2) {
    const step = SIZE / (half * 2);
    for (let block = 0; block < SIZE; block += half * 2) {
      for (let i = 0; i < half; i++) {
        const a = block + i;
        const b = a + half;
        const c = cosines[i * step];
        const s = sines[i * step];
        const x = real[b] * c - imaginary[b] * s;
        const y = real[b] * s + imaginary[b] * c;
        real[b] = real[a] - x;
        imaginary[b] = imaginary[a] - y;
        real[a] += x;
        imaginary[a] += y;
      }
    }
  }
}

/** Every band by how much louder or quieter it is than usual in this song. */
function inputsOf({ values, count }) {
  return Array.from({ length: WIDTH }, (_, band) => {
    let usual = 0;
    for (let time = 0; time < count; time++) usual += values[time * WIDTH + (band % COUNT)];
    const floor = (usual / Math.max(1, count)) * 1e-3 + 1e-9;
    const signal = Float32Array.from({ length: count }, (__, time) =>
      Math.log(values[time * WIDTH + band] + floor),
    );
    let sum = 0;
    let squares = 0;
    for (const value of signal) {
      sum += value;
      squares += value * value;
    }
    const mean = sum / Math.max(1, count);
    const spread = Math.sqrt(Math.max(0, squares / Math.max(1, count) - mean * mean)) + 0.3;
    return signal.map((value) => (value - mean) / spread);
  });
}

function add(to, signal, worth, shift) {
  const end = Math.min(to.length, to.length - shift);
  for (let time = Math.max(0, -shift); time < end; time++) to[time] += worth * signal[time + shift];
}

let net;
async function weights() {
  const numbers = new Float32Array(await (await fetch('/ear/holy_ear.bin')).arrayBuffer());
  let at = 0;
  const layer = (inputs, outputs, width) => {
    const worth = Array.from({ length: outputs }, () =>
      Array.from({ length: inputs }, () => numbers.subarray(at, (at += width))),
    );
    return { worth, rest: numbers.subarray(at, (at += outputs)) };
  };
  return { layers: REACH.map((_, i) => layer(i === 0 ? WIDTH : CELLS, CELLS, 3)), last: layer(CELLS, 1, 1) };
}

async function hear(left, right) {
  const { layers, last } = await (net ??= weights());
  const bands = bandsOf(left, right);
  let signals = inputsOf(bands);
  layers.forEach(({ worth, rest }, number) => {
    const before = signals;
    signals = worth.map((inputs, cell) => {
      const out = new Float32Array(bands.count).fill(rest[cell]);
      inputs.forEach((sides, input) =>
        sides.forEach((value, side) => add(out, before[input], value, (side - 1) * REACH[number])),
      );
      for (let time = 0; time < out.length; time++) out[time] = Math.max(0, out[time]);
      if (number > 0) add(out, before[cell], 1, 0);
      return out;
    });
  });
  const odds = new Float32Array(bands.count).fill(last.rest[0]);
  signals.forEach((signal, cell) => add(odds, signal, last.worth[0][cell][0], 0));
  return Uint8Array.from(odds, (value) => Math.min(255, Math.max(0, Math.round((value + 8) * 16))));
}

onmessage = async ({ data }) => {
  const lines = await hear(data.left, data.right);
  postMessage(lines, [lines.buffer]);
};
