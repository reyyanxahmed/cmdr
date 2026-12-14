/**
 * web_fetch — HTTP fetch tool for retrieving web content.
 */

import { z } from 'zod'
import { defineTool } from '../registry.js'
import { secureTlsOptions } from '../../security/pqc.js'
import { request as httpsRequest } from 'https'

export const webFetchTool = defineTool({
  name: 'web_fetch',
  description: 'Fetch content from a URL. Returns the response body as text. Supports GET and POST.',
  inputSchema: z.object({
    url: z.string().describe('The URL to fetch'),
    method: z.enum(['GET', 'POST']).default('GET').describe('HTTP method'),
    headers: z.record(z.string(), z.string()).optional().describe('Additional HTTP headers'),
    body: z.string().optional().describe('Request body (for POST)'),
    maxBytes: z.number().default(100000).describe('Max response size in bytes (default: 100KB)'),
  }),
  execute: async (input) => {
    // Validate URL
    let parsed: URL
    try {
      parsed = new URL(input.url)
    } catch {
      return { data: `Invalid URL: ${input.url}`, isError: true }
    }

    // Block private/internal addresses
    const hostname = parsed.hostname.toLowerCase()
    if (
      hostname === 'localhost' ||
      hostname === '127.0.0.1' ||
      hostname === '::1' ||
      hostname === '0.0.0.0' ||
      hostname.endsWith('.local') ||
      hostname.startsWith('192.168.') ||
      hostname.startsWith('10.') ||
      hostname.startsWith('172.16.') ||
      /^169\.254\./.test(hostname)
    ) {
      return { data: `Blocked: cannot fetch private/internal addresses (${hostname})`, isError: true }
    }

    // Only allow http/https
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { data: `Blocked: only http/https URLs are allowed`, isError: true }
    }

    const request = {
      method: input.method ?? 'GET',
      headers: input.headers,
      body: input.body,
      maxBytes: input.maxBytes ?? 100_000,
    } as const

    if (parsed.protocol === 'http:') {
      // Plain http cannot be protected; say so instead of implying otherwise.
      return await plainFetch(parsed, request)
    }

    try {
      return await secureRequest(parsed, request)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      return { data: `Fetch failed: ${msg}`, isError: true }
    }
  },
})

/**
 * An https request over TLS 1.3, asking for a hybrid post-quantum group where
 * the runtime offers one. This is the same code path a probe would check, so the
 * claim "cmdr prefers PQC on egress" is testable rather than aspirational.
 */
async function secureRequest(
  url: URL,
  input: { method: 'GET' | 'POST'; headers?: Record<string, string>; body?: string; maxBytes?: number },
): Promise<{ data: string; isError?: boolean }> {
  const body = input.method === 'POST' ? input.body : undefined
  const headers: Record<string, string> = { ...(input.headers ?? {}) }
  if (body !== undefined && headers['content-length'] === undefined) {
    headers['content-length'] = String(Buffer.byteLength(body))
  }

  return await new Promise((resolve, reject) => {
    const request = httpsRequest(
      url,
      {
        method: input.method,
        headers,
        ...secureTlsOptions(),
      },
      (response) => {
        const status = response.statusCode ?? 0
        const chunks: Buffer[] = []
        let size = 0
        const maxBytes = input.maxBytes ?? 100_000

        response.on('data', (chunk: Buffer) => {
          size += chunk.length
          if (size <= maxBytes) chunks.push(chunk)
          else if (chunks.length > 0) response.resume()
        })

        response.on('end', () => {
          const buffer = Buffer.concat(chunks)
          const text = new TextDecoder().decode(buffer.slice(0, maxBytes))
          const truncated = size > maxBytes ? ` (truncated to ${maxBytes} bytes)` : ''
          const suffix = transportNote(response.socket)
          resolve({
            data: `[${status}] ${response.headers['content-type'] ?? ''}${truncated}${suffix}\n${text}`,
            isError: status >= 400,
          })
        })
      },
    )

    request.setTimeout(30_000, () => request.destroy(new Error('timed out after 30s')))
    request.on('error', reject)
    if (body !== undefined) request.write(body)
    request.end()
  })
}

/** One word for the transport, so a reader can see whether PQC was used. */
function transportNote(socket: unknown): string {
  const tls = socket as { getProtocol?: () => string | null; getEphemeralKeyInfo?: () => { name?: string } | null }
  if (!tls?.getProtocol) return ''
  const protocol = tls.getProtocol() ?? ''
  const group = tls.getEphemeralKeyInfo?.()?.name ?? ''
  const pqc = group === 'X25519MLKEM768' || group === 'SecP256r1MLKEM768'
  return ` · ${protocol}${group ? `/${group}` : ''}${pqc ? ' pqc' : ''}`
}

/** Plain http: no transport protection to claim, and the caller is told so. */
async function plainFetch(
  url: URL,
  input: { method: 'GET' | 'POST'; headers?: Record<string, string>; body?: string; maxBytes?: number },
): Promise<{ data: string; isError?: boolean }> {
  const response = await fetch(url, {
    method: input.method,
    headers: input.headers,
    body: input.method === 'POST' ? input.body : undefined,
  })
  const buffer = Buffer.from(await response.arrayBuffer())
  const maxBytes = input.maxBytes ?? 100_000
  const text = new TextDecoder().decode(buffer.slice(0, maxBytes))
  return {
    data: `[${response.status}] ${response.headers.get('content-type') ?? ''} · http (unprotected)\n${text}`,
    isError: response.status >= 400,
  }
}
