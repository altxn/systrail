// Reads Apple property lists (.plist), the settings format macOS uses for app info
// (Info.plist) and launchd jobs. Both the text (XML) and the binary form are read here,
// without starting any program, so a snapshot stays fast.

const ENTITIES = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const unescape = (s) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) =>
    e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENTITIES[e] ?? m,
  );

function parseXml(text) {
  const tokens = text.replace(/<!--[\s\S]*?-->/g, '').matchAll(/<(\/?)(\w+)(\s*\/)?>|([^<]+)/g);
  const stack = [];
  let root;
  let key = null;
  let open = null; // the leaf tag we are inside (<string>, <key>...), and its text
  const add = (value) => {
    const parent = stack[stack.length - 1];
    if (!parent) root = value;
    else if (Array.isArray(parent)) parent.push(value);
    else if (key !== null) {
      parent[key] = value;
      key = null;
    }
  };
  for (const [, closing, tag, selfClosing, text] of tokens) {
    if (text !== undefined) {
      if (open) open.text += text;
      continue;
    }
    if (tag === 'plist' || tag === 'xml') continue;
    if (selfClosing) {
      const empty = { true: true, false: false, string: '', dict: {}, array: [], data: '' };
      if (tag in empty) add(empty[tag]);
      continue;
    }
    if (!closing) {
      if (tag === 'dict' || tag === 'array') {
        const value = tag === 'dict' ? {} : [];
        add(value);
        stack.push(value);
      } else {
        open = { tag, text: '' };
      }
      continue;
    }
    if (tag === 'dict' || tag === 'array') {
      stack.pop();
      continue;
    }
    if (!open) continue;
    const raw = unescape(open.text);
    open = null;
    if (tag === 'key') key = raw;
    else if (tag === 'integer') add(Number(raw.trim()));
    else if (tag === 'real') add(Number(raw.trim()));
    else if (tag === 'data') add(raw.replace(/\s+/g, ''));
    else add(raw); // string, date
  }
  return root;
}

function parseBinary(buf) {
  const trailer = buf.length - 32;
  const offsetSize = buf[trailer + 6];
  const refSize = buf[trailer + 7];
  const count = Number(buf.readBigUInt64BE(trailer + 8));
  const top = Number(buf.readBigUInt64BE(trailer + 16));
  const tableAt = Number(buf.readBigUInt64BE(trailer + 24));
  const uint = (at, size) => {
    let n = 0;
    for (let i = 0; i < size; i++) n = n * 256 + buf[at + i];
    return n;
  };
  const offsets = Array.from({ length: count }, (_, i) => uint(tableAt + i * offsetSize, offsetSize));
  const seen = new Set();

  const read = (ref) => {
    if (seen.has(ref)) throw new Error('plist refers to itself');
    seen.add(ref);
    try {
      return readAt(offsets[ref]);
    } finally {
      seen.delete(ref);
    }
  };
  // Length of strings, arrays and dicts: in the low 4 bits, or in a following int when 0xF.
  const length = (at) => {
    const info = buf[at] & 0x0f;
    if (info !== 0x0f) return [info, at + 1];
    const size = 1 << (buf[at + 1] & 0x0f);
    return [uint(at + 2, size), at + 2 + size];
  };
  const readAt = (at) => {
    const marker = buf[at];
    const type = marker >> 4;
    const info = marker & 0x0f;
    if (marker === 0x08) return false;
    if (marker === 0x09) return true;
    if (type === 0x0) return null;
    if (type === 0x1) {
      const size = 1 << info;
      return size === 8 ? Number(buf.readBigInt64BE(at + 1)) : uint(at + 1, size);
    }
    if (type === 0x2) return info === 2 ? buf.readFloatBE(at + 1) : buf.readDoubleBE(at + 1);
    if (type === 0x3) return new Date(Date.UTC(2001, 0, 1) + buf.readDoubleBE(at + 1) * 1000).toISOString();
    const [n, start] = length(at);
    if (type === 0x4) return buf.subarray(start, start + n).toString('base64');
    if (type === 0x5) return buf.subarray(start, start + n).toString('latin1');
    if (type === 0x6) return buf.subarray(start, start + n * 2).swap16().toString('utf16le');
    if (type === 0x8) return uint(at + 1, info + 1);
    if (type === 0xa) return Array.from({ length: n }, (_, i) => read(uint(start + i * refSize, refSize)));
    if (type === 0xd) {
      const dict = {};
      for (let i = 0; i < n; i++) {
        dict[read(uint(start + i * refSize, refSize))] = read(uint(start + (n + i) * refSize, refSize));
      }
      return dict;
    }
    throw new Error(`unknown plist object 0x${marker.toString(16)}`);
  };
  return read(top);
}

// Returns the plist as plain JS values (dicts become objects, dates become ISO strings,
// data becomes base64). Throws on anything that is not a plist.
export function parsePlist(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(String(input), 'utf8');
  if (buf.subarray(0, 8).toString('latin1') === 'bplist00') {
    // swap16 changes the buffer in place, so work on a copy.
    return parseBinary(Buffer.from(buf));
  }
  const text = buf.toString('utf8');
  if (!/<plist[\s>]/.test(text)) throw new Error('not a plist');
  return parseXml(text);
}
