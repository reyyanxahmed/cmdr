/**
 * `/insights` — what the sessions on this machine say about how cmdr is used.
 *
 * Computed from what is already saved (session metadata and tool names), so it
 * needs no telemetry and no network. Numbers only: if a figure cannot be derived
 * from the files, it is not printed.
 */

import { listSessions } from '../session/session-persistence.js'

export interface InsightReport {
  window: number
  sessions: number
  messages: number
  turns: number
  projects: Array<{ project: string; sessions: number }>
  models: Array<{ model: string; sessions: number }>
  tools: Array<{ tool: string; uses: number }>
  busiestDay: { day: string; sessions: number } | null
}

/** Aggregate the last `days` of sessions. */
export async function collectInsights(days: number): Promise<InsightReport> {
  const sessions = await listSessions()
  const cutoff = Date.now() - days * 86_400_000

  const inWindow = sessions.filter(session => {
    const at = Date.parse(session.lastActivity)
    return Number.isFinite(at) && at >= cutoff
  })

  const projects = new Map<string, number>()
  const models = new Map<string, number>()
  const tools = new Map<string, number>()
  const days_ = new Map<string, number>()
  let messages = 0

  for (const session of inWindow) {
    const project = session.projectRoot.split('/').pop() || session.projectRoot
    projects.set(project, (projects.get(project) ?? 0) + 1)
    models.set(session.model, (models.get(session.model) ?? 0) + 1)
    messages += session.messageCount
    for (const tool of session.toolsUsed ?? []) {
      tools.set(tool, (tools.get(tool) ?? 0) + 1)
    }
    const day = session.lastActivity.slice(0, 10)
    days_.set(day, (days_.get(day) ?? 0) + 1)
  }

  const top = <T extends string>(map: Map<T, number>, limit: number) =>
    Array.from(map.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, limit)

  const busiest = Array.from(days_.entries()).sort((a, b) => b[1] - a[1])[0]

  return {
    window: days,
    sessions: inWindow.length,
    messages,
    turns: Math.floor(messages / 2),
    projects: top(projects, 5).map(([project, count]) => ({ project, sessions: count })),
    models: top(models, 5).map(([model, count]) => ({ model, sessions: count })),
    tools: top(tools, 8).map(([tool, uses]) => ({ tool, uses })),
    busiestDay: busiest ? { day: busiest[0], sessions: busiest[1] } : null,
  }
}

/** Render the report for the terminal. Exported for tests. */
export function formatInsights(report: InsightReport): string[] {
  if (report.sessions === 0) {
    return [`  No sessions in the last ${report.window} day(s).`]
  }

  const lines: string[] = [
    '',
    `  Last ${report.window} day(s)`,
    '',
    `  Sessions   ${report.sessions}`,
    `  Turns      ${report.turns} (${report.messages} messages)`,
  ]

  if (report.busiestDay) {
    lines.push(`  Busiest    ${report.busiestDay.day} (${report.busiestDay.sessions} session(s))`)
  }

  if (report.projects.length > 0) {
    lines.push('', '  Projects')
    for (const project of report.projects) {
      lines.push(`    ${project.project.padEnd(28)} ${project.sessions}`)
    }
  }

  if (report.models.length > 0) {
    lines.push('', '  Models')
    for (const model of report.models) {
      lines.push(`    ${model.model.padEnd(28)} ${model.sessions}`)
    }
  }

  if (report.tools.length > 0) {
    lines.push('', '  Tools')
    for (const tool of report.tools) {
      lines.push(`    ${tool.tool.padEnd(28)} ${tool.uses}`)
    }
  }

  lines.push('')
  return lines
}
