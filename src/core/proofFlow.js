import { LiveCamera } from './liveCamera.js';
import { captureWithWatermark } from './watermark.js';

export const FLOW_STATE = Object.freeze({
  LOCKED: 'LOCKED',                 // Belum masuk 45 menit terakhir
  EXPIRED: 'EXPIRED',               // Waktu peminjaman sudah selesai
  IDLE: 'IDLE',                     // Dalam 45 menit terakhir, siap buka kamera
  OPENING_CAMERA: 'OPENING_CAMERA', // Sedang meminta izin & menyalakan kamera
  CAMERA_OPEN: 'CAMERA_OPEN',       // Kamera belakang aktif, siap jepret
  PREVIEW: 'PREVIEW',               // Foto tampil, menunggu Foto Ulang / Kirim
  SUBMITTING: 'SUBMITTING',         // Sedang mengirim ke API backend
  SUBMITTED: 'SUBMITTED',           // Berhasil dikirim
});

/**
 * Cek apakah waktu sekarang berada di dalam 45 menit terakhir sebelum `endTime`.
 */
export function checkUploadWindow(endTime, now = new Date(), windowMinutes = 45) {
  const end = endTime instanceof Date ? endTime : new Date(endTime);
  const current = now instanceof Date ? now : new Date(now);

  if (Number.isNaN(end.getTime())) {
    return { allowed: false, status: 'EXPIRED', message: 'Waktu selesai booking tidak valid.' };
  }

  const windowStartMs = end.getTime() - windowMinutes * 60_000;
  const nowMs = current.getTime();

  if (nowMs < windowStartMs) {
    return {
      allowed: false,
      status: 'TOO_EARLY',
      message: `Kamera baru terbuka ${windowMinutes} menit terakhir sebelum selesai.`,
    };
  }

  if (nowMs > end.getTime()) {
    return {
      allowed: false,
      status: 'EXPIRED',
      message: 'Waktu peminjaman sudah selesai. Upload bukti ditutup.',
    };
  }

  return { allowed: true, status: 'OPEN', message: '' };
}

/**
 * Bungkus hasil foto ke FormData siap kirim ke backend Bookin (mis. multer).
 */
export function buildProofFormData(capture, photoFieldName = 'photo') {
  const formData = new FormData();
  formData.append(photoFieldName, capture.file, capture.file.name);
  formData.append('userName', capture.metadata.userName);
  formData.append('capturedAt', capture.metadata.capturedAtIso);
  return formData;
}

/**
 * Business logic inti kamera bukti filter Bookin (framework-agnostic).
 */
export class BookinProofFlow {
  constructor(config = {}) {
    this.userName = String(config.userName ?? '');
    this.endTime = config.endTime;
    this.windowMinutes = config.windowMinutes ?? 45;
    this.nowProvider = config.nowProvider || (() => new Date());
    this.photoFieldName = config.photoFieldName || 'photo';
    this.onSubmit = config.onSubmit || null;
    this.onChange = config.onChange || null;
    this.camera = new LiveCamera();

    this.state = FLOW_STATE.LOCKED;
    this.captureResult = null;
    this.error = null;
    this._timer = null;

    this.syncWindow({ silent: true });
  }

  getWindowStatus() {
    return checkUploadWindow(this.endTime, this.nowProvider(), this.windowMinutes);
  }

  getDeviceStatus() {
    return this.camera.checkDeviceSupport();
  }

  getSnapshot() {
    return {
      state: this.state,
      deviceStatus: this.getDeviceStatus(),
      windowStatus: this.getWindowStatus(),
      capture: this.captureResult,
      error: this.error,
    };
  }

  _emit() {
    if (typeof this.onChange === 'function') {
      this.onChange(this.getSnapshot());
    }
  }

  _clearCapture() {
    this.captureResult?.revokePreview?.();
    this.captureResult = null;
  }

  _lockedStateFromWindow(status) {
    return status.status === 'EXPIRED' ? FLOW_STATE.EXPIRED : FLOW_STATE.LOCKED;
  }

