import { vi } from 'vitest'

import type { CmdrApiRequest } from '@/global'

/** Install a fake `window.cmdrDesktop.api`, the preload bridge every REST helper sends through. */
export function installRestBridge(answer: (request: CmdrApiRequest) => object) {
  const api = vi.fn(async (request: CmdrApiRequest) => answer(request))

  Object.defineProperty(window, 'cmdrDesktop', { configurable: true, value: { api }, writable: true })

  return api
}
