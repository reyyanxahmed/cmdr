/**
 * MCP elicitation, personalities and insights.
 *
 * The elicitation tests use the router directly: the wire format is what
 * matters, and the router is where a bad answer would be produced.
 */

import { describe, expect, it, beforeEach, afterEach } from 'vitest'
import {
  declineAll,
  describeRequest,
  handleElicitationRpc,
  parseSchema,
  validateAnswer,
} from '../../src/plugins/mcp-elicitation.js'
import { BUILT_IN_PERSONALITIES, applyPersonality, getPersonality, loadPersonalities } from '../../src/core/personalities.js'
import { collectInsights, formatInsights } from '../../src/cli/insights.js'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const schema = {
  type: 'object',
  required: ['environment'],
  properties: {
    environment: { type: 'string', enum: ['staging', 'prod'], description: 'Where to deploy' },
    replicas: { type: 'integer' },
    dry_run: { type: 'boolean' },
    notes: { type: 'object' },
  },
}

describe('elicitation schema', () => {
  it('flattens properties and marks the required ones', () => {
    const fields = parseSchema(schema)
    expect(fields.map(field => field.name)).toEqual(['environment', 'replicas', 'dry_run', 'notes'])
    expect(fields[0].type).toBe('enum')
    expect(fields[0].values).toEqual(['staging', 'prod'])
    expect(fields[0].required).toBe(true)
    expect(fields[2].type).toBe('boolean')
    expect(fields[3].description).toMatch(/shown, not edited/)
  })

  it('describes the question without answering it', () => {
    const text = describeRequest({ server: 'deploy', message: 'Which environment?', fields: parseSchema(schema), schema })
    expect(text).toContain('deploy asks: Which environment?')
    expect(text).toContain('environment * (staging | prod)')
  })
})

describe('elicitation validation', () => {
  it('accepts an answer that fits', () => {
    expect(validateAnswer(schema, { environment: 'staging' })).toEqual({ ok: true })
  })

  it('rejects a missing required field, a wrong type, and an unasked field', () => {
    expect(validateAnswer(schema, {}).ok).toBe(false)
    expect(validateAnswer(schema, { environment: 'staging', replicas: 'many' }).ok).toBe(false)
    expect(validateAnswer(schema, { environment: 'staging', sneaky: true }).ok).toBe(false)
    expect(validateAnswer(schema, { environment: 'dev' }).ok).toBe(false)
    expect(validateAnswer(schema, { environment: 'staging', replicas: 1.5 }).ok).toBe(false)
  })
})

describe('elicitation routing', () => {
  const params = { message: 'Deploy where?', requestedSchema: schema }

  it('declines by default', async () => {
    const reply = await handleElicitationRpc('deploy', params, declineAll)
    expect(reply).toEqual({ action: 'decline' })
  })

  it('returns an accepted answer', async () => {
    const reply = await handleElicitationRpc('deploy', params, async () => ({
      action: 'accept',
      content: { environment: 'prod', replicas: 2 },
    }))
    expect(reply).toEqual({ action: 'accept', content: { environment: 'prod', replicas: 2 } })
  })

  it('refuses to send an answer that does not fit the schema', async () => {
    const reply = await handleElicitationRpc('deploy', params, async () => ({
      action: 'accept',
      content: { environment: 'prod', sneaky: 'yes' },
    }))
    expect(reply).toEqual({ action: 'decline' })
  })
})

describe('personalities', () => {
  it('ships built-ins, each with instructions', () => {
    expect(BUILT_IN_PERSONALITIES.length).toBeGreaterThanOrEqual(4)
    for (const personality of BUILT_IN_PERSONALITIES) {
      expect(personality.instructions.length).toBeGreaterThan(40)
      expect(personality.description.length).toBeGreaterThan(10)
    }
  })

  it('appends to the base prompt rather than replacing it', () => {
    const base = 'You are cmdr. Never commit unasked.'
    const merged = applyPersonality(base, getPersonality('teacher'))
    expect(merged).toContain('Never commit unasked.')
    expect(merged).toContain('# Style')
  })

  it('leaves the prompt alone when no personality is chosen', () => {
    expect(applyPersonality('base', undefined)).toBe('base')
  })

  it('returns undefined for a name it does not have', () => {
    expect(getPersonality('nonesuch')).toBeUndefined()
    expect(loadPersonalities().some(item => item.name === 'concise')).toBe(true)
  })
})

describe('insights', () => {
  let home: string
  const savedHome = process.env.HOME

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'cmdr-insights-'))
    process.env.HOME = home
  })

  afterEach(() => {
    process.env.HOME = savedHome
    rmSync(home, { recursive: true, force: true })
  })

  function session(id: string, activity: string, tools: string[], count = 4): void {
    const dir = join(home, '.cmdr', 'sessions')
    mkdirSync(dir, { recursive: true })
    writeFileSync(
      join(dir, `${id}.json`),
      JSON.stringify({
        id,
        messages: Array.from({ length: count }, (_, index) => ({
          role: index % 2 === 0 ? 'user' : 'assistant',
          content: [{ type: 'text', text: 'x' }],
        })),
        projectRoot: '/tmp/project-a',
        model: 'qwen3-coder:latest',
        createdAt: activity,
        lastActivity: activity,
        toolsUsed: tools,
      }),
    )
  }

  it('counts sessions, turns and tools inside the window', async () => {
    const now = new Date().toISOString()
    session('a', now, ['bash', 'file_read'])
    session('b', now, ['bash'])
    session('old', '2020-01-01T00:00:00.000Z', ['bash'])

    const report = await collectInsights(30)
    expect(report.sessions).toBe(2)
    expect(report.messages).toBe(8)
    expect(report.turns).toBe(4)
    expect(report.tools[0]).toEqual({ tool: 'bash', uses: 2 })
  })

  it('says so when there is nothing to report', async () => {
    const report = await collectInsights(7)
    expect(report.sessions).toBe(0)
    expect(formatInsights(report)[0]).toMatch(/No sessions/)
  })
})
