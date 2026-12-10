import {
  findNewAdvisories,
  parseAdvisories,
  type Advisory,
} from "#/scripts/audit-pull-request.ts";
import assert from "node:assert/strict";
import { describe, it } from "node:test";

const advisory = (
  packageName: string,
  url: string,
  severity: Advisory["severity"] = "high",
): Advisory => ({ packageName, url, severity });

describe("pull request audit", () => {
  it("reports only advisories that the base revision does not have, so that existing advisories do not block unrelated pull requests", () => {
    const existing = advisory("glob", "https://github.com/advisories/A");
    const added = advisory("tar", "https://github.com/advisories/B");

    assert.deepEqual(findNewAdvisories([existing], [existing, added]), [added]);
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
