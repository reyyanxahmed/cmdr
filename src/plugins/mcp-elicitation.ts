/**
 * MCP elicitation — a server asking the operator a question mid-call.
 *
 * The protocol allows a server to send `elicitation/create` and wait for an
 * answer. Two rules make this safe to support:
 *
 *   - the question is shown to the operator, never answered on their behalf;
 *   - the answer goes to the server that asked, and the schema it sent is
 *     rendered as a form, so a server cannot smuggle an action through a field
 *     name.
 *
 * A server that asks while nobody is watching gets a refusal, not a guess.
 */

export interface ElicitationField {
  name: string
  description?: string
  type: 'string' | 'number' | 'boolean' | 'enum'
  values?: string[]
  required?: boolean
  default?: unknown
}

export interface ElicitationRequest {
  /** Server that asked, for the prompt and the log. */
  server: string
  message: string
  /** Flattened from the JSON Schema the server sent. */
  fields: ElicitationField[]
  /** The original schema, kept so an answer is validated against what was asked. */
  schema: Record<string, unknown>
}

export interface ElicitationAnswer {
  action: 'accept' | 'decline' | 'cancel'
  content?: Record<string, unknown>
}

/**
 * Turn the server's JSON Schema into a flat field list. Only top-level
 * properties are rendered: a nested object is shown as read-only text, because a
 * terminal prompt that pretends to edit a tree is a lie.
 */
export function parseSchema(schema: Record<string, unknown>): ElicitationField[] {
  const properties = (schema.properties ?? {}) as Record<string, Record<string, unknown>>
  const required = new Set((schema.required as string[] | undefined) ?? [])
  const fields: ElicitationField[] = []

  for (const [name, property] of Object.entries(properties)) {
    const type = property.type
    const field: ElicitationField = {
      name,
      description: typeof property.description === 'string' ? property.description : undefined,
      type: 'string',
      required: required.has(name),
      default: property.default,
    }

    if (type === 'number' || type === 'integer') {
      field.type = 'number'
    } else if (type === 'boolean') {
      field.type = 'boolean'
    } else if (Array.isArray(property.enum)) {
      field.type = 'enum'
      field.values = (property.enum as unknown[]).map(String)
    } else if (type === 'object' || type === 'array') {
      // Not editable here; the prompt shows the shape instead.
      field.description = `${field.description ?? ''} [${String(type)}: shown, not edited]`.trim()
    }

    fields.push(field)
  }

  return fields
}

/** Validate an answer against the schema the server sent. */
export function validateAnswer(
  schema: Record<string, unknown>,
  content: Record<string, unknown>,
): { ok: true } | { ok: false; reason: string } {
  const properties = (schema.properties ?? {}) as Record<string, Record<string, unknown>>
  const required = (schema.required as string[] | undefined) ?? []

  for (const name of required) {
    if (content[name] === undefined || content[name] === null || content[name] === '') {
      return { ok: false, reason: `${name} is required` }
    }
  }

  for (const [name, value] of Object.entries(content)) {
    const property = properties[name]
    if (!property) return { ok: false, reason: `${name} was not asked for` }

    const type = property.type
    if (type === 'number' || type === 'integer') {
      if (typeof value !== 'number' || Number.isNaN(value)) return { ok: false, reason: `${name} must be a number` }
      if (type === 'integer' && !Number.isInteger(value)) {
        return { ok: false, reason: `${name} must be a whole number` }
      }
    }
    if (type === 'boolean' && typeof value !== 'boolean') {
      return { ok: false, reason: `${name} must be true or false` }
    }
    if (Array.isArray(property.enum) && !(property.enum as unknown[]).map(String).includes(String(value))) {
      return { ok: false, reason: `${name} must be one of ${(property.enum as unknown[]).join(', ')}` }
    }
  }

  return { ok: true }
}

/** The question as plain text, for a terminal or a log. */
export function describeRequest(request: ElicitationRequest): string {
  if (request.fields.length === 0) {
    return `${request.server} asks: ${request.message}`
  }
  const lines = [`${request.server} asks: ${request.message}`, '']
  for (const field of request.fields) {
    const suffix = field.type === 'enum' && field.values ? ` (${field.values.join(' | ')})` : ` (${field.type})`
    const required = field.required ? ' *' : ''
    lines.push(`  ${field.name}${required}${suffix}${field.description ? ` — ${field.description}` : ''}`)
  }
  return lines.join('\n')
}

export type ElicitationHandler = (request: ElicitationRequest) => Promise<ElicitationAnswer>

/**
 * Answer on behalf of the operator. The default handler declines everything: a
 * server-initiated question arrives while a tool call is in flight, and inventing
 * an answer there would be worse than failing the call.
 */
export const declineAll: ElicitationHandler = async () => ({ action: 'decline' })

/** Route one incoming JSON-RPC request to the handler and shape the reply. */
export async function handleElicitationRpc(
  server: string,
  params: Record<string, unknown>,
  handler: ElicitationHandler,
): Promise<Record<string, unknown>> {
  const message = typeof params.message === 'string' ? params.message : 'A tool needs information.'
  const schema = (params.requestedSchema ?? params.schema ?? {}) as Record<string, unknown>
  const request: ElicitationRequest = {
    server,
    message,
    fields: parseSchema(schema),
    schema,
  }

  const answer = await handler(request)
  if (answer.action !== 'accept') {
    return { action: answer.action }
  }

  const content = answer.content ?? {}
  const check = validateAnswer(schema, content)
  if (!check.ok) {
    // An answer that does not fit the schema is not sent: the server would reject
    // it anyway, and sending it would hide the mistake.
    return { action: 'decline' }
  }
  return { action: 'accept', content }
}
