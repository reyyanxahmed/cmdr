/**
 * cmdr desktop — Electron shell around the local server.
 *
 * The window loads the same UI that `cmdr serve` serves, so there is one front
 * end rather than two. The main process starts the server, waits for /health,
 * then opens the window; if the server never comes up, it says so instead of
 * showing a blank frame.
 *
 * Not built here: electron-builder runs in CI with the platform's signing keys.
 */

const { app, BrowserWindow, shell, dialog } = require('electron')
const { spawn } = require('child_process')
const http = require('http')
const { setupUpdater } = require('./updater.cjs')

const PORT = Number(process.env.CMDR_DESKTOP_PORT || 4141)
const HOST = '127.0.0.1'

let serverProcess = null
let window = null

function waitForHealth(attempts = 40) {
  return new Promise((resolve) => {
    const tick = (remaining) => {
      const request = http.get({ host: HOST, port: PORT, path: '/health', timeout: 1000 }, (response) => {
        response.resume()
        if (response.statusCode === 200) return resolve(true)
        retry(remaining)
      })
      request.on('error', () => retry(remaining))
      request.on('timeout', () => {
        request.destroy()
        retry(remaining)
      })
    }
    const retry = (remaining) => {
      if (remaining <= 0) return resolve(false)
      setTimeout(() => tick(remaining - 1), 250)
    }
    tick(attempts)
  })
}

function startServer() {
  const command = process.env.CMDR_DESKTOP_CMD
  const args = command
    ? []
    : ['serve', '--port', String(PORT), '--host', HOST]

  serverProcess = spawn(command || process.execPath, command ? [] : args, {
    env: { ...process.env, CMDR_DESKTOP: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  })

  serverProcess.stdout.on('data', (chunk) => process.stdout.write(`[cmdr] ${chunk}`))
  serverProcess.stderr.on('data', (chunk) => process.stderr.write(`[cmdr] ${chunk}`))
}

async function createWindow() {
  const healthy = await waitForHealth()
  if (!healthy) {
    dialog.showErrorBox(
      'cmdr could not start',
      `No answer from the local server on ${HOST}:${PORT}.\n` +
        'Run "cmdr doctor" in a terminal to see what is missing — usually the model provider.',
    )
    app.quit()
    return
  }

  window = new BrowserWindow({
    width: 1180,
    height: 780,
    minWidth: 720,
    minHeight: 480,
    backgroundColor: '#0f1216',
    title: 'cmdr',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })

  window.loadURL(`http://${HOST}:${PORT}/`)

  // A link to the outside goes to the user's browser, not a second app window.
  window.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url)
    return { action: 'deny' }
  })
}

app.whenReady().then(async () => {
  if (!process.env.CMDR_DESKTOP_EXTERNAL) startServer()
  await createWindow()

  // The updater is off in a development run and says so; a packaged build
  // checks its own channel, at most every six hours.
  try {
    const { autoUpdater } = require('electron-updater')
    const updater = setupUpdater({ app, autoUpdater, log: line => console.log(`[cmdr update] ${line}`) })
    if (!updater.state.enabled) console.log(`[cmdr update] ${updater.state.reason}`)
  } catch (error) {
    console.log(`[cmdr update] auto-update is off: ${error instanceof Error ? error.message : String(error)}`)
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) void createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('before-quit', () => {
  if (serverProcess && !serverProcess.killed) serverProcess.kill('SIGTERM')
})
