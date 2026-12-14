/**
 * Media tools — image generation and speech, off unless a provider key exists.
 *
 * cmdr is local-first, and no local image or speech model ships with it. These
 * tools therefore speak the OpenAI-compatible HTTP API and stay off until the
 * operator supplies a key: there is no pretend generator behind them, and the
 * error names the variable to set.
 */

import { z } from 'zod'
import { mkdir, writeFile } from 'fs/promises'
import { dirname } from 'path'
import { defineTool } from '../registry.js'

export interface MediaDeps {
  fetchImpl?: typeof fetch
  apiKey?: string
  baseUrl?: string
}

function resolveKey(deps: MediaDeps): string | undefined {
  return deps.apiKey
    ?? process.env.CMDR_MEDIA_API_KEY
    ?? process.env.CMDR_OPENAI_API_KEY
    ?? process.env.OPENAI_API_KEY
}

function resolveBase(deps: MediaDeps): string {
  return deps.baseUrl
    ?? process.env.CMDR_MEDIA_BASE_URL
    ?? process.env.OPENAI_BASE_URL
    ?? 'https://api.openai.com/v1'
}

export interface ImageRequest {
  prompt: string
  path?: string
  size?: '1024x1024' | '1536x1024' | '1024x1536'
  model?: string
}

export interface ImageResult {
  path: string
  bytes: number
}

/** Generate one image and write it to disk. Throws with the missing variable named. */
export async function generateImage(request: ImageRequest, deps: MediaDeps = {}): Promise<ImageResult> {
  const apiKey = resolveKey(deps)
  if (!apiKey) {
    throw new Error('image_generate needs a provider key. Set CMDR_MEDIA_API_KEY or OPENAI_API_KEY, or use Ollama for text only.')
  }

  const fetchImpl = deps.fetchImpl ?? fetch
  const response = await fetchImpl(`${resolveBase(deps)}/images/generations`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model: request.model ?? 'gpt-image-1',
      prompt: request.prompt,
      size: request.size ?? '1024x1024',
      n: 1,
      response_format: 'b64_json',
    }),
  })

  if (!response.ok) {
    const text = await response.text().catch(() => '')
    throw new Error(`image_generate failed: ${response.status} ${text.slice(0, 200)}`)
  }

  const payload = await response.json() as { data?: { b64_json?: string; url?: string }[] }
  const first = payload.data?.[0]
  if (!first?.b64_json) {
    throw new Error(first?.url
      ? 'The provider returned a URL instead of base64 data; cmdr does not fetch remote images.'
      : 'The provider returned no image data.')
  }

  const buffer = Buffer.from(first.b64_json, 'base64')
  const path = request.path ?? 'cmdr-image.png'
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, buffer)
  return { path, bytes: buffer.length }
}

export interface SpeechRequest {
  text: string
  path?: string
  voice?: string
  model?: string
}

/** Synthesize speech and write it to disk. Throws with the missing variable named. */
export async function synthesizeSpeech(request: SpeechRequest, deps: MediaDeps = {}): Promise<ImageResult> {
  const apiKey = resolveKey(deps)
  if (!apiKey) {
    throw new Error('text_to_speech needs a provider key. Set CMDR_MEDIA_API_KEY or OPENAI_API_KEY.')
  }

  const fetchImpl = deps.fetchImpl ?? fetch
  const response = await fetchImpl(`${resolveBase(deps)}/audio/speech`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model: request.model ?? 'gpt-4o-mini-tts',
      voice: request.voice ?? 'alloy',
      input: request.text,
      response_format: 'mp3',
    }),
  })

  if (!response.ok) {
    const text = await response.text().catch(() => '')
    throw new Error(`text_to_speech failed: ${response.status} ${text.slice(0, 200)}`)
  }

  const buffer = Buffer.from(await response.arrayBuffer())
  const path = request.path ?? 'cmdr-speech.mp3'
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, buffer)
  return { path, bytes: buffer.length }
}

export const imageGenerateTool = defineTool({
  name: 'image_generate',
  description:
    'Generate an image from a text prompt and save it to disk. ' +
    'Needs a provider key (CMDR_MEDIA_API_KEY or OPENAI_API_KEY); there is no local image model, ' +
    'so the tool refuses by name when no key is set rather than pretending.',
  inputSchema: z.object({
    prompt: z.string().describe('What to draw.'),
    path: z.string().optional().describe('File to write, default cmdr-image.png.'),
    size: z.enum(['1024x1024', '1536x1024', '1024x1536']).optional(),
    model: z.string().optional().describe('Image model, default gpt-image-1.'),
  }),
  execute: async (input) => {
    try {
      const result = await generateImage(input)
      return { data: `Wrote ${result.path} (${result.bytes} bytes).` }
    } catch (error) {
      return { data: error instanceof Error ? error.message : String(error), isError: true }
    }
  },
})

export const textToSpeechTool = defineTool({
  name: 'text_to_speech',
  description:
    'Synthesize speech from text and save it to disk. ' +
    'Needs a provider key (CMDR_MEDIA_API_KEY or OPENAI_API_KEY); there is no local speech model, ' +
    'so the tool refuses by name when no key is set.',
  inputSchema: z.object({
    text: z.string().describe('What to say.'),
    path: z.string().optional().describe('File to write, default cmdr-speech.mp3.'),
    voice: z.string().optional().describe('Voice name, default alloy.'),
    model: z.string().optional().describe('Speech model, default gpt-4o-mini-tts.'),
  }),
  execute: async (input) => {
    try {
      const result = await synthesizeSpeech(input)
      return { data: `Wrote ${result.path} (${result.bytes} bytes).` }
    } catch (error) {
      return { data: error instanceof Error ? error.message : String(error), isError: true }
    }
  },
})
