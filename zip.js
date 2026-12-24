/* Reads and writes .zip files for backups (1.38). No library: the photos are already
 * compressed JPEGs, so files are only stored ("method 0"), never squeezed again.
 *
 * Nothing here holds all the photos in memory. build() lists the photos as Blobs, which the
 * browser keeps on the phone's storage, and reads them one at a time for their checksum.
 * open() reads only the list at the end of the file; each file is read when asked for. */
const Zip = (() => {
  const MAX_BYTES = 0xFFFFFFFF, MAX_FILES = 0xFFFF;   // limits of the plain zip format
  const UTF8 = 0x0800;
  const LOCAL = 0x04034b50, ENTRY = 0x02014b50, END = 0x06054b50;

  const TABLE = new Uint32Array(256).map((_, n) => {
    for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1;
    return n;
  });
  function crc32(bytes) {
    let c = 0xFFFFFFFF;
    for (let i = 0; i < bytes.length; i++) c = TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }
  const err = (code, message) => Object.assign(new Error(message), { code });

  /** Bytes from a list of [size, value] numbers, lowest byte first. */
  function pack(fields) {
    const v = new DataView(new ArrayBuffer(fields.reduce((a, [n]) => a + n, 0)));
    let at = 0;
    for (const [n, x] of fields) { if (n === 2) v.setUint16(at, x, true); else v.setUint32(at, x, true); at += n; }
    return new Uint8Array(v.buffer);
  }

  /** files: [{ name, blob }]. onStep(i) runs before each file is read; throw in it to stop.
   *  Returns the zip as a Blob. */
  async function build(files, onStep = () => {}) {
    if (files.length >= MAX_FILES) throw err('TOO_BIG', 'Too many files for one zip');
    const d = new Date();
    const time = d.getHours() << 11 | d.getMinutes() << 5 | d.getSeconds() >> 1;
    const date = (d.getFullYear() - 1980) << 9 | (d.getMonth() + 1) << 5 | d.getDate();
    const parts = [], list = [];
    let at = 0;
    for (let i = 0; i < files.length; i++) {
      onStep(i);
      const { blob } = files[i], name = new TextEncoder().encode(files[i].name);
      const crc = crc32(new Uint8Array(await blob.arrayBuffer()));
      const same = [[2, UTF8], [2, 0], [2, time], [2, date], [4, crc], [4, blob.size], [4, blob.size], [2, name.length], [2, 0]];
      list.push(pack([[4, ENTRY], [2, 20], [2, 20], ...same, [2, 0], [2, 0], [2, 0], [4, 0], [4, at]]), name);
      parts.push(pack([[4, LOCAL], [2, 20], ...same]), name, blob);
      at += 30 + name.length + blob.size;
      if (at > MAX_BYTES) throw err('TOO_BIG', 'Too big for one zip');
    }
    const size = list.reduce((a, b) => a + b.length, 0);
    if (at + size > MAX_BYTES) throw err('TOO_BIG', 'Too big for one zip');
    const end = pack([[4, END], [2, 0], [2, 0], [2, files.length], [2, files.length], [4, size], [4, at], [2, 0]]);
    return new Blob([...parts, ...list, end], { type: 'application/zip' });
  }

  const isZip = async (file) => file.size > 4 && new DataView(await file.slice(0, 4).arrayBuffer()).getUint32(0, true) === LOCAL;

  /** Opens a zip made by build(). Returns { names, bytes, read(name) }; read gives the file's
   *  bytes, or throws DAMAGED if it is missing or its checksum is wrong. */
  async function open(file) {
    const bad = () => err('DAMAGED', 'This zip is damaged or incomplete');
    const tailAt = Math.max(0, file.size - 22 - 0xFFFF);
    const tail = new DataView(await file.slice(tailAt).arrayBuffer());
    let e = tail.byteLength - 22;
    while (e >= 0 && tail.getUint32(e, true) !== END) e--;
    if (e < 0) throw bad();
    const count = tail.getUint16(e + 10, true), size = tail.getUint32(e + 12, true), start = tail.getUint32(e + 16, true);
    if (start + size > tailAt + e) throw bad();
    const v = new DataView(await file.slice(start, start + size).arrayBuffer());
    const map = new Map();
    let p = 0, bytes = 0;
    for (let i = 0; i < count; i++) {
      if (p + 46 > size || v.getUint32(p, true) !== ENTRY) throw bad();
      const nameLen = v.getUint16(p + 28, true);
      if (p + 46 + nameLen > size) throw bad();
      const name = new TextDecoder().decode(new Uint8Array(v.buffer, p + 46, nameLen));
      const x = { method: v.getUint16(p + 10, true), crc: v.getUint32(p + 16, true), size: v.getUint32(p + 24, true), at: v.getUint32(p + 42, true) };
      map.set(name, x); bytes += x.size;
      p += 46 + nameLen + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    }
    async function read(name) {
      const x = map.get(name);
      if (!x || x.method !== 0 || x.at + 30 > start) throw bad();
      const head = new DataView(await file.slice(x.at, x.at + 30).arrayBuffer());
      if (head.getUint32(0, true) !== LOCAL) throw bad();
      const from = x.at + 30 + head.getUint16(26, true) + head.getUint16(28, true);
      const data = new Uint8Array(await file.slice(from, from + x.size).arrayBuffer());
      if (data.length !== x.size || crc32(data) !== x.crc) throw bad();
      return data;
    }
    return { names: [...map.keys()], bytes, read };
  }

  return { build, open, isZip };
})();
