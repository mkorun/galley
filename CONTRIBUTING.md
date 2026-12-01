# Contributing

Thank you for helping. galley compiles a template once into a render function and checks, while it compiles, where
values land in the HTML and which URLs they can form; [AGENTS.md](AGENTS.md) says what every change asks of it, from
people and from agents alike. A vulnerability is reported as [SECURITY.md](SECURITY.md) says, not in an issue.

## Before you start

An issue first, for anything larger than a fix: it saves work on a change that would not fit. A change of the language
starts in [README.md](README.md), which states it; a change of the compiler in [compiler/README.md](compiler/README.md).

## Set up

Clone the repository and run these commands from its root with [mise](https://mise.jdx.dev) installed.

```sh
mise install
mise exec -- bun install --frozen-lockfile
mise exec -- ./check.sh
```

With mise activated in your shell (`mise activate`), you can omit the `mise exec --` prefix. On Windows, run
`./check.sh` in Git Bash.

[`mise.toml`](mise.toml) pins Bun, Node.js and gitleaks for local development and CI. The package requires Node.js
24.18.0 or later. The gate also needs Python 3 for the mutation campaign, and Chromium for the differential browser
tests: `chromium` on the `PATH`, or the program `GALLEY_CHROMIUM` names.

## The gate

`./check.sh` passes before every commit. It checks the test-file names, types, the tests under Bun and Node.js, the
differential checks against a browser, that `dist/` is what the compiler builds, and that the history and staged
changes hold no secret. Run it on its own and read its exit status. `./check.sh --release` also runs one complete
mutation campaign on a clean tree; a release runs it.

`dist/` is built output that the gate compares: rebuild it with `bun run build` in every commit that changes the
compiler. A change that touches the HTML or URL checks reads [differential/README.md](differential/README.md) first.

## Code and commits

- Everything in the repository is English: code, comments, documentation, commits.
- A commit says what it changes in its first line, and why in its body where that is not plain.
- Every test file is a regular file directly in `tests/` and ends in `.test.ts`; the gate stops at any other.
- A change of behaviour is named in `CHANGELOG.md` under `## [Unreleased]`.

## Releasing

The maintainer versions, tags, publishes and pushes.

1. Set the version in `package.json`, and turn `## [Unreleased]` in `CHANGELOG.md` into `## [<version>] — <date>`.
2. Push `main` and wait for `check` on every system.
3. Tag the commit with an annotated tag, `git tag -a v<version> -m "galley <version>"`, and push the tag.
4. Publish from a clean tree with `npm publish`: `prepublishOnly` runs `./check.sh --release` first, and npm asks for
   2FA.
5. Create the GitHub release of the tag, with the changes of `CHANGELOG.md` as its text. A fix of a vulnerability also
   gets its advisory in the Security tab.
6. Check it from outside: `npm view @mkorun/galley dist-tags` shows the version as `latest`.

## Pull requests

A pull request does one thing, with its tests and its documentation, and passes the gate. Contributions are under the
project's [ISC license](LICENSE).
