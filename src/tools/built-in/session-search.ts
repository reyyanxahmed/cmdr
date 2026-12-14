/**
 * session_search — recall over past conversations.
 *
 * Answers "what did we decide about X" without replaying the session. Builds an
 * index from the sessions cmdr already saves, then ranks by term rarity and
 * phrase presence.
 *
 * The index is rebuilt incrementally: a session already indexed is reused until
 * it changes, so the first call is the slow one.
 */

import { z } from 'zod'
import { defineTool } from '../registry.js'
import { buildIndex, searchSessions } from '../../session/session-search.js'

function when(timestamp: number): string {
  if (!timestamp) return 'unknown time'
  const days = Math.round((Date.now() - timestamp) / 86_400_000)
  if (days <= 0) return 'today'
  if (days === 1) return 'yesterday'
  return `${days} days ago`
}

export const sessionSearchTool = defineTool({
  name: 'session_search',
  description:
    'Search earlier conversations for something that was decided, tried or rejected. ' +
    'Returns the best-matching sessions with a line of context and when they happened. ' +
    'Use it before asking the operator to repeat themselves, or before re-deriving a decision.',

  inputSchema: z.object({
    query: z.string().describe('What to look for. Words, a phrase, a file name, an error message.'),
    limit: z.number().optional().describe('How many sessions to return, default 5.'),
    rebuild: z.boolean().optional().describe('Rebuild the index from scratch instead of reusing it.'),
  }),

  execute: async (input) => {
    if (input.rebuild) {
      const stats = await buildIndex({ force: true })
      if (stats.documents === 0) {
        return { data: 'No saved sessions to index yet.' }
      }
    }

    const hits = await searchSessions(input.query, input.limit ?? 5)
    if (hits.length === 0) {
      return { data: `No session mentions "${input.query}".` }
    }

    const lines = hits.map((hit, index) => {
      const project = hit.projectRoot.split('/').pop() || hit.projectRoot
      return [
        `${index + 1}. ${project} — ${when(hit.lastActivity)} — score ${hit.score} (session ${hit.sessionId})`,
        `   ${hit.excerpt}`,
        `   matched: ${hit.matchedTerms.join(', ')}`,
      ].join('\n')
    })

    return { data: `${hits.length} session(s):\n\n${lines.join('\n\n')}` }
  },
})
