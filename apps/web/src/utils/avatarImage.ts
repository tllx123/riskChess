const ALLOWED_STATIC_TYPES = new Set(['image/png', 'image/jpeg', 'image/jpg', 'webp', 'image/webp']);
const MAX_SOURCE_BYTES = 10 * 1024 * 1024;
const TARGET_SIZE_PX = 128;
const MAX_DATA_URL_CHARS = 44000;

function loadImageElement(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('无法读取该图片文件，请更换清晰的 JPG / PNG / WebP 静态图片'));
    };
    img.src = objectUrl;
  });
}

/** 将用户上传的静态图片居中正方形裁剪并压缩为 128x128 轻量 DataURL */
export async function compressStaticAvatarFile(file: File): Promise<string> {
  const mime = (file.type || '').toLowerCase();
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  if (mime === 'image/gif' || ext === 'gif') {
    throw new Error('仅支持静态图片（JPG / PNG / WebP），暂不支持动态 GIF');
  }
  const allowedByMime = mime && ALLOWED_STATIC_TYPES.has(mime);
  const allowedByExt = ['jpg', 'jpeg', 'png', 'webp'].includes(ext);
  if (!allowedByMime && !allowedByExt) {
    throw new Error('仅支持 JPG、PNG 或 WebP 格式的静态图片');
  }
  if (file.size > MAX_SOURCE_BYTES) {
    throw new Error('原图体积过大（超过 10MB），请选择小一点的图片');
  }

  const img = await loadImageElement(file);
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  if (!srcW || !srcH) {
    throw new Error('图片尺寸无效，无法生成头像');
  }

  const canvas = document.createElement('canvas');
  canvas.width = TARGET_SIZE_PX;
  canvas.height = TARGET_SIZE_PX;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('当前浏览器不支持画布裁剪，请更换浏览器重试');
  }

  const cropSize = Math.min(srcW, srcH);
  const sx = Math.floor((srcW - cropSize) / 2);
  const sy = Math.floor((srcH - cropSize) / 2);

  ctx.clearRect(0, 0, TARGET_SIZE_PX, TARGET_SIZE_PX);
  ctx.drawImage(img, sx, sy, cropSize, cropSize, 0, 0, TARGET_SIZE_PX, TARGET_SIZE_PX);

  const webpQualities = [0.86, 0.72, 0.58, 0.44];
  for (const q of webpQualities) {
    const out = canvas.toDataURL('image/webp', q);
    if (out.startsWith('data:image/webp') && out.length <= MAX_DATA_URL_CHARS) {
      return out;
    }
  }

  ctx.globalCompositeOperation = 'destination-over';
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, TARGET_SIZE_PX, TARGET_SIZE_PX);
  ctx.globalCompositeOperation = 'source-over';

  const jpegQualities = [0.85, 0.72, 0.56, 0.4];
  for (const q of jpegQualities) {
    const out = canvas.toDataURL('image/jpeg', q);
    if (out.length <= MAX_DATA_URL_CHARS) {
      return out;
    }
  }

  throw new Error('图片细节过于复杂，压缩后仍超限，请换一张简单一点的图片');
}
