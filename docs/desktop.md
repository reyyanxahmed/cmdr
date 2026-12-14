# Desktop

[← Back to README](../README.md)

`cmdr serve` is the desktop surface: one page at `/`, a health check, the model
list and the streaming chat. The Electron shell in `desktop/` loads the same page
once `/health` answers.

## Approvals, with the diff

The terminal asks in the terminal. Started with `--approvals remote`, a tool that
needs approval is held instead of auto-allowed:

1. the server computes the change the tool would make (`src/server/diff-preview.ts`),
2. the card at `/` shows the tool, the input and the diff,
3. Allow, Always or Deny posts `/v1/approvals/<id>`, and the held tool call
   continues with that answer; **Always** also records the tool in settings.

A seven-argument call needs seven arguments, even in the terminal:

```bash
cmdr serve --approvals remote
```

- A request that is never answered is denied when the server stops, never allowed.
- A diff that would not apply says so on the card (`the block does not appear...`),
  rather than showing a change that cannot happen.
- Secrets in the tool input are masked before the card sees them.

## The graphics

`/assets/cmdr-*.svg` serves the banner, the mark and the favicon; the header uses
the mark and the tab uses the favicon. They are generated from the terminal
banner — see [Brand](brand.md).

## Auto-update

`desktop/updater.cjs` turns on `electron-updater` only when the app is packaged:

- a packaged stable build checks the stable channel; a `-beta` build checks beta;
- a check runs at most every six hours, and an error is logged, not fatal;
- a development run is refused: it has no feed, no signature and no business
  replacing its own code.

The feed URL, the publish step and the signing are the release operator's; the
update does not invent them, and an unsigned build is refused by the OS. The feed
is the generic one in `desktop/package.json`, pointing at the release assets for
this repository, and `electron-updater` is the shell's only runtime dependency:

```bash
cd desktop && npm install        # electron, electron-builder, electron-updater
```

## What is not built here

Electron cannot be downloaded or signed in this environment, so the page and the
shell are written and the shell parses, but no dmg or exe is produced. The
browser surface is what runs today.

---

**Next:** [Editors →](acp.md)
