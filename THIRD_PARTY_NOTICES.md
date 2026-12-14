# Third-party notices

cmdr's v4 engine is vendored from an MIT-licensed upstream project. That licence
requires the copyright notice and permission text below to travel with the code;
they are reproduced verbatim in this file and kept with the vendored tree.

Everything else in this repository — the CLI, the terminal UI, the runtime, the
desktop shell, the documentation — is cmdr's own.

## Vendored engine (vendor/engine)

Portions of the code under `vendor/engine` are derived from the MIT-licensed
project whose licence is reproduced below. Only the module layout, environment
variable names, directory paths and user-facing strings were renamed, to keep one
brand across the distribution; the licence terms are unchanged.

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
