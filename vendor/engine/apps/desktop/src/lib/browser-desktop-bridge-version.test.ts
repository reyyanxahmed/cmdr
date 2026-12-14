// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'

import type { DesktopRegistryConnection } from '@/global'
import { clearWebappSession } from '@/test/webapp-session'

import { installBrowserDesktopBridge } from './browser-desktop-bridge'

type RelayWindow = Window & {
  __CMDR_AUTH_REQUIRED__?: boolean
  __CMDR_BASE_PATH__?: string
  __CMDR_UI_SURFACE__?: string
  cmdrDesktop?: Window['cmdrDesktop']
}

const win = window as unknown as RelayWindow

const MINI: DesktopRegistryConnection = {
  authMode: 'token',
  headerNames: [],
  id: 'mini',
  kind: 'remote',
  label: 'Mini',
  tokenPreview: '...abcdef',
  tokenSet: true,
  url: 'https://mini.example.ts.net'
}

const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } })

afterEach(() => {
  delete win.__CMDR_AUTH_REQUIRED__
  delete win.__CMDR_BASE_PATH__
  delete win.__CMDR_UI_SURFACE__
  clearWebappSession()
  Reflect.deleteProperty(win, 'cmdrDesktop')
  vi.unstubAllGlobals()
})

// The app is the serving host's checkout; the backend is whichever gateway the request names.
it("labels the app with the serving host's version and a relayed gateway's backend with its own", async () => {
  const backgroundReads: string[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: URL, init?: RequestInit) => {
      if (new Headers(init?.headers).get('X-Cmdr-Background') === '1') {
        backgroundReads.push(url.pathname)
      }

      const routes: Record<string, unknown> = {
        '/cmdr/api/gateway-connections': {
          connections: [{ id: 'local', kind: 'local', label: 'Hub', tokenPreview: null, tokenSet: false }, MINI],
          lastUsed: 'local',
          launchMode: 'primary',
          primary: 'local',
          secureTokenStorage: true,
          version: 2
        },
        '/cmdr/api/health': { version: '1.0.3' },
        '/cmdr/api/relay/mini/api/health': { version: '1.0.2' }
      }

      return json(routes[url.pathname] ?? {})
    })
  )
  win.__CMDR_AUTH_REQUIRED__ = true
  win.__CMDR_BASE_PATH__ = '/cmdr'
  win.__CMDR_UI_SURFACE__ = 'webapp'
  expect(installBrowserDesktopBridge()).toBe(true)
  const desktop = win.cmdrDesktop!
  await desktop.connections!.list()

  await expect(desktop.getVersion({ connectionId: 'mini' })).resolves.toMatchObject({
    appVersion: '1.0.3',
    backendVersion: '1.0.2'
  })
  await expect(desktop.getVersion()).resolves.toMatchObject({ appVersion: '1.0.3', backendVersion: '1.0.3' })
  // A label refresh never wakes a sleeping Cloud machine or prompts a sign-in.
  expect(backgroundReads).toContain('/cmdr/api/relay/mini/api/health')
})
