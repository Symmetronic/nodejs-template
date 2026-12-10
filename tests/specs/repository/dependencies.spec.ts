import packageJson from "#/package.json" with { type: "json" };
import {
  findNewAdvisories,
  parseAdvisories,
  type Advisory,
} from "#/scripts/audit-pull-request.ts";
import {
  assertIsNumber,
  assertIsObject,
  assertIsString,
} from "#/tests/utils/assert.ts";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { describe, it } from "node:test";

const DEPENDENCY_PROPERTIES = [
  "dependencies",
  "devDependencies",
  "optionalDependencies",
  "peerDependencies",
] as const;

const VERSION = String.raw`\d+\.\d+\.\d+(?:-[\da-z-]+(?:\.[\da-z-]+)*)?(?:\+[\da-z-]+(?:\.[\da-z-]+)*)?`;

const EXACT_VERSION = new RegExp(`^${VERSION}$`, "iu");

const EXACT_OR_CARET_VERSION = new RegExp(`^\\^?${VERSION}$`, "iu");

const MINIMUM_RELEASE_AGE_IN_DAYS = 7;

const manifest: Readonly<Record<string, unknown>> = packageJson;

const advisory = (
  packageName: string,
  url: string,
  severity: Advisory["severity"] = "high",
): Advisory => ({ packageName, url, severity });

describe("dependencies", () => {
  it("package.json pins direct dependencies to exact versions, so that upgrades are deliberate", () => {
    for (const property of DEPENDENCY_PROPERTIES) {
      const dependencies = manifest[property] ?? {};
      assertIsObject(dependencies, `${property} must be an object`);

      for (const [name, version] of Object.entries(dependencies)) {
        assertIsString(version, `${property}.${name} must be a version string`);
        assert.match(
          version,
          EXACT_VERSION,
          `${property}.${name} must use an exact version, got "${version}"`,
        );
      }
    }
  });

  it("package.json overrides set exact or caret versions, so that they act as a safety floor for transitive dependencies while the lockfile pins the resolved version", () => {
    const assertOverrides = (overrides: unknown, path: string): void => {
      assertIsObject(overrides, `${path} must be an object`);

      for (const [name, value] of Object.entries(overrides)) {
        const entryPath = `${path}.${name}`;

        if (typeof value === "object") {
          assertOverrides(value, entryPath);
          continue;
        }

        assertIsString(value, `${entryPath} must be a version string`);
        assert.match(
          value,
          EXACT_OR_CARET_VERSION,
          `${entryPath} must use an exact or caret version, got "${value}"`,
        );
      }
    };

    assertOverrides(manifest["overrides"] ?? {}, "overrides");
  });

  it(".npmrc hardens the supply chain", () => {
    const result = spawnSync("npm", ["config", "list", "--json"], {
      encoding: "utf8",
    });
    const config: unknown = JSON.parse(result.stdout);
    assertIsObject(config, "npm config must be an object");

    assert.partialDeepStrictEqual(config, {
      "allow-git": "none",
      "allow-remote": "none",
      "ignore-scripts": true,
      "save-exact": true,
    });

    const minReleaseAge = config["min-release-age"];
    assertIsNumber(minReleaseAge, "min-release-age must be a number");
    assert.ok(
      minReleaseAge >= MINIMUM_RELEASE_AGE_IN_DAYS,
      `min-release-age must be at least ${String(MINIMUM_RELEASE_AGE_IN_DAYS)} days, got ${String(minReleaseAge)}`,
    );
  });

  it(".npmrc makes installations fail without NPM_REGISTRY, so that installations only work inside the Dev Container", () => {
    const result = spawnSync("npm", ["install", "--dry-run"], {
      encoding: "utf8",
      env: { ...process.env, NPM_REGISTRY: "" },
    });

    assert.notEqual(result.status, 0);
  });

  describe("pull request audit", () => {
    it("reports only advisories that the base revision does not have, so that existing advisories do not block unrelated pull requests", () => {
      const existing = advisory("glob", "https://github.com/advisories/A");
      const added = advisory("tar", "https://github.com/advisories/B");

      assert.deepEqual(findNewAdvisories([existing], [existing, added]), [
        added,
      ]);
    });

    it("treats the same advisory in another package as new", () => {
      const base = [advisory("glob", "https://github.com/advisories/A")];
      const head = [advisory("minimatch", "https://github.com/advisories/A")];

      assert.deepEqual(findNewAdvisories(base, head), head);
    });

    it("ignores new advisories below moderate severity, matching audit:check", () => {
      const head = [
        advisory("a", "https://github.com/advisories/A", "low"),
        advisory("b", "https://github.com/advisories/B", "moderate"),
      ];

      assert.deepEqual(findNewAdvisories([], head), [head[1]]);
    });

    it("extracts advisories from an npm audit report and skips transitive references", () => {
      const report = {
        auditReportVersion: 2,
        vulnerabilities: {
          minimatch: {
            via: [
              {
                url: "https://github.com/advisories/A",
                severity: "high",
              },
            ],
          },
          glob: { via: ["minimatch"] },
        },
      };

      assert.deepEqual(parseAdvisories(report), [
        advisory("minimatch", "https://github.com/advisories/A"),
      ]);
    });

    it("fails on a report that is not an npm audit report, so that audit errors never pass silently", () => {
      assert.throws(() =>
        parseAdvisories({ error: { code: "ENOTFOUND", summary: "offline" } }),
      );
    });
  });
});
