# Each project may widen the sandbox through its toolchain

Agents could build and test only TypeScript projects: the sandbox denies the home folder, where Flutter, uv and cargo and their caches live, and lets agents reach only the npm registry. We let the user name, on the board and on each project, the folders and websites its agents may also use: a card's agents get the shared toolchain plus their own project's toolchain, and nothing else. This trades a little isolation for projects in any language, and keeps the widening to the project that needs it, so a Rust project's card can reach crates.io but not PyPI. A toolchain entry is trusted the way a tool server is: whatever it lets agents read or reach, every agent on that project can.

## Considered options

- **One board-wide list for every project.** Simpler, but every card would get every language's folders and websites, whether its project uses them or not.
- **Run each task in a container with the language installed.** Stronger isolation, but a heavy setup per language, and Docker left the plan at milestone 5 until untrusted repos need it.
