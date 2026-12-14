/**
 * cmdr desktop auto-update — the Electron half.
 *
 * Only a packaged build updates itself: a development run has no feed, no
 * signature and no business replacing its own code. The updater therefore does
 * nothing until `app.isPackaged`, and says why when asked.
 *
 * The feed is a generic electron-builder feed; the release workflow publishes
 * the metadata files. Signing is the operator's: an unsigned build is refused
 * by macOS and by Windows, and that is the correct behaviour.
 */

'use strict'

const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000

/**
 * @param {{ app: import('electron').App, autoUpdater: any, log?: (line: string) => void }} deps
 */
function setupUpdater({ app, autoUpdater, log = () => {} }) {
  const state = { enabled: false, reason: 'not initialized', lastCheck: null }

  if (!app || !app.isPackaged) {
    state.reason = 'development build: auto-update is off'
    return {
      state,
      check: async () => ({ checked: false, reason: state.reason }),
      quitAndInstall: () => false,
    }
  }

  if (!autoUpdater) {
    state.reason = 'electron-updater is not installed'
    return {
      state,
      check: async () => ({ checked: false, reason: state.reason }),
      quitAndInstall: () => false,
    }
  }

  const version = app.getVersion()
  const channel = /-[A-Za-z]/.test(version.replace(/^v/, '')) ? 'beta' : 'stable'
  autoUpdater.channel = channel
  autoUpdater.autoDownload = true
  autoUpdater.autoInstallOnAppQuit = true

  autoUpdater.on('error', (error) => log(`update error: ${error && error.message ? error.message : String(error)}`))
  autoUpdater.on('update-available', (info) => log(`update available: ${info && info.version ? info.version : '(unknown)'}`))
  autoUpdater.on('update-downloaded', () => log('update downloaded: it installs on quit, or now from the menu'))

  state.enabled = true
  state.reason = `updating from the ${channel} channel`

  const check = async () => {
    const now = Date.now()
    if (state.lastCheck && now - state.lastCheck < CHECK_INTERVAL_MS) {
      return { checked: false, reason: 'checked recently' }
    }
    state.lastCheck = now
    try {
      await autoUpdater.checkForUpdates()
      return { checked: true, channel }
    } catch (error) {
      return { checked: false, reason: error && error.message ? error.message : String(error) }
    }
  }

  const timer = setInterval(() => {
    void check()
  }, CHECK_INTERVAL_MS)
  if (typeof timer.unref === 'function') timer.unref()
  void check()

  return {
    state,
    check,
    quitAndInstall: () => {
      autoUpdater.quitAndInstall()
      return true
    },
  }
}

module.exports = { setupUpdater }
