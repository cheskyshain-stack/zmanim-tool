const MAX_COVER_BYTES = 80 * 1024;
const fail = message => { throw Object.assign(new Error(message),{status:400}); };
const u32 = (bytes,offset) => new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).getUint32(offset);

/** Covers are small raster images. Image bytes stay separate from album metadata. */
export async function lectureCover(value) {
  if (value === null) return null;
  if (typeof value !== 'string' || value.length > 110000) fail('Choose a smaller album image.');
  const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match || match[2].length % 4) fail('Choose a PNG, JPG or WebP image.');
  let bytes;
  try { bytes = Uint8Array.from(atob(match[2]),char => char.charCodeAt(0)); } catch { fail('This image could not be read.'); }
  if (bytes.length < 24 || bytes.length > MAX_COVER_BYTES) fail('Choose an album image of up to 80 KB after resizing.');
  let width = 0, height = 0;
  if (match[1] === 'png') {
    const signature = [137,80,78,71,13,10,26,10];
    if (!signature.every((byte,index) => bytes[index] === byte) || u32(bytes,8) !== 13 || String.fromCharCode(...bytes.slice(12,16)) !== 'IHDR' || String.fromCharCode(...bytes.slice(-8,-4)) !== 'IEND') fail('This PNG image could not be read.');
    width = u32(bytes,16); height = u32(bytes,20);
  } else if (match[1] === 'webp') {
    const tag = String.fromCharCode(...bytes.slice(12,16));
    if (String.fromCharCode(...bytes.slice(0,4)) !== 'RIFF' || String.fromCharCode(...bytes.slice(8,12)) !== 'WEBP' || new DataView(bytes.buffer).getUint32(4,true) !== bytes.length - 8) fail('This WebP image could not be read.');
    if (tag === 'VP8X' && bytes.length >= 30) { width = 1 + bytes[24] + (bytes[25]<<8) + (bytes[26]<<16); height = 1 + bytes[27] + (bytes[28]<<8) + (bytes[29]<<16); }
    else if (tag === 'VP8 ' && bytes.length >= 30 && bytes[23] === 157 && bytes[24] === 1 && bytes[25] === 42) { width = (bytes[26] + (bytes[27]<<8)) & 16383; height = (bytes[28] + (bytes[29]<<8)) & 16383; }
    else if (tag === 'VP8L' && bytes.length >= 25 && bytes[20] === 47) { width = 1 + bytes[21] + ((bytes[22]&63)<<8); height = 1 + (bytes[22]>>6) + (bytes[23]<<2) + ((bytes[24]&15)<<10); }
  } else {
    if (bytes[0] !== 255 || bytes[1] !== 216 || bytes.at(-2) !== 255 || bytes.at(-1) !== 217) fail('This JPG image could not be read.');
    let offset = 2;
    while (offset + 8 < bytes.length && bytes[offset] === 255) {
      const marker = bytes[offset + 1], length = (bytes[offset + 2]<<8) + bytes[offset + 3];
      if (length < 2 || offset + 2 + length > bytes.length) break;
      if ([192,193,194,195,197,198,199,201,202,203,205,206,207].includes(marker)) { height = (bytes[offset + 5]<<8) + bytes[offset + 6]; width = (bytes[offset + 7]<<8) + bytes[offset + 8]; break; }
      offset += 2 + length;
    }
  }
  if (!width || !height || width > 768 || height > 768) fail('Resize this image to at most 768 pixels per side.');
  const version = [...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(byte => byte.toString(16).padStart(2,'0')).join('');
  return { bytes:bytes.buffer,type:'image/' + match[1],version,width,height };
}
