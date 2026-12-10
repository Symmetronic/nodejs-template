import assert from "node:assert/strict";
import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const PROJECT_TSCONFIG = fileURLToPath(
  new URL("../../../tsconfig.json", import.meta.url),
);

const TSC = fileURLToPath(import.meta.resolve("typescript/bin/tsc"));

const SYNTAX_THAT_NODE_CANNOT_STRIP = {
  enum: "export enum Direction { Up, Down }",
  namespace: "export namespace Geometry { export const ORIGIN = 0; }",
  "parameter property":
    "export class Point { constructor(public readonly x: number) {} }",
} as const;

const ERASABLE_SYNTAX = `
  import { type Shape } from "./shape.ts";
  export const DIRECTION = { Up: "Up", Down: "Down" } as const;
  export type Direction = keyof typeof DIRECTION;
  export class Figure {
    readonly shape: Shape;
    constructor(shape: Shape) { this.shape = shape; }
  }
`;

function typeCheck(source: string): SpawnSyncReturns<string> {
  const project = mkdtempSync(join(tmpdir(), "type-check-"));

  try {
    writeFileSync(
      join(project, "package.json"),
      JSON.stringify({ type: "module" }),
    );
    writeFileSync(
      join(project, "tsconfig.json"),
      JSON.stringify({
        extends: PROJECT_TSCONFIG,
        compilerOptions: { types: [] },
        files: ["fixture.ts"],
      }),
    );
    writeFileSync(
      join(project, "shape.ts"),
      "export interface Shape { readonly area: number }",
    );
    writeFileSync(join(project, "fixture.ts"), source);

    return spawnSync(process.execPath, [TSC, "--project", project], {
      encoding: "utf8",
    });
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
}

describe("typescript", () => {
  it("tsconfig.json accepts syntax that Node.js can strip", () => {
    const result = typeCheck(ERASABLE_SYNTAX);

    assert.equal(result.status, 0, result.stdout);
  });

  it("tsconfig.json rejects syntax that Node.js cannot strip, so that code that type checks also runs", () => {
    for (const [syntax, source] of Object.entries(
      SYNTAX_THAT_NODE_CANNOT_STRIP,
    )) {
      const result = typeCheck(source);

      assert.notEqual(result.status, 0, `must reject ${syntax}`);
      assert.match(result.stdout, /TS1294/u, `must reject ${syntax}`);
    }
  });

  it("tsconfig.json rejects type imports without the type modifier, so that Node.js does not import types at runtime", () => {
    const result = typeCheck(`import { Shape } from "./shape.ts";
      export const shapes: Shape[] = [];`);

    assert.notEqual(result.status, 0);
    assert.match(result.stdout, /TS1484/u);
  });
});
