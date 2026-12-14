"""Tests for the /version slash command."""

from unittest.mock import patch

from cli import CmdrCLI






def test_process_command_version_prints_version_info():
    cli_obj = CmdrCLI.__new__(CmdrCLI)

    with patch("cmdr_cli.main._print_version_info") as mock_print:
        assert cli_obj.process_command("/version") is True

    mock_print.assert_called_once_with(check_updates=True)
