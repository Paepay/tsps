#!/usr/bin/env bash
set -euo pipefail

repo_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source_dir="$repo_dir/tna01"
dest_dir="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
mode=check
units=(paescape-level-up.service paescape-official.service tsps.service)

usage() {
  cat <<'USAGE'
Usage: install-user-units.sh [--check|--dry-run|--install] [--user-dir DIR]

  --check       Compare the committed tna01 units with the installed user units.
                Prints a unified diff and exits 1 on drift. This is the default.
  --dry-run     Show which units would be copied, without writing anything.
  --install     Copy the committed units, then run systemctl --user daemon-reload.
  --user-dir    Override the destination (default: $XDG_CONFIG_HOME/systemd/user
                or $HOME/.config/systemd/user).

No world is started, stopped, restarted or reloaded by this script.
USAGE
}

while (($# > 0)); do
  case "$1" in
    --check) mode=check ;;
    --dry-run) mode=dry-run ;;
    --install) mode=install ;;
    --user-dir)
      if (($# < 2)); then
        echo "--user-dir needs a path" >&2
        exit 2
      fi
      dest_dir="$2"
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "Unknown argument: $1" >&2
      usage >&2
      exit 2
      ;;
  esac
  shift
done

for unit in "${units[@]}"; do
  if [[ ! -f "$source_dir/$unit" ]]; then
    echo "Missing committed unit: $source_dir/$unit" >&2
    exit 2
  fi
done

if [[ "$mode" == install ]]; then
  mkdir -p "$dest_dir"
  for unit in "${units[@]}"; do
    install -m 0644 "$source_dir/$unit" "$dest_dir/$unit"
    echo "installed $dest_dir/$unit"
  done
  if command -v systemctl >/dev/null 2>&1; then
    systemctl --user daemon-reload
    echo "systemctl --user daemon-reload complete"
  else
    echo "systemctl not found; run systemctl --user daemon-reload on the host" >&2
  fi
  echo "No world was restarted. Apply unit changes with the platform counted restart."
  exit 0
fi

drift=0
for unit in "${units[@]}"; do
  installed="$dest_dir/$unit"
  committed="$source_dir/$unit"
  if [[ -f "$installed" ]] && cmp -s "$committed" "$installed"; then
    continue
  fi
  drift=1
  if [[ "$mode" == dry-run ]]; then
    echo "would install $committed -> $installed"
  elif [[ -f "$installed" ]]; then
    echo "drift: $installed"
    diff -u "$installed" "$committed" || true
  else
    echo "missing: $installed"
  fi
done

if [[ "$mode" == check && "$drift" -ne 0 ]]; then
  echo "Unit drift found. Review the diff, then run with --install." >&2
  exit 1
fi

if [[ "$drift" -eq 0 ]]; then
  echo "Installed user units match $source_dir"
fi
