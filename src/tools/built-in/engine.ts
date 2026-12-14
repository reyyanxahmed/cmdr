/**
 * engine — inspect and control the vendored engine, when one is present.
 *
 * The bridge is a supervisor, not a magic box: the tool reports presence and
 * state, starts or stops it, and returns the tail of its output. When the tree is
 * absent it says which features are off rather than failing.
 */

import { z } from 'zod'
import { defineTool } from '../registry.js'
import { engineBridge } from '../../engine/bridge.js'

export const engineTool = defineTool({
  name: 'engine',
  description:
    'Inspect or control the vendored engine, which owns messaging channels, realtime voice and ' +
    'cloud sandboxes. action=status reports whether it is present and running; start and stop ' +
    'manage it; logs returns its recent output. Absent is a normal state, not an error.',

  inputSchema: z.object({
    action: z.enum(['status', 'start', 'stop', 'logs']),
    lines: z.number().optional().describe('For logs: how many lines, default 40.'),
  }),

  execute: async (input) => {
    const bridge = engineBridge()

    if (input.action === 'status') {
      const status = await bridge.status()
      const lines = [
        `state: ${status.state}`,
        `path:  ${status.path}`,
        status.pid ? `pid:   ${status.pid}` : '',
        `detail: ${status.detail}`,
      ].filter(Boolean)
      if (status.unavailable.length > 0) {
        lines.push('', 'Unavailable without it:', ...status.unavailable.map(item => `  - ${item}`))
      }
      return { data: lines.join('\n') }
    }

    if (input.action === 'logs') {
      const tail = bridge.tail(input.lines ?? 40)
      return { data: tail || '(no engine output yet)' }
    }

    const status = input.action === 'start' ? await bridge.start() : await bridge.stop()
    return {
      data: `${input.action}: ${status.state}\n${status.detail}`,
      isError: input.action === 'start' && status.state === 'failed',
    }
  },
})
