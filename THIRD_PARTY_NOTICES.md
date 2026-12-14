# Third-party notices

cmdr runs on an engine vendored from an MIT-licensed upstream project (`vendor/engine`, at the
release pinned in `parity/pin.json`). That licence requires the copyright notice and permission
text below to travel with the code; they are reproduced verbatim here, and the upstream licence
files inside `vendor/engine` are kept byte for byte.

## Vendored engine (vendor/engine)

The code under `vendor/engine` is derived from the MIT-licensed project whose licence is
reproduced below. cmdr renamed module and package names, environment variables, directory paths
and user-facing strings to keep one name across the distribution (`tools/rebrand.py`), and applies
the changes listed in `vendor/README.md` (`vendor/patches/`). Links to the upstream project's
infrastructure, third-party repositories and model names keep their original names. The licence
terms are unchanged.

Everything else in this repository — the launcher, the build and vendoring tools, cmdr's patches,
the documentation — is cmdr's own.

```
MIT License

Copyright (c) 2025 Nous Research

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

The same text is kept at `vendor/engine/LICENSE`.

### Fork credentials notice

The upstream licence states that forks and redistributions need their own Google
Cloud OAuth client and must not reuse the original publisher's client ID. cmdr
follows this: `src/providers/oauth/` registers cmdr's own client, and no upstream
client credential is embedded anywhere in this repository.

## Model identifiers

`src/llm/model-registry.ts` lists tags published on the model registry, including
`hermes3` and `hermes3:8b`. They are third-party model names, not branding, and
are matched against the identifiers the inference server reports.

## Updating this file

If a new vendored component is added, add its licence here and to
`tools/brand-allowlist.json` with a reason. `npm run brand` fails on a missing
or unexplained entry.
