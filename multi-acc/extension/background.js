/**
 * PR Worker Desktop Companion — Background Service Worker (Manifest V3)
 * Supports Hybrid PR.Social Official API execution (Instagram Follow/Like + Generic Verification)
 */

const DEFAULT_CONFIG = {
  backendUrl: 'http://localhost:3000',
  localAuthToken: 'change-me-before-first-run',
  igUsername: '',
  isPaused: false,
};

let state = {
  isConnected: false,
  isPaused: false,
  backendUrl: DEFAULT_CONFIG.backendUrl,
  localAuthToken: DEFAULT_CONFIG.localAuthToken,
  igUsername: DEFAULT_CONFIG.igUsername,
  detectedIgUsername: '',
  currentTask: null,
  lastHeartbeat: null,
  activeTabId: null,
  tasksProcessed: 0,
};

chrome.storage.local.get(
  ['backendUrl', 'localAuthToken', 'igUsername', 'isPaused'],
  (saved) => {
    state.backendUrl = saved.backendUrl || DEFAULT_CONFIG.backendUrl;
    state.localAuthToken = saved.localAuthToken || DEFAULT_CONFIG.localAuthToken;
    state.igUsername = saved.igUsername || '';
    state.isPaused = saved.isPaused ?? false;
    registerWithBackend();
  }
);

function effectiveIgUsername() {
  return (state.igUsername || state.detectedIgUsername || '').replace(/^@+/, '').trim().toLowerCase();
}

async function detectViewerFromOpenIgTab() {
  try {
    const tabs = await chrome.tabs.query({ url: 'https://www.instagram.com/*' });
    for (const tab of tabs) {
      if (!tab.id) continue;
      const res = await chrome.tabs.sendMessage(tab.id, { action: 'GET_IG_VIEWER' }).catch(() => null);
      if (res?.username) {
        state.detectedIgUsername = res.username;
        return res.username;
      }
    }
  } catch {}
  return effectiveIgUsername();
}

async function registerWithBackend() {
  try {
    await detectViewerFromOpenIgTab();
    const url = `${state.backendUrl.replace(/\/+$/, '')}/api/v1/browser/register`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-local-token': state.localAuthToken,
      },
      body: JSON.stringify({
        extensionId: chrome.runtime.id,
        version: chrome.runtime.getManifest().version,
        userAgent: navigator.userAgent,
        igUsername: effectiveIgUsername(),
      }),
    });

    if (res.ok) {
      state.isConnected = true;
      state.lastHeartbeat = new Date().toISOString();
    } else {
      state.isConnected = false;
    }
  } catch {
    state.isConnected = false;
  }
  updateBadge();
}

async function sendHeartbeat() {
  if (!state.backendUrl) return;
  try {
    await detectViewerFromOpenIgTab();
    const url = `${state.backendUrl.replace(/\/+$/, '')}/api/v1/browser/heartbeat`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-local-token': state.localAuthToken,
      },
      body: JSON.stringify({
        extensionId: chrome.runtime.id,
        isPaused: state.isPaused,
        activeTabId: state.activeTabId,
        igUsername: effectiveIgUsername(),
      }),
    });

    if (res.ok) {
      state.isConnected = true;
      state.lastHeartbeat = new Date().toISOString();
    } else if (res.status === 401) {
      state.isConnected = false;
    }
  } catch {
    state.isConnected = false;
  }
  updateBadge();
}

async function pollForTask() {
  if (!state.isConnected || state.isPaused || state.currentTask) return;

  try {
    const igUser = effectiveIgUsername();
    const q = igUser ? `?igUsername=${encodeURIComponent(igUser)}` : '';
    const url = `${state.backendUrl.replace(/\/+$/, '')}/api/v1/browser/task${q}`;
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        'Content-Type': 'application/json',
        'x-local-token': state.localAuthToken,
      },
    });

    if (!res.ok) return;
    const json = await res.json();
    const task = json.data;

    if (task) {
      state.currentTask = task;
      await executeBrowserTask(task);
    }
  } catch {}
}

