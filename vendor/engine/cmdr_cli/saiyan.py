"""Super-Saiyan — cmdr's goal run, on the engine's own goal loop.

cmdr-owned file: it is not part of the upstream engine. See vendor/README.md in the cmdr repo
for how cmdr's changes to the vendored engine are kept and re-applied.

The engine already runs persistent goals (``/goal``): quality gates run after every turn, a judge
model decides whether the goal is met, and a turn budget is the backstop. Super-Saiyan is that
loop with cmdr's defaults, in one command:

    /saiyan <goal> [--verify <cmd>]... [--freeze <path>[,<path>]]... [--turns N]

* ``--verify`` adds a quality gate (it must exit 0 before the goal can complete). Each gate gets
  ``SAIYAN_GATE_RETRIES`` retries, so a red suite keeps driving the next turn until the budget —
  not three failures — ends the run.
* ``--freeze`` hashes paths when the gates are added; editing them fails the gate (no passing a
  test by rewriting it).
* ``--turns`` sets the budget; the default is the engine's goal budget (``goals.max_turns``).

Headless (``cmdr saiyan <goal> ...`` in a shell, for CI, cron or ssh): ``python -m cmdr_cli.saiyan``
runs a one-shot ``chat -q`` whose first turn is the goal; after that turn, ``continue_headless``
sets the same goal and gates on the session and keeps running turns until the goal manager
reports done, paused or out of budget. Exit code: 0 done, 2 not done (paused, budget, blocked),
1 failed. ``--resume <session>`` continues the goal of an earlier session.
"""

from __future__ import annotations

import json
import os
import re
import sys
from dataclasses import asdict, dataclass, field
from typing import Any, Callable, Optional

ENV = "CMDR_SAIYAN"
SAIYAN_GATE_RETRIES = 25

USAGE = ("Usage: /saiyan <goal> [--verify <command>]... [--freeze <path>[,<path>]]... [--turns N]\n"
         "  Sets a goal the agent works on until it is done; --verify commands must pass first.")


@dataclass
class SaiyanRequest:
    goal: str = ""
    verify: list[str] = field(default_factory=list)
    freeze: list[str] = field(default_factory=list)
    turns: Optional[int] = None
    resume: Optional[str] = None

    def to_json(self) -> str:
        return json.dumps(asdict(self))

    @classmethod
    def from_json(cls, raw: str) -> "SaiyanRequest":
        data = json.loads(raw)
        return cls(
            goal=str(data.get("goal") or ""),
            verify=[str(v) for v in data.get("verify") or []],
            freeze=[str(v) for v in data.get("freeze") or []],
            turns=int(data["turns"]) if data.get("turns") else None,
            resume=str(data["resume"]) if data.get("resume") else None,
        )


# A flag anywhere in the text, with a double-quoted, single-quoted or bare value.
_FLAG = re.compile(r"""(?:^|(?<=\s))--(verify|freeze|turns|resume)(?:=|\s+)(?:"((?:[^"\\]|\\.)*)"|'([^']*)'|(\S+))""")


def has_flags(arg: str) -> bool:
    """Whether goal text carries Super-Saiyan flags (``/goal x --verify y`` is a Super-Saiyan goal)."""
    return any(m.group(1) in {"verify", "freeze", "turns"} for m in _FLAG.finditer(arg or ""))


def _take(request: SaiyanRequest, name: str, value: str, *, whole: bool) -> None:
    """Apply one flag. ``whole``: the value was quoted (a ``--freeze`` list is not split)."""
    if name == "verify":
        if not value.strip():
            raise ValueError("--verify needs a command")
        request.verify.append(value.strip())
    elif name == "freeze":
        paths = [value] if whole else value.split(",")
        if not all(p.strip() for p in paths):
            raise ValueError("--freeze needs a path")
        request.freeze.extend(p.strip() for p in paths)
    elif name == "turns":
        if not value.strip().isdigit() or int(value) < 1:
            raise ValueError("--turns needs a positive number")
        request.turns = int(value)
    else:
        if not value.strip():
            raise ValueError("--resume needs a session id")
        request.resume = value.strip()


def _check(request: SaiyanRequest) -> SaiyanRequest:
    if request.freeze and not request.verify:
        raise ValueError("--freeze protects the files a --verify gate checks; add a --verify")
    return request


