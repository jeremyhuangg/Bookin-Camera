import { BookinProofFlow, FLOW_STATE, formatTimestamp } from '../core/index.js';

const $ = (sel) => document.querySelector(sel);

const simClock = $('#simClock');
const timeSwitcher = $('#timeSwitcher');
const deviceWarn = $('#deviceWarn');
const emptyState = $('#emptyState');
const openCamBtn = $('#openCamBtn');
const previewState = $('#previewState');
const previewImg = $('#previewImg');
const previewActions = $('#previewActions');
const retakeBtn = $('#retakeBtn');
const submitBtn = $('#submitBtn');
const submittedBox = $('#submittedBox');
const resetBtn = $('#resetBtn');
const errorMsg = $('#errorMsg');

const camModal = $('#camModal');
const camVideo = $('#camVideo');
const camCancelBtn = $('#camCancelBtn');
const camShotBtn = $('#camShotBtn');
const toastEl = $('#toast');

// Dummy nama akun (di website Bookin asli, diambil langsung dari akun user yang login)
const DUMMY_USER_NAME = 'Jeremy';

// Contoh batas selesai booking: hari ini pukul 12:00
const today = new Date();
const demoEndTime = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 12, 0, 0, 0);

// Jump-time offset: Start (10:00), 45 Menit Terakhir (11:20), Selesai (12:05)
let timeOffsetMs = 0;
let lastPreviewUrl = '';
let toastTimer = null;

function toast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2500);
}

function getSimNow() {
  return new Date(Date.now() + timeOffsetMs);
}

function jumpToPhase(phase) {
  const endMs = demoEndTime.getTime();
  let targetMs;

  if (phase === 'start') {
    targetMs = endMs - 120 * 60_000; // 10:00:00 (LOCKED)
  } else if (phase === 'done') {
    targetMs = endMs + 5 * 60_000;   // 12:05:00 (EXPIRED)
  } else {
    targetMs = endMs - 40 * 60_000;  // 11:20:00 (IDLE / terbuka)
  }

  timeOffsetMs = targetMs - Date.now();
  timeSwitcher.querySelectorAll('.sw-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.phase === phase);
  });
}

// Fungsi UI yang otomatis dipanggil setiap kali state di dalam `flow` berubah
function render(snap) {
  const { state, deviceStatus, windowStatus, capture, error } = snap;
  simClock.textContent = formatTimestamp(getSimNow());

  // Tampilkan peringatan blokir jika dibuka di laptop / PC
  deviceWarn.textContent = deviceStatus.reason || '';
  deviceWarn.classList.toggle('hidden', deviceStatus.allowed);

  // Buka / tutup modal kamera fullscreen
  const isCamVisible = state === FLOW_STATE.OPENING_CAMERA || state === FLOW_STATE.CAMERA_OPEN;
  camModal.classList.toggle('open', isCamVisible);
  camShotBtn.disabled = state !== FLOW_STATE.CAMERA_OPEN;

  // Tampilkan tombol ambil foto atau preview foto hasil capture
  const hasPhoto = Boolean(capture);
  emptyState.classList.toggle('hidden', hasPhoto);
  previewState.classList.toggle('hidden', !hasPhoto);

  if (!hasPhoto) {
    lastPreviewUrl = '';
    openCamBtn.disabled = !windowStatus.allowed || !deviceStatus.allowed;
  } else {
    if (lastPreviewUrl !== capture.previewUrl) {
      lastPreviewUrl = capture.previewUrl;
      previewImg.src = capture.previewUrl;
    }

    const isSubmitted = state === FLOW_STATE.SUBMITTED;
    const isSubmitting = state === FLOW_STATE.SUBMITTING;
    previewActions.classList.toggle('hidden', isSubmitted);
    submittedBox.classList.toggle('hidden', !isSubmitted);

    retakeBtn.disabled = isSubmitting || !windowStatus.allowed;
    submitBtn.disabled = isSubmitting || !windowStatus.allowed;
    submitBtn.textContent = isSubmitting ? 'Mengirim...' : 'Kirim Bukti';
  }

  errorMsg.textContent = error || '';
  errorMsg.classList.toggle('hidden', !error);
}

jumpToPhase('last45');

// Inisialisasi core business logic
const flow = new BookinProofFlow({
  userName: DUMMY_USER_NAME,
  endTime: demoEndTime,
  windowMinutes: 45,
  nowProvider: getSimNow,
  // Simulasi hit API backend (di Bookin asli tinggal ganti dengan fetch ke endpoint server)
  async onSubmit({ formData }) {
    console.log('[Mock API] FormData siap dikirim:', Object.fromEntries(formData.entries()));
    await new Promise((resolve) => setTimeout(resolve, 500));
    return { ok: true };
  },
  onChange: render,
});

// Event listener tombol UI
timeSwitcher.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-phase]');
  if (!btn) return;
  jumpToPhase(btn.dataset.phase);
  flow.syncWindow();
});

openCamBtn.addEventListener('click', async () => {
  try {
    await flow.openCamera(camVideo);
  } catch (err) {
    toast(err.message);
  }
});

camShotBtn.addEventListener('click', async () => {
  try {
    await flow.capture(camVideo);
  } catch (err) {
    toast(err.message);
  }
});

camCancelBtn.addEventListener('click', () => flow.cancel());

retakeBtn.addEventListener('click', async () => {
  try {
    await flow.retake(camVideo);
  } catch (err) {
    toast(err.message);
  }
});

submitBtn.addEventListener('click', async () => {
  try {
    await flow.submit();
    toast('Bukti foto berhasil dikirim (Simulasi API).');
  } catch (err) {
    toast(err.message);
  }
});

resetBtn.addEventListener('click', () => flow.cancel());

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && camModal.classList.contains('open')) flow.cancel();
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden && camModal.classList.contains('open')) flow.cancel();
});

window.addEventListener('pagehide', () => flow.destroy());

flow.startTimer(1000);
render(flow.getSnapshot());
