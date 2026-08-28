// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { renderWithQueryClient } from "@/test/render-with-query-client";
import { makeToken } from "@/test/factories";

/**
 * `updateToken` is replaced with a promise this test resolves by hand, so we
 * can inspect the UI *while the write is still in flight*. That window is the
 * entire point of an optimistic update and is invisible to a test that just
 * awaits the result.
 *
 * `listTokens` stays real, so the cache these assertions read is populated the
 * same way it is in the app.
 */
const updateToken = vi.fn();

vi.mock("@/lib/api/tokens", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api/tokens")>();
  return { ...actual, updateToken: (...args: unknown[]) => updateToken(...args) };
});

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const { setMockTokens } = await import("@/lib/mocks/mock-api");
const { TokenList } = await import("./token-list");
const { toast } = await import("sonner");

/** A promise plus the handles to settle it later. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const TOKEN_ID = "tkn_optimistic01";

/**
 * The store is seeded with exactly one token, so every assertion below is
 * unambiguous without filtering the list first.
 */
function seedSingleToken(status: "armed" | "disabled") {
  setMockTokens([makeToken({ token_id: TOKEN_ID, name: "Optimism under test", status })]);
}

/** The one rendered card. */
function soleCard(): HTMLElement {
  const buttons = screen.getAllByRole("button", { name: /disable|re-arm/i });
  expect(buttons).toHaveLength(1);
  return buttons[0].closest("[data-slot=card]") as HTMLElement;
}

async function renderList() {
  renderWithQueryClient(<TokenList />);
  await screen.findByText("Optimism under test");
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("token status toggle — optimistic behaviour", () => {
  it("shows the new status before the write resolves", async () => {
    const user = userEvent.setup();
    const pending = deferred<unknown>();
    updateToken.mockReturnValue(pending.promise);
    seedSingleToken("armed");

    await renderList();
    expect(within(soleCard()).getByText("Armed")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /disable/i }));
    await user.click(await screen.findByRole("button", { name: /yes, disable/i }));

    // The write has NOT resolved yet — this is the optimistic window.
    await waitFor(() => expect(within(soleCard()).getByText("Disabled")).toBeInTheDocument());
    expect(updateToken).toHaveBeenCalledWith(TOKEN_ID, { status: "disabled" });

    pending.resolve(makeToken({ token_id: TOKEN_ID, status: "disabled" }));
  });

  it("closes the confirm dialog immediately rather than waiting", async () => {
    const user = userEvent.setup();
    const pending = deferred<unknown>();
    updateToken.mockReturnValue(pending.promise);
    seedSingleToken("armed");

    await renderList();
    await user.click(screen.getByRole("button", { name: /disable/i }));
    await user.click(await screen.findByRole("button", { name: /yes, disable/i }));

    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    pending.resolve(makeToken({ token_id: TOKEN_ID, status: "disabled" }));
  });

  /**
   * The failure that actually matters. If a re-arm fails and the UI keeps
   * showing "Armed", the user believes a token is watching when it isn't.
   */
  it("rolls back to Disabled when a re-arm fails, and says so emphatically", async () => {
    const user = userEvent.setup();
    const pending = deferred<unknown>();
    updateToken.mockReturnValue(pending.promise);
    seedSingleToken("disabled");

    await renderList();
    expect(within(soleCard()).getByText("Disabled")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /re-arm/i }));
    await user.click(await screen.findByRole("button", { name: /yes, re-arm/i }));

    // Optimistically armed...
    await waitFor(() => expect(within(soleCard()).getByText("Armed")).toBeInTheDocument());

    // ...then the write fails.
    pending.reject(new Error("network down"));

    await waitFor(() => expect(within(soleCard()).getByText("Disabled")).toBeInTheDocument());
    expect(within(soleCard()).queryByText("Armed")).not.toBeInTheDocument();

    const message = vi.mocked(toast.error).mock.calls[0]?.[0];
    expect(String(message)).toMatch(/still DISABLED/);
    expect(String(message)).toMatch(/not watching/i);
  });

  it("rolls back to Armed when a disable fails", async () => {
    const user = userEvent.setup();
    const pending = deferred<unknown>();
    updateToken.mockReturnValue(pending.promise);
    seedSingleToken("armed");

    await renderList();

    await user.click(screen.getByRole("button", { name: /disable/i }));
    await user.click(await screen.findByRole("button", { name: /yes, disable/i }));
    await waitFor(() => expect(within(soleCard()).getByText("Disabled")).toBeInTheDocument());

    pending.reject(new Error("network down"));

    await waitFor(() => expect(within(soleCard()).getByText("Armed")).toBeInTheDocument());
    expect(vi.mocked(toast.error)).toHaveBeenCalled();
  });
});
