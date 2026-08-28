import { describe, expect, it } from "vitest";

import {
  formatRelativeTime,
  isAutomatedAgent,
  SEVERITY_ORDER,
  shortenUserAgent,
} from "./event-display";

describe("shortenUserAgent", () => {
  it.each([
    ["aws-cli/2.17.32 Python/3.12.4 Linux/6.8.0 exec-env/CloudShell", "aws-cli 2.17.32"],
    ["Boto3/1.35.14 Python/3.11.9 Linux/5.15.0", "Boto3 1.35.14"],
    ["python-requests/2.32.3", "python-requests 2.32.3"],
    ["curl/8.9.1", "curl 8.9.1"],
    ["sqlmap/1.8.9#stable (https://sqlmap.org)", "sqlmap 1.8.9"],
    ["Nmap Scripting Engine; https://nmap.org/book/nse.html", "Nmap NSE"],
    ["psql/16.2", "psql 16.2"],
  ])("condenses tool UA %j", (input, expected) => {
    expect(shortenUserAgent(input)).toBe(expected);
  });

  it("condenses browser UAs to name and major version", () => {
    expect(
      shortenUserAgent(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36",
      ),
    ).toBe("Chrome 128");
    expect(shortenUserAgent("Mozilla/5.0 (X11; Linux x86_64) Gecko/20100101 Firefox/130.0")).toBe(
      "Firefox 130",
    );
  });

  it("names the Office application, since which app opened a decoy matters", () => {
    expect(
      shortenUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Microsoft Office/16.0 (Word)"),
    ).toBe("MS Word");
    expect(
      shortenUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Microsoft Office/16.0 (Excel)"),
    ).toBe("MS Excel");
  });

  it("truncates an unrecognized long UA rather than blowing out the column", () => {
    const weird = "SomeUnknownAgent/1.0 ".repeat(10);
    const result = shortenUserAgent(weird);
    expect(result.length).toBeLessThanOrEqual(33);
    expect(result.endsWith("…")).toBe(true);
  });

  it("leaves a short unrecognized UA alone", () => {
    expect(shortenUserAgent("weird-bot")).toBe("weird-bot");
  });
});

describe("isAutomatedAgent", () => {
  /**
   * This drives a visible marker in the feed, and the distinction is real:
   * a person opening a decoy file is ambiguous (could be a colleague), but
   * sqlmap hitting a honeyrow is not.
   */
  it.each(["aws-cli/2.17.32", "Boto3/1.35.14", "python-requests/2.32.3", "curl/8.9.1", "sqlmap/1.8.9", "psql/16.2", "Nmap Scripting Engine"])(
    "flags %j as a tool",
    (ua) => {
      expect(isAutomatedAgent(ua)).toBe(true);
    },
  );

  it.each([
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/128.0.0.0 Safari/537.36",
    "Mozilla/5.0 (X11; Linux x86_64) Firefox/130.0",
    "Mozilla/5.0 (Windows NT 10.0) Microsoft Office/16.0 (Word)",
  ])("does not flag browser UA %j", (ua) => {
    expect(isAutomatedAgent(ua)).toBe(false);
  });
});

describe("formatRelativeTime", () => {
  const now = new Date("2026-08-27T12:00:00Z");

  it.each([
    ["2026-08-27T11:59:30Z", /second/],
    ["2026-08-27T11:30:00Z", /minute/],
    ["2026-08-27T09:00:00Z", /hour/],
    ["2026-08-25T12:00:00Z", /day/],
    ["2026-08-10T12:00:00Z", /week/],
    ["2026-06-01T12:00:00Z", /month/],
  ])("describes %j with the right unit", (iso, pattern) => {
    expect(formatRelativeTime(iso, now)).toMatch(pattern);
  });
});

describe("SEVERITY_ORDER", () => {
  it("runs most- to least-urgent, so legends and filters agree", () => {
    expect(SEVERITY_ORDER).toEqual(["critical", "warning", "info"]);
  });
});
