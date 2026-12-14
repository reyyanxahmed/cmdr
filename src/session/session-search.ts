/**
 * Session search — recall over past conversations.
 *
 * The index is a JSON file of term → session postings, built from the JSONL
 * session files cmdr already persists. It is deliberately dependency-free:
 * a full-text engine would be better at scale, but this works on a fresh
 * install with no native build step, and it is rebuilt incrementally as
 * sessions change.
 *
 * Ranking is BM25-ish: rare terms count more, long sessions are damped, and a
 * phrase earns a bonus over scattered words.
 */

import { readdir, readFile, stat, writeFile, mkdir } from 'fs/promises'
import { join } from 'path'
import { homedir } from 'os'
import { listSessions, getCmdrDir } from './session-persistence.js'

export interface SearchHit {
  sessionId: string
  projectRoot: string
  model: string
  lastActivity: number
  score: number
  /** One line around the best match, trimmed for display. */
  excerpt: string
  matchedTerms: string[]
}

export interface SearchIndex {
  version: 1
  builtAt: number
  /** session id → terms and lengths, for scoring. */
  documents: Record<string, {
    path: string
    projectRoot: string
    model: string
    lastActivity: number
    length: number
    terms: Record<string, number>
    text: string
  }>
}

const INDEX_VERSION = 1
const MAX_DOCUMENT_CHARS = 400_000
const STOP_WORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'but', 'if', 'then', 'else', 'for', 'of', 'to', 'in', 'on',
  'at', 'by', 'with', 'from', 'as', 'is', 'are', 'was', 'were', 'be', 'been', 'it', 'this',
  'that', 'these', 'those', 'i', 'you', 'we', 'they', 'he', 'she', 'do', 'does', 'did',
  'can', 'could', 'should', 'would', 'will', 'not', 'no', 'yes', 'my', 'your', 'our',
])

export function indexDir(): string {
  return join(homedir(), '.cmdr', 'search')
}

function indexPath(): string {
  return join(indexDir(), 'sessions.json')
}

/** Lowercase, split on anything that is not a letter, digit or underscore. */
export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9_]+/)
    .filter(term => term.length > 1 && !STOP_WORDS.has(term))
}

/** Flatten a persisted session's messages into searchable text. */
export function sessionText(messages: Array<Record<string, unknown>>): string {
  const parts: string[] = []
  for (const message of messages) {
    const role = typeof message.role === 'string' ? message.role : 'unknown'
    const content = message.content
    if (typeof content === 'string') {
      parts.push(`${role}: ${content}`)
      continue
    }
    if (Array.isArray(content)) {
      for (const block of content) {
        if (block && typeof block === 'object') {
          const text = (block as Record<string, unknown>).text
          if (typeof text === 'string') parts.push(`${role}: ${text}`)
        }
      }
    }
  }
  return parts.join('\n')
}

async function readSessionMessages(path: string): Promise<Array<Record<string, unknown>>> {
  const raw = await readFile(path, 'utf-8')
  const parsed = JSON.parse(raw) as { messages?: Array<Record<string, unknown>> }
  return Array.isArray(parsed.messages) ? parsed.messages : []
}

