/**
 * Raw CDP control — for what the Playwright verbs do not cover.
 *
 * The browser tool opens one page and exposes open/click/fill/text/screenshot.
 * This module talks the protocol directly: attach to a running Chrome/Edge
 * DevTools endpoint, send any `Page.*`/`Runtime.*` method, and read the result.
 * It uses Node's global WebSocket (Node 22+), so it needs no dependency.
 *
 * Dialogs are events here: `Page.javascriptDialogOpening` is queued in the
 * shared dialog queue and answered with `Page.handleJavaScriptDialog`.
 */

import { dialogPolicy, dialogQueue, type DialogKind } from './dialogs.js'

export interface CdpOptions {
  /** The DevTools HTTP endpoint, default http://127.0.0.1:9222. */
  endpoint?: string
  /** Injected for tests; defaults to the global WebSocket. */
  WebSocketImpl?: typeof WebSocket
  /** Injected for tests; defaults to the global fetch. */
  fetchImpl?: typeof fetch
  /** Pick a target by URL substring; default: the first page target. */
  targetMatch?: string
}

interface CdpMessage {
  id?: number
  result?: unknown
  error?: { message?: string; code?: number }
  method?: string
  params?: Record<string, unknown>
}

export class CdpConnection {
  private socket: WebSocket | null = null
  private nextId = 1
  private readonly pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>()
  private readonly listeners = new Map<string, ((params: Record<string, unknown>) => void)[]>()

  constructor(private readonly options: CdpOptions = {}) {}

  /** Discover the browser's WebSocket URL and attach to a page target. */
  async connect(): Promise<string> {
    if (this.socket) return 'already connected'

    const endpoint = this.options.endpoint ?? 'http://127.0.0.1:9222'
    const fetchImpl = this.options.fetchImpl ?? fetch
    const versionResponse = await fetchImpl(`${endpoint}/json/version`)
    if (!versionResponse.ok) {
      throw new Error(`No DevTools endpoint at ${endpoint} (${versionResponse.status}). Start the browser with --remote-debugging-port=9222.`)
    }
    const version = await versionResponse.json() as { webSocketDebuggerUrl?: string; Browser?: string }
    if (!version.webSocketDebuggerUrl) throw new Error('The DevTools endpoint reported no webSocketDebuggerUrl.')

    const WebSocketImpl = this.options.WebSocketImpl ?? WebSocket
    const socket = new WebSocketImpl(version.webSocketDebuggerUrl)
    this.socket = socket

    await new Promise<void>((resolve, reject) => {
      socket.onopen = () => resolve()
      socket.onerror = () => reject(new Error(`Could not open the DevTools socket at ${version.webSocketDebuggerUrl}.`))
    })

    socket.onmessage = (event: MessageEvent) => this.receive(String(event.data))
    socket.onclose = () => {
      for (const { reject } of this.pending.values()) reject(new Error('DevTools socket closed'))
      this.pending.clear()
      this.socket = null
    }

    // Attach to a page target and turn on the domains the tools use.
    const targets = await this.send('Target.getTargets', {}) as { targetInfos?: { targetId: string; type: string; url: string }[] }
    const pages = (targets.targetInfos ?? []).filter(target => target.type === 'page')
    const wanted = this.options.targetMatch
      ? pages.find(page => page.url.includes(this.options.targetMatch!)) ?? pages[0]
      : pages[0]
    if (!wanted) throw new Error('The browser has no page target; open a tab first.')

    await this.send('Page.enable', {})
    await this.send('Runtime.enable', {})
    await this.send('Page.navigate', { url: wanted.url }).catch(() => undefined)

    this.on('Page.javascriptDialogOpening', (params) => this.queueDialog(params))
    return version.Browser ?? 'connected'
  }

  /** One handler per event name. */
  on(method: string, handler: (params: Record<string, unknown>) => void): void {
    const existing = this.listeners.get(method) ?? []
    existing.push(handler)
    this.listeners.set(method, existing)
  }

  /** Send a protocol method and wait for its result. */
  send(method: string, params: Record<string, unknown> = {}): Promise<unknown> {
    if (!this.socket) return Promise.reject(new Error('Not connected. Call connect first.'))
    const id = this.nextId++
    const message = JSON.stringify({ id, method, params })
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      this.socket!.send(message)
    })
  }

  close(): void {
    this.socket?.close()
    this.socket = null
  }

  private receive(raw: string): void {
    let message: CdpMessage
    try {
      message = JSON.parse(raw) as CdpMessage
    } catch {
      return
    }

    if (typeof message.id === 'number') {
      const waiter = this.pending.get(message.id)
      if (!waiter) return
      this.pending.delete(message.id)
      if (message.error) waiter.reject(new Error(message.error.message ?? 'DevTools error'))
      else waiter.resolve(message.result)
      return
    }

    if (message.method) {
      for (const handler of this.listeners.get(message.method) ?? []) {
        handler(message.params ?? {})
      }
    }
  }

  private queueDialog(params: Record<string, unknown>): void {
    const kind = (params.type as DialogKind | undefined) ?? 'alert'
    const message = String(params.message ?? '')
    const accept = async (text?: string): Promise<void> => {
      await this.send('Page.handleJavaScriptDialog', {
        accept: true,
        promptText: text ?? String(params.defaultPrompt ?? ''),
      })
    }
    const dismiss = async (): Promise<void> => {
      await this.send('Page.handleJavaScriptDialog', { accept: false })
    }

    const policy = dialogPolicy()
    if (policy === 'accept' || policy === 'dismiss') {
      void (policy === 'accept' ? accept() : dismiss())
      return
    }

    dialogQueue.add({ kind, message, defaultValue: params.defaultPrompt as string | undefined, accept, dismiss })
  }
}
