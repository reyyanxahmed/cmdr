/**
 * The media tools need a provider key; without one they refuse and say which
 * variable to set. With one, the bytes land on disk.
 */

import { describe, expect, it } from 'vitest'
import { mkdtemp, readFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { generateImage, synthesizeSpeech } from '../../src/tools/built-in/media.js'

function pngBytes(): Buffer {
  return Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex')
}

describe('media tools', () => {
  it('refuses an image with the missing variable named', async () => {
    await expect(generateImage({ prompt: 'a terminal' }, { apiKey: '' })).rejects.toThrow(/CMDR_MEDIA_API_KEY or OPENAI_API_KEY/)
  })

  it('writes the image the provider returned', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'cmdr-media-'))
    const path = join(dir, 'image.png')
    const bytes = pngBytes()
    const fetchImpl = (async () => new Response(JSON.stringify({
      data: [{ b64_json: bytes.toString('base64') }],
    }), { status: 200, headers: { 'content-type': 'application/json' } })) as typeof fetch

    const result = await generateImage({ prompt: 'a terminal', path }, { apiKey: 'test', fetchImpl })
    expect(result.path).toBe(path)
    expect(result.bytes).toBe(bytes.length)
    expect(await readFile(path)).toEqual(bytes)
  })

  it('refuses a URL instead of fetching it', async () => {
    const fetchImpl = (async () => new Response(JSON.stringify({
      data: [{ url: 'https://example.test/image.png' }],
    }), { status: 200 })) as typeof fetch

    await expect(generateImage({ prompt: 'x' }, { apiKey: 'test', fetchImpl }))
      .rejects.toThrow(/URL instead of base64/)
  })

  it('writes speech and names the missing key', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'cmdr-media-'))
    const path = join(dir, 'speech.mp3')
    const fetchImpl = (async () => new Response(new Uint8Array([1, 2, 3]), { status: 200 })) as typeof fetch

    const result = await synthesizeSpeech({ text: 'hello', path }, { apiKey: 'test', fetchImpl })
    expect(result.bytes).toBe(3)

    await expect(synthesizeSpeech({ text: 'hello' }, { apiKey: '' })).rejects.toThrow(/CMDR_MEDIA_API_KEY/)
  })
})
