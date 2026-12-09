import { startOfflineSupport, mobileMarkup, mobileControls } from './app/mobile.js';

const form = document.querySelector('#unlock-form');
const passwordInput = document.querySelector('#password');
const status = document.querySelector('#unlock-status');
const submitButton = form.querySelector('button');
const text = new TextEncoder();
const decode = value => Uint8Array.from(atob(value), char => char.charCodeAt(0));

startOfflineSupport();
const installGuide = document.querySelector('#gate-install');
if (installGuide) {
  installGuide.insertAdjacentHTML('beforeend', mobileMarkup);
  mobileControls(installGuide);
}

async function get(url, type) {
  const response = await fetch(url, { cache: 'no-store' });
  if (!response.ok) throw new Error('Download failed');
  return response[type]();
}

async function downloadBundle() {
  const manifest = await get('./protected/manifest.json', 'json');
  if (manifest.version !== 1 || !manifest.parts.length ||
      !manifest.parts.every(entry => /^[0-9a-f]{16}-[0-9]+\.bin$/.test(entry))) {
    throw new Error('Invalid bundle');
  }
  const parts = await Promise.all(manifest.parts.map(part => get('./protected/' + part, 'arrayBuffer')));
  const ciphertext = await new Blob(parts).arrayBuffer();
  return { manifest, ciphertext };
}

let bundle;
async function decrypt(password) {
  bundle ??= downloadBundle().catch(error => {
    bundle = undefined;
    throw error;
  });
  const { manifest, ciphertext } = await bundle;
  const material = await crypto.subtle.importKey('raw', text.encode(password), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey({
    name: 'PBKDF2', hash: 'SHA-256', salt: decode(manifest.salt), iterations: 600_000,
  }, material, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  const clear = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: decode(manifest.iv) }, key, ciphertext);
  const unpacked = new Blob([clear]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(unpacked).json();
}

async function openTimetable(bundle) {
  const { mountTimetable } = await import('./app/app.js');
  const page = new DOMParser().parseFromString(bundle.html, 'text/html');
  const mapUrls = Object.fromEntries(Object.entries(bundle.maps).map(([id, content]) =>
    [id, URL.createObjectURL(new Blob([decode(content)], { type: 'image/webp' }))]));
  const lock = document.createElement('button');
  lock.className = 'text-button';
  lock.textContent = 'ロック';
  lock.type = 'button';
  lock.addEventListener('click', () => location.reload());
  page.querySelector('footer').append(lock);
  document.title = page.title;
  document.body.classList.remove('locked');
  document.body.replaceChildren(...page.body.children);
  mountTimetable(bundle.data, mapUrls, bundle.editions);
  document.querySelector('.tabs [aria-current="page"]').focus({ preventScroll: true });
  window.addEventListener('pageshow', event => {
    if (event.persisted) location.reload();
  });
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  submitButton.disabled = true;
  status.textContent = '読み込み中…';
  try {
    if (!globalThis.crypto?.subtle || !globalThis.DecompressionStream) {
      status.textContent = 'このブラウザでは開けません。最新のブラウザでお試しください。';
      return;
    }
    const unlocked = await decrypt(passwordInput.value);
    passwordInput.value = '';
    await openTimetable(unlocked);
  } catch (error) {
    status.textContent = error.name === 'OperationError'
      ? 'パスワードが違います。'
      : '読み込めませんでした。通信状況を確認して、もう一度お試しください。';
    passwordInput.select();
  } finally {
    submitButton.disabled = false;
  }
});
