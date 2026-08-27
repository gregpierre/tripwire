import { beforeEach, describe, expect, it } from "vitest";

import { setCurrentMockUserId } from "@/lib/mocks/current-user";
import { resetMockStore } from "@/lib/mocks/seed";

import { getToken, getTokens, updateTokenStatus } from "./tokens";
import { ApiError } from "./types";

// The mock store is module-level mutable state, so every test starts from the
// pristine seed data and as the same user.
beforeEach(() => {
  resetMockStore();
  setCurrentMockUserId("usr_demo");
});

describe("getTokens — user scoping", () => {
  it("returns only the current user's tokens", async () => {
    const { tokens, total } = await getTokens();

    expect(total).toBe(8);
    expect(tokens.every((t) => t.id.startsWith("tok_"))).toBe(true);
  });

  it("returns a different set after switching user", async () => {
    const demo = await getTokens();

    setCurrentMockUserId("usr_second");
    const second = await getTokens();

    expect(second.total).toBe(3);

    // The two sets must not overlap at all.
    const demoIds = new Set(demo.tokens.map((t) => t.id));
    expect(second.tokens.some((t) => demoIds.has(t.id))).toBe(false);
  });
});

describe("getTokens — filtering, sorting, pagination", () => {
  it("filters by status", async () => {
    const { tokens, total } = await getTokens({ status: "triggered" });

    expect(total).toBe(4);
    expect(tokens.every((t) => t.status === "triggered")).toBe(true);
  });

  it("filters by type", async () => {
    const { tokens } = await getTokens({ type: "aws-access-key" });

    expect(tokens).toHaveLength(3);
    expect(tokens.every((t) => t.type === "aws-access-key")).toBe(true);
  });

  it("searches by name, case-insensitively", async () => {
    const lower = await getTokens({ search: "honeyrow" });
    const upper = await getTokens({ search: "HONEYROW" });

    expect(lower.total).toBe(2);
    expect(upper.total).toBe(2);
  });

  it("combines filters", async () => {
    const { tokens } = await getTokens({
      type: "aws-access-key",
      status: "armed",
    });

    expect(tokens).toHaveLength(1);
    expect(tokens[0].id).toBe("tok_5b2e91");
  });

  it("sorts newest-created first", async () => {
    const { tokens } = await getTokens();
    const createdAt = tokens.map((t) => t.createdAt);

    expect(createdAt).toEqual([...createdAt].sort().reverse());
  });

  it("paginates without dropping or duplicating rows", async () => {
    const pageOne = await getTokens({ page: 1, pageSize: 3 });
    const pageTwo = await getTokens({ page: 2, pageSize: 3 });
    const pageThree = await getTokens({ page: 3, pageSize: 3 });

    expect(pageOne.tokens).toHaveLength(3);
    expect(pageTwo.tokens).toHaveLength(3);
    expect(pageThree.tokens).toHaveLength(2);

    // total is the size of the whole filtered set, not the page.
    expect(pageOne.total).toBe(8);

    const seen = new Set(
      [...pageOne.tokens, ...pageTwo.tokens, ...pageThree.tokens].map(
        (t) => t.id,
      ),
    );
    expect(seen.size).toBe(8);
  });

  it("returns an empty page past the end rather than throwing", async () => {
    const { tokens, total } = await getTokens({ page: 99, pageSize: 20 });

    expect(tokens).toEqual([]);
    expect(total).toBe(8);
  });
});

describe("getToken", () => {
  it("returns a token the caller owns", async () => {
    const { token } = await getToken("tok_a71f03");

    expect(token.name).toBe("Finance S3 decoy key");
  });

  it("throws 404 for an id that does not exist", async () => {
    await expect(getToken("tok_nope")).rejects.toThrow(ApiError);
    await expect(getToken("tok_nope")).rejects.toMatchObject({ status: 404 });
  });

  // The important one: another user's token must be indistinguishable from a
  // token that was never created. A 403 here would confirm the id is real and
  // let an attacker enumerate valid token ids.
  it("throws 404 — not 403 — for a token owned by another user", async () => {
    setCurrentMockUserId("usr_second");

    await expect(getToken("tok_a71f03")).rejects.toMatchObject({ status: 404 });
  });
});

describe("updateTokenStatus", () => {
  it("persists the new status", async () => {
    const { token } = await updateTokenStatus("tok_a71f03", "disabled");
    expect(token.status).toBe("disabled");

    const reread = await getToken("tok_a71f03");
    expect(reread.token.status).toBe("disabled");
  });

  it("leaves other tokens untouched", async () => {
    await updateTokenStatus("tok_a71f03", "disabled");

    const other = await getToken("tok_c40d7a");
    expect(other.token.status).toBe("triggered");
  });

  it("refuses to write to another user's token", async () => {
    setCurrentMockUserId("usr_second");
    await expect(
      updateTokenStatus("tok_a71f03", "disabled"),
    ).rejects.toMatchObject({ status: 404 });

    // ...and the owner's token is genuinely unchanged.
    setCurrentMockUserId("usr_demo");
    const { token } = await getToken("tok_a71f03");
    expect(token.status).toBe("triggered");
  });

  it("does not leak writes into the pristine seed data", async () => {
    await updateTokenStatus("tok_a71f03", "disabled");
    resetMockStore();

    const { token } = await getToken("tok_a71f03");
    expect(token.status).toBe("triggered");
  });
});
