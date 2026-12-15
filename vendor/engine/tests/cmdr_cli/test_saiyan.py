"""Super-Saiyan (cmdr_cli/saiyan.py): /saiyan on the engine's goal loop, and the headless run.

cmdr-owned test file: not part of the upstream engine.
"""

import json
from types import SimpleNamespace
from unittest.mock import patch

import pytest

from cmdr_cli import saiyan
from cmdr_cli.goal_command import dispatch_goal_command
from cmdr_cli.goals.manager import DEFAULT_GATE_MAX_RETRIES, GoalManager

DONE = ("done", "all good", False, None, False)
CONTINUE = ("continue", "not yet", False, None, False)


def _allow():
    return None


# ── parsing ───────────────────────────────────────────────────────────


def test_parse_goal_and_flags_anywhere():
    r = saiyan.parse('make CI green --verify "npm test" --turns 40 --verify=\'npm run lint\'')
    assert r.goal == "make CI green"
    assert r.verify == ["npm test", "npm run lint"]
    assert r.turns == 40


def test_parse_freeze_lists_and_quoted_paths():
    r = saiyan.parse("fix it --verify pytest --freeze tests/a.py,tests/b.py --freeze \"tests/with space.py\"")
    assert r.freeze == ["tests/a.py", "tests/b.py", "tests/with space.py"]


@pytest.mark.parametrize("text, message", [
    ("x --turns 0", "positive"),
    ("x --turns many", "positive"),
    ("x --freeze tests/a.py", "add a --verify"),
    ('x --verify ""', "needs a command"),
])
def test_parse_rejects_bad_flags(text, message):
    with pytest.raises(ValueError, match=message):
        saiyan.parse(text)


def test_parse_argv_keeps_each_shell_word_whole():
    r = saiyan.parse_argv(["ship", "the", "release", "--verify", "npm test && npm run build",
                           "--verify=pytest -q", "--resume", "sess-1"])
    assert r.goal == "ship the release"
    assert r.verify == ["npm test && npm run build", "pytest -q"]
    assert r.resume == "sess-1"
    with pytest.raises(ValueError, match="needs a value"):
        saiyan.parse_argv(["x", "--verify"])


def test_request_survives_the_environment_round_trip():
    r = saiyan.SaiyanRequest(goal="g", verify=["true"], freeze=["a"], turns=7, resume=None)
    assert saiyan.SaiyanRequest.from_json(r.to_json()) == r


# ── /saiyan through the engine's /goal dispatcher ─────────────────────


def test_saiyan_is_an_alias_of_goal_not_a_retired_name():
    from cmdr_cli.commands import resolve_command, retired_command

    resolved = resolve_command("saiyan")
    assert resolved is not None and resolved.name == "goal"
    assert retired_command("saiyan") is None


def test_goal_text_with_saiyan_flags_is_a_saiyan_goal():
    mgr = GoalManager(session_id="saiyan-via-goal-sid")
    result = dispatch_goal_command(mgr, 'fix it --verify "true"', authorize_gate=_allow)
    assert not result.error and "Super-Saiyan" in result.output
    assert mgr.state.goal == "fix it" and [g.command for g in mgr.state.gates] == ["true"]


def test_plain_goal_text_is_untouched():
    mgr = GoalManager(session_id="saiyan-plain-goal-sid")
    result = dispatch_goal_command(mgr, "write the release notes", authorize_gate=_allow)
    assert not result.error and "Super-Saiyan" not in result.output
    assert mgr.state.goal == "write the release notes" and mgr.state.gates == []


def test_saiyan_sets_goal_and_persistent_gates_and_kicks_off():
    mgr = GoalManager(session_id="saiyan-set-sid")
    result = dispatch_goal_command(mgr, 'saiyan make the tests pass --verify "true" --turns 30',
                                   authorize_gate=_allow)
    assert not result.error
    assert result.kickoff and result.prompt == "make the tests pass"
    assert "⚡ Super-Saiyan — make the tests pass" in result.output
    state = GoalManager(session_id="saiyan-set-sid").state  # persisted
    assert state.goal == "make the tests pass" and state.max_turns == 30
    assert [g.command for g in state.gates] == ["true"]
    assert state.gates[0].max_retries == saiyan.SAIYAN_GATE_RETRIES > DEFAULT_GATE_MAX_RETRIES


def test_saiyan_gates_need_the_same_authorization_as_goal_gate_add():
    mgr = GoalManager(session_id="saiyan-deny-sid")
    result = dispatch_goal_command(mgr, "saiyan x --verify true", authorize_gate=lambda: "gates need an admin")
    assert result.error and result.output == "gates need an admin"
    assert not mgr.has_goal()


def test_saiyan_without_verify_needs_no_authorization():
    mgr = GoalManager(session_id="saiyan-noverify-sid")
    result = dispatch_goal_command(mgr, "saiyan write the docs", authorize_gate=lambda: "denied")
    assert not result.error and mgr.has_goal()


def test_saiyan_usage_errors_do_not_set_a_goal():
    mgr = GoalManager(session_id="saiyan-usage-sid")
    assert dispatch_goal_command(mgr, "saiyan", authorize_gate=_allow).error
    assert dispatch_goal_command(mgr, "saiyan x --turns 0", authorize_gate=_allow).error
    assert not mgr.has_goal()


