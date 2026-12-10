import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SEVERITIES = ["info", "low", "moderate", "high", "critical"] as const;

type Severity = (typeof SEVERITIES)[number];

export type Advisory = Readonly<{
  packageName: string;
  url: string;
  severity: Severity;
}>;

const MINIMUM_SEVERITY: Severity = "moderate";

const BASE_FILES = ["package.json", "package-lock.json", ".npmrc"] as const;

const AUDIT_REPORT_VERSION = 2;

const EXIT_CODE = { success: 0, newAdvisories: 1, usage: 2 } as const;

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null;
}

function isSeverity(value: unknown): value is Severity {
  return SEVERITIES.some((severity) => severity === value);
}

export function parseAdvisories(report: unknown): readonly Advisory[] {
  if (
    !isRecord(report) ||
    report["auditReportVersion"] !== AUDIT_REPORT_VERSION
  ) {
    throw new Error(`Unexpected npm audit report: ${JSON.stringify(report)}`);
  }

  const vulnerabilities = report["vulnerabilities"];
  if (!isRecord(vulnerabilities)) {
    throw new Error("npm audit report has no vulnerabilities object");
  }

  return Object.entries(vulnerabilities).flatMap(([packageName, entry]) => {
    const via = isRecord(entry) ? entry["via"] : undefined;
    if (!Array.isArray(via)) {
      return [];
    }

    return via.flatMap((source: unknown) =>
      isRecord(source) &&
      typeof source["url"] === "string" &&
      isSeverity(source["severity"])
        ? [{ packageName, url: source["url"], severity: source["severity"] }]
        : [],
    );
  });
}

export function findNewAdvisories(
  base: readonly Advisory[],
  head: readonly Advisory[],
  minimumSeverity: Severity = MINIMUM_SEVERITY,
): readonly Advisory[] {
  const key = (advisory: Advisory): string =>
    `${advisory.packageName} ${advisory.url}`;
  const baseKeys = new Set(base.map(key));
  const threshold = SEVERITIES.indexOf(minimumSeverity);

  return head.filter(
    (advisory) =>
      SEVERITIES.indexOf(advisory.severity) >= threshold &&
      !baseKeys.has(key(advisory)),
  );
}

function audit(directory: string): readonly Advisory[] {
  const result = spawnSync("npm", ["audit", "--package-lock-only", "--json"], {
    cwd: directory,
    encoding: "utf8",
  });
  return parseAdvisories(JSON.parse(result.stdout));
}

function auditRevision(revision: string): readonly Advisory[] {
  const directory = mkdtempSync(join(tmpdir(), "audit-base-"));

  try {
    for (const file of BASE_FILES) {
      const result = spawnSync("git", ["show", `${revision}:${file}`], {
        encoding: "utf8",
      });
      if (result.status !== 0) {
        throw new Error(`Cannot read ${file} at ${revision}: ${result.stderr}`);
      }
      writeFileSync(join(directory, file), result.stdout);
    }

    return audit(directory);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

function main(revision: string | undefined): number {
  if (!revision) {
    process.stderr.write(
      "Usage: npm run audit:pull-request -- <base-revision>\n",
    );
    return EXIT_CODE.usage;
  }

  const base = auditRevision(revision);
  const head = audit(process.cwd());
  const added = findNewAdvisories(base, head);
  const existing = findNewAdvisories([], head).length - added.length;

  if (existing > 0) {
    process.stderr.write(
      `${String(existing)} advisories already exist on ${revision}; the scheduled audit reports them.\n`,
    );
  }

  if (added.length > 0) {
    process.stderr.write(
      [
        "This change introduces new advisories:",
        ...added.map(
          (advisory) =>
            `  ${advisory.severity} ${advisory.packageName} ${advisory.url}`,
        ),
        "",
      ].join("\n"),
    );
    return EXIT_CODE.newAdvisories;
  }

  process.stdout.write("This change introduces no new advisories.\n");
  return EXIT_CODE.success;
}

if (import.meta.main) {
  const [, , revision] = process.argv;
  process.exitCode = main(revision);
}
