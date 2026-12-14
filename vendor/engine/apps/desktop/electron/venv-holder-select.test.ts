import assert from 'node:assert/strict'

import { test } from 'vitest'

import { hasWindowsPathPrefix, isExternalVenvHolder, isCmdrOwnedVenvDaemon } from './venv-holder-select'

const SCRIPTS = 'C:\\Cmdr\\venv\\Scripts'

test('matches the hindsight daemon shim (exe under venv Scripts + hindsight cmdline)', () => {
  assert.equal(
    isCmdrOwnedVenvDaemon(
      'C:\\Cmdr\\venv\\Scripts\\pythonw.exe',
      'C:\\Cmdr\\venv\\Scripts\\pythonw.exe -m hindsight_api.main --daemon --idle-timeout 300 --port 9177',
      SCRIPTS
    ),
    true
  )
})

test('Windows path prefix match is ordinal case-insensitive', () => {
  assert.equal(
    isCmdrOwnedVenvDaemon(
      'c:\\cmdr\\venv\\scripts\\python.exe',
      'python.exe -m hindsight_api.main --daemon',
      'C:\\Cmdr\\venv\\Scripts'
    ),
    true
  )
})

test('excludes external venv holders that are not the hindsight daemon', () => {
  // a user terminal running the cmdr CLI from the venv — must NOT be killed
  assert.equal(isCmdrOwnedVenvDaemon('C:\\Cmdr\\venv\\Scripts\\cmdr.exe', 'cmdr chat -q "hi"', SCRIPTS), false)
  // an unrelated python script using the venv interpreter
  assert.equal(
    isCmdrOwnedVenvDaemon('C:\\Cmdr\\venv\\Scripts\\python.exe', 'python C:\\tools\\import.py', SCRIPTS),
    false
  )
})

test('excludes exes outside the venv even when the cmdline mentions hindsight', () => {
  assert.equal(
    isCmdrOwnedVenvDaemon('C:\\Other\\pythonw.exe', 'pythonw -m hindsight_api.main --daemon', SCRIPTS),
    false
  )
})

test('prefix boundary: sibling dirs (ScriptsX) do not match', () => {
  assert.equal(hasWindowsPathPrefix('C:\\Cmdr\\venv\\ScriptsX\\python.exe', SCRIPTS), false)
  assert.equal(hasWindowsPathPrefix('C:\\Cmdr\\venv\\Scripts\\python.exe', SCRIPTS), true)
})

test('null/undefined fields never match', () => {
  assert.equal(isCmdrOwnedVenvDaemon(null, 'x', SCRIPTS), false)
  assert.equal(isCmdrOwnedVenvDaemon('C:\\Cmdr\\venv\\Scripts\\pythonw.exe', null, SCRIPTS), false)
  assert.equal(isCmdrOwnedVenvDaemon(undefined, undefined, SCRIPTS), false)
})

// --- isExternalVenvHolder (#62311) ------------------------------------------

test('matches the autostart gateway shim (cmdr.exe under venv Scripts)', () => {
  assert.equal(
    isExternalVenvHolder(
      'C:\\Cmdr\\venv\\Scripts\\cmdr.exe',
      '"C:\\Cmdr\\venv\\Scripts\\cmdr.exe" gateway run --external-supervisor',
      SCRIPTS
    ),
    true
  )
})

test('matches the dashboard scheduled task (python -m cmdr_cli / -m cmdr)', () => {
  assert.equal(
    isExternalVenvHolder(
      'C:\\Cmdr\\venv\\Scripts\\python.exe',
      '"C:\\Cmdr\\venv\\Scripts\\python.exe" -m cmdr_cli.main dashboard',
      SCRIPTS
    ),
    true
  )
  assert.equal(
    isExternalVenvHolder('C:\\Cmdr\\venv\\Scripts\\pythonw.exe', 'pythonw.exe -m cmdr serve', SCRIPTS),
    true
  )
})

test('never matches an unrelated process that merely borrows the venv interpreter', () => {
  // a user's own script running on the venv python — NOT Cmdr, must NOT be killed
  assert.equal(
    isExternalVenvHolder('C:\\Cmdr\\venv\\Scripts\\python.exe', 'python C:\\tools\\import.py', SCRIPTS),
    false
  )
  // hindsight daemon is selected by isCmdrOwnedVenvDaemon, not here
  assert.equal(
    isExternalVenvHolder('C:\\Cmdr\\venv\\Scripts\\pythonw.exe', 'pythonw -m hindsight_api.main --daemon', SCRIPTS),
    false
  )
})

test('never matches a process outside the venv, even with cmdr in the cmdline', () => {
  // an editor / shell whose command line mentions the install root (#62445 regression guard)
  assert.equal(
    isExternalVenvHolder('C:\\Windows\\System32\\cmd.exe', 'cmd /c cd C:\\Cmdr\\venv\\Scripts && dir', SCRIPTS),
    false
  )
  assert.equal(isExternalVenvHolder('C:\\Other\\cmdr.exe', 'cmdr gateway run', SCRIPTS), false)
})

test('sibling-dir and boundary safety for the external selector', () => {
  assert.equal(isExternalVenvHolder('C:\\Cmdr\\venv\\ScriptsX\\cmdr.exe', 'cmdr gateway run', SCRIPTS), false)
  assert.equal(isExternalVenvHolder(null, 'cmdr gateway run', SCRIPTS), false)
  assert.equal(isExternalVenvHolder('C:\\Cmdr\\venv\\Scripts\\cmdr.exe', null, SCRIPTS), false)
})
