import { defineConfig } from 'oxlint'

import { createSharedConfig } from '../../oxlint.config.shared.mts'

export default defineConfig(
  createSharedConfig({
    env: { browser: true, node: true },
    jsPlugins: ['./oxlint-plugins/desktop-rules.mjs'],
    overrides: [
      {
        // THE PLUGIN FENCE: plugins speak @cmdr/plugin-sdk (+ react), never `@/…`
        // internals — enforced on bundled plugins so the SDK surface stays sufficient.
        files: ['src/plugins/**/*.{ts,tsx}'],
        rules: {
          'no-restricted-imports': [
            'error',
            {
              patterns: [
                {
                  group: ['@/**', '../**', '@cmdr/shared', '@cmdr/shared/**'],
                  message: 'Plugins import only @cmdr/plugin-sdk (and react). Missing something? Add it to the SDK.'
                }
              ]
            }
          ]
        }
      },
      {
        // Plugin tests wire real host stores into their @cmdr/plugin-sdk mocks.
        files: ['src/plugins/**/*.test.{ts,tsx}', 'src/plugins/**/*test-utils*.{ts,tsx}'],
        rules: {
          'no-restricted-imports': 'off'
        }
      },
      {
        // Redesign-only markup (mixed files with a classic branch are not judged yet).
        files: [
          'src/app/redesign/**/*.tsx',
          'src/app/chat/sidebar/portal/**/*.tsx',
          'src/app/agent-settings/**/*.tsx',
          'src/components/portal/**/*.tsx',
          'src/app/routines/**/*.tsx',
          'src/app/library/**/*.tsx',
          'src/app/discovery/**/*.tsx',
          'src/app/chat/items/**/*.tsx',
          'src/app/chat/sidebar/simplified-*.tsx',
          'src/**/portal-*.tsx',
          'src/app/settings/settings-card.tsx',
          'src/app/settings/appearance-overview.tsx'
        ],
        rules: { 'cmdr-desktop/no-portal-arbitrary': 'error' }
      },
      {
        files: ['src/**/*.test.tsx', 'src/app/agent-settings/classic-settings.tsx'],
        rules: { 'cmdr-desktop/no-portal-arbitrary': 'off' }
      },
      {
        files: ['**/*.test.tsx'],
        rules: {
          'no-restricted-globals': ['warn', 'document']
        }
      },
      {
        // crypto.randomUUID is secure-context-only; plain HTTP Webapp origins throw on it.
        files: ['src/**/*.{ts,tsx}'],
        rules: {
          'no-restricted-properties': [
            'error',
            {
              property: 'randomUUID',
              message: 'Use randomUuid from @cmdr/shared (plugins: @cmdr/plugin-sdk); it works on insecure origins.'
            }
          ],
          'cmdr-desktop/no-atom-mirrored-ref': 'error',
          'cmdr-desktop/no-bare-target-blank': 'error',
          'cmdr-desktop/no-inline-render': 'error'
        }
      },
      {
        files: ['src/**/*.test.{ts,tsx}'],
        rules: {
          'no-restricted-properties': 'off'
        }
      },
      {
        // Playwright test fixtures destructure `{}` and call `use(...)`, which are not React hooks.
        files: ['e2e/**/*.{ts,tsx}'],
        rules: {
          'no-empty-pattern': 'off',
          'react-hooks/rules-of-hooks': 'off'
        }
      }
    ]
  })
)
