import { contextBridge, ipcRenderer, webFrame, webUtils } from 'electron'

import { unwrapCloudSignInIpc } from '../../shared/src/cloud-signin-ipc'

import type { DesktopDefaultProfileChange, DesktopProfileRoute } from './desktop-profile'
import type { GatewayServiceBridge, GatewayServiceStatus } from './gateway-service-types'
import type { HudModifierApi, HudModifierStatus } from './hud-modifier-types'
import { customWindowControlsEnabled } from './window-controls'

// Which translucency the OS can back. Asked synchronously because the renderer
// needs it before its first paint, and answered by main because deciding it
// needs `os.release()` — a sandboxed preload may only require electron, events,
// timers and url, so importing node:os here throws before contextBridge runs
// and takes the ENTIRE bridge down with it (window.cmdrDesktop undefined =>
// "Desktop IPC bridge is unavailable"). No reply means no glass, which degrades
// to an ordinary opaque window rather than a page thinned over nothing.
const translucencySupport = ipcRenderer.sendSync('cmdr:translucency:support')
const hudWindowing = ipcRenderer.sendSync('cmdr:hud:windowing')
const hudNativeDrag = hudWindowing?.nativeDrag === true

const launchFlags: { localModels?: boolean; assumeFreshInstall?: boolean; launchId?: string } | undefined =
  ipcRenderer.sendSync('cmdr:feature-flags')

// Local, sanitized skin payload for the first renderer theme paint. This does
// not wait on `gateway.ready`, so an unreachable remote primary cannot force
// the built-in palette over the skin configured on this machine.
const localSkin = ipcRenderer.sendSync('cmdr:skin:local')

// This machine's UI preferences store (#145213), read before the first paint so
// a preference set in another window or in this machine's Webapp paints at once.
const uiPreferencesSnapshot = ipcRenderer.sendSync('cmdr:ui-preferences:snapshot')

