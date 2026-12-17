import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { lectureCover } from '../worker/calendar/lecture-cover.js';
const png = await readFile(new URL('../assets/logo-building-icon.png',import.meta.url));
const jpg = await readFile(new URL('../assets/shul-240.jpg',import.meta.url));
const data = (type,bytes) => 'data:image/' + type + ';base64,' + bytes.toString('base64');

test('small raster covers keep their bytes and have stable versioned names',async () => {
  const first = await lectureCover(data('png',png)), second = await lectureCover(data('png',png));
  assert.equal(first.type,'image/png'); assert.equal(first.width,155); assert.equal(first.height,90);
  assert.deepEqual(Buffer.from(first.bytes),png); assert.match(first.version,/^[a-f0-9]{64}$/); assert.equal(first.version,second.version);
  const photo = await lectureCover(data('jpeg',jpg)); assert.equal(photo.type,'image/jpeg'); assert.equal(photo.width,240); assert.equal(photo.height,141);
  assert.equal(await lectureCover(null),null);
});
test('scriptable formats, remote images and mislabeled files are rejected',async () => {
  for (const value of [data('svg+xml',Buffer.from('<svg onload="alert(1)"/>')),'https://example.test/logo.png',data('png',jpg),data('jpeg',png),'data:image/png;base64,abc',{},'']) await assert.rejects(lectureCover(value),error => error.status === 400);
});
test('large files and oversized dimensions cannot enter the public cover store',async () => {
  await assert.rejects(lectureCover(data('png',Buffer.alloc(80*1024 + 1))),error => error.status === 400);
  const huge = Buffer.from(png); huge.writeUInt32BE(9000,16);
  await assert.rejects(lectureCover(data('png',huge)),error => error.status === 400);
});
