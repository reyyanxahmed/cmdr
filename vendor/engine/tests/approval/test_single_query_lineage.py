"""A `cmdr chat -q` that a Cmdr turn ran is that turn's request, not a person's (#163453 follow-up).

The terminal tool stamps every command it runs; the `-q` CLI it starts tells the gateway so
(``cmdr_launched``), and the admitted turn then refuses a remote repository write under
``approvals.single_query_mode: deny`` the way the Kanban wake that ran it would. A person's own
`-q` sends no flag and still merges and pushes as before.
"""
import json
from pathlib import Path
import subprocess
import sys

import pytest

from approval import context as approval_context
from approval.gate import check_all_command_guards
from tests.gateway.test_finite_unattended_wire_grant import _native, _rpc
from tests.gateway.test_session_follow_profile_config import _owner

pytestmark = pytest.mark.usefixtures('authority_cwd_in_tmp')  # symbolic profile_id: a relative home


@pytest.mark.asyncio
async def test_a_chat_q_a_cmdr_turn_ran_cannot_push_main_but_a_persons_own_can(monkeypatch):
    from gateway import run
    from gateway.session_authority import admission_row
    from gateway.session_contract import SessionRef
    from gateway.session_finite import execute_finite_admission
    from cmdr_constants import get_cmdr_home
    for name in ('CMDR_CRON_SESSION', 'CMDR_GATEWAY_SESSION', 'CMDR_EXEC_ASK', 'CMDR_SESSION_PLATFORM',
                 'CMDR_YOLO_MODE', 'CMDR_SINGLE_QUERY_SESSION'):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setattr(approval_context, '_get_approval_mode', lambda: 'manual')
    monkeypatch.setattr(approval_context, '_get_single_query_approval_mode', lambda: 'deny')
    home = get_cmdr_home()
    home.mkdir(parents=True, exist_ok=True)
    monkeypatch.setattr(run, '_cmdr_home', home)
    (home / 'config.yaml').write_text(json.dumps({'model': {'provider': 'custom', 'default': 'm',
                                                            'base_url': 'http://127.0.0.1:1/v1'}}))
    store, _runner, authority, dashboard = _owner(home)
    monkeypatch.setattr(authority, '_schedule', lambda ref: None)
    cli = _native(authority, 'me')
    verdicts = {}

    async def execute(_authority, _ref, row):
        verdicts[row['request_id']] = [check_all_command_guards(command, 'local')['approved']
                                       for command in ('git push origin main', 'gh pr merge 5 --squash')]

    monkeypatch.setattr('gateway.session_ingress.execute_admission', execute)
    try:
        created = await _rpc(cli, 'session.create', request_id='s', source='oneshot', cwd=str(home), toolsets=[])
        sid = created['result']['session_id']
        for request_id, flags in (('person', {}), ('launched', {'cmdr_launched': True})):
            accepted = await _rpc(cli, 'prompt.submit', session_id=sid, input_id=request_id, text='merge PR 5',
                                  finite=True, **flags)
            assert accepted['result']['status'] == 'queued', accepted
        # The flag only takes trust away: `false` is its absence, and nothing sent with it asks for more.
        accepted = await _rpc(cli, 'prompt.submit', session_id=sid, input_id='false', text='merge PR 5', finite=True,
                              cmdr_launched=False)
        assert accepted['result']['status'] == 'queued', accepted
        for request_id, flags in (('string', {'finite': True, 'cmdr_launched': 'no'}),
                                  ('attended', {'cmdr_launched': True})):
            refused = await _rpc(cli, 'prompt.submit', session_id=sid, input_id=request_id, text='x', **flags)
            assert refused.get('error', {}).get('message') == 'invalid_params', (request_id, refused)
        for record in authority.persistence.admissions.list(session_id=sid):
            row = admission_row(record)
            await execute_finite_admission(authority, SessionRef(authority.profile_id, sid), row)
        assert verdicts == {'person': [True, True], 'false': [True, True], 'launched': [False, False]}
    finally:
        await cli.close()
        await dashboard.close()
        store.close_all_db_handles()


@pytest.mark.platforms('posix')  # a bash parent
def test_only_the_processs_own_env_decides_never_an_ancestor():
    """A terminal command's `-q` is Cmdr-launched; a process without the stamp is a person's own,
    even when a Cmdr-stamped process is its parent (a person's shell in a Cmdr-started tmux)."""
    from terminal_backends.local import _make_run_env
    probe = 'from agent.turn_lineage import launched_by_cmdr_turn; print(launched_by_cmdr_turn())'
    command = (f'{sys.executable} -c "{probe}"; '
               f'env -u CMDR_TURN_LINEAGE -u CMDR_DELEGATED_CHILD_CONTEXT -u CMDR_KANBAN_TASK '
               f'{sys.executable} -c "{probe}"')
    out = subprocess.run(['bash', '-c', command], env=_make_run_env({}), capture_output=True, text=True,
                         check=False, timeout=60, cwd=Path(__file__).resolve().parents[2])
    assert out.stdout.split() == ['True', 'False'], out.stderr