/** Build (or refresh) the index from the sessions on disk. */
export async function buildIndex(options: { force?: boolean } = {}): Promise<{ documents: number; terms: number; rebuilt: boolean }> {
  await mkdir(indexDir(), { recursive: true })

  let existing: SearchIndex | null = null
  try {
    const raw = await readFile(indexPath(), 'utf-8')
    const parsed = JSON.parse(raw) as SearchIndex
    if (parsed.version === INDEX_VERSION) existing = parsed
  } catch {
    existing = null
  }

  const sessions = await listSessions()
  const index: SearchIndex = { version: INDEX_VERSION, builtAt: Date.now(), documents: {} }
  let rebuilt = false

  for (const session of sessions) {
    const cached = existing?.documents[session.id]
    if (cached && !options.force) {
      index.documents[session.id] = cached
      continue
    }

    const sessionPath = join(getCmdrDir(), 'sessions', `${session.id}.json`)
    try {
      const info = await stat(sessionPath)
      if (info.size > MAX_DOCUMENT_CHARS) continue
      const messages = await readSessionMessages(sessionPath)
      const text = sessionText(messages).slice(0, MAX_DOCUMENT_CHARS)
      const terms: Record<string, number> = {}
      const tokens = tokenize(text)
      for (const token of tokens) terms[token] = (terms[token] ?? 0) + 1
      index.documents[session.id] = {
        path: sessionPath,
        projectRoot: session.projectRoot,
        model: session.model,
        lastActivity: Date.parse(session.lastActivity) || 0,
        length: tokens.length,
        terms,
        text,
      }
      rebuilt = true
    } catch {
      continue
    }
  }

  await writeFile(indexPath(), JSON.stringify(index), 'utf-8')
  const termCount = new Set(Object.values(index.documents).flatMap(doc => Object.keys(doc.terms))).size
  return { documents: Object.keys(index.documents).length, terms: termCount, rebuilt }
}

async function loadIndex(): Promise<SearchIndex | null> {
  try {
    const parsed = JSON.parse(await readFile(indexPath(), 'utf-8')) as SearchIndex
    return parsed.version === INDEX_VERSION ? parsed : null
  } catch {
    return null
  }
}

/** Score documents against a query, best first. */
export function searchIndex(index: SearchIndex, query: string, limit = 10): SearchHit[] {
  const terms = Array.from(new Set(tokenize(query)))
  if (terms.length === 0) return []

  const documentIds = Object.keys(index.documents)
  const total = documentIds.length
  const averageLength =
    documentIds.reduce((sum, id) => sum + index.documents[id].length, 0) / Math.max(1, total)

  const hits: SearchHit[] = []
  const lowered = query.toLowerCase()

  for (const id of documentIds) {
    const doc = index.documents[id]
    let score = 0
    const matched: string[] = []

    for (const term of terms) {
      const frequency = doc.terms[term] ?? 0
      if (frequency === 0) continue
      matched.push(term)
      const containing = documentIds.filter(other => (index.documents[other].terms[term] ?? 0) > 0).length
      const idf = Math.log(1 + (total - containing + 0.5) / (containing + 0.5))
      const k1 = 1.5
      const b = 0.75
      const denominator = frequency + k1 * (1 - b + (b * doc.length) / Math.max(1, averageLength))
      score += idf * ((frequency * (k1 + 1)) / denominator)
    }

    if (score === 0) continue

    // Whole-phrase bonus: an exact match is a stronger signal than the terms.
    if (lowered.length > 3 && doc.text.toLowerCase().includes(lowered)) score *= 1.6
    // Every term present.
    if (matched.length === terms.length) score *= 1.3

    hits.push({
      sessionId: id,
      projectRoot: doc.projectRoot,
      model: doc.model,
      lastActivity: doc.lastActivity,
      score: Math.round(score * 1000) / 1000,
      excerpt: excerptFor(doc.text, terms),
      matchedTerms: matched,
    })
  }

  return hits.sort((a, b) => b.score - a.score).slice(0, limit)
}

/** The line around the first matched term, trimmed. */
export function excerptFor(text: string, terms: string[]): string {
  const lines = text.split('\n')
  const lowered = terms.map(term => term.toLowerCase())
  let bestIndex = -1
  let bestHits = 0

  lines.forEach((line, index) => {
    const lower = line.toLowerCase()
    const hits = lowered.filter(term => lower.includes(term)).length
    if (hits > bestHits) {
      bestHits = hits
      bestIndex = index
    }
  })

  const line = (bestIndex >= 0 ? lines[bestIndex] : lines[0] ?? '').trim()
  return line.length > 200 ? `${line.slice(0, 200)}…` : line
}

/** Build if needed, then search. */
export async function searchSessions(query: string, limit = 10): Promise<SearchHit[]> {
  const existing = await loadIndex()
  const index = existing ?? (await buildIndex(), await loadIndex())
  if (!index) return []
  return searchIndex(index, query, limit)
}
