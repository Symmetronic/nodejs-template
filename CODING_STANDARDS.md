# Coding Standards

These standards apply to everyone who changes this repository — humans and LLM agents alike.

Concrete rules live in the tool configuration files and scripts. This document covers only what tooling cannot express or what needs judgment.

## Principles

**Conventional tools, uncompromising configuration.** Mainstream tools, every strictness setting at maximum: warnings are errors, bypassing static checks is forbidden, a failing check produces no artifact, escape hatches are closed.

**Enforced by tooling, not discipline.** Every rule that holds without exceptions is checked by a machine — in the editor, on save, on commit, in CI. Unenforced rules are hopes.

**Shift-left.** Catch every error as early as possible: in the editor, on commit, before the agent stops, then in CI. Prefer static checks (type checkers, compilers, linters) and tests over runtime failures, so a mistake is rejected before it runs.

**One environment, end to end.** A pinned, self-provisioning environment is the source of truth: toolchain locked, editor settings versioned, outbound network limited to an allowlist.

## Code design

- **Deep modules.** One module per domain, hiding a lot of logic behind a small interface that covers every caller's needs. Everything behind it is private. Where the language allows, expose the interface under one name matching the module; follow a framework's conventions where it expects others.
- **Adapters for tool libraries.** Wrap each production dependency that provides a self-contained, replaceable capability in its own module. Its interface uses only the project's own concepts and data structures and offers only what the project uses today; extend it when needed. A breaking change in the library then touches only the adapter. Frameworks that dictate the code's structure or syntax stay unwrapped. Test the adapter's interface against the real library, so CI catches breaking changes before automated dependency updates are merged.
- **Test the interface.** Tests use only a module's public interface and assert observable effects — return values, outputs, state visible to callers — never how they come about.
- **Ubiquitous language.** One concept, one term, everywhere: code, tests, docs. No synonyms.

## Working rules

- Work inside the project's pinned environment.
- A change is done only when the full verification passes.
- Fix the code, not the checks. Never weaken, disable or work around a check, hook or CI step to get a green result.
- A new convention belongs in tooling when it holds without exceptions, and in this document as a direction when it needs judgment.

## Commits and pull requests

- Use [Conventional Commits](https://www.conventionalcommits.org/) with a capitalized summary. A commit hook checks every message.
- Keep each commit focused on one change.
- Changes reach the default branch through pull requests.