contextBridge.exposeInMainWorld('cmdrDesktop', {
  glassSupported: translucencySupport?.glass === true,
  translucencySupported: translucencySupport?.translucency === true,
  // Launch-flag fact: the app was started with --local, so the renderer may
  // show the local-models surfaces. Static for the window's lifetime.
  localModelsEnabled: launchFlags?.localModels === true,
  // Dev-only launch fact: an unpackaged app started with --fresh-install, so
  // onboarding treats this launch as a fresh install. Always false when packaged.
  assumeFreshInstall: launchFlags?.assumeFreshInstall === true,
  // This app launch's id: the same in every window until the app quits.
  launchId: typeof launchFlags?.launchId === 'string' ? launchFlags.launchId : undefined,
  localSkin: localSkin && typeof localSkin === 'object' ? localSkin : null,
  uiPreferences: {
    snapshot: uiPreferencesSnapshot && typeof uiPreferencesSnapshot === 'object' ? uiPreferencesSnapshot : null,
    read: () => ipcRenderer.invoke('cmdr:ui-preferences:read'),
    write: payload => ipcRenderer.invoke('cmdr:ui-preferences:write', payload),
    onChanged: callback => {
      const listener = (_event, snapshot) => callback(snapshot)
      ipcRenderer.on('cmdr:ui-preferences:changed', listener)

      return () => ipcRenderer.removeListener('cmdr:ui-preferences:changed', listener)
    }
  },
  getConnection: (profile, opts) => ipcRenderer.invoke('cmdr:connection', profile, opts).then(unwrapCloudSignInIpc),
  // Loopback origin that hosts YouTube's player for the file:// renderer.
  getEmbedHostOrigin: () => ipcRenderer.invoke('cmdr:embed-host:origin'),
  // Registry-scoped backend resolution: { connectionId, profile } → descriptor.
  getConnectionFor: payload => ipcRenderer.invoke('cmdr:connection:for', payload).then(unwrapCloudSignInIpc),
  getProfileRoutes: (profiles, connectionId) =>
    ipcRenderer.invoke('cmdr:plugin-profile-routes', profiles, connectionId),
  revalidateConnection: (opts?: { connectionId?: null | string; force?: boolean; primary?: boolean }) =>
    ipcRenderer.invoke('cmdr:connection:revalidate', opts),
  getGatewayWsUrl: (profile, options) =>
    ipcRenderer
      .invoke('cmdr:gateway:ws-url', profile, options?.wake ? { wake: true } : undefined)
      .then(unwrapCloudSignInIpc),
  // Registry-scoped fresh WS URL: { connectionId, profile } → result shape of
  // getGatewayWsUrl, minted against that connection's backend.
  getGatewayWsUrlFor: payload => ipcRenderer.invoke('cmdr:gateway:ws-url-for', payload).then(unwrapCloudSignInIpc),
  // { connectionId, profile, pluginId, path } → one-use local plugin socket URL, null, or { refused: 'permission' }.
  getPluginWsUrl: payload => ipcRenderer.invoke('cmdr:plugin:ws-url', payload),
  // Union agent roster across every registered connection.
  getAgentRoster: () => ipcRenderer.invoke('cmdr:agents:roster'),
  openSessionWindow: (sessionId, opts) => ipcRenderer.invoke('cmdr:window:openSession', sessionId, opts),
  openSessionInTerminal: (sessionId, opts) => ipcRenderer.invoke('cmdr:window:openInTerminal', sessionId, opts),
  openWindow: (options?: DesktopProfileRoute) => ipcRenderer.invoke('cmdr:window:openInstance', options),
  openBrowserWindow: tabId => ipcRenderer.invoke('cmdr:window:openBrowser', tabId),
  windowRelay: {
    send: payload => ipcRenderer.send('cmdr:window:relay', payload),
    onMessage: callback => {
      const listener = (_event, payload) => callback(payload)
      ipcRenderer.on('cmdr:window:relay', listener)

      return () => ipcRenderer.removeListener('cmdr:window:relay', listener)
    }
  },
  onBrowserPopoutClosed: callback => {
    const listener = (_event, tabId) => callback(tabId)
    ipcRenderer.on('cmdr:browser-popout:closed', listener)

    return () => ipcRenderer.removeListener('cmdr:browser-popout:closed', listener)
  },
  claimAmbientCue: key => ipcRenderer.invoke('cmdr:ambient:claim', key),
  windowControls: {
    custom: customWindowControlsEnabled(),
    minimize: () => ipcRenderer.send('cmdr:window-control', 'minimize'),
    toggleMaximize: () => ipcRenderer.send('cmdr:window-control', 'toggle-maximize'),
    close: () => ipcRenderer.send('cmdr:window-control', 'close')
  },
  wakeIndicator: {
    getState: () => ipcRenderer.invoke('cmdr:wake-indicator:get'),
    setState: state => ipcRenderer.send('cmdr:wake-indicator:set', state),
    onState: callback => {
      const listener = (_event, state) => callback(state)
      ipcRenderer.on('cmdr:wake-indicator:state', listener)

      return () => ipcRenderer.removeListener('cmdr:wake-indicator:state', listener)
    }
  },
  chatOnboarding: {
    size: mode => ipcRenderer.send('cmdr:window:size', mode)
  },
  petOverlay: {
    // Main renderer → main process: window lifecycle + drag. `request` is
    // `{ bounds, screen }`; resolves with the screen bounds it actually used.
    open: request => ipcRenderer.invoke('cmdr:pet-overlay:open', request),
    close: () => ipcRenderer.invoke('cmdr:pet-overlay:close'),
    setBounds: bounds => ipcRenderer.send('cmdr:pet-overlay:set-bounds', bounds),
    setIgnoreMouse: ignore => ipcRenderer.send('cmdr:pet-overlay:ignore-mouse', ignore),
    // Flip the overlay focusable (and focus it) while the composer needs keys.
    setFocusable: focusable => ipcRenderer.send('cmdr:pet-overlay:set-focusable', focusable),
    // Main renderer → overlay (forwarded by main): push the latest pet state.
    pushState: payload => ipcRenderer.send('cmdr:pet-overlay:state', payload),
    // Overlay → main renderer (forwarded by main): pop back in / composer submit.
    control: payload => ipcRenderer.send('cmdr:pet-overlay:control', payload),
    // Overlay subscribes to state pushes.
    onState: callback => {
      const listener = (_event, payload) => callback(payload)
      ipcRenderer.on('cmdr:pet-overlay:state', listener)

      return () => ipcRenderer.removeListener('cmdr:pet-overlay:state', listener)
    },
    // Main renderer subscribes to overlay control messages.
    onControl: callback => {
      const listener = (_event, payload) => callback(payload)
      ipcRenderer.on('cmdr:pet-overlay:control', listener)

      return () => ipcRenderer.removeListener('cmdr:pet-overlay:control', listener)
    }
  },
  // HUD mode: the chrome-free floating chat. A full app renderer (own gateway)
  // sized as a floating bar, so it mounts the real composer. Main owns the
  // window; `onChanged` keeps every window's toggle truthful.
  hud: {
    nativeDrag: hudNativeDrag,
    windowing: {
      clientPlacement: hudWindowing?.clientPlacement !== false,
      controlDrag: hudWindowing?.controlDrag === true,
      nativeDrag: hudNativeDrag,
      solid: hudWindowing?.solid === true,
      workspaceTransfer: hudWindowing?.workspaceTransfer === true
    },
    open: request => ipcRenderer.invoke('cmdr:hud:open', request),
    close: () => ipcRenderer.invoke('cmdr:hud:close'),
    setIgnoreMouse: ignore => ipcRenderer.send('cmdr:hud:ignore-mouse', ignore),
    beginMove: () => ipcRenderer.send('cmdr:hud:begin-move'),
    endMove: () => ipcRenderer.send('cmdr:hud:end-move'),
    moveBy: delta => ipcRenderer.send('cmdr:hud:move-by', delta),
    setWorkspaceTransfer: transferring => ipcRenderer.send('cmdr:hud:workspace-transfer', transferring),
    setBounds: bounds => ipcRenderer.send('cmdr:hud:set-bounds', bounds),
    resetLayout: () => ipcRenderer.invoke('cmdr:hud:reset-layout'),
    // Whether the band covers the window below the bar. Main pairs it with the
    // user's translucency setting to decide the native frost (macOS vibrancy /
    // Windows 11 DWM backdrop) — see hudFrostFor.
    setFrost: showing => ipcRenderer.invoke('cmdr:hud:frost', showing),
    // The HUD tells main which session it is on; main hands that back to the
    // app window when the HUD closes, so the app can re-home onto it.
    setSession: sessionId => ipcRenderer.send('cmdr:hud:session', sessionId),
    onGoto: callback => {
      const listener = (_event, sessionId) => callback(sessionId)
      ipcRenderer.on('cmdr:hud:goto', listener)

      return () => ipcRenderer.removeListener('cmdr:hud:goto', listener)
    },
    onChanged: callback => {
      const listener = (_event, state) => callback(state)
      ipcRenderer.on('cmdr:hud:changed', listener)

      return () => ipcRenderer.removeListener('cmdr:hud:changed', listener)
    },
    // Linux only, and silent elsewhere: where the cursor is, in page
    // coordinates, or null when it has left the window. Stands in for the
    // mousemove that `setIgnoreMouseEvents(true, { forward: true })` delivers on
    // macOS and Windows but not here.
    onCursor: callback => {
      const listener = (_event, point) => callback(point)
      ipcRenderer.on('cmdr:hud:cursor', listener)

      return () => ipcRenderer.removeListener('cmdr:hud:cursor', listener)
    },
    // Main's game-overlay watch: whether a fullscreen app (a game) is under
    // the HUD, so the renderer can step back to the low-opacity overlay
    // treatment while one owns the screen.
    onGameOverlay: callback => {
      const listener = (_event, state) => callback(state)
      ipcRenderer.on('cmdr:hud:game-overlay', listener)

      return () => ipcRenderer.removeListener('cmdr:hud:game-overlay', listener)
    }
  },
  hudModifier: {
    getSettings: () => ipcRenderer.invoke('cmdr:hud-modifier:settings:get'),
    setEnabled: enabled => ipcRenderer.invoke('cmdr:hud-modifier:settings:set', enabled),
    openPermissionSettings: () => ipcRenderer.invoke('cmdr:hud-modifier:permission'),
    onStatus: callback => {
      const listener = (_event: Electron.IpcRendererEvent, status: HudModifierStatus) => callback(status)
      ipcRenderer.on('cmdr:hud-modifier:status', listener)

      return () => ipcRenderer.removeListener('cmdr:hud-modifier:status', listener)
    }
  } satisfies HudModifierApi,
  // macOS native screenshot gesture; captures require a main-issued request.
  screenshot:
    process.platform === 'darwin'
      ? {
          getSettings: () => ipcRenderer.invoke('cmdr:screenshot:settings:get'),
          setEnabled: enabled => ipcRenderer.invoke('cmdr:screenshot:settings:set', enabled),
          openPermissionSettings: kind => ipcRenderer.invoke('cmdr:screenshot:permission', kind),
          capture: requestId => ipcRenderer.invoke('cmdr:screenshot:capture', requestId),
          onStatus: callback => {
            const listener = (_event, status) => callback(status)
            ipcRenderer.on('cmdr:screenshot:status', listener)

            return () => ipcRenderer.removeListener('cmdr:screenshot:status', listener)
          },
          onRequest: callback => {
            const channel = 'cmdr:screenshot:request'
            const listener = (_event, requestId) => callback(requestId)

            if (ipcRenderer.listenerCount(channel) === 0) {
              ipcRenderer.send('cmdr:screenshot:subscribe', true)
            }

            ipcRenderer.on(channel, listener)

            return () => {
              ipcRenderer.removeListener(channel, listener)

              if (ipcRenderer.listenerCount(channel) === 0) {
                ipcRenderer.send('cmdr:screenshot:subscribe', false)
              }
            }
          }
        }
      : undefined,
  // Quick Entry: the global-hotkey mini composer window. Main owns the OS
  // shortcut + the persisted preference; the quick window only captures text
  // and hands it back, and the primary renderer submits it through the normal
  // prompt path.
  quickEntry: {
    getSettings: () => ipcRenderer.invoke('cmdr:quick-entry:settings:get'),
    setSettings: patch => ipcRenderer.invoke('cmdr:quick-entry:settings:set', patch),
    // Invoke returns the delivery result so the draft is not lost (#85590).
    submit: payload => ipcRenderer.invoke('cmdr:quick-entry:submit', payload),
    // Main cannot invoke the primary renderer, so it receives this ack (#85590).
    ackSubmit: (correlationId, result) => ipcRenderer.send('cmdr:quick-entry:ack', { correlationId, result }),
    dismiss: () => ipcRenderer.send('cmdr:quick-entry:dismiss'),
    // Primary renderer → main → quick window: gateway connection state + the
    // recent-session options the target picker offers. Main caches the latest
    // payload so a freshly spawned quick window starts from truth.
    pushState: payload => ipcRenderer.send('cmdr:quick-entry:state', payload),
    // Quick window subscribes to those pushes.
    onState: callback => {
      const listener = (_event, payload) => callback(payload)
      ipcRenderer.on('cmdr:quick-entry:state', listener)

      return () => ipcRenderer.removeListener('cmdr:quick-entry:state', listener)
    },
    // Main → primary renderer: a submit captured by the quick window.
    onSubmit: callback => {
      const listener = (_event, payload) => callback(payload)
      ipcRenderer.on('cmdr:quick-entry:submit', listener)

      return () => ipcRenderer.removeListener('cmdr:quick-entry:submit', listener)
    },
    // Main → quick window: you were just summoned (reset draft + refocus).
    onShown: callback => {
      const listener = () => callback()
      ipcRenderer.on('cmdr:quick-entry:shown', listener)

      return () => ipcRenderer.removeListener('cmdr:quick-entry:shown', listener)
    },
    // Main → quick window: the outcome of a submit whose relay already timed
    // out. Delivery is now KNOWN — reconcile the unknown state instead of
    // leaving the user to resend a prompt that may already be delivered.
    onLateResult: callback => {
      const listener = (_event, payload) => callback(payload)
      ipcRenderer.on('cmdr:quick-entry:late-result', listener)

      return () => ipcRenderer.removeListener('cmdr:quick-entry:late-result', listener)
    }
  },
  getBootProgress: () => ipcRenderer.invoke('cmdr:boot-progress:get'),
  getConnectionConfig: profile => ipcRenderer.invoke('cmdr:connection-config:get', profile),
  saveConnectionConfig: payload => ipcRenderer.invoke('cmdr:connection-config:save', payload),
  applyConnectionConfig: payload => ipcRenderer.invoke('cmdr:connection-config:apply', payload),
  testConnectionConfig: payload => ipcRenderer.invoke('cmdr:connection-config:test', payload),
  // Plugin SDK host.setProfileBackend / clearProfileBackend: main confirms
  // natively before a plugin's backend serves, or stops serving, a profile.
  setProfileBackend: payload => ipcRenderer.invoke('cmdr:profile-backend:set', payload),
  confirmSetProfileBackend: payload => ipcRenderer.invoke('cmdr:profile-backend:confirm-set', payload),
  clearProfileBackend: payload => ipcRenderer.invoke('cmdr:profile-backend:clear', payload),
  confirmClearProfileBackend: payload => ipcRenderer.invoke('cmdr:profile-backend:confirm-clear', payload),
  // Opt-in OS-keychain encryption for stored gateway secrets (default off —
  // see secret-storage-policy.ts). get never touches the OS keychain.
  getSecretStorageEncryption: () => ipcRenderer.invoke('cmdr:secret-storage:get'),
  setSecretStorageEncryption: (on: boolean) => ipcRenderer.invoke('cmdr:secret-storage:set', on),
  // v2 multi-connection registry: named agent sources (local / remote / cloud / ssh).
  connections: {
    list: () => ipcRenderer.invoke('cmdr:connections:list'),
    save: payload => ipcRenderer.invoke('cmdr:connections:save', payload),
    remove: id => ipcRenderer.invoke('cmdr:connections:remove', id),
    setPrimary: id => ipcRenderer.invoke('cmdr:connections:set-primary', id),
    setLaunchMode: mode => ipcRenderer.invoke('cmdr:connections:set-launch-mode', mode),
    setLastUsed: id => ipcRenderer.invoke('cmdr:connections:set-last-used', id),
    test: id => ipcRenderer.invoke('cmdr:connections:test', id),
    updateManaged: id => ipcRenderer.invoke('cmdr:connections:update-managed', id),
    // Fan out `cmdr update` to every eligible registered connection.
    // Optional excludeIds skips rows the caller updates through another path.
    updateAll: options => ipcRenderer.invoke('cmdr:connections:update-all', options),
    // Registry lifecycle push (main → renderer): a connection was removed or
    // materially edited, so secondaries scoped to it must be disposed (and,
    // for edits, re-dialed at the new target).
    onChanged: callback => {
      const listener = (_event, payload) => callback(payload)
      ipcRenderer.on('cmdr:connections:changed', listener)

      return () => ipcRenderer.removeListener('cmdr:connections:changed', listener)
    }
  },
  sshConfigHosts: () => ipcRenderer.invoke('cmdr:ssh-config:hosts'),
  sshResolveHost: host => ipcRenderer.invoke('cmdr:ssh-config:resolve', host),
  probeConnectionConfig: remoteUrl => ipcRenderer.invoke('cmdr:connection-config:probe', remoteUrl),
  // `options` lets a registry-editor draft sign in BEFORE it is saved: the
  // main process settles the draft's connection id up front so the login
  // window writes into the per-connection cookie jar the saved entry will
  // read (not the legacy shared jar an unsaved URL would fall back to).
  oauthLoginConnectionConfig: (remoteUrl, options) =>
    ipcRenderer.invoke('cmdr:connection-config:oauth-login', remoteUrl, options),
  oauthLogoutConnectionConfig: remoteUrl => ipcRenderer.invoke('cmdr:connection-config:oauth-logout', remoteUrl),
  // Cmdr Cloud: one system-browser sign-in powers discovery + silent
  // per-agent sign-in (portal token exchange).
  cloud: {
    status: () => ipcRenderer.invoke('cmdr:cloud:status'),
    login: () => ipcRenderer.invoke('cmdr:cloud:login'),
    cancelLogin: () => ipcRenderer.invoke('cmdr:cloud:login-cancel'),
    loginUrl: () => ipcRenderer.invoke('cmdr:cloud:login-url'),
    logout: () => ipcRenderer.invoke('cmdr:cloud:logout'),
    discover: () => ipcRenderer.invoke('cmdr:cloud:discover'),
    agentSignIn: (dashboardUrl, agentId) => ipcRenderer.invoke('cmdr:cloud:agent-sign-in', dashboardUrl, agentId)
  },
  profile: {
    getDefault: () => ipcRenderer.invoke('cmdr:profile:default:get'),
    setDefault: (route: DesktopProfileRoute) => ipcRenderer.invoke('cmdr:profile:default:set', route),
    onDefaultChanged: (callback: (route: DesktopProfileRoute | null, change?: DesktopDefaultProfileChange) => void) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        route: DesktopProfileRoute | null,
        change?: DesktopDefaultProfileChange
      ) => callback(route, change)
      ipcRenderer.on('cmdr:profile:default:changed', listener)

      return () => ipcRenderer.removeListener('cmdr:profile:default:changed', listener)
    },
    get: () => ipcRenderer.invoke('cmdr:profile:get'),
    remember: name => ipcRenderer.invoke('cmdr:profile:remember', name),
    importConnections: (record: Record<string, string>) =>
      ipcRenderer.invoke('cmdr:profile:connections:import', record),
    rememberConnection: (connectionId: string, profile: string) =>
      ipcRenderer.invoke('cmdr:profile:connections:remember', connectionId, profile),
    set: name => ipcRenderer.invoke('cmdr:profile:set', name)
  },
  // Main answers with its envelope (apps/shared/src/cloud-signin-ipc.ts): the
  // remote body, a refused Cloud sign-in, or an expected 404 (which Electron
  // would otherwise log with a stack), each its own variant, never by shape.
  api: request => ipcRenderer.invoke('cmdr:api', request).then(unwrapCloudSignInIpc),
  notify: payload => ipcRenderer.invoke('cmdr:notify', payload),
  notifySupported: () => ipcRenderer.invoke('cmdr:notify:supported'),
  claimStartupLatency: () => ipcRenderer.invoke('cmdr:startup-latency:claim'),
  requestMicrophoneAccess: () => ipcRenderer.invoke('cmdr:requestMicrophoneAccess'),
  readWindowBelow: () => ipcRenderer.invoke('cmdr:window:readBelow'),
  readFileDataUrl: filePath => ipcRenderer.invoke('cmdr:readFileDataUrl', filePath),
  readFileDataUrlForAttach: filePath => ipcRenderer.invoke('cmdr:readFileDataUrlForAttach', filePath),
  dataUrlReadMax: {
    get: () => ipcRenderer.invoke('cmdr:data-url-read-max:get'),
    set: maxMb => ipcRenderer.invoke('cmdr:data-url-read-max:set', maxMb)
  },
  readFileText: filePath => ipcRenderer.invoke('cmdr:readFileText', filePath),
  readPluginSource: (filePath: string) => ipcRenderer.invoke('cmdr:readPluginSource', filePath),
  selectPaths: options => ipcRenderer.invoke('cmdr:selectPaths', options),
  selectSavePath: options => ipcRenderer.invoke('cmdr:selectSavePath', options),
  saveTextFileAs: request => ipcRenderer.invoke('cmdr:saveTextFileAs', request),
  writeClipboard: text => ipcRenderer.invoke('cmdr:writeClipboard', text),
  readClipboard: () => ipcRenderer.invoke('cmdr:readClipboard'),
  saveGatewayFile: payload => ipcRenderer.invoke('cmdr:saveGatewayFile', payload),
  saveImageFromUrl: url => ipcRenderer.invoke('cmdr:saveImageFromUrl', url),
  contextMenuEdit: command => ipcRenderer.invoke('cmdr:context-menu:edit', command),
  contextMenuCopyImage: () => ipcRenderer.invoke('cmdr:context-menu:copy-image'),
  contextMenuSpellcheck: action => ipcRenderer.invoke('cmdr:context-menu:spellcheck', action),
  contextMenuGuestAddWord: payload => ipcRenderer.invoke('cmdr:context-menu:guest-add-word', payload),
  spellcheckDictionary: (op, word) => ipcRenderer.invoke('cmdr:spellcheck:dictionary', { op, word }),
  onContextMenuSpellcheck: callback => {
    const listener = (_event, payload) => callback(payload)
    ipcRenderer.on('cmdr:context-menu-spellcheck', listener)

    return () => ipcRenderer.removeListener('cmdr:context-menu-spellcheck', listener)
  },
  saveImageBuffer: (data, ext, name) => ipcRenderer.invoke('cmdr:saveImageBuffer', { data, ext, name }),
  capturePreview: payload => ipcRenderer.invoke('cmdr:capturePreview', payload),
  savePastedText: text => ipcRenderer.invoke('cmdr:savePastedText', { text }),
  saveClipboardImage: () => ipcRenderer.invoke('cmdr:saveClipboardImage'),
  getPathForFile: file => {
    try {
      return webUtils.getPathForFile(file) || ''
    } catch {
      return ''
    }
  },
  normalizePreviewTarget: (target, baseDir) => ipcRenderer.invoke('cmdr:normalizePreviewTarget', target, baseDir),
  watchPreviewFile: url => ipcRenderer.invoke('cmdr:watchPreviewFile', url),
  watchDirectory: dir => ipcRenderer.invoke('cmdr:watchDirectory', dir),
  stopPreviewFileWatch: id => ipcRenderer.invoke('cmdr:stopPreviewFileWatch', id),
  setActiveWork: payload => ipcRenderer.send('cmdr:active-work', payload),
  scheduleStreamWorkWake: (token, delayMs) => ipcRenderer.send('cmdr:stream-work-wake', { token, delayMs }),
  onStreamWorkWake: callback => {
    const listener = (_event, token) => callback(token)
    ipcRenderer.on('cmdr:stream-work-ready', listener)

    return () => ipcRenderer.removeListener('cmdr:stream-work-ready', listener)
  },
  setTitleBarTheme: payload => ipcRenderer.send('cmdr:titlebar-theme', payload),
  setNativeTheme: mode => ipcRenderer.send('cmdr:native-theme', mode),
  setTranslucency: payload => ipcRenderer.send('cmdr:translucency', payload),
  setKeepAwake: mode => ipcRenderer.send('cmdr:keep-awake', mode),
  // Once per computer, after a timed sleep interrupted a turn with keep-awake off.
  onKeepAwakeOffer: callback => {
    const listener = () => callback()
    ipcRenderer.on('cmdr:keep-awake-offer', listener)

    return () => ipcRenderer.removeListener('cmdr:keep-awake-offer', listener)
  },
  minimizeToTray: {
    get: () => ipcRenderer.invoke('cmdr:minimize-to-tray:get'),
    set: on => ipcRenderer.invoke('cmdr:minimize-to-tray:set', on),
    onChanged: callback => {
      const listener = (_event, status) => callback(status)
      ipcRenderer.on('cmdr:minimize-to-tray:changed', listener)

      return () => ipcRenderer.removeListener('cmdr:minimize-to-tray:changed', listener)
    }
  },
  gatewayService: {
    get: () => ipcRenderer.invoke('cmdr:gateway-service:get'),
    set: enabled => ipcRenderer.invoke('cmdr:gateway-service:set', enabled),
    onChanged: callback => {
      const listener = (_event: unknown, status: GatewayServiceStatus) => callback(status)
      ipcRenderer.on('cmdr:gateway-service:changed', listener)

      return () => ipcRenderer.removeListener('cmdr:gateway-service:changed', listener)
    }
  } satisfies GatewayServiceBridge,
  setDisableF12: blocked => ipcRenderer.send('cmdr:devtools:disable-f12', blocked),
  setF12ShortcutActive: active => ipcRenderer.send('cmdr:f12ShortcutActive', Boolean(active)),
  onF12Shortcut: callback => {
    const listener = (_event, input) => callback(input)
    ipcRenderer.on('cmdr:f12-shortcut', listener)

    return () => ipcRenderer.removeListener('cmdr:f12-shortcut', listener)
  },
  setPreviewShortcutActive: active => ipcRenderer.send('cmdr:previewShortcutActive', Boolean(active)),
  setPreviewGuestHidden: (webContentsId, hidden) =>
    ipcRenderer.send('cmdr:preview-guest-hidden', { webContentsId, hidden: Boolean(hidden) }),
  beginPreviewGuestActivity: webContentsId => ipcRenderer.invoke('cmdr:preview-guest-activity:begin', webContentsId),
  endPreviewGuestActivity: token => ipcRenderer.invoke('cmdr:preview-guest-activity:end', token),
  executePreviewGuestScript: (token, code) => ipcRenderer.invoke('cmdr:preview-guest-activity:script', token, code),
  syncPreviewSignins: request => ipcRenderer.invoke('cmdr:preview-signins:sync', request),
  migratePreviewSigninsForProfile: (request: { oldProfile: string; newProfile: string }) =>
    ipcRenderer.invoke('cmdr:preview-signins:profile-renamed', request),
  dropPreviewSigninsForProfile: (request: { profile: string }) =>
    ipcRenderer.invoke('cmdr:preview-signins:profile-deleted', request),
  openExternal: url => ipcRenderer.invoke('cmdr:openExternal', url),
  freeTierChallenge: {
    // Load the account service's challenge page in a hidden window (revealed
    // only if the page asks for the human). Resolves with how it ended.
    run: request => ipcRenderer.invoke('cmdr:freeTierChallenge:run', request)
  },
  mcpOauth: {
    // One-shot loopback listener for MCP OAuth against remote backends: bind
    // on this machine, hand redirectUri to mcp.servers.oauth.start, then wait
    // for the provider redirect and relay code/state via oauth.callback.
    listen: () => ipcRenderer.invoke('cmdr:mcp-oauth:listen'),
    wait: (id, timeoutMs) => ipcRenderer.invoke('cmdr:mcp-oauth:wait', id, timeoutMs),
    cancel: id => ipcRenderer.invoke('cmdr:mcp-oauth:cancel', id)
  },
  openPreviewInBrowser: url => ipcRenderer.invoke('cmdr:openPreviewInBrowser', url),
  reachPreviewUrl: url => ipcRenderer.invoke('cmdr:preview:reach', url),
  setActiveConnectionRoute: route => ipcRenderer.send('cmdr:connection:active-route', route),
  fetchLinkTitle: url => ipcRenderer.invoke('cmdr:fetchLinkTitle', url),
  resolveFavicon: url => ipcRenderer.invoke('cmdr:resolveFavicon', url),
  sanitizeWorkspaceCwd: cwd => ipcRenderer.invoke('cmdr:workspace:sanitize', cwd),
  settings: {
    getDefaultProjectDir: () => ipcRenderer.invoke('cmdr:setting:defaultProjectDir:get'),
    setDefaultProjectDir: dir => ipcRenderer.invoke('cmdr:setting:defaultProjectDir:set', dir),
    pickDefaultProjectDir: () => ipcRenderer.invoke('cmdr:setting:defaultProjectDir:pick')
  },
  preparedSubmissions: {
    read: () => ipcRenderer.invoke('cmdr:prepared-submissions:read'),
    update: (key, entry) => ipcRenderer.invoke('cmdr:prepared-submissions:update', key, entry),
    compareAndSet: (key, expected, entry) =>
      ipcRenderer.invoke('cmdr:prepared-submissions:compare-and-set', key, expected, entry)
  },
  zoom: {
    // Current zoom of this window, as { level, percent }.
    get: () => ipcRenderer.invoke('cmdr:zoom:get'),
    // Synchronous zoom factor (1 = 100%). Coordinate math needs it in the
    // same tick as the event it converts, so no IPC round-trip here.
    factor: () => webFrame.getZoomFactor(),
    setPercent: percent => ipcRenderer.send('cmdr:zoom:set-percent', percent),
    // Fires on every zoom change, including the Ctrl/Cmd +/-/0 shortcuts,
    // so the settings UI can stay in sync with the keyboard.
    onChanged: callback => {
      const listener = (_event, payload) => callback(payload)
      ipcRenderer.on('cmdr:zoom:changed', listener)

      return () => ipcRenderer.removeListener('cmdr:zoom:changed', listener)
    }
  },
  revealLogs: () => ipcRenderer.invoke('cmdr:logs:reveal'),
  getRecentLogs: () => ipcRenderer.invoke('cmdr:logs:recent'),
  // Fire-and-forget: persists a renderer error-boundary catch (with component
  // stack) to desktop.log so crashes survive the window (#79428).
  reportRendererError: report => ipcRenderer.send('cmdr:logs:renderer-error', report),
  logLine: (line: string): void => ipcRenderer.send('cmdr:logs:renderer-line', line),
  readDir: dirPath => ipcRenderer.invoke('cmdr:fs:readDir', dirPath),
  gitRoot: startPath => ipcRenderer.invoke('cmdr:fs:gitRoot', startPath),
  revealPath: targetPath => ipcRenderer.invoke('cmdr:fs:reveal', targetPath),
  openDir: dirPath => ipcRenderer.invoke('cmdr:fs:openDir', dirPath),
  desktopPluginsRoot: () => ipcRenderer.invoke('cmdr:fs:desktopPluginsRoot'),
  reconcileDesktopPlugins: async () => (await ipcRenderer.invoke('cmdr:fs:reconcileDesktopPlugins')).published,
  reconcileDesktopPluginsReport: () => ipcRenderer.invoke('cmdr:fs:reconcileDesktopPlugins'),
  adoptDesktopHalf: payload => ipcRenderer.invoke('cmdr:fs:adoptDesktopHalf', payload),
  logsRoot: (profile?: string) => ipcRenderer.invoke('cmdr:fs:logsRoot', profile),
  renamePath: (targetPath, newName) => ipcRenderer.invoke('cmdr:fs:rename', targetPath, newName),
  writeTextFile: (filePath, content) => ipcRenderer.invoke('cmdr:fs:writeText', filePath, content),
  trashPath: targetPath => ipcRenderer.invoke('cmdr:fs:trash', targetPath),
  pluginFiles: {
    request: (pluginId, labels) => ipcRenderer.invoke('cmdr:pluginFiles:request', pluginId, labels),
    grants: pluginId => ipcRenderer.invoke('cmdr:pluginFiles:grants', pluginId),
    revoke: (pluginId, folderId) => ipcRenderer.invoke('cmdr:pluginFiles:revoke', pluginId, folderId),
    op: (pluginId, request) => ipcRenderer.invoke('cmdr:pluginFiles:op', pluginId, request),
    onChanged: callback => {
      const listener = (_event, change) => callback(change)
      ipcRenderer.on('cmdr:pluginFiles:changed', listener)

      return () => ipcRenderer.removeListener('cmdr:pluginFiles:changed', listener)
    }
  },
  git: {
    worktreeList: repoPath => ipcRenderer.invoke('cmdr:git:worktreeList', repoPath),
    worktreeAdd: (repoPath, options) => ipcRenderer.invoke('cmdr:git:worktreeAdd', repoPath, options),
    worktreeRemove: (repoPath, worktreePath, options) =>
      ipcRenderer.invoke('cmdr:git:worktreeRemove', repoPath, worktreePath, options),
    branchSwitch: (repoPath, branch) => ipcRenderer.invoke('cmdr:git:branchSwitch', repoPath, branch),
    branchList: repoPath => ipcRenderer.invoke('cmdr:git:branchList', repoPath),
    baseBranchList: repoPath => ipcRenderer.invoke('cmdr:git:baseBranchList', repoPath),
    repoStatus: repoPath => ipcRenderer.invoke('cmdr:git:repoStatus', repoPath),
    fileDiff: (repoPath, filePath) => ipcRenderer.invoke('cmdr:git:fileDiff', repoPath, filePath),
    scanRepos: (roots, options) => ipcRenderer.invoke('cmdr:git:scanRepos', roots, options),
    review: {
      list: (repoPath, scope, baseRef) => ipcRenderer.invoke('cmdr:git:review:list', repoPath, scope, baseRef),
      diff: (repoPath, filePath, scope, baseRef, staged) =>
        ipcRenderer.invoke('cmdr:git:review:diff', repoPath, filePath, scope, baseRef, staged),
      stage: (repoPath, filePath) => ipcRenderer.invoke('cmdr:git:review:stage', repoPath, filePath),
      unstage: (repoPath, filePath) => ipcRenderer.invoke('cmdr:git:review:unstage', repoPath, filePath),
      revert: (repoPath, filePath) => ipcRenderer.invoke('cmdr:git:review:revert', repoPath, filePath),
      revParse: (repoPath, ref) => ipcRenderer.invoke('cmdr:git:review:revParse', repoPath, ref),
      commit: (repoPath, message, push) => ipcRenderer.invoke('cmdr:git:review:commit', repoPath, message, push),
      commitContext: repoPath => ipcRenderer.invoke('cmdr:git:review:commitContext', repoPath),
      push: repoPath => ipcRenderer.invoke('cmdr:git:review:push', repoPath),
      shipInfo: repoPath => ipcRenderer.invoke('cmdr:git:review:shipInfo', repoPath),
      prList: (repoPath, branches, numbers) =>
        ipcRenderer.invoke('cmdr:git:review:prList', repoPath, branches, numbers),
      createPr: repoPath => ipcRenderer.invoke('cmdr:git:review:createPr', repoPath)
    }
  },
  terminal: {
    attach: id => ipcRenderer.invoke('cmdr:terminal:attach', id),
    cwd: id => ipcRenderer.invoke('cmdr:terminal:cwd', id),
    dispose: id => ipcRenderer.invoke('cmdr:terminal:dispose', id),
    resize: (id, size) => ipcRenderer.invoke('cmdr:terminal:resize', id, size),
    start: options => ipcRenderer.invoke('cmdr:terminal:start', options),
    write: (id, data) => ipcRenderer.invoke('cmdr:terminal:write', id, data),
    onData: (id, callback) => {
      const channel = `cmdr:terminal:${id}:data`
      const listener = (_event, payload) => callback(payload)
      ipcRenderer.on(channel, listener)

      return () => ipcRenderer.removeListener(channel, listener)
    },
    onExit: (id, callback) => {
      const channel = `cmdr:terminal:${id}:exit`
      const listener = (_event, payload) => callback(payload)
      ipcRenderer.on(channel, listener)

      return () => ipcRenderer.removeListener(channel, listener)
    }
  },
  userDevice: {
    state: () => ipcRenderer.invoke('cmdr:user-device:state'),
    setMode: (agent, mode) => ipcRenderer.invoke('cmdr:user-device:set-mode', agent, mode),
    forgetAgent: (agent, renamedTo) => ipcRenderer.invoke('cmdr:user-device:forget-agent', agent, renamedTo),
    authorize: (params, agent) => ipcRenderer.invoke('cmdr:user-device:authorize', params, agent),
    exec: (params, agent) => ipcRenderer.invoke('cmdr:user-device:exec', params, agent),
    cancel: (params, agent) => ipcRenderer.invoke('cmdr:user-device:cancel', params, agent),
    release: (params, agent) => ipcRenderer.invoke('cmdr:user-device:release', params, agent),
    onChanged: callback => {
      const listener = (_event, payload) => callback(payload)
      ipcRenderer.on('cmdr:user-device:changed', listener)

      return () => ipcRenderer.removeListener('cmdr:user-device:changed', listener)
    }
  },
  onClosePreviewRequested: callback => {
    const listener = () => callback()
    ipcRenderer.on('cmdr:close-preview-requested', listener)

    return () => ipcRenderer.removeListener('cmdr:close-preview-requested', listener)
  },
  onPreviewNav: callback => {
    const listener = (_event, command, requestId?: unknown) => {
      const claimed = callback(command) === true

      if (typeof requestId === 'number') {
        ipcRenderer.send('cmdr:preview-nav-result', requestId, claimed)
      }
    }

    ipcRenderer.on('cmdr:preview-nav', listener)

    return () => ipcRenderer.removeListener('cmdr:preview-nav', listener)
  },
  onOpenFolderRequested: callback => {
    const listener = () => callback()
    ipcRenderer.on('cmdr:open-folder-requested', listener)

    return () => ipcRenderer.removeListener('cmdr:open-folder-requested', listener)
  },
  onOpenUpdatesRequested: callback => {
    const listener = () => callback()
    ipcRenderer.on('cmdr:open-updates', listener)

    return () => ipcRenderer.removeListener('cmdr:open-updates', listener)
  },
  onDeepLink: callback => {
    const listener = (_event, payload) => callback(payload)
    ipcRenderer.on('cmdr:deep-link', listener)

    return () => ipcRenderer.removeListener('cmdr:deep-link', listener)
  },
  signalDeepLinkReady: () => ipcRenderer.invoke('cmdr:deep-link-ready'),
  // A pop-out's Sign in to Nous: the main window runs it (electron/cloud-signin-window.ts).
  requestCloudSignIn: () => ipcRenderer.send('cmdr:cloud-signin:request'),
  takeCloudSignInRequest: () => ipcRenderer.invoke('cmdr:cloud-signin:take'),
  onCloudSignInRequested: callback => {
    const listener = () => callback()
    ipcRenderer.on('cmdr:cloud-signin:start', listener)

    return () => ipcRenderer.removeListener('cmdr:cloud-signin:start', listener)
  },
  // The main window's sign-in succeeded: every window hears it (a parked Cloud machine redials).
  cloudSignInDone: () => ipcRenderer.send('cmdr:cloud-signin:done'),
  onCloudSignedIn: callback => {
    const listener = () => callback()
    ipcRenderer.on('cmdr:cloud-signin:signed-in', listener)

    return () => ipcRenderer.removeListener('cmdr:cloud-signin:signed-in', listener)
  },
  probePluginRepo: payload => ipcRenderer.invoke('cmdr:plugin:probe', payload),
  installDesktopPlugin: payload => ipcRenderer.invoke('cmdr:plugin:installDesktop', payload),
  removeDesktopPlugin: payload => ipcRenderer.invoke('cmdr:plugin:removeDesktop', payload),
  onWindowStateChanged: callback => {
    const listener = (_event, payload) => callback(payload)
    ipcRenderer.on('cmdr:window-state-changed', listener)

    return () => ipcRenderer.removeListener('cmdr:window-state-changed', listener)
  },
  onFocusSession: callback => {
    const listener = (_event, sessionId) => callback(sessionId)
    ipcRenderer.on('cmdr:focus-session', listener)

    return () => ipcRenderer.removeListener('cmdr:focus-session', listener)
  },
  onNotificationAction: callback => {
    const listener = (_event, payload) => callback(payload)
    ipcRenderer.on('cmdr:notification-action', listener)

    return () => ipcRenderer.removeListener('cmdr:notification-action', listener)
  },
  onNotificationActivate: callback => {
    const listener = (_event, payload) => callback(payload)
    ipcRenderer.on('cmdr:notification-activate', listener)

    return () => ipcRenderer.removeListener('cmdr:notification-activate', listener)
  },
  onExternalOpenFailed: callback => {
    const listener = (_event, payload) => callback(payload)
    ipcRenderer.on('cmdr:external-open-failed', listener)

    return () => ipcRenderer.removeListener('cmdr:external-open-failed', listener)
  },
  onPreviewFileChanged: callback => {
    const listener = (_event, payload) => callback(payload)
    ipcRenderer.on('cmdr:preview-file-changed', listener)

    return () => ipcRenderer.removeListener('cmdr:preview-file-changed', listener)
  },
  onBackendExit: callback => {
    const listener = (_event, payload) => callback(payload)
    ipcRenderer.on('cmdr:backend-exit', listener)

    return () => ipcRenderer.removeListener('cmdr:backend-exit', listener)
  },
  // Soft gateway-mode apply finished tearing down the primary backend. Renderer
  // should wipe session lists + re-dial without a window reload. `detail.profile`
  // names the one profile whose route moved (a plugin's setProfileBackend).
  onConnectionApplied: callback => {
    const listener = (_event, detail) => callback(detail && typeof detail === 'object' ? detail : {})
    ipcRenderer.on('cmdr:connection:applied', listener)

    return () => ipcRenderer.removeListener('cmdr:connection:applied', listener)
  },
  onPowerResume: callback => {
    const listener = () => callback()
    ipcRenderer.on('cmdr:power-resume', listener)

    return () => ipcRenderer.removeListener('cmdr:power-resume', listener)
  },
  // AC ↔ battery transitions; renderers slow their backstop polls on battery.
  getOnBattery: () => ipcRenderer.invoke('cmdr:power-battery:get'),
  onBatteryChanged: callback => {
    const listener = (_event, onBattery) => callback(Boolean(onBattery))
    ipcRenderer.on('cmdr:power-battery', listener)

    return () => ipcRenderer.removeListener('cmdr:power-battery', listener)
  },
  // Whether the user is at this computer, by the OS idle clock where one is trustworthy.
  presence: {
    get: () => ipcRenderer.invoke('cmdr:presence:get'),
    onChange: callback => {
      const listener = (_event, snapshot) => callback(snapshot)
      ipcRenderer.on('cmdr:presence', listener)

      return () => ipcRenderer.removeListener('cmdr:presence', listener)
    }
  },
  onBootProgress: callback => {
    const listener = (_event, payload) => callback(payload)
    ipcRenderer.on('cmdr:boot-progress', listener)

    return () => ipcRenderer.removeListener('cmdr:boot-progress', listener)
  },
  // First-launch bootstrap progress -- emitted by the install.ps1 stage
  // runner in main.ts (apps/desktop/electron/bootstrap-runner.ts).
  // Renderer's install overlay subscribes to live events and queries the
  // current snapshot via getBootstrapState() to recover after a devtools
  // reload mid-bootstrap.
  getBootstrapState: () => ipcRenderer.invoke('cmdr:bootstrap:get'),
  probeLocalBackend: () => ipcRenderer.invoke('cmdr:local-backend:probe'),
  continueBootstrapLocal: () => ipcRenderer.invoke('cmdr:bootstrap:continue-local'),
  recycleBackend: profile => ipcRenderer.invoke('cmdr:backend:recycle', profile),
  resetBootstrap: () => ipcRenderer.invoke('cmdr:bootstrap:reset'),
  updateHold: {
    recheck: () => ipcRenderer.invoke('cmdr:update-hold:recheck'),
    quit: () => ipcRenderer.invoke('cmdr:update-hold:quit'),
    startAnyway: (request: { holdId: string; confirmed: true }) =>
      ipcRenderer.invoke('cmdr:update-hold:start-anyway', request)
  },
  repairBootstrap: () => ipcRenderer.invoke('cmdr:bootstrap:repair'),
  cancelBootstrap: () => ipcRenderer.invoke('cmdr:bootstrap:cancel'),
  onBootstrapEvent: callback => {
    const listener = (_event, payload) => callback(payload)
    ipcRenderer.on('cmdr:bootstrap:event', listener)

    return () => ipcRenderer.removeListener('cmdr:bootstrap:event', listener)
  },
  getVersion: (scope?: { connectionId?: string; profile?: string }) => ipcRenderer.invoke('cmdr:version', scope),
  relaunchApp: () => ipcRenderer.invoke('cmdr:app:relaunch'),
  getMachineProfile: () => ipcRenderer.invoke('cmdr:machine:profile'),
  getRemoteDisplayReason: () => ipcRenderer.invoke('cmdr:get-remote-display-reason'),
  uninstall: {
    summary: () => ipcRenderer.invoke('cmdr:uninstall:summary'),
    run: mode => ipcRenderer.invoke('cmdr:uninstall:run', { mode }),
    openAppsSettings: () => ipcRenderer.invoke('cmdr:uninstall:openAppsSettings')
  },
  updates: {
    check: opts => ipcRenderer.invoke('cmdr:updates:check', opts),
    apply: opts => ipcRenderer.invoke('cmdr:updates:apply', opts),
    setChannel: name => ipcRenderer.invoke('cmdr:updates:channel:set', name),
    getPrestage: () => ipcRenderer.invoke('cmdr:updates:prestage:get'),
    setPrestage: enabled => ipcRenderer.invoke('cmdr:updates:prestage:set', enabled),
    onStatus: callback => {
      const listener = (_event, payload) => callback(payload)
      ipcRenderer.on('cmdr:updates:status', listener)

      return () => ipcRenderer.removeListener('cmdr:updates:status', listener)
    },
    onProgress: callback => {
      const listener = (_event, payload) => callback(payload)
      ipcRenderer.on('cmdr:updates:progress', listener)

      return () => ipcRenderer.removeListener('cmdr:updates:progress', listener)
    },
    takePendingRun: () => ipcRenderer.invoke('cmdr:updates:metric:take'),
    ackPendingRun: sent => ipcRenderer.invoke('cmdr:updates:metric:ack', sent),
    onPendingRun: callback => {
      const listener = () => callback()
      ipcRenderer.on('cmdr:updates:metric:pending', listener)

      return () => ipcRenderer.removeListener('cmdr:updates:metric:pending', listener)
    }
  },
  desktopMetrics: {
    setEnabled: (on, profile) => ipcRenderer.invoke('cmdr:desktop-metrics:set-enabled', on, profile),
    takeRendererCrashes: () => ipcRenderer.invoke('cmdr:desktop-metrics:crash:take'),
    ackRendererCrashes: sent => ipcRenderer.invoke('cmdr:desktop-metrics:crash:ack', sent)
  },
  themes: {
    fetchMarketplace: id => ipcRenderer.invoke('cmdr:vscode-theme:fetch', id),
    searchMarketplace: query => ipcRenderer.invoke('cmdr:vscode-theme:search', query)
  },
  // Find-in-page (Ctrl/Cmd+F): delegates to Electron's
  // webContents.findInPage on the IPC sender's window so a Cmd+F pressed
  // in a secondary session window searches THAT window, not the primary.
  // `onFoundInPage` returns the unsubscribe fn; the renderer wires it via
  // `initFindInPageListener` in store/find-in-page.ts and tears it down
  // when the FindBar unmounts.
  findInPage: (query, options) => ipcRenderer.invoke('cmdr:find-in-page', query, options),
  stopFindInPage: () => ipcRenderer.invoke('cmdr:stop-find-in-page'),
  onFoundInPage: callback => {
    const listener = (_event, result) => callback(result)
    ipcRenderer.on('cmdr:found-in-page', listener)

    return () => ipcRenderer.removeListener('cmdr:found-in-page', listener)
  },
  // Main-process `before-input-event` forwards Ctrl/Cmd+F here so renderer
  // can open the FindBar even when the GTK compositor has already grabbed
  // the chord at the windowing layer (#81727).
  onOpenFindBarRequested: callback => {
    const listener = () => callback()
    ipcRenderer.on('cmdr:open-find-bar', listener)

    return () => ipcRenderer.removeListener('cmdr:open-find-bar', listener)
  }
})
