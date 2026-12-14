/**
 * Browser dialogs — one queue for both browser transports.
 *
 * A page can block on `alert`, `confirm`, `prompt` or `beforeunload`. Playwright
 * hands the dialog to a listener; CDP reports it as an event and waits for
 * `Page.handleJavaScriptDialog`. Both push the same record here, so the operator
 * sees one pending list and answers it one way, whichever transport is running.
 *
 * Nothing auto-dismisses silently unless the environment says so: the default is
 * to hold the dialog and report it, because a dismissed confirm can lose work.
 */

export type DialogKind = 'alert' | 'confirm' | 'prompt' | 'beforeunload'

export interface PendingDialog {
  id: string
  kind: DialogKind
  message: string
  /** For `prompt`: the page's default value. */
  defaultValue?: string
  /** Accept, optionally with text for `prompt`. */
  accept: (text?: string) => Promise<void>
  dismiss: () => Promise<void>
}

export class DialogQueue {
  private readonly dialogs = new Map<string, PendingDialog>()
  private nextId = 1

  /** Register a dialog and return its id. */
  add(dialog: Omit<PendingDialog, 'id'>): string {
    const id = `dialog-${this.nextId++}`
    this.dialogs.set(id, { ...dialog, id })
    return id
  }

  list(): Omit<PendingDialog, 'accept' | 'dismiss'>[] {
    return Array.from(this.dialogs.values()).map(({ accept: _accept, dismiss: _dismiss, ...rest }) => rest)
  }

  get(id: string): PendingDialog | undefined {
    return this.dialogs.get(id)
  }

  /** Accept a pending dialog; returns false when the id is unknown. */
  async accept(id: string, text?: string): Promise<boolean> {
    const dialog = this.dialogs.get(id)
    if (!dialog) return false
    this.dialogs.delete(id)
    await dialog.accept(text)
    return true
  }

  /** Dismiss a pending dialog; returns false when the id is unknown. */
  async dismiss(id: string): Promise<boolean> {
    const dialog = this.dialogs.get(id)
    if (!dialog) return false
    this.dialogs.delete(id)
    await dialog.dismiss()
    return true
  }

  clear(): void {
    this.dialogs.clear()
  }
}

/** The process-wide queue. */
export const dialogQueue = new DialogQueue()

/** Environment policy: 'accept' or 'dismiss' answers dialogs without asking. */
export function dialogPolicy(): 'ask' | 'accept' | 'dismiss' {
  const raw = process.env.CMDR_BROWSER_DIALOG?.trim().toLowerCase()
  if (raw === 'accept') return 'accept'
  if (raw === 'dismiss') return 'dismiss'
  return 'ask'
}
