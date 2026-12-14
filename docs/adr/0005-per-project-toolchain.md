# Toolchains open named folders, never the home folder

Agents could build and test only TypeScript projects: the sandbox denies the home folder, where cargo, uv and Flutter and their caches live, and lets agents reach only the npm registry. A toolchain is a file kept with the board, one per language, that names the programs agents may run (read only), the download caches and build folder they may write, the websites they may reach and the install the board runs before a task; a project turns on the toolchains it uses. Agents use the user's own caches, so nothing is downloaded twice, but never the programs' own folders (`~/.cargo/bin`, `~/.rustup`), so an agent cannot change a program the user later runs outside any sandbox, and never a credentials file (`~/.cargo/credentials.toml`, `~/.npmrc`), so it cannot publish under the user's name. Trials with real `claude` on 2026-12-14 ran rentbook's `cargo test` and agentic-data-ops' 5,119 unit tests this way.

## Considered options

- **A trusted project that reads the whole home folder except a list of secret folders.** Simplest to set up, but a deny list fails open: the first trial list missed publish tokens, the GitHub CLI's token, Claude's login and shell history, and the writable tool folders would let an agent plant code in `cargo` itself. The risk comes from what agents read (an issue, a dependency, a web page), not whose repo it is.
- **The board's own copy of every cache.** Isolates agents from the user's caches completely, but doubles the disk: rentbook's crates alone were 816 MB.
- **Each task in a container with the language installed.** Stronger isolation, but heavy per language, and Docker left the plan at milestone 5.

## Consequences

The install before a task runs outside the sandbox, as `npm ci` already does, and `uv sync` may build a package from source there. Flutter writes into its own install folder on every run, so it is not a toolchain yet.
