import { describe, expect, it } from 'vitest';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { CargoBuildFolders } from './cargo-build-folders.js';

const METADATA = {
  packages: [
    {
      name: 'rent-core',
      targets: [{ name: 'rent_core' }, { name: 'ledger_props' }, { name: 'build-script-build' }],
    },
    { name: 'rent-app', targets: [{ name: 'rent-app' }] },
  ],
};

/** A `cargo` that prints the metadata above, or fails when `fail` is set. */
function fakeCargo(dir: string, fail = false): string {
  const path = join(dir, 'cargo');
  const body = fail
    ? 'echo "error: could not find Cargo.toml" >&2; exit 101'
    : `cat <<'JSON'\n${JSON.stringify(METADATA)}\nJSON`;
  writeFileSync(path, `#!/bin/sh\n${body}\n`);
  chmodSync(path, 0o755);
  return path;
}

/** Writes each file, `size` bytes, under the folder. */
function files(root: string, paths: readonly string[], size = 10): void {
  for (const path of paths) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), 'x'.repeat(size));
  }
}

const OWN = [
  'debug/deps/librent_core-1f3c5bb6fa8f9081.rlib',
  'debug/deps/rent_core-1f3c5bb6fa8f9081.d',
  'debug/deps/ledger_props-28c52a2ac58d316f',
  'debug/deps/ledger_props-28c52a2ac58d316f.bweuvbmv7gkdz.rcgu.o',
  'debug/build/rent-core-0ab12cd34ef56789/output',
  'debug/.fingerprint/rent-core-0ab12cd34ef56789/lib-rent_core',
  'debug/incremental/rent_app-39l7wnqpr84hw/s-abc/query-cache.bin',
  'debug/rent-app',
  'debug/rent-app.d',
  'aarch64-apple-darwin/release/deps/rent_core-8272b3e2411b2ffb.d',
];

const KEPT = [
  'debug/deps/libserde-462afabc7a49d477.rlib',
  'debug/build/serde-0ab12cd34ef56789/output',
  'debug/.fingerprint/serde-0ab12cd34ef56789/lib-serde',
  'debug/deps/build_script_build-1f3c5bb6fa8f9081',
  'debug/.cargo-lock',
  'debug/deps/nohash',
];

const RUST = { variable: 'CARGO_TARGET_DIR', perTask: 'target' };

/** Names the checkout's builds with the fake cargo in `dir`, then deletes them from `shared`. */
async function cleanWith(dir: string, shared: string, fail = false) {
  const cargo = new CargoBuildFolders(fakeCargo(dir, fail));
  const buildFolder = { ...RUST, shared };
  const names = await cargo.ownNames({ checkout: dir, buildFolder });
  return cargo.clean({ buildFolder, names: names ?? [] });
}

describe(CargoBuildFolders.name, () => {
  it("deletes the repo's own builds from every profile and keeps other crates'", async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cargo-builds-'));
    const shared = join(dir, 'cargo-target');
    files(shared, OWN);
    files(shared, KEPT);
    const cleaned = await cleanWith(dir, shared);
    expect(cleaned).toEqual({ files: OWN.length, bytes: OWN.length * 10 });
    for (const path of OWN) expect(existsSync(join(shared, path)), path).toBe(false);
    for (const path of KEPT) expect(existsSync(join(shared, path)), path).toBe(true);
  });

  it('deletes nothing from a folder with no builds yet', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cargo-builds-'));
    const cleaned = await cleanWith(dir, join(dir, 'missing'));
    expect(cleaned).toEqual({ files: 0, bytes: 0 });
  });

  it('rejects, deleting nothing, when cargo cannot read the checkout', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cargo-builds-'));
    const shared = join(dir, 'cargo-target');
    files(shared, OWN);
    const cleaning = cleanWith(dir, shared, true);
    await expect(cleaning).rejects.toThrow();
    for (const path of OWN) expect(existsSync(join(shared, path))).toBe(true);
  });

  it('records what it freed and why it stopped when a delete fails', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cargo-builds-'));
    const shared = join(dir, 'cargo-target');
    files(shared, ['debug/deps/rent_core-1f3c5bb6fa8f9081.d', 'debug/rent-app/inner/file']);
    // A folder that cannot be written keeps its entries: deleting the binary's folder fails.
    chmodSync(join(shared, 'debug/rent-app/inner'), 0o500);
    chmodSync(join(shared, 'debug/rent-app'), 0o500);
    try {
      const cleaned = await cleanWith(dir, shared);
      expect(cleaned.error).toBeDefined();
      expect(cleaned.files).toBeLessThan(2);
    } finally {
      chmodSync(join(shared, 'debug/rent-app'), 0o755);
      chmodSync(join(shared, 'debug/rent-app/inner'), 0o755);
    }
  });

  it("leaves a build folder that is not cargo's alone", async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cargo-builds-'));
    const names = await new CargoBuildFolders(fakeCargo(dir, true)).ownNames({
      checkout: dir,
      buildFolder: { variable: 'UV_CACHE_DIR', shared: dir, perTask: '.venv' },
    });
    expect(names).toBeUndefined();
  });
});
