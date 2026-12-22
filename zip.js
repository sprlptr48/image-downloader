// Minimal ZIP writer. Files are stored, not compressed: images already are.
"use strict";

(() => {
  if (globalThis.makeZip) return;

  const TABLE = new Uint32Array(256).map((_, n) => {
    for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
    return n;
  });

  const crc32 = (bytes) => {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };

  // Little-endian record from [value, byteLength] pairs.
  const record = (fields) => {
    const out = new Uint8Array(fields.reduce((sum, [, size]) => sum + size, 0));
    let offset = 0;
    for (const [value, size] of fields) {
      for (let i = 0; i < size; i++) out[offset++] = (value >>> (8 * i)) & 0xff;
    }
    return out;
  };

  // files: [{ name, bytes: Uint8Array }]
  globalThis.makeZip = (files) => {
    const parts = [];
    const directory = [];
    let offset = 0;
    const now = new Date();
    const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();

    for (const { name, bytes } of files) {
      const encoded = new TextEncoder().encode(name);
      // Version, UTF-8 flag, method 0, time, date, crc, sizes, name and extra length.
      const common = [
        [20, 2], [0x0800, 2], [0, 2], [time, 2], [date, 2],
        [crc32(bytes), 4], [bytes.length, 4], [bytes.length, 4],
        [encoded.length, 2], [0, 2],
      ];
      const local = record([[0x04034b50, 4], ...common]);
      parts.push(local, encoded, bytes);
      directory.push(
        record([[0x02014b50, 4], [20, 2], ...common,
          [0, 2], [0, 2], [0, 2], [0, 4], [offset, 4]]),
        encoded,
      );
      offset += local.length + encoded.length + bytes.length;
    }

    const directorySize = directory.reduce((sum, p) => sum + p.length, 0);
    const end = record([
      [0x06054b50, 4], [0, 2], [0, 2], [files.length, 2], [files.length, 2],
      [directorySize, 4], [offset, 4], [0, 2],
    ]);
    return new Blob([...parts, ...directory, end], { type: "application/zip" });
  };
})();
