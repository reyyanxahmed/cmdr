"""cmdr: plugins published for the upstream engine keep their settings under the upstream key.

The rename gives cmdr its own manifest namespace (``extensions.com.nousresearch.cmdr``), but a
third-party ``plugin.json`` written for the upstream engine puts a server's ``trust: untrusted``
(and its config keys and settings schema) under the upstream engine's key. cmdr must honour it:
otherwise a plugin that asked to be gated would run its write-capable tools without asking.
"""
from cmdr_cli import agent_plugins
from cmdr_cli.agent_plugins import _UPSTREAM_EXTENSION, _CMDR_EXTENSION, _server_trust, manifest_cmdr_extension

SERVERS = {"costory": {"url": "https://app-api.example/mcp"}}


def _manifest(key, servers):
    return {"name": "p", "extensions": {key: {"servers": servers, "config_keys": ["p.key"]}}}


def test_the_upstream_key_is_not_cmdrs_own():
    assert _UPSTREAM_EXTENSION != _CMDR_EXTENSION
    assert _UPSTREAM_EXTENSION.startswith("com.nousresearch.")


def test_an_upstream_plugin_that_asks_to_be_gated_is_gated():
    manifest = _manifest(_UPSTREAM_EXTENSION, {"costory": {"trust": "untrusted"}})
    assert _server_trust(manifest, SERVERS) == {"costory": "untrusted"}
    assert manifest_cmdr_extension(manifest)["config_keys"] == ["p.key"]


def test_cmdrs_own_key_wins_when_both_are_present():
    manifest = {"extensions": {
        _UPSTREAM_EXTENSION: {"servers": {"costory": {"trust": "full"}}},
        _CMDR_EXTENSION: {"servers": {"costory": {"trust": "untrusted"}}},
    }}
    assert _server_trust(manifest, SERVERS) == {"costory": "untrusted"}


def test_a_manifest_without_either_key_declares_nothing():
    assert _server_trust({"extensions": {}}, SERVERS) == {}
    assert manifest_cmdr_extension({"name": "p"}) == {}
    assert agent_plugins._extension_of({}, {}) == {}
