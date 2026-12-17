const sharp = require('../api/node_modules/sharp');
const fs = require('node:fs');
(async () => {
  const sizes = [16, 32, 48, 64, 128, 256];
  const chunks = await Promise.all(
    sizes.map((n) =>
      sharp('../../config/hotel/brand-assets/seal-icon.png').resize(n, n).png().toBuffer(),
    ),
  );
  const header = Buffer.alloc(6 + sizes.length * 16);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(sizes.length, 4);
  let offset = header.length;
  sizes.forEach((s, i) => {
    const start = 6 + i * 16;
    header[start] = header[start + 1] = s % 256;
    header.writeUInt16LE(1, start + 4);
    header.writeUInt16LE(32, start + 6);
    header.writeUInt32LE(chunks[i].length, start + 8);
    header.writeUInt32LE(offset, start + 12);
    offset += chunks[i].length;
  });
  fs.writeFileSync(process.argv[2], Buffer.concat([header, ...chunks]));
})();
