const WORDS_KEY = "model/words.txt";
const VECTORS_KEY = "model/vectors.bin";
const ROW_BYTES = 200;
let wordIndexPromise;

function normalizeWord(value) {
  return String(value).normalize("NFKC")
    .replace(/[\u0591-\u05C7]/g, "")
    .replace(/[־–—]/g, "-")
    .trim().toLocaleLowerCase("he");
}

async function getWordIndex(bucket) {
  if (!wordIndexPromise) {
    wordIndexPromise = (async () => {
      const object = await bucket.get(WORDS_KEY);
      if (!object) throw new Error("קובץ המילים חסר באחסון המודל");
      const text = await object.text();
      const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
      if (lines.at(-1) === "") lines.pop();
      if (lines.length !== 341105) throw new Error("מספר המילים במודל אינו תקין");
      const index = new Map();
      for (let i = 0; i < lines.length; i++) {
        const key = normalizeWord(lines[i]);
        if (key && !index.has(key)) index.set(key, i);
      }
      return index;
    })().catch(error => {
      wordIndexPromise = null;
      throw error;
    });
  }
  return wordIndexPromise;
}

function float16(bits) {
  const sign = (bits & 0x8000) ? -1 : 1;
  const exponent = (bits >> 10) & 31;
  const fraction = bits & 1023;
  if (exponent === 0) return sign * Math.pow(2, -14) * (fraction / 1024);
  if (exponent === 31) return fraction ? NaN : sign * Infinity;
  return sign * Math.pow(2, exponent - 15) * (1 + fraction / 1024);
}

async function getVector(bucket, row) {
  const object = await bucket.get(VECTORS_KEY, {
    range: { offset: row * ROW_BYTES, length: ROW_BYTES }
  });
  if (!object) throw new Error("לא ניתן לקרוא וקטור מהמודל");
  const bytes = await object.arrayBuffer();
  if (bytes.byteLength !== ROW_BYTES) throw new Error("וקטור במודל אינו שלם");
  const bits = new Uint16Array(bytes);
  const vector = new Float64Array(100);
  let normSquared = 0;
  for (let i = 0; i < 100; i++) {
    const value = float16(bits[i]);
    vector[i] = value;
    normSquared += value * value;
  }
  return { vector, norm: Math.sqrt(normSquared) };
}

export async function calculateScores(bucket, words) {
  if (!bucket) throw new Error("אחסון המודל אינו מחובר לשרת");
  const index = await getWordIndex(bucket);
  const rows = words.map(word => index.get(normalizeWord(word)));
  const missing = words.filter((word, i) => rows[i] === undefined);
  if (missing.length) {
    const error = new Error("חלק מהמילים לא נמצאו במודל: " + missing.join(", "));
    error.status = 422;
    throw error;
  }
  const vectors = await Promise.all(rows.map(row => getVector(bucket, row)));
  const pairs = [];
  let total = 0;
  for (let i = 0; i < 10; i++) {
    for (let j = i + 1; j < 10; j++) {
      let dot = 0;
      for (let k = 0; k < 100; k++) dot += vectors[i].vector[k] * vectors[j].vector[k];
      const denominator = vectors[i].norm * vectors[j].norm || 1;
      const distance = 1 - Math.max(-1, Math.min(1, dot / denominator));
      pairs.push({ i, j, distance });
      total += distance;
    }
  }
  return { meanScore: total / 45, pairs };
}
