/**
 * profile — the operator's own settings, read and updated.
 *
 * The profile is a file under ~/.cmdr, injected into the system prompt with the
 * memory. This tool is how the agent adds what it learned about the operator on
 * purpose, rather than by wishing it into a prompt.
 */

import { z } from 'zod'
import { defineTool } from '../registry.js'
import { UserProfileStore } from '../../memory/user-profile.js'

export const profileTool = defineTool({
  name: 'profile',
  description:
    'Read or update the operator profile: name, role, preferences and notes. ' +
    'It survives sessions and is injected into the system prompt. ' +
    'action=read shows it; action=update adds a preference or note, or sets a field.',
  inputSchema: z.object({
    action: z.enum(['read', 'update']).default('read'),
    name: z.string().optional(),
    role: z.string().optional(),
    preference: z.string().optional().describe('One preference to add.'),
    note: z.string().optional().describe('One note to add.'),
  }),
  execute: async (input) => {
    const store = new UserProfileStore()
    if (input.action === 'read') {
      const profile = await store.load()
      const prompt = await store.prompt()
      return { data: prompt || `No profile yet at ${store.path}.` }
    }

    const profile = await store.load()
    if (input.name) profile.name = input.name
    if (input.role) profile.role = input.role
    if (input.preference && !profile.preferences.includes(input.preference)) {
      profile.preferences.push(input.preference)
    }
    if (input.note && !profile.notes.includes(input.note)) {
      profile.notes.push(input.note)
    }
    await store.save(profile)
    return { data: `Updated ${store.path}.` }
  },
})
