export function isMobileDevice() {
  if (typeof navigator === 'undefined') return false;
  if (typeof navigator.userAgentData?.mobile === 'boolean') {
    return navigator.userAgentData.mobile;
  }
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
}

/**
 * Kontroler kamera langsung (getUserMedia only), web api bawaan untuk kontrol kamera.
 * - Blokir laptop / PC (tidak pernah menyalakan webcam).
 * - Tanpa fallback galeri (<input type="file">).
 * - Wajib kamera belakang HP (facingMode: { exact: 'environment' }).
 */
export class LiveCamera {
  constructor() {
    this.stream = null;
    this.videoEl = null;
  }

  get isActive() {
    return Boolean(this.stream?.getTracks().some((t) => t.readyState === 'live')); // cek salah satu array ada yang live or not (lawannya ended)
  }

  checkDeviceSupport() {
    if (!isMobileDevice()) {
      return {
        allowed: false,
        reason: 'Fitur ini hanya bisa diakses melalui HP (kamera belakang), tidak tersedia di laptop/PC.',
      };
    }
    if (typeof window !== 'undefined' && !window.isSecureContext) {
      return {
        allowed: false,
        reason: 'Kamera langsung wajib dibuka lewat HTTPS atau localhost.',
      };
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      return {
        allowed: false,
        reason: 'Browser tidak mendukung kamera langsung.',
      };
    }
    return { allowed: true, reason: null };
  }

  async start(videoEl) {
    this.stop();

    const check = this.checkDeviceSupport(); // cek device support or not
    if (!check.allowed) throw new Error(check.reason);

    const constraints = {
      video: {
        facingMode: { exact: 'environment' },
        width: { ideal: 1280 },
        height: { ideal: 960 },
      },
      audio: false,
    };

    let stream;
    try { // asking permission access
      stream = await navigator.mediaDevices.getUserMedia(constraints);
    } catch (err) {
      throw this._formatError(err);
    }

    const [track] = stream.getVideoTracks(); // track to start the camera
    const facing = track?.getSettings?.().facingMode;
    if (facing && facing !== 'environment') { // cek lagi dia kamera belakang or not
      stream.getTracks().forEach((t) => t.stop());
      throw new Error('Wajib menggunakan kamera belakang HP.');
    }

    this.stream = stream;
    this.videoEl = videoEl;

    this.videoEl.playsInline = true; // supaya ga error di safari
    this.videoEl.muted = true; // supaya bisa autoplay (syarat autoplay)
    this.videoEl.autoplay = true;
    this.videoEl.srcObject = this.stream;
    await this._waitVideoReady(this.videoEl); // waiting til the camera ready
  }

  stop() {
    this.stream?.getTracks().forEach((t) => t.stop());
    if (this.videoEl) {
      this.videoEl.pause?.();
      this.videoEl.srcObject = null;
    }
    this.stream = null;
    this.videoEl = null;
  }

  async _waitVideoReady(videoEl) { // camera should be ready when loadedmetadata finally triggered
    if (videoEl.readyState < 1 || !videoEl.videoWidth) {
      await new Promise((resolve) => {
        const timer = setTimeout(() => {
          videoEl.removeEventListener('loadedmetadata', done);
          resolve();
        }, 3500);
        const done = () => {
          clearTimeout(timer);
          resolve();
        };
        videoEl.addEventListener('loadedmetadata', done, { once: true });
      });
    }
    await videoEl.play?.().catch(() => {});
  }

  _formatError(err) {
    const name = err?.name || '';
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      return new Error('Izin kamera ditolak. Aktifkan izin kamera di browser HP.');
    }
    if (name === 'NotReadableError' || name === 'TrackStartError') {
      return new Error('Kamera sedang dipakai aplikasi lain.');
    }
    if (name === 'OverconstrainedError' || name === 'NotFoundError') {
      return new Error('Kamera belakang tidak ditemukan pada perangkat ini.');
    }
    return new Error(err?.message || 'Gagal membuka kamera.');
  }
}
