// Run from server/: node --test tests/systemd-world-units.test.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");

const UNIT_ROOT = path.join(__dirname, "..", "deploy", "systemd");
const USER_UNITS = path.join(UNIT_ROOT, "tna01");

function parseUnit(text) {
  const parsed = {};
  let section = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#") || line.startsWith(";")) continue;
    const header = line.match(/^\[(.+)]$/);
    if (header) {
      section = header[1];
      parsed[section] ??= {};
      continue;
    }
    if (!section) continue;
    const equals = line.indexOf("=");
    if (equals === -1) continue;
    const key = line.slice(0, equals).trim();
    const value = line.slice(equals + 1).trim();
    (parsed[section][key] ??= []).push(value);
  }
  return parsed;
}

function readUnit(name, directory = USER_UNITS) {
  return parseUnit(fs.readFileSync(path.join(directory, name), "utf8"));
}

function values(unit, section, key) {
  return unit[section]?.[key] ?? [];
}

function value(unit, section, key) {
  return values(unit, section, key)[0];
}

const EXPECTED = {
  "paescape-level-up.service": {
    heap: 2560,
    workingDirectory: "/home/user/apps/tsps/server",
    environmentFile: "%h/apps/paescape-level-up/level-up.env",
  },
  "paescape-official.service": {
    heap: 1536,
    workingDirectory: "/home/user/apps/tsps/server",
    environmentFile: "%h/apps/paescape-official/official.env",
  },
  "tsps.service": {
    heap: 1536,
    workingDirectory: "%h/apps/tsps/server",
    environmentFile: undefined,
  },
};

test("the canonical tna01 user units are committed exactly once", () => {
  assert.deepEqual(
    fs.readdirSync(USER_UNITS).filter((name) => name.endsWith(".service")).sort(),
    Object.keys(EXPECTED).sort(),
  );
  assert.deepEqual(
    fs.readdirSync(UNIT_ROOT).filter((name) => name.endsWith(".service")),
    [],
    "stale root-level service templates must not remain",
  );
  assert.equal(fs.existsSync(path.join(UNIT_ROOT, "paescape-official.user.service")), false);
  assert.equal(fs.existsSync(path.join(UNIT_ROOT, "elvarg-web-server.service")), false);
});

for (const [name, expected] of Object.entries(EXPECTED)) {
  test(`${name} uses a direct node process and the supervisor restart contract`, () => {
    const unit = readUnit(name);
    const exec = value(unit, "Service", "ExecStart");

    assert.match(value(unit, "Unit", "Description"), /PaeScape|TSPS/);
    assert.equal(value(unit, "Service", "Type"), "simple");
    assert.equal(value(unit, "Service", "Restart"), "always");
    assert.equal(value(unit, "Service", "RestartPreventExitStatus"), "75");
    assert.equal(values(unit, "Service", "SuccessExitStatus").join(" "), "0 75");
    assert.equal(value(unit, "Install", "WantedBy"), "default.target");
    assert.equal(value(unit, "Service", "WorkingDirectory"), expected.workingDirectory);
    assert.equal(value(unit, "Service", "EnvironmentFile"), expected.environmentFile);

    assert.match(exec, /^\/home\/user\/\.nvm\/versions\/node\/v24\.22\.2\/bin\/node /);
    assert.match(exec, /\.\.\/scripts\/run-with-env\.mjs - /);
    assert.match(exec, new RegExp(`--max-old-space-size=${expected.heap}(?:\\s|$)`));
    assert.doesNotMatch(exec, /\byarn\b|\bstart:prod\b/);

    assert.ok(values(unit, "Service", "Environment").includes("TSPS_SUPERVISED=1"));
    assert.equal(value(unit, "Service", "Nice"), undefined, "a user unit cannot apply Nice");
  });
}

test("tsps.service carries the production flags from start:prod and keeps the small heap", () => {
  const unit = readUnit("tsps.service");
  const exec = value(unit, "Service", "ExecStart");
  const environment = values(unit, "Service", "Environment");

  assert.match(exec, /--max-old-space-size=1536 /);
  assert.match(exec, /--max-semi-space-size=16 /);
  for (const key of [
    "BOT_RUNTIME_EVENT_LOGGING",
    "BOT_RUNTIME_TELEMETRY_ENABLED",
    "BOT_TASK_PROFILER_ENABLED",
    "TASK_SLOW_WARN_ENABLED",
    "PROJECTILE_DEBUG",
    "MAGIC_CAST_DEBUG",
  ]) {
    assert.ok(environment.includes(`${key}=0`), `${key} moved out of package.json`);
  }
});

test("World Admin's supervised exit code is not the Developer-stop code", () => {
  const plugin = require("../plugins/tools/WorldAdmin.plugin");
  assert.equal(plugin._test.supervisedExitCode, 0);
  assert.notEqual(plugin._test.supervisedExitCode, 75);
  for (const name of Object.keys(EXPECTED)) {
    const unit = readUnit(name);
    assert.doesNotMatch(value(unit, "Service", "RestartPreventExitStatus"), /\b0\b/);
  }
});

test("the optional system template is separate and hardened", () => {
  const unit = readUnit("paescape-official.service", path.join(UNIT_ROOT, "system"));
  assert.equal(value(unit, "Service", "User"), "paescape");
  assert.equal(value(unit, "Service", "Group"), "paescape");
  assert.equal(value(unit, "Service", "Nice"), "-5");
  assert.equal(value(unit, "Service", "EnvironmentFile"), "/etc/paescape/official.env");
  assert.equal(values(unit, "Service", "SuccessExitStatus").join(" "), "0 75");
  assert.equal(value(unit, "Service", "RestartPreventExitStatus"), "75");
  assert.equal(value(unit, "Install", "WantedBy"), "multi-user.target");
  assert.match(value(unit, "Service", "ExecStart"), /--max-old-space-size=1536 /);
});

test("the install helper checks drift and never restarts a world", () => {
  const script = fs.readFileSync(path.join(UNIT_ROOT, "install-user-units.sh"), "utf8");
  assert.match(script, /--check/);
  assert.match(script, /--install/);
  assert.match(script, /--dry-run/);
  assert.match(script, /daemon-reload/);
  assert.doesNotMatch(script, /systemctl\s+--user\s+(?:start|stop|restart|try-restart)\b/);
  assert.match(script, /No world was restarted/);
});
