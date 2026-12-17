/** Prepare a small cover locally. Preserve the full image and any transparency. */
export async function prepareLectureCover(file) {
  if (!file || !['image/png','image/jpeg','image/webp'].includes(file.type)) throw Error('Choose a PNG, JPG or WebP image.');
  if (file.size > 12 * 1024 * 1024) throw Error('Choose an image smaller than 12 MB.');
  const source = URL.createObjectURL(file), image = new Image();
  try {
    image.src = source; await image.decode();
    if (!image.naturalWidth || !image.naturalHeight) throw Error('This image could not be read.');
    const scale = Math.min(1,768 / Math.max(image.naturalWidth,image.naturalHeight));
    let width = Math.max(1,Math.round(image.naturalWidth * scale)), height = Math.max(1,Math.round(image.naturalHeight * scale));
    for (let attempt = 0; attempt < 6; attempt++) {
      const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
      canvas.getContext('2d').drawImage(image,0,0,width,height);
      const png = await new Promise(resolve => canvas.toBlob(resolve,'image/png'));
      let blob = png;
      if (!blob || blob.size > 80 * 1024) for (const quality of [.9,.75,.6,.45]) {
        blob = await new Promise(resolve => canvas.toBlob(resolve,'image/webp',quality));
        if (blob && blob.size <= 80 * 1024) break;
      }
      if (blob && blob.size <= 80 * 1024) return await new Promise((resolve,reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = () => reject(Error('This image could not be read.')); reader.readAsDataURL(blob); });
      width = Math.max(1,Math.round(width * .75)); height = Math.max(1,Math.round(height * .75));
    }
    throw Error('This image could not be resized. Choose a different image.');
  } catch (error) { throw Error(error.message || 'This image could not be read.'); }
  finally { URL.revokeObjectURL(source); }
}
