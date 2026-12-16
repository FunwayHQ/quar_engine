// What a TFLite model holds, and the metadata MediaPipe's image segmenter
// needs, written into it: no dependencies, used by vendor-mediapipe.mjs.
//
// MediaPipe's tasks read a model's metadata ("TFLITE_METADATA", a
// flatbuffer of the TFLite Support schema, file identifier "M001") to learn
// how to scale a picture's values for a model with float input, and refuse
// such a model without it ("Input tensor has type float32: it requires
// specifying NormalizationOptions metadata to preprocess input images").
// 8th Wall's sky model has none: its engine scales the picture itself.
//
// A flatbuffer's offsets point forward only, so the new parts cannot follow
// the old ones and refer to them. They go in front instead: a new root table
// (the model, with the same fields), a list of buffers with one more (the
// metadata), a list of metadata with one more ("TFLITE_METADATA"), and the
// metadata. The old file follows them, moved by a multiple of 16 so that its
// buffers stay aligned; its own offsets are relative and still hold.

const MODEL = { version: 0, operator_codes: 1, subgraphs: 2, description: 3, buffers: 4, metadata_buffer: 5, metadata: 6, signature_defs: 7 };
const TYPES = ['float32', 'float16', 'int32', 'uint8', 'int64', 'string', 'bool', 'int16', 'complex64', 'int8'];

/** A reader of one model's flatbuffer. */
function reader(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u32 = (at) => view.getUint32(at, true);
  const i32 = (at) => view.getInt32(at, true);
  const u16 = (at) => view.getUint16(at, true);
  const deref = (at) => at + u32(at);
  const table = (at) => {
    const vt = at - i32(at);
    const size = u16(vt);
    return (id) => {
      const slot = 4 + 2 * id;
      if (slot >= size) return 0;
      const off = u16(vt + slot);
      return off ? at + off : 0;
    };
  };
  const vector = (field) => {
    if (!field) return [];
    const start = deref(field);
    return Array.from({ length: u32(start) }, (_, k) => start + 4 + 4 * k);
  };
  const string = (field) => {
    if (!field) return null;
    const at = deref(field);
    return new TextDecoder().decode(bytes.subarray(at + 4, at + 4 + u32(at)));
  };
  const ints = (field) => (field ? vector(field).map((at) => i32(at)) : []);
  return { u32, deref, table, vector, string, ints, byte: (at) => bytes[at] };
}

/**
 * What a TFLite model takes and gives, and what it already says about
 * itself: `{ inputs, outputs, metadata, buffers }`, each tensor as
 * `{ name, shape, type }`.
 */
export function describeModel(bytes) {
  if (String.fromCharCode(...bytes.subarray(4, 8)) !== 'TFL3') throw new Error('not a TFLite model');
  const r = reader(bytes);
  const root = r.table(r.u32(0));
  const subgraph = r.table(r.deref(r.vector(root(MODEL.subgraphs))[0]));
  const tensors = r.vector(subgraph(0)).map((at) => {
    const t = r.table(r.deref(at));
    return { name: r.string(t(3)), shape: r.ints(t(0)), type: TYPES[t(1) ? r.byte(t(1)) : 0] };
  });
  const metadata = r.vector(root(MODEL.metadata)).map((at) => r.string(r.table(r.deref(at))(0)));
  const buffers = r.vector(root(MODEL.buffers));
  const byOffset = buffers.some((at) => {
    const t = r.table(r.deref(at));
    return t(1) !== 0 || t(2) !== 0;
  });
  return {
    inputs: r.ints(subgraph(1)).map((k) => tensors[k]),
    outputs: r.ints(subgraph(2)).map((k) => tensors[k]),
    metadata,
    buffers: buffers.length,
    byOffset,
  };
}

/** A flatbuffer laid out parent first, so that every offset points forward. */
class Writer {
  constructor() {
    this.bytes = [];
  }

  get at() {
    return this.bytes.length;
  }

  padTo(mod, rest = 0) {
    while (this.bytes.length % mod !== rest) this.bytes.push(0);
  }

