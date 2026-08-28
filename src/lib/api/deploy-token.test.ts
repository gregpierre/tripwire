import { beforeEach, describe, expect, it } from "vitest";

import { setCurrentMockUserId } from "@/lib/mocks/current-user";
import { resetMockStore } from "@/lib/mocks/seed";

import { deployToken, getToken, getTokens } from "./tokens";
import { ApiError, type DeployTokenRequest } from "./types";

beforeEach(() => {
  resetMockStore();
  setCurrentMockUserId("usr_demo");
});

const AWS_REQUEST: DeployTokenRequest = {
  name: "Test AWS key",
  alertChannels: ["email"],
  placementHint: "~/.aws/credentials on test-box",
  config: { type: "aws-access-key", region: "us-east-1", mode: "simulated" },
};

describe("deployToken", () => {
  it("creates a new armed token with zero triggers", async () => {
    const { token } = await deployToken(AWS_REQUEST);

    expect(token.status).toBe("armed");
    expect(token.triggerCount).toBe(0);
    expect(token.lastTriggeredAt).toBeNull();
    expect(token.name).toBe("Test AWS key");
    expect(token.alertChannels).toEqual(["email"]);
  });

  it("defaults tags to an empty array when omitted", async () => {
    const { token } = await deployToken(AWS_REQUEST);
    expect(token.tags).toEqual([]);
  });

  it("copies placementHint into the token's metadata", async () => {
    const { token } = await deployToken(AWS_REQUEST);
    expect(token.metadata.placementHint).toBe("~/.aws/credentials on test-box");
  });

  it("immediately appears in the current user's token list", async () => {
    const before = await getTokens();
    const { token } = await deployToken(AWS_REQUEST);
    const after = await getTokens();

    expect(after.total).toBe(before.total + 1);
    expect(after.tokens.map((t) => t.id)).toContain(token.id);
  });

  it("is retrievable by id right after creation", async () => {
    const { token } = await deployToken(AWS_REQUEST);
    const { token: reread } = await getToken(token.id);
    expect(reread).toEqual(token);
  });

  /**
   * Isolation must hold for newly deployed tokens too, not just seeded ones —
   * easy to get right for seed data (it's static) and easy to accidentally
   * break for anything created at runtime.
   */
  it("only appears for the user who deployed it", async () => {
    await deployToken(AWS_REQUEST);

    setCurrentMockUserId("usr_second");
    const otherUsersTokens = await getTokens();

    expect(otherUsersTokens.tokens.some((t) => t.name === "Test AWS key")).toBe(false);
  });

  it("rejects live-mode AWS keys, which need Person A's backend", async () => {
    await expect(
      deployToken({
        ...AWS_REQUEST,
        config: { type: "aws-access-key", region: "us-east-1", mode: "live" },
      }),
    ).rejects.toBeInstanceOf(ApiError);
  });

  describe("decoy-file tokens", () => {
    const DECOY_REQUEST: DeployTokenRequest = {
      name: "Test decoy",
      alertChannels: ["email"],
      placementHint: "shared drive",
      config: { type: "decoy-file", fileName: "passwords.txt", template: "passwords" },
    };

    /**
     * No downloadUrl, deliberately. deployToken() runs client-side in real
     * usage (it's the same code that becomes real fetch() calls later), so it
     * has no server-side file storage to link back to — a route handler
     * cannot see state that only ever existed in the browser. Verified this
     * the hard way: an earlier version pointed downloadUrl at a route
     * handler and it 404'd every time in a real running server, despite unit
     * tests passing (they call deployToken and the handler in the same
     * process, which hid the client/server split). Re-download is out of
     * scope in mock mode; the wizard downloads once, immediately, from
     * `snippet` below.
     */
    it("has no downloadUrl", async () => {
      const { downloadUrl } = await deployToken(DECOY_REQUEST);
      expect(downloadUrl).toBeUndefined();
    });

    it("returns the file content as the snippet, ready for an immediate client-side download", async () => {
      const { token, snippet } = await deployToken(DECOY_REQUEST);
      expect(snippet.length).toBeGreaterThan(0);
      expect(token.metadata).toMatchObject({ type: "decoy-file", fileName: "passwords.txt" });
    });
  });
});
