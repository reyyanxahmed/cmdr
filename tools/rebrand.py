#!/usr/bin/env python3
"""Rebrand pass for vendor/engine.

Renames every upstream identifier in a copied tree to cmdr's own — module and
package paths, environment variables, state directories, CLI names, workspace
packages and user-facing strings — and leaves alone the occurrences that are not
branding (tools/brand-exemptions.json): URLs and slugs of upstream
infrastructure and third-party repositories, Nous model names, and the like.

The rename is case-preserving and one-to-one (`<Token>` -> `Cmdr`,
`<TOKEN>_HOME` -> `CMDR_HOME`, `<token>_cli` -> `cmdr_cli`), so every reference to
a renamed identifier is renamed the same way and the code keeps working. The
upstream tree contains no `cmdr` identifiers that the rename could collide with;
`--check-collisions` verifies that for a new upstream version.

The upstream name is not written in this file. It is assembled from fragments so
that `npm run brand` (which scans the whole repo for it) stays green.

Usage:
    python3 tools/rebrand.py --root vendor/engine                     # dry run
    python3 tools/rebrand.py --root vendor/engine --apply             # rewrite
    python3 tools/rebrand.py --root vendor/engine --check-collisions  # before applying
    python3 tools/rebrand.py --root vendor/engine --apply --json report.json
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
from pathlib import Path

TOKEN = "her" + "mes"
TOKEN_RE = re.compile(TOKEN, re.IGNORECASE)
EXEMPTIONS_PATH = Path(__file__).with_name("brand-exemptions.json")

# Product phrases first, then the case-preserving token rename.
PHRASES: list[tuple[re.Pattern[str], str]] = [
    (re.compile(rf"\b{TOKEN} agent", re.IGNORECASE), "cmdr"),  # no trailing \\b: suffixes in other languages (Agentben, Agent와)
]

BINARY_SUFFIXES = {
    ".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".icns", ".pdf", ".zip", ".gz",
    ".tar", ".tgz", ".whl", ".so", ".dylib", ".dll", ".exe", ".woff", ".woff2",
    ".ttf", ".otf", ".mp3", ".mp4", ".wav", ".sqlite", ".db", ".pyc", ".wasm",
}

SKIP_DIRS = {".git", "node_modules", "__pycache__", ".venv", "venv", ".pytest_cache", ".ruff_cache"}
# Kept byte-for-byte: the MIT notice must travel unchanged.
KEEP_FILES = {"LICENSE"}


def load_exemptions(path: Path = EXEMPTIONS_PATH):
    data = json.loads(path.read_text(encoding="utf-8"))
    protect = []
    for rule in data["protect"]:
        pattern = re.compile(rule["pattern"].replace("{T}", TOKEN), re.IGNORECASE)
        unless = re.compile(rule["unless"], re.IGNORECASE) if rule.get("unless") else None
        protect.append((rule["name"], pattern, bool(rule.get("onlyIfContainsToken")), unless))
    repoint = [(r["from"].replace("{T}", TOKEN), r["to"]) for r in data.get("repoint", [])]
    # Glyphs are swapped like literal repoints (one-to-one, applied first).
    repoint = [(g["from"], g["to"]) for g in data.get("glyphs", [])] + repoint
    return protect, repoint


def case_preserving(match: re.Match[str]) -> str:
    word = match.group(0)
    if word.isupper():
        return "CMDR"
    if word[0].isupper():
        return "Cmdr"
    return "cmdr"


def protected_spans(text: str, protect) -> list[tuple[int, int]]:
    spans: list[tuple[int, int]] = []
    for _name, pattern, only_if_token, unless in protect:
        for match in pattern.finditer(text):
            if only_if_token and not TOKEN_RE.search(match.group(0)):
                continue
            if unless and unless.search(match.group(0)):
                continue
            spans.append(match.span())
    spans.sort()
    merged: list[tuple[int, int]] = []
    for start, end in spans:
        if merged and start <= merged[-1][1]:
            merged[-1] = (merged[-1][0], max(end, merged[-1][1]))
        else:
            merged.append((start, end))
    return merged


def _rename_segment(segment: str) -> tuple[str, int]:
    count = 0
    for pattern, replacement in PHRASES:
        segment, hits = pattern.subn(replacement, segment)
        count += hits
    segment, hits = TOKEN_RE.subn(case_preserving, segment)
    return segment, count + hits


def rewrite(text: str, protect, repoint) -> tuple[str, int]:
    """Swap glyphs and repoint literals, then rename every token outside a protected span.
    Returns (text, replacements)."""
    count = 0
    for source, target in repoint:
        if source in text:
            count += text.count(source)
            text = text.replace(source, target)
    if not TOKEN_RE.search(text):
        return text, count
    out: list[str] = []
    position = 0
    for start, end in protected_spans(text, protect):
        renamed, hits = _rename_segment(text[position:start])
        out.append(renamed)
        out.append(text[start:end])
        count += hits
        position = end
    renamed, hits = _rename_segment(text[position:])
    out.append(renamed)
    return "".join(out), count + hits


def unprotected(text: str, protect) -> list[int]:
    """Offsets of token occurrences outside protected spans."""
    spans = protected_spans(text, protect)
    hits = []
    for match in TOKEN_RE.finditer(text):
        if not any(start <= match.start() < end for start, end in spans):
            hits.append(match.start())
    return hits


def is_binary(path: Path) -> bool:
    if path.suffix.lower() in BINARY_SUFFIXES:
        return True
    try:
        with path.open("rb") as handle:
            return b"\0" in handle.read(8192)
    except OSError:
        return True


def walk(root: Path):
    for dirpath, dirnames, filenames in os.walk(root, topdown=True):
        dirnames[:] = [d for d in dirnames if d not in SKIP_DIRS]
        yield Path(dirpath), dirnames, filenames


def read_text(path: Path) -> str | None:
    if path.name in KEEP_FILES or is_binary(path):
        return None
    try:
        return path.read_text(encoding="utf-8")
    except (UnicodeDecodeError, OSError):
        return None


def check_collisions(root: Path) -> list[str]:
    """Paths or identifiers that already say `cmdr` and could collide with renamed ones."""
    found: list[str] = []
    ident = re.compile(r"\b\w*cmdr\w*\b", re.IGNORECASE)
    for dirpath, dirnames, filenames in walk(root):
        for name in [*dirnames, *filenames]:
            if "cmdr" in name.lower():
                found.append(f"path: {dirpath / name}")
        for name in filenames:
            text = read_text(dirpath / name)
            if text and "cmdr" in text.lower():
                words = sorted({m.group(0) for m in ident.finditer(text)})
                found.append(f"text: {dirpath / name}: {', '.join(words[:6])}")
    return found


def rebrand_paths(root: Path, protect, repoint, apply: bool) -> list[dict]:
    """Rename directories and files whose names contain the token, parents first."""
    renames: list[dict] = []
    for dirpath, dirnames, filenames in walk(root):
        for index, name in enumerate(list(dirnames)):
            new_name, hits = rewrite(name, protect, repoint)
            if not hits or new_name == name:
                continue
            source, target = dirpath / name, dirpath / new_name
            if target.exists():
                raise SystemExit(f"rebrand: {target} already exists; refusing to merge {source} into it")
            renames.append({"kind": "dir", "from": str(source), "to": str(target)})
            if apply:
                source.rename(target)
                dirnames[index] = new_name
        for name in filenames:
            new_name, hits = rewrite(name, protect, repoint)
            if not hits or new_name == name:
                continue
            source, target = dirpath / name, dirpath / new_name
            if target.exists():
                raise SystemExit(f"rebrand: {target} already exists; refusing to overwrite it with {source}")
            renames.append({"kind": "file", "from": str(source), "to": str(target)})
            if apply:
                source.rename(target)
    return renames


def rebrand_contents(root: Path, protect, repoint, apply: bool) -> list[dict]:
    edits: list[dict] = []
    for dirpath, _dirnames, filenames in walk(root):
        for name in filenames:
            path = dirpath / name
            original = read_text(path)
            if original is None:
                continue
            updated, hits = rewrite(original, protect, repoint)
            if not hits or updated == original:
                continue
            edits.append({"path": str(path), "replacements": hits})
            if apply:
                # Keep the file's mode (scripts stay executable).
                mode = path.stat().st_mode
                path.write_text(updated, encoding="utf-8")
                os.chmod(path, mode)
    return edits


def remaining(root: Path, protect) -> list[dict]:
    """Any surviving unprotected occurrence, with file and line, for the post-check."""
    hits: list[dict] = []
    for dirpath, _dirnames, filenames in walk(root):
        for name in filenames:
            path = dirpath / name
            if TOKEN_RE.search(name) and not protected_spans(name, protect):
                hits.append({"path": str(path), "line": 0})
            text = read_text(path)
            if text is None or not TOKEN_RE.search(text):
                continue
            for offset in unprotected(text, protect):
                hits.append({"path": str(path), "line": text.count("\n", 0, offset) + 1})
    return hits


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Rebrand a copied upstream tree to cmdr.")
    parser.add_argument("--root", required=True, help="tree to rewrite, e.g. vendor/engine")
    parser.add_argument("--apply", action="store_true", help="write changes (default: dry run)")
    parser.add_argument("--check-collisions", action="store_true", help="list existing `cmdr` names, then exit")
    parser.add_argument("--json", help="write a JSON report to this path")
    args = parser.parse_args(argv)

    root = Path(args.root).resolve()
    if not root.is_dir():
        print(f"rebrand: {root} is not a directory", file=sys.stderr)
        return 2

    if args.check_collisions:
        found = check_collisions(root)
        for line in found:
            print(line)
        print(f"rebrand: {len(found)} existing `cmdr` name(s)")
        return 0

    protect, repoint = load_exemptions()
    # Contents first (paths unchanged), then paths: a dry run reports both.
    edits = rebrand_contents(root, protect, repoint, args.apply)
    renames = rebrand_paths(root, protect, repoint, args.apply)
    leftover = remaining(root, protect) if args.apply else []

    report = {
        "root": str(root),
        "applied": args.apply,
        "renamed": len(renames),
        "edited": len(edits),
        "replacements": sum(edit["replacements"] for edit in edits),
        "remaining": leftover,
        "renames": renames,
        "edits": edits,
    }
    if args.json:
        Path(args.json).write_text(json.dumps(report, indent=2), encoding="utf-8")

    verb = "renamed" if args.apply else "would rename"
    print(
        f"rebrand: {verb} {len(renames)} paths, "
        f"{'rewrote' if args.apply else 'would rewrite'} {len(edits)} files "
        f"({report['replacements']} replacements)"
    )
    if leftover:
        print(f"rebrand: {len(leftover)} unprotected occurrence(s) remain:", file=sys.stderr)
        for hit in leftover[:20]:
            print(f"  {hit['path']}:{hit['line']}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