  put32(value) {
    this.bytes.push(value & 0xff, (value >>> 8) & 0xff, (value >>> 16) & 0xff, (value >>> 24) & 0xff);
  }

  putFloat(value) {
    const b = new DataView(new ArrayBuffer(4));
    b.setFloat32(0, value, true);
    for (let k = 0; k < 4; k += 1) this.bytes.push(b.getUint8(k));
  }

  set32(at, value) {
    for (let k = 0; k < 4; k += 1) this.bytes[at + k] = (value >>> (8 * k)) & 0xff;
  }

  /** A table: `fields` as `[id, 'u8' | 'u32' | 'ref', value]`, a ref's value a function that writes its target and returns where. */
  table(fields) {
    const count = Math.max(-1, ...fields.map(([id]) => id)) + 1;
    const vtSize = 4 + 2 * count;
    this.padTo(2);
    const vt = this.at;
    for (let k = 0; k < vtSize; k += 1) this.bytes.push(0);
    this.padTo(4);
    const at = this.at;
    this.put32(at - vt);
    const offsets = new Array(count).fill(0);
    const refs = [];
    for (const [id, kind, value] of fields) {
      offsets[id] = this.at - at;
      if (kind === 'u8') {
        this.bytes.push(value);
        this.padTo(4);
      } else if (kind === 'u32') {
        this.put32(value);
      } else {
        refs.push([this.at, value]);
        this.put32(0);
      }
    }
    const header = [vtSize, this.at - at, ...offsets];
    header.forEach((v, k) => {
      this.bytes[vt + 2 * k] = v & 0xff;
      this.bytes[vt + 2 * k + 1] = (v >>> 8) & 0xff;
    });
    for (const [slot, write] of refs) this.set32(slot, write(this) - slot);
    return at;
  }

  string(text) {
    const data = new TextEncoder().encode(text);
    this.padTo(4);
    const at = this.at;
    this.put32(data.length);
    this.bytes.push(...data, 0);
    return at;
  }

  floats(list) {
    this.padTo(4);
    const at = this.at;
    this.put32(list.length);
    for (const v of list) this.putFloat(v);
    return at;
  }

  /** A vector of tables: the offsets first, then each table after them. */
  tables(writers) {
    this.padTo(4);
    const at = this.at;
    this.put32(writers.length);
    const slots = writers.map(() => {
      const slot = this.at;
      this.put32(0);
      return slot;
    });
    writers.forEach((write, k) => this.set32(slots[k], write(this) - slots[k]));
    return at;
  }
}

/**
 * The metadata of an image segmenter whose input is one RGB picture scaled
 * as `(value - mean) / std`: TFLite Support's ModelMetadata, file
 * identifier "M001".
 */
function segmenterMetadata({ name, description, licence, mean, std }) {
  const w = new Writer();
  w.put32(0);
  w.bytes.push(...new TextEncoder().encode('M001'));
  const str = (text) => (x) => x.string(text);
  const root = w.table([
    [0, 'ref', str(name)],
    [1, 'ref', str(description)],
    [3, 'ref', (x) => x.tables([(sub) => sub.table([
      [0, 'ref', str('segmenter')],
      [2, 'ref', (x2) => x2.tables([(input) => input.table([
        [0, 'ref', str('image')],
        // content: ImageProperties { color_space: RGB }
        [3, 'ref', (x3) => x3.table([
          [0, 'u8', 2],
          [1, 'ref', (x4) => x4.table([[0, 'u8', 1]])],
        ])],
        // process_units: [ProcessUnit { NormalizationOptions { mean, std } }]
        [4, 'ref', (x3) => x3.tables([(unit) => unit.table([
          [0, 'u8', 1],
          [1, 'ref', (x4) => x4.table([
            [0, 'ref', (x5) => x5.floats([mean])],
            [1, 'ref', (x5) => x5.floats([std])],
          ])],
        ])])],
      ])])],
      [3, 'ref', (x2) => x2.tables([(output) => output.table([[0, 'ref', str('classes')]])])],
    ])])],
    [5, 'ref', str(licence)],
    [7, 'ref', str('1.0.0')],
  ]);
  w.set32(0, root);
  w.padTo(4);
  return Uint8Array.from(w.bytes);
}

