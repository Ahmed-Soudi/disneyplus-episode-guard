'use strict';
const enabled = document.querySelector('#enabled');
const autoRestore = document.querySelector('#autoRestore');
const showExit = document.querySelector('#showExit');
const restoreCount = document.querySelector('#restoreCount');
const allowOnce = document.querySelector('#allowOnce');
const copyLog = document.querySelector('#copyLog');
const message = document.querySelector('#message');
const DEFAULTS = { enabled: true, autoRestore: false, autoRestoreConsentV161: false, showExit: true, restoreCountV16: 0 };
function render(items) {
  enabled.checked = items.enabled !== false;
  autoRestore.checked = items.autoRestoreConsentV161 === true && items.autoRestore === true;
  showExit.checked = items.showExit !== false;
  autoRestore.disabled = !enabled.checked;
  showExit.disabled = !enabled.checked;
  restoreCount.textContent = String(items.restoreCountV16 || 0);
}
chrome.storage.local.get(DEFAULTS, render);
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local') chrome.storage.local.get(DEFAULTS, render);
});
enabled.addEventListener('change', () => chrome.storage.local.set({ enabled: enabled.checked }));
autoRestore.addEventListener('change', () => chrome.storage.local.set({ autoRestore: autoRestore.checked, autoRestoreConsentV161: true }));
showExit.addEventListener('change', () => chrome.storage.local.set({ showExit: showExit.checked }));
allowOnce.addEventListener('click', async () => {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  const tab = tabs[0];
  if (!tab?.id) { message.textContent = 'Open Disney+ first.'; return; }
  try {
    const r = await chrome.tabs.sendMessage(tab.id, { type: 'allow-once' });
    message.textContent = r?.ok ? 'Next switch permitted for 15 seconds.' : 'Open Disney+ first.';
  } catch { message.textContent = 'Open or refresh the Disney+ tab first.'; }
});
copyLog.addEventListener('click', async () => {
  const { diagnosticsV16 = [], diagnosticsV13 = [], restoreCountV16 = 0 } =
    await chrome.storage.local.get({ diagnosticsV16: [], diagnosticsV13: [], restoreCountV16: 0 });
  const report = { extension: 'Disney+ Episode Guard', version: '1.6.1',
    automaticRecoveriesAttempted: restoreCountV16,
    events: diagnosticsV16, previousVersionEvents: diagnosticsV13.slice(-25) };
  try {
    await navigator.clipboard.writeText(JSON.stringify(report, null, 2));
    message.textContent = 'Diagnostic report copied.';
  } catch { message.textContent = 'Could not copy report. Check clipboard permission.'; }
});
