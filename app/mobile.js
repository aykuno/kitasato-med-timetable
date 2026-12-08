let installPrompt;
window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  installPrompt = event;
});
window.addEventListener('appinstalled', () => {
  installPrompt = undefined;
  document.querySelectorAll('[data-app-install]').forEach(button => { button.hidden = true; });
});

const workerURL = new URL('../sw.js', import.meta.url);
let registration;
export function startOfflineSupport() {
  if (!('serviceWorker' in navigator)) return;
  registration ??= navigator.serviceWorker.register(workerURL, { updateViaCache: 'none' }).catch(() => {
    registration = undefined;
    return null;
  });
  return registration;
}

function waitForActivation(reg) {
  if (!reg || reg.active) return Promise.resolve(reg?.active ?? null);
  return new Promise(resolve => {
    const timer = setTimeout(() => resolve(reg.active), 15000);
    navigator.serviceWorker.ready.then(ready => {
      clearTimeout(timer);
      resolve(ready.active);
    });
  });
}

async function workerMessage(command) {
  const worker = await waitForActivation(await startOfflineSupport());
  if (!worker) return { ready: false, error: true };
  return new Promise(resolve => {
    const channel = new MessageChannel();
    const complete = result => {
      clearTimeout(timer);
      channel.port1.close();
      resolve(result);
    };
    const timer = setTimeout(() => complete({ ready: false, error: true }), 30000);
    channel.port1.onmessage = event => complete(event.data);
    worker.postMessage(command, [channel.port2]);
  });
}

async function saveOffline(button, status) {
  button.disabled = true;
  status.textContent = '時間割と地図を保存しています…';
  const { ready, error } = await workerMessage('offline-download');
  status.textContent = ready ? (error ? '保存済みの版をオフラインで閲覧できます。' : '保存済み・オフラインで閲覧できます。') :
    '保存できませんでした。通信できる場所でこの画面を開き直してください。';
  button.disabled = false;
}

export function mobileControls(panel) {
  const save = panel.querySelector('[data-offline-save]');
  const status = panel.querySelector('[data-offline-status]');
  save.addEventListener('click', () => saveOffline(save, status));
  workerMessage('offline-status').then(({ ready }) => {
    if (ready && !save.disabled) status.textContent = '保存済み・オフラインで閲覧できます。';
  });
  const install = panel.querySelector('[data-app-install]');
  const instructions = panel.querySelector('[data-install-guide]');
  if (matchMedia('(display-mode: standalone)').matches || navigator.standalone) {
    install.hidden = true;
    instructions.hidden = true;
    return;
  }
  install.addEventListener('click', async () => {
    if (!installPrompt) {
      instructions.open = true;
      return;
    }
    const prompt = installPrompt;
    installPrompt = undefined;
    try {
      await prompt.prompt();
      const { outcome } = await prompt.userChoice;
      if (outcome === 'accepted') install.hidden = true;
      else instructions.open = true;
    } catch {
      instructions.open = true;
    }
  });
}

export const mobileMarkup = `<div class="mobile-main">
  <div class="mobile-actions">
    <button type="button" class="pill" data-app-install>ホーム画面に追加</button>
    <button type="button" class="pill" data-offline-save>オフライン保存・更新</button>
  </div>
  <p class="detail-note" role="status" data-offline-status>初回はネットにつないで保存してください。</p>
  <details class="mobile-guide" data-install-guide>
    <summary>Android・iPhoneでの入れ方</summary>
    <p>ChatGPTなどのアプリ内で開いている場合は、ページをChromeまたはSafariで開いてください。</p>
    <p><strong>Android</strong>　Chromeの︙から「ホーム画面に追加」→「インストール」。</p>
    <p><strong>iPhone</strong>　Safariの共有メニューから「ホーム画面に追加」。表示されたら「Webアプリとして開く」を選択。</p>
    <p>追加後はホーム画面から開き、オンラインで一度「オフライン保存・更新」を押します。</p>
  </details>
</div>`;