/**
 * `bytes`, a TFLite model with one RGB input of float32, with the metadata
 * MediaPipe's image segmenter needs written into it. Nothing else changes.
 */
export function withSegmenterMetadata(bytes, options) {
  const about = describeModel(bytes);
  if (about.metadata.includes('TFLITE_METADATA')) throw new Error('the model has metadata already');
  if (about.byOffset) throw new Error('the model keeps its buffers by file offset: they cannot be moved');
  const metadata = segmenterMetadata(options);
  const r = reader(bytes);
  const root = r.table(r.u32(0));

  const front = new Writer();
  for (let k = 0; k < 8; k += 1) front.bytes.push(0);
  /** Offsets into the old body: `[slot, where the target was in the old file]`. */
  const intoOld = [];
  const fields = [];
  for (const [field, id] of Object.entries(MODEL)) {
    if (field === 'buffers' || field === 'metadata') {
      fields.push([id, 'new', field]);
    } else if (root(id)) {
      fields.push([id, field === 'version' ? 'u32' : 'old', root(id)]);
    }
  }
  // The root table, by hand: its old fields point into the old body.
  const count = Math.max(...fields.map(([id]) => id)) + 1;
  const vtSize = 4 + 2 * count;
  const vt = front.at;
  for (let k = 0; k < vtSize; k += 1) front.bytes.push(0);
  front.padTo(4);
  const rootAt = front.at;
  front.put32(rootAt - vt);
  const offsets = new Array(count).fill(0);
  const slots = {};
  for (const [id, kind, value] of fields) {
    offsets[id] = front.at - rootAt;
    if (kind === 'u32') {
      front.put32(r.u32(value));
    } else if (kind === 'old') {
      intoOld.push([front.at, r.deref(value)]);
      front.put32(0);
    } else {
      slots[value] = front.at;
      front.put32(0);
    }
  }
  [vtSize, front.at - rootAt, ...offsets].forEach((v, k) => {
    front.bytes[vt + 2 * k] = v & 0xff;
    front.bytes[vt + 2 * k + 1] = (v >>> 8) & 0xff;
  });
  front.set32(0, rootAt);
  front.bytes.splice(4, 4, ...new TextEncoder().encode('TFL3'));

  // The buffers: the old ones, then one that holds the metadata.
  const oldBuffers = r.vector(root(MODEL.buffers));
  front.padTo(4);
  front.set32(slots.buffers, front.at - slots.buffers);
  front.put32(oldBuffers.length + 1);
  for (const at of oldBuffers) {
    intoOld.push([front.at, r.deref(at)]);
    front.put32(0);
  }
  const lastBuffer = front.at;
  front.put32(0);
  // The metadata: the old entries, then "TFLITE_METADATA".
  const oldMetadata = r.vector(root(MODEL.metadata));
  front.padTo(4);
  front.set32(slots.metadata, front.at - slots.metadata);
  front.put32(oldMetadata.length + 1);
  for (const at of oldMetadata) {
    intoOld.push([front.at, r.deref(at)]);
    front.put32(0);
  }
  const lastMetadata = front.at;
  front.put32(0);
  const entry = front.table([
    [0, 'ref', (w) => w.string('TFLITE_METADATA')],
    [1, 'u32', oldBuffers.length],
  ]);
  front.set32(lastMetadata, entry - lastMetadata);
  const buffer = front.table([
    [0, 'ref', (w) => {
      w.padTo(16, 12);
      const at = w.at;
      w.put32(metadata.length);
      w.bytes.push(...metadata);
      return at;
    }],
  ]);
  front.set32(lastBuffer, buffer - lastBuffer);
  // The old body starts at its byte 8; moved by a multiple of 16.
  front.padTo(16, 8);
  const shift = front.at - 8;
  for (const [slot, target] of intoOld) front.set32(slot, target + shift - slot);
  const out = new Uint8Array(front.at + bytes.length - 8);
  out.set(front.bytes, 0);
  out.set(bytes.subarray(8), front.at);
  return out;
}
