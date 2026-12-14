export function logError(error: unknown): void {
  if (!process.env.CMDR_INK_DEBUG_ERRORS) {
    return
  }

  console.error(error)
}
