/**
 * CDP and dialog tools — raw protocol control and answering page dialogs.
 *
 * `browser_cdp` attaches to a browser started with a DevTools port and sends
 * protocol methods; `browser_dialog` lists and answers the dialogs a page is
 * blocked on, whether the page is driven by Playwright or by CDP.
 */

import { z } from 'zod'
import { defineTool } from '../registry.js'
import { CdpConnection } from '../browser/cdp.js'
import { dialogQueue } from '../browser/dialogs.js'

let connection: CdpConnection | null = null

/** Replace the connection (tests use a fake). */
export function useCdpConnection(next: CdpConnection | null): void {
  connection = next
}

export function cdpConnection(): CdpConnection | null {
  return connection
}

export const browserCdpTool = defineTool({
  name: 'browser_cdp',
  description:
    'Drive a browser over raw Chrome DevTools Protocol. ' +
    'action=connect attaches to a browser started with --remote-debugging-port=9222; ' +
    'action=send runs any protocol method; action=evaluate runs JavaScript in the page; ' +
    'action=navigate opens a URL; action=screenshot saves a PNG; action=close detaches. ' +
    'Use this for what the Playwright verbs do not cover (emulation, network, tracing).',

  inputSchema: z.object({
    action: z.enum(['connect', 'send', 'evaluate', 'navigate', 'screenshot', 'close']),
    endpoint: z.string().optional().describe('For connect: the DevTools HTTP endpoint, default http://127.0.0.1:9222.'),
    targetMatch: z.string().optional().describe('For connect: pick the page whose URL contains this.'),
    method: z.string().optional().describe('For send: protocol method, e.g. Page.printToPDF.'),
    params: z.string().optional().describe('For send: JSON object of parameters.'),
    expression: z.string().optional().describe('For evaluate: JavaScript expression.'),
    url: z.string().optional().describe('For navigate: the URL to open.'),
    path: z.string().optional().describe('For screenshot: file to write, default cdp-screenshot.png.'),
  }),

  execute: async (input) => {
    try {
      if (input.action === 'connect') {
        connection = new CdpConnection({ endpoint: input.endpoint, targetMatch: input.targetMatch })
        const browser = await connection.connect()
        return { data: `Attached to ${browser}.` }
      }

      if (input.action === 'close') {
        connection?.close()
        connection = null
        return { data: 'Detached.' }
      }

      if (!connection) {
        return { data: 'Not connected. Run action=connect first.', isError: true }
      }

      switch (input.action) {
        case 'send': {
          if (!input.method) return { data: 'send needs a method.', isError: true }
          let params: Record<string, unknown> = {}
          if (input.params) {
            try {
              params = JSON.parse(input.params) as Record<string, unknown>
            } catch {
              return { data: 'params must be a JSON object.', isError: true }
            }
          }
          const result = await connection.send(input.method, params)
          return { data: JSON.stringify(result, null, 2).slice(0, 8000) }
        }

        case 'evaluate': {
          if (!input.expression) return { data: 'evaluate needs an expression.', isError: true }
          const result = await connection.send('Runtime.evaluate', {
            expression: input.expression,
            returnByValue: true,
            awaitPromise: true,
          }) as { result?: { value?: unknown; description?: string } }
          const value = result.result?.value ?? result.result?.description ?? '(no value)'
          return { data: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }
        }

        case 'navigate': {
          if (!input.url) return { data: 'navigate needs a url.', isError: true }
          await connection.send('Page.navigate', { url: input.url })
          return { data: `Navigated to ${input.url}.` }
        }

        case 'screenshot': {
          const result = await connection.send('Page.captureScreenshot', { format: 'png' }) as { data?: string }
          if (!result.data) return { data: 'The browser returned no screenshot data.', isError: true }
          const { writeFile } = await import('fs/promises')
          const path = input.path ?? 'cdp-screenshot.png'
          await writeFile(path, Buffer.from(result.data, 'base64'))
          return { data: `Screenshot saved to ${path}.` }
        }

        default:
          return { data: `Unknown action: ${String(input.action)}`, isError: true }
      }
    } catch (error) {
      return { data: error instanceof Error ? error.message : String(error), isError: true }
    }
  },
})

export const browserDialogTool = defineTool({
  name: 'browser_dialog',
  description:
    'List and answer dialogs a page is blocked on (alert, confirm, prompt, beforeunload). ' +
    'action=list shows pending dialogs with ids; action=accept accepts one (text for a prompt); ' +
    'action=dismiss dismisses one. Dialogs are held rather than silently dismissed. ' +
    'Set CMDR_BROWSER_DIALOG=accept or dismiss to answer automatically.',

  inputSchema: z.object({
    action: z.enum(['list', 'accept', 'dismiss']).default('list'),
    id: z.string().optional().describe('Dialog id from action=list.'),
    text: z.string().optional().describe('For accept on a prompt: the value to enter.'),
  }),

  execute: async (input) => {
    if (input.action === 'list') {
      const pending = dialogQueue.list()
      if (pending.length === 0) return { data: 'No open dialogs.' }
      return {
        data: pending
          .map(dialog => `${dialog.id}  ${dialog.kind}  ${dialog.message}${dialog.defaultValue ? ` [${dialog.defaultValue}]` : ''}`)
          .join('\n'),
      }
    }

    if (!input.id) return { data: `action=${input.action} needs an id.`, isError: true }

    if (input.action === 'accept') {
      const ok = await dialogQueue.accept(input.id, input.text)
      return ok ? { data: `Accepted ${input.id}.` } : { data: `No dialog named ${input.id}.`, isError: true }
    }

    const ok = await dialogQueue.dismiss(input.id)
    return ok ? { data: `Dismissed ${input.id}.` } : { data: `No dialog named ${input.id}.`, isError: true }
  },
})
