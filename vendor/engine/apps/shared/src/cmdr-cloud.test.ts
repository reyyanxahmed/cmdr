import { describe, expect, it } from 'vitest'

import { isCmdrCloudUrl } from './cmdr-cloud'

describe('isCmdrCloudUrl', () => {
  it('recognises production and staging agent hosts, nothing else', () => {
    expect(isCmdrCloudUrl('https://ares-3009.agents.nousresearch.com')).toBe(true)
    expect(isCmdrCloudUrl('https://ares--app.agents.staging-nousresearch.com/')).toBe(true)
    expect(isCmdrCloudUrl('https://agents.nousresearch.com.evil.example')).toBe(false)
    expect(isCmdrCloudUrl('https://my-box.tailnet.ts.net')).toBe(false)
    expect(isCmdrCloudUrl('not a url')).toBe(false)
    expect(isCmdrCloudUrl(undefined)).toBe(false)
  })
})
