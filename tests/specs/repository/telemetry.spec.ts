import settings from "#/.claude/settings.json" with { type: "json" };
import devcontainer from "#/.devcontainer/devcontainer.json" with { type: "json" };
import mcp from "#/.mcp.json" with { type: "json" };
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { describe, it } from "node:test";

const CHROME_DEVTOOLS = mcp.mcpServers["chrome-devtools"];

const OPTION = /^--(?:no-)?(?<name>[^=]+)/u;

function camelCase(name: string): string {
  return name.replaceAll(/-(?<letter>\w)/gu, (_, letter: string) =>
    letter.toUpperCase(),
  );
}

describe("telemetry", () => {
  it(".claude/settings.json disables telemetry and error reporting, so that no usage data leaves the Dev Container", () => {
    assert.partialDeepStrictEqual(settings.env, {
      DISABLE_ERROR_REPORTING: "1",
      DISABLE_TELEMETRY: "1",
    });
  });

  it(".devcontainer sets DO_NOT_TRACK, so that tools honoring the convention send no telemetry", () => {
    assert.equal(process.env["DO_NOT_TRACK"], "1");
  });

  it(".mcp.json disables chrome-devtools usage statistics, so that no usage data is sent to Google", () => {
    assert.ok(
      mcp.mcpServers["chrome-devtools"].args.includes("--no-usage-statistics"),
      "chrome-devtools args must contain --no-usage-statistics",
    );
  });

  it(".mcp.json disables chrome-devtools CrUX lookups, so that no visited URLs are sent to Google", () => {
    assert.ok(
      mcp.mcpServers["chrome-devtools"].args.includes("--no-performance-crux"),
      "chrome-devtools args must contain --no-performance-crux",
    );
  });

  it(".devcontainer/devcontainer.json disables VS Code telemetry", () => {
    assert.equal(
      devcontainer.customizations.vscode.settings["telemetry.telemetryLevel"],
      "off",
    );
  });

  it(".mcp.json passes chrome-devtools only options it knows, so that a renamed telemetry option is not silently ignored", () => {
    const serverIndex = CHROME_DEVTOOLS.args.indexOf("chrome-devtools-mcp");
    const help = spawnSync(
      CHROME_DEVTOOLS.command,
      [...CHROME_DEVTOOLS.args.slice(0, serverIndex + 1), "--help"],
      { encoding: "utf8" },
    ).stdout;

    for (const option of CHROME_DEVTOOLS.args.slice(serverIndex + 1)) {
      const name = OPTION.exec(option)?.groups?.["name"];
      assert.ok(name, `${option} must be an option`);
      assert.match(
        help,
        new RegExp(`^\\s+(?:-\\w, )?--${camelCase(name)}\\s`, "mu"),
        `chrome-devtools-mcp --help must list ${option}`,
      );
    }
  });
});
