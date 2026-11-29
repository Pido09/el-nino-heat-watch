/* Tiny PNG reader and writer for the terrain tool (8-bit RGB/RGBA, no interlace). Node only. */
const zlib = require('zlib');

function paeth(a, b, c){ const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); return pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }

/* returns { width, height, channels, data: Uint8Array (rows of pixels) } */
function decode(buf){
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('not a PNG');
  let pos = 8, width = 0, height = 0, depth = 0, type = 0, idat = [];
  while (pos < buf.length){
    const len = buf.readUInt32BE(pos), kind = buf.toString('ascii', pos + 4, pos + 8), body = buf.subarray(pos + 8, pos + 8 + len);
    if (kind === 'IHDR'){ width = body.readUInt32BE(0); height = body.readUInt32BE(4); depth = body[8]; type = body[9]; if (body[12]) throw new Error('interlaced PNG not supported'); }
    else if (kind === 'IDAT') idat.push(body);
    else if (kind === 'IEND') break;
    pos += 12 + len;
  }
  if (depth !== 8 || (type !== 2 && type !== 6)) throw new Error('only 8-bit RGB/RGBA PNG supported (type ' + type + ', depth ' + depth + ')');
  const ch = type === 6 ? 4 : 3, stride = width * ch, raw = zlib.inflateSync(Buffer.concat(idat)), out = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++){
    const f = raw[y * (stride + 1)], src = y * (stride + 1) + 1, dst = y * stride;
    for (let x = 0; x < stride; x++){
      const r = raw[src + x], a = x >= ch ? out[dst + x - ch] : 0, b = y ? out[dst - stride + x] : 0, c = y && x >= ch ? out[dst - stride + x - ch] : 0;
      out[dst + x] = (f === 0 ? r : f === 1 ? r + a : f === 2 ? r + b : f === 3 ? r + ((a + b) >> 1) : r + paeth(a, b, c)) & 255;
    }
  }
  return { width: width, height: height, channels: ch, data: out };
}

function crc32(buf){ let c, crc = 0xffffffff; for (let n = 0; n < buf.length; n++){ c = (crc ^ buf[n]) & 255; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crc = (crc >>> 8) ^ c; } return (crc ^ 0xffffffff) >>> 0; }
function chunk(kind, body){ const len = Buffer.alloc(4), crc = Buffer.alloc(4), head = Buffer.from(kind, 'ascii'); len.writeUInt32BE(body.length); crc.writeUInt32BE(crc32(Buffer.concat([head, body]))); return Buffer.concat([len, head, body, crc]); }
/* writes an 8-bit RGB PNG from a Uint8Array of width*height*3 bytes */
function encodeRGB(width, height, rgb){
  const stride = width * 3, raw = Buffer.alloc(height * (stride + 1));
  for (let y = 0; y < height; y++){ raw[y * (stride + 1)] = 0; Buffer.from(rgb.buffer, rgb.byteOffset + y * stride, stride).copy(raw, y * (stride + 1) + 1); }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
module.exports = { decode: decode, encodeRGB: encodeRGB };
