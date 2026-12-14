/**
 * Run the setup wizard: first launch, `cmdr setup` in a terminal, or when no
 * provider is ready. Returns what was chosen (already saved), 'skip', or null.
 */

import React from 'react'
import { render } from 'ink'
import { homedir } from 'os'
import { Wizard, type WizardMode } from './Wizard.js'
import { detectEnvironment, persistResult, markOnboarded, type WizardResult } from './flow.js'
import { readSettings } from '../../config/settings-file.js'
import { setActiveTheme } from '../themes.js'

export type { WizardResult } from './flow.js'

export interface RunWizardOptions {
  readonly mode: WizardMode
  readonly ollamaUrl: string
  readonly version?: string
  readonly home?: string
}

/** Whether a launch should show the wizard first. */
export async function shouldOnboard(opts: {
  interactive: boolean
  home?: string
  env?: NodeJS.ProcessEnv
}): Promise<boolean> {
  const env = opts.env ?? process.env
  if (!opts.interactive) return false
  if (env.CMDR_SKIP_ONBOARDING === '1' || env.CI) return false
  const settings = await readSettings(opts.home ?? homedir())
  return settings.onboarded !== true
}

export async function runWizard(opts: RunWizardOptions): Promise<WizardResult | 'skip' | null> {
  const home = opts.home ?? homedir()
  const settings = await readSettings(home)
  let outcome: WizardResult | 'skip' | null = null

  const app = render(
    React.createElement(Wizard, {
      mode: opts.mode,
      version: opts.version,
      initialTheme: settings.theme,
      detect: () => detectEnvironment(opts.ollamaUrl),
      persist: (result: WizardResult) => persistResult(result, { home, version: opts.version }),
      onFinish: (o: WizardResult | 'skip' | null) => { outcome = o },
    }),
    { exitOnCtrlC: false, patchConsole: false },
  )
  await app.waitUntilExit()
  app.clear()

  // Assigned in onFinish, which TypeScript cannot see.
  const result = outcome as WizardResult | 'skip' | null
  if (result === 'skip') await markOnboarded({ home, version: opts.version }).catch(() => {})
  if (result && result !== 'skip') setActiveTheme(result.theme)
  return result
}

/** Apply the saved theme at startup (the wizard and /theme save it). */
export async function applySavedTheme(home: string = homedir()): Promise<void> {
  const { theme } = await readSettings(home)
  if (theme) setActiveTheme(theme)
}
