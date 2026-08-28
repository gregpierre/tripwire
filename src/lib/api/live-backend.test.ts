/**
 * Contract tests against a *running* backend — the only thing that can catch
 * the mock layer and the server drifting apart.
 *
 * Opt-in: skipped unless NEXT_PUBLIC_API_BASE_URL is set, so `npm test` stays
 * hermetic. To run them:
 *
 *   cd backend && uvicorn backend.app:app --port 8000   # in another terminal
 *   NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:8000 \
 *   NEXT_PUBLIC_DEV_API_TOKEN=dev-token-change-me \
 *     npx vitest run src/lib/api/live-backend.test.ts
 *
 * They write to whatever store the backend is pointed at (the last case
 * creates and then deletes a token), so run them against a dev database.
 */
import { describe, expect, it } from "vitest";

import { listTokens, getToken, getTokenTypes, createToken, updateToken, deleteToken } from "./tokens";
import { listEvents } from "./events";
import { isRealApiEnabled } from "./config";

const live = isRealApiEnabled() ? describe : describe.skip;

live("live backend", () => {
  it("fetches the token-type catalogue", async () => {
    const cat = await getTokenTypes();
    const types = Object.keys(cat.types);
    expect(types).toHaveLength(9);
    expect(types).toContain("aws_keys");
    // Every type must carry the options the generic wizard step renders.
    for (const [name, info] of Object.entries(cat.types)) {
      expect(info.label, `${name} label`).toBeTruthy();
      expect(info.options, `${name} options`).toBeTypeOf("object");
    }
  });

  it("lists tokens in the declared envelope", async () => {
    const { tokens } = await listTokens();
    expect(Array.isArray(tokens)).toBe(true);
    expect(tokens.length).toBeGreaterThan(0);
    const t = tokens[0];
    expect(t.token_id).toMatch(/^tkn_/);
    expect(typeof t.created_at).toBe("number");
    expect(["armed", "triggered", "disabled"]).toContain(t.status);
    // List view strips generated file contents.
    expect((t.artifacts as Record<string, unknown>)?.content).toBeUndefined();
  });

  it("returns an unwrapped Token from getToken, with full artifacts", async () => {
    const { tokens } = await listTokens();
    const file = tokens.find((t) => t.type === "decoy_file");
    if (!file) return;
    const full = await getToken(file.token_id);
    expect(full.token_id).toBe(file.token_id);
    expect((full.artifacts as Record<string, unknown>).content).toBeTypeOf("string");
  });

  it("404s an unknown id rather than 403", async () => {
    await expect(getToken("tkn_definitely_not_real")).rejects.toMatchObject({ status: 404 });
  });

  it("lists events with the geo/classification/severity shape", async () => {
    const { events } = await listEvents({ include_benign: true, limit: 5 });
    expect(events.length).toBeGreaterThan(0);
    const e = events[0];
    expect(typeof e.ts).toBe("number");
    expect(e.severity).toBeGreaterThanOrEqual(0);
    expect(e.severity).toBeLessThanOrEqual(100);
    expect(Array.isArray(e.reasons)).toBe(true);
    expect(e.geo === null || "lon" in e.geo).toBe(true);
  });

  it("round-trips a create -> update -> delete", async () => {
    const created = await createToken({
      type: "canary_url",
      name: "integration probe",
      description: "created by live-integration.tmp.test.ts",
      placement: "nowhere",
      options: {},
    });
    expect(created.status).toBe("armed");

    const disabled = await updateToken(created.token_id, { status: "disabled" });
    expect(disabled.status).toBe("disabled");

    await deleteToken(created.token_id);
    await expect(getToken(created.token_id)).rejects.toMatchObject({ status: 404 });
  });
});
