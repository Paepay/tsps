# tna01 world units

`tna01/` is the canonical copy of the three user units that run the PaeScape
worlds on tna01. They were captured from the host on 2026-11-29 and reconciled
with issues #118-#121.

| Unit | Heap | Environment file | Purpose |
| --- | ---: | --- | --- |
| `paescape-level-up.service` | 2560 MB | `%h/apps/paescape-level-up/level-up.env` | Level-Up world |
| `paescape-official.service` | 1536 MB | `%h/apps/paescape-official/official.env` | Official user-level fallback |
| `tsps.service` | 1536 MB | root `.env` via `run-with-env.mjs` | plain TSPS world |

All three run `node ../scripts/run-with-env.mjs - ... ./dist/Server.js` from
`apps/tsps/server`, use `Restart=always`, and set `TSPS_SUPERVISED=1` so World
Admin save-and-restart works.

## Supervisor contract

- A World Admin save and restart exits **0**. `Restart=always` starts it again.
- A Developer stop exits **75** (`Server.EXIT_OPERATOR_STOP`). The units list
  `75` in `RestartPreventExitStatus`, so the world stays stopped.
- Do not add `75` to the World Admin path and do not add `0` to
  `RestartPreventExitStatus`.
- Never use `Nice=` in these user units. A negative nice value needs
  `CAP_SYS_NICE`; the user manager reports it but the process still runs at
  NI 0. If priority is needed, use a positive `Nice=` on the other services,
  `CPUWeight=`, or move the world to a system unit.

## Install and drift check

From the checkout on tna01:

```bash
cd /home/user/apps/tsps
server/deploy/systemd/install-user-units.sh --check
server/deploy/systemd/install-user-units.sh --install
```

`--check` is the default. It prints a unified diff and exits non-zero when
`~/.config/systemd/user/` differs from `tna01/`. `--install` copies the three
files and runs `systemctl --user daemon-reload`; it does not restart a world.
Use `--dry-run` to see what would be copied without writing.

Applying a changed unit to a running process still needs a world restart, and
a live-world restart requires explicit approval. Use the platform's counted
restart for the named world; do not run `systemctl --user restart` for it.

## Why 1536 MB for tsps

On 2026-11-29 the `tsps` process was using about 1.09 GiB RSS. The host has
7.4 GiB RAM, with Level-Up capped at 2560 MB and the Official fallback at
1536 MB. A 1536 MB old-space cap keeps tsps near its measured footprint and
leaves roughly 420 MB of GC headroom without returning to the former 8192 MB
cap, which exceeded the whole host.

## System unit template

`system/paescape-official.service` is an optional hardened system-unit
template, not the tna01 fallback. It uses `User=paescape`, `/etc/paescape`,
and `WantedBy=multi-user.target`. A negative `Nice=` is valid there because a
system unit can hold `CAP_SYS_NICE`; never copy that setting into a user unit.

## Legacy files

The old upstream `elvarg-web-server.service` and duplicate
`paescape-official.user.service` were removed. The system template and the
tna01 user units now live in separate directories so they cannot be copied by
mistake.
