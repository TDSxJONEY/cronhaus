import { describe, expect, it } from "vitest";
import { COMMANDS, filterCommands } from "../command-palette";

describe("command palette", () => {
  it("offers a route for every page an operator needs", () => {
    expect(COMMANDS.map((command) => command.id)).toEqual([
      "overview",
      "jobs",
      "jobs-new",
      "runs",
      "dead-letter",
    ]);
    // Every command is a real path.
    expect(COMMANDS.every((command) => command.href.startsWith("/"))).toBe(true);
  });

  it("shows everything for an empty query", () => {
    expect(filterCommands(COMMANDS, "")).toHaveLength(COMMANDS.length);
    expect(filterCommands(COMMANDS, "   ")).toHaveLength(COMMANDS.length);
  });

  it("matches on label and on hint, case-insensitively", () => {
    expect(filterCommands(COMMANDS, "DEAD").map((c) => c.id)).toContain("dead-letter");
    expect(filterCommands(COMMANDS, "timeline").map((c) => c.id)).toContain("overview");
    expect(filterCommands(COMMANDS, "run log").map((c) => c.id)).toContain("runs");
  });

  it("returns nothing for a query that matches nothing", () => {
    expect(filterCommands(COMMANDS, "zzzz")).toEqual([]);
  });

  it("matches a prefix so typing does not have to be exact", () => {
    expect(filterCommands(COMMANDS, "crea").map((c) => c.id)).toEqual(["jobs-new"]);
  });
});