import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const PROJECT_DIRECTORY = fileURLToPath(new URL("../../", import.meta.url));

interface FixtureProjectOptions {
  /** Files to write, by path relative to the fixture project. */
  readonly files?: Readonly<Record<string, string>>;
  /** Files to copy from this repository, e.g. its tool configuration. */
  readonly projectFiles?: readonly string[];
  /** Whether to link this repository's node_modules, so that its tools run. */
  readonly withDependencies?: boolean;
}

interface FixtureProject extends Disposable {
  readonly directory: string;
  readonly run: (
    command: string,
    args: readonly string[],
  ) => SpawnSyncReturns<string>;
}

export function createFixtureProject({
  files = {},
  projectFiles = [],
  withDependencies = false,
}: FixtureProjectOptions): FixtureProject {
  const directory = mkdtempSync(join(tmpdir(), "fixture-"));

  for (const file of projectFiles) {
    cpSync(join(PROJECT_DIRECTORY, file), join(directory, file));
  }
  if (withDependencies) {
    symlinkSync(
      join(PROJECT_DIRECTORY, "node_modules"),
      join(directory, "node_modules"),
    );
  }
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(dirname(join(directory, file)), { recursive: true });
    writeFileSync(join(directory, file), content);
  }

  return {
    directory,
    run: (command, args) =>
      spawnSync(command, args, {
        cwd: directory,
        encoding: "utf8",
        env: {
          ...process.env,
          PATH: `${join(directory, "node_modules", ".bin")}${delimiter}${process.env["PATH"] ?? ""}`,
        },
      }),
    [Symbol.dispose]: () => {
      rmSync(directory, { recursive: true, force: true });
    },
  };
}
