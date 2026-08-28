import { beforeEach, describe, expect, it } from "vitest";

import { MOCK_USER_IDS, setCurrentMockUserId } from "@/lib/mocks/current-user";
import { resetMockStore } from "@/lib/mocks/seed";

import { getEvents } from "./events";
import { getTokens } from "./tokens";

beforeEach(() => {
  resetMockStore();
  setCurrentMockUserId("usr_demo");
});

describe("getEvents — user scoping", () => {
  it("returns only the current user's events", async () => {
    const { total } = await getEvents();
    expect(total).toBe(35);
  });

  it("returns a different set after switching user", async () => {
    setCurrentMockUserId("usr_second");
    const { events, total } = await getEvents();

    expect(total).toBe(5);
    expect(events.every((e) => e.tokenId.startsWith("tok_"))).toBe(true);
  });

  it("does not return events for another user's token, even when asked by id", async () => {
    setCurrentMockUserId("usr_second");

    // tok_a71f03 belongs to usr_demo and has events of its own.
    const { events, total } = await getEvents({ tokenId: "tok_a71f03" });

    expect(events).toEqual([]);
    expect(total).toBe(0);
  });
});

describe("getEvents — filtering, sorting, pagination", () => {
  it("filters by tokenId", async () => {
    const { events, total } = await getEvents({ tokenId: "tok_a71f03" });

    expect(total).toBe(8);
    expect(events.every((e) => e.tokenId === "tok_a71f03")).toBe(true);
  });

  it("filters by severity", async () => {
    const { total } = await getEvents({ severity: "critical" });
    expect(total).toBe(11);
  });

  it("filters by an inclusive date range", async () => {
    const { total } = await getEvents({ from: "2026-08-20T00:00:00Z" });
    expect(total).toBe(16);

    const windowed = await getEvents({
      from: "2026-08-01T00:00:00Z",
      to: "2026-08-20T00:00:00Z",
    });
    expect(windowed.total).toBe(8);
  });

  it("treats range bounds as inclusive", async () => {
    // Exactly one event sits on this timestamp (the Aug 26 credential use).
    const { total } = await getEvents({
      from: "2026-08-26T19:41:33Z",
      to: "2026-08-26T19:41:33Z",
    });

    expect(total).toBe(1);
  });

  it("sorts newest first", async () => {
    const { events } = await getEvents();
    const timestamps = events.map((e) => e.timestamp);

    expect(timestamps).toEqual([...timestamps].sort().reverse());
  });

  it("paginates", async () => {
    const { events, total, pageSize } = await getEvents({
      page: 2,
      pageSize: 5,
    });

    expect(events).toHaveLength(5);
    expect(total).toBe(35);
    expect(pageSize).toBe(5);
  });
});

/**
 * Cross-file consistency.
 *
 * tokens.json and events.json are hand-authored and queried independently, so
 * nothing stops them drifting apart — and a reviewer comparing a token detail
 * page against the global event feed would spot it immediately. These tests
 * fail loudly if chunk 9's larger event dataset lands without updating the
 * matching token counters.
 */
describe("seed data integrity", () => {
  it("every event points at a token owned by the same user", async () => {
    for (const userId of MOCK_USER_IDS) {
      setCurrentMockUserId(userId);

      const { tokens } = await getTokens({ pageSize: 1000 });
      const { events } = await getEvents({ pageSize: 1000 });
      const tokenIds = new Set(tokens.map((t) => t.id));

      for (const event of events) {
        expect(tokenIds, `${event.id} references an unknown token`).toContain(
          event.tokenId,
        );
      }
    }
  });

  it("event tokenType matches the referenced token's type", async () => {
    for (const userId of MOCK_USER_IDS) {
      setCurrentMockUserId(userId);

      const { tokens } = await getTokens({ pageSize: 1000 });
      const { events } = await getEvents({ pageSize: 1000 });
      const typeById = new Map(tokens.map((t) => [t.id, t.type]));

      for (const event of events) {
        expect(event.tokenType, `${event.id} has a stale tokenType`).toBe(
          typeById.get(event.tokenId),
        );
      }
    }
  });

  it("triggerCount and lastTriggeredAt agree with the event history", async () => {
    for (const userId of MOCK_USER_IDS) {
      setCurrentMockUserId(userId);

      const { tokens } = await getTokens({ pageSize: 1000 });
      const { events } = await getEvents({ pageSize: 1000 });

      for (const token of tokens) {
        const forToken = events.filter((e) => e.tokenId === token.id);

        expect(token.triggerCount, `${token.id} triggerCount`).toBe(
          forToken.length,
        );

        const newest = forToken
          .map((e) => e.timestamp)
          .sort()
          .at(-1);

        expect(token.lastTriggeredAt, `${token.id} lastTriggeredAt`).toBe(
          newest ?? null,
        );
      }
    }
  });

  /**
   * Domain rule, not just a data check. A `simulated` AWS key is an inert
   * string — nothing can "use" it, so it cannot generate a trigger event of
   * its own. (Access to the decoy FILE it sits in fires that file's token
   * instead.) Only `live` mode, where CloudTrail logs a real denied API call,
   * can produce events against the key token itself.
   *
   * So an aws-access-key token with events must be in live mode. See
   * docs/token-types/aws-access-key.md.
   */
  it("only live-mode AWS keys have trigger events of their own", async () => {
    for (const userId of MOCK_USER_IDS) {
      setCurrentMockUserId(userId);

      const { tokens } = await getTokens({ pageSize: 1000 });
      const { events } = await getEvents({ pageSize: 1000 });

      for (const token of tokens) {
        if (token.metadata.type !== "aws-access-key") continue;
        if (token.metadata.mode === "live") continue;

        const forToken = events.filter((e) => e.tokenId === token.id);
        expect(
          forToken,
          `${token.id} is simulated but has ${forToken.length} event(s); a simulated key is inert and cannot be used`,
        ).toHaveLength(0);
      }
    }
  });

  /**
   * An alert can only have gone to a channel the token is actually
   * configured for. Subset rather than equality on purpose: a configured
   * channel can legitimately fail to deliver (the seed data includes one
   * event where Slack was down), which is what makes `alertsSent` a record
   * of what happened rather than a duplicate of `alertChannels`.
   */
  it("alertsSent is always a subset of the token's configured channels", async () => {
    for (const userId of MOCK_USER_IDS) {
      setCurrentMockUserId(userId);

      const { tokens } = await getTokens({ pageSize: 1000 });
      const { events } = await getEvents({ pageSize: 1000 });
      const channelsById = new Map(tokens.map((t) => [t.id, new Set(t.alertChannels)]));

      for (const event of events) {
        const allowed = channelsById.get(event.tokenId);
        for (const sent of event.alertsSent) {
          expect(allowed, `${event.id} references an unknown token`).toBeDefined();
          expect(
            allowed!.has(sent),
            `${event.id} claims an alert went to "${sent}", which ${event.tokenId} isn't configured for`,
          ).toBe(true);
        }
      }
    }
  });

  it("a token with triggers is not still marked armed", async () => {
    for (const userId of MOCK_USER_IDS) {
      setCurrentMockUserId(userId);

      const { tokens } = await getTokens({ pageSize: 1000 });

      for (const token of tokens) {
        if (token.triggerCount > 0) {
          expect(token.status, `${token.id} status`).not.toBe("armed");
        }
      }
    }
  });
});
