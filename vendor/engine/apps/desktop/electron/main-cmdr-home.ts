// The Cmdr home the desktop main process runs against, resolved once at boot.
// Resolving it here also registers it with the file-preview read guard, so the
// home's (and every profile's) credential stores are refused before any IPC
// read can be served.

import { resolveDesktopCmdrHome } from './data-paths'
import { directoryExists } from './fs-probes'
import { setSensitiveCmdrHome } from './hardening'
import { readWindowsUserEnvVar } from './windows-user-env'

export function resolveMainCmdrHome(home: string): string {
  const cmdrHome = resolveDesktopCmdrHome({
    home,
    directoryExists,
    readWindowsHome: (): string | null => readWindowsUserEnvVar('CMDR_HOME')
  })

  setSensitiveCmdrHome(cmdrHome)

  return cmdrHome
}