def test_a_gate_that_cannot_be_added_clears_the_goal(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    mgr = GoalManager(session_id="saiyan-rollback-sid")
    with pytest.raises(ValueError):
        saiyan._apply(mgr, saiyan.parse("x --verify true --freeze does/not/exist.py"))
    assert not mgr.has_goal()


def test_a_failing_gate_keeps_driving_turns_past_three_failures():
    mgr = GoalManager(session_id="saiyan-retries-sid")
    saiyan._apply(mgr, saiyan.parse("x --verify false --turns 50"))
    with patch("cmdr_cli.goals.manager.judge_goal") as judge:
        for _ in range(DEFAULT_GATE_MAX_RETRIES + 3):
            decision = mgr.evaluate_after_turn("tried")
            assert decision["should_continue"], decision
    judge.assert_not_called()  # a red gate short-circuits the judge
    assert mgr.state.status == "active"


# ── headless ──────────────────────────────────────────────────────────


def _cli(session_id):
    mgr = GoalManager(session_id=session_id)
    return SimpleNamespace(session_id=session_id, _get_goal_manager=lambda: mgr), mgr


def test_continue_headless_does_nothing_unless_requested(monkeypatch):
    monkeypatch.delenv(saiyan.ENV, raising=False)
    cli, _ = _cli("headless-none-sid")
    assert saiyan.continue_headless(cli, "", run_turn=lambda p: "", log=lambda m: None) is None


def test_continue_headless_runs_until_done(monkeypatch, tmp_path):
    marker = tmp_path / "fixed"
    request = saiyan.SaiyanRequest(goal="fix it", verify=[f"test -f {marker}"], turns=10)
    monkeypatch.setenv(saiyan.ENV, request.to_json())
    cli, mgr = _cli("headless-done-sid")
    prompts, logs = [], []

    def run_turn(prompt):
        prompts.append(prompt)
        if len(prompts) == 2:
            marker.write_text("ok")  # the agent fixes it on its second follow-up
        return {"response": "worked on it", "failed": False}

    with patch("cmdr_cli.goals.manager.judge_goal", return_value=DONE):
        code = saiyan.continue_headless(cli, "first answer", run_turn=run_turn, log=logs.append)
    assert code == 0
    assert len(prompts) == 2  # gate red after turn 1 and 2, green after turn 3
    assert mgr.state.status == "done"
    assert any("DONE" in line for line in logs)
    assert saiyan.ENV not in __import__("os").environ  # not inherited by tool subprocesses


def test_continue_headless_stops_at_the_budget_and_says_how_to_resume(monkeypatch):
    monkeypatch.setenv(saiyan.ENV, saiyan.SaiyanRequest(goal="endless", turns=3).to_json())
    cli, mgr = _cli("headless-budget-sid")
    logs = []
    with patch("cmdr_cli.goals.manager.judge_goal", return_value=CONTINUE):
        code = saiyan.continue_headless(cli, "a", run_turn=lambda p: "b", log=logs.append)
    assert code == 2
    assert mgr.state.status == "paused"
    assert "cmdr saiyan --resume headless-budget-sid" in logs[-1]


def test_continue_headless_reports_a_failed_turn(monkeypatch):
    monkeypatch.setenv(saiyan.ENV, saiyan.SaiyanRequest(goal="g", turns=5).to_json())
    cli, _ = _cli("headless-failed-sid")
    with patch("cmdr_cli.goals.manager.judge_goal", return_value=CONTINUE):
        code = saiyan.continue_headless(cli, "a", run_turn=lambda p: {"response": "", "failed": True,
                                                                      "failure_reason": "quota"},
                                        log=lambda m: None)
    assert code == 1


def test_continue_headless_resumes_an_earlier_goal(monkeypatch):
    sid = "headless-resume-sid"
    first = GoalManager(session_id=sid, default_max_turns=2)
    first.set("long job")
    with patch("cmdr_cli.goals.manager.judge_goal", return_value=CONTINUE):
        first.evaluate_after_turn("x")
        first.evaluate_after_turn("x")
    assert first.state.status == "paused"

    monkeypatch.setenv(saiyan.ENV, saiyan.SaiyanRequest(resume=sid, turns=4).to_json())
    cli, mgr = _cli(sid)
    with patch("cmdr_cli.goals.manager.judge_goal", return_value=DONE):
        code = saiyan.continue_headless(cli, "picked it up", run_turn=lambda p: "", log=lambda m: None)
    assert code == 0 and mgr.state.goal == "long job" and mgr.state.status == "done"


def test_main_runs_a_one_shot_chat_with_the_request_in_the_environment(monkeypatch):
    seen = {}

    def fake_engine_main():
        import os
        import sys
        seen["argv"] = list(sys.argv)
        seen["request"] = json.loads(os.environ[saiyan.ENV])
        return 0

    monkeypatch.setattr("cmdr_cli.main.main", fake_engine_main)
    assert saiyan.main(["make", "it", "green", "--verify", "npm test", "--", "-m", "gpt-5"]) == 0
    assert seen["argv"] == ["cmdr", "chat", "-q", "make it green", "--oneshot", "-m", "gpt-5"]
    assert seen["request"]["verify"] == ["npm test"]
    assert saiyan.main([]) == 2
