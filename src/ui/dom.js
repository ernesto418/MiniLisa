// Small DOM and formatting helpers.

const $ = (s) => document.querySelector(s);

const $$ = (s) => [...document.querySelectorAll(s)];

// ======================= UI helpers =======================
function toast(msg, kind = '') {
  const t = document.createElement('div'); t.className = 'toast ' + kind; t.textContent = msg;
  $('#toasts').appendChild(t); setTimeout(() => t.classList.add('show'), 10);
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, kind === 'error' ? 7000 : 4000);
}

const LOCALE = 'en-US';

const fmtN = (n) => n.toLocaleString(LOCALE);

const fmtTime = (s) => (s < 60 ? `${Math.max(1, Math.round(s))} s` : `${Math.round(s / 60)} min`);

const fmtDate = (t) => (t ? new Date(t).toLocaleString(LOCALE, { dateStyle: 'short', timeStyle: 'short' }) : '—');

const fmtClock = (t) => new Date(t).toLocaleTimeString(LOCALE);

const tick = () => new Promise((r) => setTimeout(r, 0));

export { $, $$, toast, fmtN, fmtTime, fmtDate, fmtClock, tick };
