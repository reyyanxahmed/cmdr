# shellcheck shell=sh
# Installed as /etc/profile.d/cmdr.sh. Debian's /etc/profile resets PATH for
# every login shell (`bash -l`, `docker exec <c> bash -l`, ssh, the terminal
# tool's background `bash -lic`), dropping the image's ENV PATH dirs, so bare
# `cmdr` exits 127 there. Put them back in the ENV PATH order; dirs a login
# PATH already lists keep their position.
__cmdr_dirs="/opt/cmdr/.venv/bin /opt/cmdr/bin"
# The cmdr user's ~/.local/bin (profile wrappers, pip --user, uv tool) lives on
# the cmdr-writable data volume: only non-root shells get it, after the venv bin.
[ "$(/usr/bin/id -u)" = 0 ] || __cmdr_dirs="/opt/data/.local/bin $__cmdr_dirs"
for __cmdr_p in $__cmdr_dirs; do
    case ":$PATH:" in
        *":$__cmdr_p:"*) ;;
        *) PATH="$__cmdr_p:$PATH" ;;
    esac
done
unset __cmdr_p __cmdr_dirs
export PATH
