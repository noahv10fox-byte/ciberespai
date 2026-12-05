import { app, BrowserWindow } from 'electron';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { EMBLEM_SVG } from './emblem.mjs';

const ROOT = join(import.meta.dirname, '..');
const PNG_PATH = join(ROOT, 'renderer', 'icon.png');
const ICO_PATH = join(ROOT, 'build', 'icon.ico');
const PNG_SIZE = 512;
const ICO_SIZES = [16, 24, 32, 48, 64, 128, 256];

function packIco(frames) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(frames.length, 4);

  const entries = Buffer.alloc(16 * frames.length);
  let offset = 6 + 16 * frames.length;

  frames.forEach((frame, index) => {
    const at = index * 16;
    const dimension = frame.size >= 256 ? 0 : frame.size;
    entries.writeUInt8(dimension, at);
    entries.writeUInt8(dimension, at + 1);
    entries.writeUInt16LE(1, at + 4);
    entries.writeUInt16LE(32, at + 6);
    entries.writeUInt32LE(frame.buffer.length, at + 8);
    entries.writeUInt32LE(offset, at + 12);
    offset += frame.buffer.length;
  });

  return Buffer.concat([header, entries, ...frames.map((frame) => frame.buffer)]);
}

app.disableHardwareAcceleration();

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 100,
    height: 100,
    show: false,
    webPreferences: { offscreen: true },
  });

  await win.loadURL('data:text/html,<html><body></body></html>');

  const rendered = await win.webContents.executeJavaScript(`(async () => {
    const image = new Image();
    await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = reject;
      image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(${JSON.stringify(EMBLEM_SVG)});
    });
    const draw = (size) => {
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      canvas.getContext('2d').drawImage(image, 0, 0, size, size);
      return canvas;
    };
    return {
      png: draw(${PNG_SIZE}).toDataURL('image/png'),
      frames: ${JSON.stringify(ICO_SIZES)}.map((size) => draw(size).toDataURL('image/png')),
    };
  })()`);

  const frames = rendered.frames.map((url, index) => ({
    size: ICO_SIZES[index],
    buffer: Buffer.from(url.split(',')[1], 'base64'),
  }));

  mkdirSync(dirname(PNG_PATH), { recursive: true });
  mkdirSync(dirname(ICO_PATH), { recursive: true });
  writeFileSync(PNG_PATH, Buffer.from(rendered.png.split(',')[1], 'base64'));
  writeFileSync(ICO_PATH, packIco(frames));

  console.log(`icon.png ${PNG_SIZE}px -> ${PNG_PATH}`);
  console.log(`icon.ico ${ICO_SIZES.join('/')} -> ${ICO_PATH}`);
  app.quit();
});