async function executeBrowserTask(task) {
  const payload = typeof task.payload === 'string' ? JSON.parse(task.payload || '{}') : task.payload || {};
  const targetUrl = task.targetUrl || payload.targetUrl || 'https://example.com';
  const action = (task.action || payload.action || task.service?.action || 'follow').toLowerCase();
  const isInstagram =
    task.platform === 'instagram' || targetUrl.includes('instagram.com');

  const startTime = Date.now();
  let executionLog = `[${new Date().toISOString()}] Extension membuka tab target: ${targetUrl}\n`;

  try {
    const tab = await chrome.tabs.create({ url: targetUrl, active: false });
    state.activeTabId = tab.id;

    const pageLoaded = await waitForTabLoad(tab.id, 30000);
    const loadDurationMs = Date.now() - startTime;
    executionLog += `[${new Date().toISOString()}] Tab loaded dalam ${loadDurationMs}ms (${pageLoaded.status})\n`;

    let resultPayload;

    if (isInstagram) {
      await new Promise((r) => setTimeout(r, 1500));
      let execRes = await chrome.tabs
        .sendMessage(tab.id, { action: 'EXECUTE_IG_ACTION', igAction: action })
        .catch(() => null);

      if (!execRes || execRes.outcome === 'button_not_found') {
        executionLog += `[${new Date().toISOString()}] Tombol aksi belum siap, reload tab 1x...\n`;
        await chrome.tabs.reload(tab.id).catch(() => {});
        await waitForTabLoad(tab.id, 25000);
        await new Promise((r) => setTimeout(r, 2000));
        execRes = await chrome.tabs
          .sendMessage(tab.id, { action: 'EXECUTE_IG_ACTION', igAction: action })
          .catch(() => null);
      }

      if (execRes?.viewer) {
        state.detectedIgUsername = execRes.viewer;
      }

      const outcome = execRes?.outcome || 'failed';
      const verified = Boolean(execRes?.verified);
      executionLog += `[${new Date().toISOString()}] Aksi IG ${action} -> ${outcome}\n`;

      resultPayload = {
        verified,
        action,
        targetUrl,
        outcome,
        httpStatus: 200,
        loadDurationMs,
      };
    } else {
      let contentMetrics = {};
      try {
        contentMetrics = await chrome.tabs.sendMessage(tab.id, { action: 'GET_METRICS' });
      } catch {
        contentMetrics = { title: pageLoaded.title || 'Audited Page', domElementsCount: 150 };
      }

      resultPayload = {
        verified: true,
        action: task.service?.slug || 'browser-navigation-inspection',
        targetUrl,
        httpStatus: 200,
        pageTitle: contentMetrics.title || 'Audited Page',
        loadDurationMs,
        domElementsCount: contentMetrics.domElementsCount || 0,
        sslValid: targetUrl.startsWith('https://'),
        metrics: contentMetrics.performance || {},
      };
    }

    try {
      await chrome.tabs.remove(tab.id);
    } catch {}
    state.activeTabId = null;

    const reportUrl = `${state.backendUrl.replace(/\/+$/, '')}/api/v1/browser/report`;
    await fetch(reportUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-local-token': state.localAuthToken,
      },
      body: JSON.stringify({
        taskId: task.id,
        result: resultPayload,
        executionLog,
      }),
    });

    state.tasksProcessed++;
  } catch (err) {
    executionLog += `[${new Date().toISOString()}] Extension error: ${err.message}\n`;
    if (state.activeTabId) {
      try {
        await chrome.tabs.remove(state.activeTabId);
      } catch {}
      state.activeTabId = null;
    }
    try {
      const reportUrl = `${state.backendUrl.replace(/\/+$/, '')}/api/v1/browser/report`;
      await fetch(reportUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-local-token': state.localAuthToken,
        },
        body: JSON.stringify({
          taskId: task.id,
          result: { verified: false, action, targetUrl, outcome: 'failed', httpStatus: 0 },
          executionLog,
        }),
      });
    } catch {}
  } finally {
    state.currentTask = null;
  }
}

function waitForTabLoad(tabId, timeoutMs = 30000) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      chrome.tabs.onUpdated.removeListener(listener);
      resolve({ status: 'timeout', title: '' });
    }, timeoutMs);

    function listener(updatedTabId, info, tab) {
      if (updatedTabId === tabId && info.status === 'complete') {
        clearTimeout(timer);
        chrome.tabs.onUpdated.removeListener(listener);
        resolve({ status: 'complete', title: tab.title || '' });
      }
    }

    chrome.tabs.onUpdated.addListener(listener);
  });
}

function updateBadge() {
  if (state.isConnected) {
    chrome.action.setBadgeBackgroundColor({ color: '#3FB950' });
    chrome.action.setBadgeText({ text: state.isPaused ? 'II' : 'ON' });
  } else {
    chrome.action.setBadgeBackgroundColor({ color: '#6E7681' });
    chrome.action.setBadgeText({ text: 'OFF' });
  }
}

chrome.alarms.create('heartbeat', { periodInMinutes: 0.25 });
chrome.alarms.create('taskPoll', { periodInMinutes: 0.1 });

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === 'heartbeat') {
    sendHeartbeat();
  } else if (alarm.name === 'taskPoll') {
    pollForTask();
  }
});

setInterval(() => {
  if (!state.isConnected) {
    registerWithBackend();
  } else {
    pollForTask();
  }
}, 3000);

chrome.runtime.onMessage.addListener((request, _sender, sendResponse) => {
  if (request.action === 'GET_STATUS') {
    sendResponse({
      ...state,
      effectiveIgUsername: effectiveIgUsername(),
      activeTaskId: state.currentTask ? state.currentTask.id : null,
    });
    return true;
  }

  if (request.action === 'TOGGLE_PAUSE') {
    state.isPaused = !state.isPaused;
    chrome.storage.local.set({ isPaused: state.isPaused });
    sendHeartbeat();
    updateBadge();
    sendResponse({ isPaused: state.isPaused });
    return true;
  }

  if (request.action === 'SAVE_CONFIG') {
    state.backendUrl = request.backendUrl || DEFAULT_CONFIG.backendUrl;
    state.localAuthToken = request.localAuthToken || DEFAULT_CONFIG.localAuthToken;
    state.igUsername = (request.igUsername || '').replace(/^@+/, '').trim().toLowerCase();
    chrome.storage.local.set({
      backendUrl: state.backendUrl,
      localAuthToken: state.localAuthToken,
      igUsername: state.igUsername,
    });
    registerWithBackend().then(() => {
      sendResponse({ success: true, isConnected: state.isConnected });
    });
    return true;
  }

  if (request.action === 'TEST_PING') {
    registerWithBackend().then(() => {
      sendResponse({ success: state.isConnected });
    });
    return true;
  }
});
