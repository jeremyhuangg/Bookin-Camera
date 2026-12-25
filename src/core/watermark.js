export function formatTimestamp(dateInput) { // sbenernya ini buat ngebantu tampilan di dummy biar gacor, tapi di satu sisi ini baut formating yang nempel di watermarknya juga.
  const date = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(date.getTime())) return '-';

  const datePart = new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);

  const p = (n) => String(n).padStart(2, '0');
  return `${datePart}, ${p(date.getHours())}:${p(date.getMinutes())}:${p(date.getSeconds())}`;
}

function drawWatermark(ctx, width, height, userName, timestampText) {
  const padX = Math.max(16, Math.round(width * 0.032));
  const padY = Math.max(14, Math.round(height * 0.028));
  const nameSize = Math.max(15, Math.round(width * 0.034));
  const timeSize = Math.max(13, Math.round(width * 0.026));
  const gap = Math.max(4, Math.round(width * 0.008));

  const scrimTop = height - (nameSize + timeSize + gap + padY * 2) - Math.round(height * 0.05);

  ctx.save();

  // gradasi
  const grad = ctx.createLinearGradient(0, scrimTop, 0, height);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0.62)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, scrimTop, width, height - scrimTop);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
  ctx.shadowBlur = 4;
  ctx.shadowOffsetY = 1;

  // timestamp (bawah)
  ctx.font = `500 ${timeSize}px system-ui, -apple-system, Segoe UI, Roboto, sans-serif`;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
  ctx.fillText(timestampText, padX, height - padY, width - padX * 2);

  // nama (atas)
  ctx.font = `700 ${nameSize}px system-ui, -apple-system, Segoe UI, Roboto, sans-serif`;
  ctx.fillStyle = '#ffffff';
  ctx.fillText(userName, padX, height - padY - timeSize - gap, width - padX * 2);

  ctx.restore();
}

function compactStamp(date) { // hasilnya 20261225-185241, buat penamaan file nantinya
  const p = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}`;
}

// Ambil 1 frame <video> -> tempel hard watermark (Nama + Timestamp) di <canvas> -> hasilkan File JPEG.
export async function captureWithWatermark(videoEl, { userName, capturedAt = new Date() } = {}) {
  if (!videoEl?.videoWidth || !videoEl?.videoHeight) {
    throw new Error('Kamera belum siap untuk mengambil foto.');
  }

  const date = capturedAt instanceof Date ? capturedAt : new Date(capturedAt);
  const nameText = String(userName || '').trim() || 'Pengguna Bookin'; // fallback kalau username kosong, tapi di bookin harusnya gabisa kosong, karna ambil dari account user
  const timeText = formatTimestamp(date);

  const vw = videoEl.videoWidth;
  const vh = videoEl.videoHeight;
  const scale = Math.min(1, 1280 / Math.max(vw, vh));
  const outW = Math.round(vw * scale);
  const outH = Math.round(vh * scale);

  // 1. Buat kanvas kosong di RAM
  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d'); // kuas

  // 2. Salin 1 frame live video ke kanvas (tanpa mirror)
  ctx.drawImage(videoEl, 0, 0, vw, vh, 0, 0, outW, outH);

  // 3. Lukis hard watermark (Nama + Timestamp) langsung ke pixel foto
  drawWatermark(ctx, outW, outH, nameText, timeText);

  // 4. Export kanvas jadi Blob JPEG -> bungkus jadi File siap kirim
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
  if (!blob) throw new Error('Gagal menyimpan hasil tangkapan kamera.');

  const filename = `bookin-filter-${compactStamp(date)}.jpg`;
  const file = new File([blob], filename, { type: 'image/jpeg', lastModified: date.getTime() });
  const previewUrl = URL.createObjectURL(blob);

  return {
    file,
    blob,
    previewUrl,
    metadata: {
      userName: nameText,
      capturedAtIso: date.toISOString(),
      timestampText: timeText,
      filename,
      sizeBytes: blob.size,
    },
    revokePreview() {
      URL.revokeObjectURL(previewUrl);
    },
  };
}