def parse(arg: str) -> SaiyanRequest:
    """Split ``/saiyan`` text into the goal and its flags. Raises ``ValueError``."""
    request = SaiyanRequest()

    def take(match: re.Match[str]) -> str:
        double, single, bare = match.group(2), match.group(3), match.group(4)
        value = double.replace('\\"', '"') if double is not None else single if single is not None else bare
        _take(request, match.group(1), value, whole=bare is None)
        return " "

    request.goal = " ".join(_FLAG.sub(take, arg or "").split())
    return _check(request)


_ARGV_FLAG = re.compile(r"--(verify|freeze|turns|resume)(?:=(.*))?", re.DOTALL)


def parse_argv(args: list[str]) -> SaiyanRequest:
    """The same, from a shell's already-split argv (``--verify "npm test"`` or ``--verify=npm test``)."""
    request = SaiyanRequest()
    words: list[str] = []
    i = 0
    while i < len(args):
        match = _ARGV_FLAG.fullmatch(args[i])
        if match is None:
            words.append(args[i])
            i += 1
            continue
        if match.group(2) is not None:
            value, i = match.group(2), i + 1
        else:
            if i + 1 >= len(args):
                raise ValueError(f"--{match.group(1)} needs a value")
            value, i = args[i + 1], i + 2
        _take(request, match.group(1), value, whole=True)
    request.goal = " ".join(" ".join(words).split())
    return _check(request)


def _apply(mgr, request: SaiyanRequest) -> tuple[Any, list[Any]]:
    """Set the goal and its gates on *mgr*; a gate that cannot be added clears the goal again."""
    from cmdr_cli import goals

    headline, contract = goals.parse_contract(request.goal)
    state = mgr.set(headline or request.goal, max_turns=request.turns,
                    contract=None if contract.is_empty() else contract)
    gates = []
    try:
        for command in request.verify:
            if request.freeze:
                gates.append(mgr.add_gate(command, max_retries=SAIYAN_GATE_RETRIES, freeze=list(request.freeze)))
            else:
                gates.append(mgr.add_gate(command, max_retries=SAIYAN_GATE_RETRIES))
    except Exception:
        mgr.clear()
        raise
    return state, gates


def describe(state, gates) -> str:
    lines = [f"⚡ Super-Saiyan — {state.goal}", f"  budget   {state.max_turns} turns"]
    for gate in gates:
        lines.append(f"  verify   $ {gate.command}  (must pass; {gate.max_retries} retries)")
        if getattr(gate, "frozen", None):
            lines.append(f"  frozen   {', '.join(gate.frozen)}  (editing these fails the gate)")
    lines.append("After each turn the gates run, then a judge model checks the goal. Cmdr keeps going "
                 "until it is done or the budget runs out. /goal status · /goal pause · /goal clear")
    return "\n".join(lines)


def dispatch(mgr, arg: str, *, authorize_gate: Callable[[], Optional[str]], last_user_message=None):
    """The ``/saiyan`` form of ``/goal`` (``/saiyan`` is an alias of ``/goal saiyan``)."""
    from cmdr_cli import goals
    from cmdr_cli.goal_command import GoalCommandResult

    try:
        request = parse(arg)
    except ValueError as exc:
        return GoalCommandResult(f"/saiyan: {exc}\n{USAGE}", error=True)
    if not request.goal:
        return GoalCommandResult(USAGE, error=True)
    # Gates run shell commands without a later approval: same authorization as /goal gate add.
    if request.verify and (denial := authorize_gate()):
        return GoalCommandResult(denial, error=True)
    state, gates = _apply(mgr, request)
    return GoalCommandResult(describe(state, gates), goals.goal_kick_prompt(state.goal, last_user_message),
                             kickoff=True)


# ── Headless ─────────────────────────────────────────────────────────────────


def requested() -> Optional[SaiyanRequest]:
    raw = os.environ.get(ENV)
    if not raw:
        return None
    try:
        return SaiyanRequest.from_json(raw)
    except (ValueError, TypeError, KeyError):
        return None


