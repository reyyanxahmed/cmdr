/**
 * User profile — a small, durable model of the operator.
 *
 * Memory (MEMORY.md) records what the agent learned about a project. This is the
 * other half: who the operator is, what they prefer and what they never want.
 * It survives sessions because it is a file, and it is injected into the system
 * prompt with the memory, not instead of it.
 */

import { mkdir, readFile, writeFile } from 'fs/promises'
import { homedir } from 'os'
import { dirname, join } from 'path'
import { z } from 'zod'

export const profileSchema = z.object({
  name: z.string().max(80).optional(),
  role: z.string().max(120).optional(),
  preferences: z.array(z.string().max(200)).max(20).default([]),
  notes: z.array(z.string().max(500)).max(20).default([]),
  updatedAt: z.string().optional(),
})

export type UserProfile = z.infer<typeof profileSchema>

export function profilePath(home = homedir()): string {
  return join(home, '.cmdr', 'profile.json')
}

export class UserProfileStore {
  constructor(private readonly home = homedir()) {}

  get path(): string {
    return profilePath(this.home)
  }

  async load(): Promise<UserProfile> {
    try {
      const raw = await readFile(this.path, 'utf-8')
      const parsed = profileSchema.safeParse(JSON.parse(raw))
      return parsed.success ? parsed.data : profileSchema.parse({})
    } catch {
      return profileSchema.parse({})
    }
  }

  async save(profile: UserProfile): Promise<void> {
    const validated = profileSchema.parse({ ...profile, updatedAt: new Date().toISOString() })
    await mkdir(dirname(this.path), { recursive: true })
    await writeFile(this.path, `${JSON.stringify(validated, null, 2)}\n`, 'utf-8')
  }

  /** The prompt section, or '' when the profile says nothing yet. */
  async prompt(): Promise<string> {
    const profile = await this.load()
    const lines: string[] = []
    if (profile.name) lines.push(`name: ${profile.name}`)
    if (profile.role) lines.push(`role: ${profile.role}`)
    for (const preference of profile.preferences) lines.push(`prefers: ${preference}`)
    for (const note of profile.notes) lines.push(`note: ${note}`)
    if (lines.length === 0) return ''
    return `<operator>\n${lines.join('\n')}\n</operator>`
  }
}
