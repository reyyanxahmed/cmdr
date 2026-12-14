import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { $apiRequestScope } from '@/api/client'
import * as cmdr from '@/cmdr'
import { queryClient } from '@/lib/query-client'
import { $defaultProfileRoute } from '@/store/default-profile'
import { $fleetRoster } from '@/store/fleet-roster'
import { $profiles } from '@/store/profile'
import { $shellChoice } from '@/store/shell-variant'
import type { ProfileInfo } from '@/types/cmdr'

import { $lastViewedAgent } from './landing'
import { prefetchLandingAgentOverview } from './overview-queries'

beforeEach(() => {
  queryClient.clear()
  $shellChoice.set(true)
  $lastViewedAgent.set(null)
  $defaultProfileRoute.set(null)
  $apiRequestScope.set({ connectionId: 'local', profile: 'default' })
  $fleetRoster.set(null)
  $profiles.set([
    {
      name: 'default',
      is_default: true,
      path: '/t/default',
      has_env: false,
      model: null,
      provider: null,
      skill_count: 0
    },
    {
      name: 'analyst',
      is_default: false,
      path: '/t/analyst',
      has_env: false,
      model: null,
      provider: null,
      skill_count: 0
    }
  ] as ProfileInfo[])
})

afterEach(() => {
  vi.restoreAllMocks()
  queryClient.clear()
  $shellChoice.set(false)
  $lastViewedAgent.set(null)
  $defaultProfileRoute.set(null)
  $apiRequestScope.set({ connectionId: null, profile: null })
  $fleetRoster.set(null)
  $profiles.set([])
})

it.each(['local', null] as const)(
  'prefetches the saved default agent on this machine instead of the root profile (connectionId=%s)',
  async connectionId => {
    const soul = vi.spyOn(cmdr, 'getProfileSoul').mockResolvedValue({ content: '' } as never)
    vi.spyOn(cmdr, 'getCmdrConfigRecord').mockResolvedValue({} as never)
    vi.spyOn(cmdr, 'getSkills').mockResolvedValue([] as never)
    vi.spyOn(cmdr, 'getToolsets').mockResolvedValue([] as never)
    const api = vi.fn(async () => ({}))
    vi.stubGlobal('cmdrDesktop', { api })

    try {
      $defaultProfileRoute.set({ connectionId, profile: 'analyst' })
      await prefetchLandingAgentOverview()
      expect(soul).toHaveBeenCalledWith('analyst', { connectionId: 'local', profile: 'analyst' })
    } finally {
      vi.unstubAllGlobals()
    }
  }
)

it('skips prefetching when the saved default agent lives on another machine', async () => {
  const soul = vi.spyOn(cmdr, 'getProfileSoul').mockResolvedValue({ content: '' } as never)
  vi.spyOn(cmdr, 'getCmdrConfigRecord').mockResolvedValue({} as never)
  vi.spyOn(cmdr, 'getSkills').mockResolvedValue([] as never)
  vi.spyOn(cmdr, 'getToolsets').mockResolvedValue([] as never)

  $defaultProfileRoute.set({ connectionId: 'beta', profile: 'ops' })
  await prefetchLandingAgentOverview()
  expect(soul).not.toHaveBeenCalled()
})
