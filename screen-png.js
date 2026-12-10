import { PNG } from 'pngjs';

export function screenPng({bitmap, width, height}) {
  const pixels = Buffer.from(bitmap,'base64');
  const png = new PNG({ width: width, height: height });
  for (let i = 0; i < width * height; i++) {
    const shade = pixels[i >> 3] & (1 << (i & 7)) ? 45 : 220;
    png.data.fill(shade, i*4, i*4+3);
    png.data[i*4+3] = 255;
  }
  return PNG.sync.write(png);
}