  /**
   * Sinkronisasi state terhadap waktu saat ini.
   * Jika waktu habis saat kamera terbuka / preview, otomatis tutup kamera & hapus preview.
   */
  syncWindow({ silent = false } = {}) {
    const status = this.getWindowStatus();

    if (this.state === FLOW_STATE.SUBMITTING || this.state === FLOW_STATE.SUBMITTED) {
      if (!silent) this._emit();
      return status;
    }

    if (!status.allowed) {
      if (
        this.state === FLOW_STATE.OPENING_CAMERA ||
        this.state === FLOW_STATE.CAMERA_OPEN ||
        this.state === FLOW_STATE.PREVIEW
      ) {
        this.camera.stop();
        this._clearCapture();
        this.error = status.message;
      }
      this.state = this._lockedStateFromWindow(status);
    } else if (this.state === FLOW_STATE.LOCKED || this.state === FLOW_STATE.EXPIRED) {
      this.state = FLOW_STATE.IDLE;
      this.error = null;
    }

    if (!silent) this._emit();
    return status;
  }

  startTimer(intervalMs = 1000) {
    this.stopTimer();
    this._timer = setInterval(() => this.syncWindow(), intervalMs);
  }

  stopTimer() {
    if (this._timer) {
      clearInterval(this._timer);
      this._timer = null;
    }
  }

  async openCamera(videoEl) {
    this.error = null;

    const device = this.getDeviceStatus(); // cek devicenya
    if (!device.allowed) {
      this.error = device.reason;
      this._emit();
      throw new Error(device.reason);
    }

    const win = this.getWindowStatus();
    if (!win.allowed) throw new Error(win.message);

    this.state = FLOW_STATE.OPENING_CAMERA;
    this._emit();

    try {
      await this.camera.start(videoEl);

      // Cek ulang jika waktu habis saat menunggu user klik Allow
      const afterWin = this.getWindowStatus();
      if (!afterWin.allowed) {
        this.camera.stop();
        throw new Error(afterWin.message);
      }

      this.state = FLOW_STATE.CAMERA_OPEN;
      this._emit();
    } catch (err) {
      this.camera.stop();
      this.error = err?.message || 'Gagal membuka kamera.';
      const currentWin = this.getWindowStatus();
      if (!currentWin.allowed) {
        this._clearCapture();
        this.state = this._lockedStateFromWindow(currentWin);
      } else {
        this.state = this.captureResult ? FLOW_STATE.PREVIEW : FLOW_STATE.IDLE;
      }
      this._emit();
      throw err;
    }
  }

  async capture(videoEl) {
    this.error = null;
    const win = this.getWindowStatus();
    if (!win.allowed) throw new Error(win.message);
    if (this.state !== FLOW_STATE.CAMERA_OPEN || !this.camera.isActive) {
      throw new Error('Kamera belum aktif.');
    }

    const result = await captureWithWatermark(videoEl, {
      userName: this.userName,
      capturedAt: this.nowProvider(),
    });

    this._clearCapture();
    this.captureResult = result;
    this.camera.stop();
    this.state = FLOW_STATE.PREVIEW;
    this._emit();
    return result;
  }

  async retake(videoEl) {
    return this.openCamera(videoEl);
  }

  cancel() {
    this.camera.stop();
    this.error = null;
    const win = this.getWindowStatus();
    if (!win.allowed) {
      this._clearCapture();
      this.state = this._lockedStateFromWindow(win);
    } else {
      this.state = this.captureResult ? FLOW_STATE.PREVIEW : FLOW_STATE.IDLE;
    }
    this._emit();
  }

  reset() {
    this.camera.stop();
    this._clearCapture();
    this.error = null;
    const win = this.getWindowStatus();
    this.state = win.allowed ? FLOW_STATE.IDLE : this._lockedStateFromWindow(win);
    this._emit();
  }

  async submit() {
    this.error = null;
    if (!this.captureResult) throw new Error('Belum ada foto yang diambil.');

    const win = this.getWindowStatus();
    if (!win.allowed) throw new Error(win.message);

    const formData = buildProofFormData(this.captureResult, this.photoFieldName);
    const payload = {
      file: this.captureResult.file,
      blob: this.captureResult.blob,
      formData,
      metadata: this.captureResult.metadata,
    };

    this.state = FLOW_STATE.SUBMITTING;
    this._emit();

    try {
      const response =
        typeof this.onSubmit === 'function' ? await this.onSubmit(payload) : { ok: true };
      this.state = FLOW_STATE.SUBMITTED;
      this._emit();
      return { response, ...payload };
    } catch (err) {
      this.error = err?.message || 'Gagal mengirim bukti foto.';
      const currentWin = this.getWindowStatus();
      this.state = currentWin.allowed ? FLOW_STATE.PREVIEW : this._lockedStateFromWindow(currentWin);
      this._emit();
      throw err;
    }
  }

  destroy() {
    this.stopTimer();
    this.camera.stop();
    this._clearCapture();
  }
}