def continue_headless(cli, first_response: str, *, run_turn: Callable[[str], Any],
                      log: Callable[[str], None]) -> Optional[int]:
    """After the first turn of ``cmdr saiyan``: set the goal on this session and run turns until
    the goal manager stops. Returns the exit code, or None when no Super-Saiyan run was requested."""
    request = requested()
    if request is None:
        return None
    os.environ.pop(ENV, None)  # tool subprocesses must not inherit it
    mgr = cli._get_goal_manager()
    if mgr is None:
        log("⚡ Super-Saiyan: no session to attach the goal to")
        return 1

    if request.resume and mgr.has_goal():
        state = mgr.resume(max_turns=request.turns)
        log(f"⚡ Super-Saiyan — resuming: {state.goal} ({state.max_turns} more turns)")
    else:
        state, gates = _apply(mgr, request)  # the user typed it in their own shell: authorized
        log(describe(state, gates))

    response = first_response or ""
    while True:
        decision = mgr.evaluate_after_turn(response, user_initiated=False)
        if decision.get("message"):
            log(decision["message"])
        prompt = decision.get("continuation_prompt")
        if not (decision.get("should_continue") and prompt):
            break
        result = run_turn(prompt)
        if isinstance(result, dict):
            response = result.get("response", "") or ""
            if result.get("failed"):
                log(f"⚡ Super-Saiyan: the turn failed ({result.get('failure_reason') or 'unknown reason'})")
                return 1
        else:
            response = str(result or "")

    final = mgr.state
    status = getattr(final, "status", None) or decision.get("status")
    used = f"{final.turns_used}/{final.max_turns} turns" if final is not None else ""
    if status == "done":
        log(f"⚡ Super-Saiyan: DONE · {used}")
        return 0
    reason = getattr(final, "paused_reason", None) or decision.get("reason") or status
    log(f"⚡ Super-Saiyan: stopped ({reason}) · {used} · session {cli.session_id}\n"
        f"   continue with: cmdr saiyan --resume {cli.session_id}")
    return 2


def quiet_turn(cli) -> Callable[[str], dict]:
    """A ``-Q`` follow-up turn (final answer only), as the engine's kanban goal loop runs one."""

    def run(prompt: str) -> dict:
        from cli import _sync_cli_session_id_from_agent

        result = cli.agent.run_conversation(user_message=prompt, conversation_history=cli.conversation_history)
        _sync_cli_session_id_from_agent(cli)
        response = result.get("final_response", "") if isinstance(result, dict) else str(result)
        if response:
            print(response)
        return {
            "response": response or "",
            "failed": result.get("failed", False) if isinstance(result, dict) else False,
            "failure_reason": result.get("failure_reason") if isinstance(result, dict) else None,
        }

    return run


def main(argv: Optional[list[str]] = None) -> int:
    """``cmdr saiyan <goal> [--verify ...] [--freeze ...] [--turns N] [--resume SESSION] [-- <chat flags>]``"""
    args = list(sys.argv[1:] if argv is None else argv)
    passthrough: list[str] = []
    if "--" in args:
        index = args.index("--")
        args, passthrough = args[:index], args[index + 1:]
    if not args or args[0] in {"-h", "--help", "help"}:
        print("cmdr saiyan <goal> [--verify <cmd>]... [--freeze <path>]... [--turns N] [--resume SESSION]"
              " [-- <chat flags, e.g. -m MODEL --provider NAME>]\n"
              "Runs the goal until it is done. Exit code: 0 done, 2 not done, 1 failed.")
        return 0 if args else 2
    try:
        request = parse_argv(args)
    except ValueError as exc:
        print(f"cmdr saiyan: {exc}", file=sys.stderr)
        return 2
    if not request.goal and not request.resume:
        print("cmdr saiyan: give a goal, or --resume SESSION", file=sys.stderr)
        return 2

    os.environ[ENV] = request.to_json()
    first = request.goal or "Continue working on the goal."
    chat = ["chat", "-q", first, "--oneshot", *(["--resume", request.resume] if request.resume else []), *passthrough]
    from cmdr_cli.main import main as engine_main

    sys.argv = ["cmdr", *chat]
    result = engine_main()
    return int(result) if isinstance(result, int) else 0


if __name__ == "__main__":
    raise SystemExit(main())
