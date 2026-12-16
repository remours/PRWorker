document.addEventListener('DOMContentLoaded', () => {
  const connectionPill = document.getElementById('connectionPill');
  const connectionText = document.getElementById('connectionText');
  const backendHostText = document.getElementById('backendHostText');
  const igUserText = document.getElementById('igUserText');
  const workerStateText = document.getElementById('workerStateText');
  const tasksCountText = document.getElementById('tasksCountText');
  const activeSlotText = document.getElementById('activeSlotText');

  const pauseToggleBtn = document.getElementById('pauseToggleBtn');
  const pauseBtnIcon = document.getElementById('pauseBtnIcon');
  const pauseBtnText = document.getElementById('pauseBtnText');
  const pingBtn = document.getElementById('pingBtn');

  const toggleSettingsBtn = document.getElementById('toggleSettingsBtn');
  const settingsPanel = document.getElementById('settingsPanel');
  const settingsArrow = document.getElementById('settingsArrow');
  const backendUrlInput = document.getElementById('backendUrlInput');
  const igUsernameInput = document.getElementById('igUsernameInput');
  const localTokenInput = document.getElementById('localTokenInput');
  const saveSettingsBtn = document.getElementById('saveSettingsBtn');

  function refreshStatus() {
    chrome.runtime.sendMessage({ action: 'GET_STATUS' }, (res) => {
      if (chrome.runtime.lastError || !res) {
        updateUIState(false, false, 'http://localhost:3000', '', 0, null);
        return;
      }

      updateUIState(
        res.isConnected,
        res.isPaused,
        res.backendUrl,
        res.effectiveIgUsername || '',
        res.tasksProcessed || 0,
        res.activeTaskId
      );

      if (res.backendUrl && !backendUrlInput.value) {
        backendUrlInput.value = res.backendUrl;
      }
      if (res.igUsername && !igUsernameInput.value) {
        igUsernameInput.value = res.igUsername;
      }
      if (res.localAuthToken && !localTokenInput.value) {
        localTokenInput.value = res.localAuthToken;
      }
    });
  }

  function updateUIState(isConnected, isPaused, backendUrl, igUser, tasksCount, activeTaskId) {
    if (isConnected) {
      connectionPill.className = 'status-pill online';
      connectionText.textContent = 'Connected';
    } else {
      connectionPill.className = 'status-pill offline';
      connectionText.textContent = 'Offline';
    }

    try {
      const parsed = new URL(backendUrl);
      backendHostText.textContent = parsed.host;
    } catch {
      backendHostText.textContent = backendUrl;
    }

    igUserText.textContent = igUser ? `@${igUser}` : 'Auto-detect';

    if (isPaused) {
      workerStateText.textContent = 'Paused';
      workerStateText.className = 'row-val text-yellow';
      pauseBtnIcon.textContent = '▶';
      pauseBtnText.textContent = 'Resume';
    } else {
      workerStateText.textContent = isConnected ? 'Ready' : 'Waiting Host';
      workerStateText.className = isConnected ? 'row-val text-green' : 'row-val text-muted';
      pauseBtnIcon.textContent = '⏸';
      pauseBtnText.textContent = 'Pause';
    }

    tasksCountText.textContent = String(tasksCount);
    activeSlotText.textContent = activeTaskId ? `Task: ${activeTaskId.slice(-6)}` : 'Idle';
  }

  pauseToggleBtn.addEventListener('click', () => {
    chrome.runtime.sendMessage({ action: 'TOGGLE_PAUSE' }, () => refreshStatus());
  });

  pingBtn.addEventListener('click', () => {
    connectionText.textContent = 'Pinging...';
    chrome.runtime.sendMessage({ action: 'TEST_PING' }, () => refreshStatus());
  });

  toggleSettingsBtn.addEventListener('click', () => {
    const isHidden = settingsPanel.classList.contains('hidden');
    if (isHidden) {
      settingsPanel.classList.remove('hidden');
      settingsArrow.textContent = '▲';
    } else {
      settingsPanel.classList.add('hidden');
      settingsArrow.textContent = '▼';
    }
  });

  saveSettingsBtn.addEventListener('click', () => {
    const backendUrl = backendUrlInput.value.trim() || 'http://localhost:3000';
    const localAuthToken = localTokenInput.value.trim();
    const igUsername = igUsernameInput.value.trim();

    saveSettingsBtn.textContent = 'Saving...';
    chrome.runtime.sendMessage(
      {
        action: 'SAVE_CONFIG',
        backendUrl,
        localAuthToken,
        igUsername,
      },
      () => {
        saveSettingsBtn.textContent = 'Saved!';
        setTimeout(() => {
          saveSettingsBtn.textContent = 'Save Settings';
          settingsPanel.classList.add('hidden');
          settingsArrow.textContent = '▼';
        }, 1200);
        refreshStatus();
      }
    );
  });

  refreshStatus();
  setInterval(refreshStatus, 2000);
});
