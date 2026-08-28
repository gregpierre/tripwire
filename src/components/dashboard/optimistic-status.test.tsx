// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { renderWithQueryClient } from "@/test/render-with-query-client";
import { setCurrentMockUserId } from "@/lib/mocks/current-user";
import { resetMockStore } from "@/lib/mocks/seed";

/**
 * `updateTokenStatus` is replaced with a promise this test resolves by hand,
 * so we can inspect the UI *while the write is still in flight*. That window
 * is the entire point of an optimistic update and is invisible to a test that
 * just awaits the result.
 *
 * `getTokens` stays real, so the cache these assertions read is populated the
 * same way it is in the app.
 */
const updateTokenStatus = vi.fn();

vi.mock("@/lib/api/tokens", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api/tokens")>();
  return { ...actual, updateTokenStatus: (...args: unknown[]) => updateTokenStatus(...args) };
});

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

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

beforeEach(() => {
  vi.clearAllMocks();
  resetMockStore();
  setCurrentMockUserId("usr_demo");
});

/** Narrows the list to a single card so assertions are unambiguous. */
async function showOnly(user: ReturnType<typeof userEvent.setup>, name: string) {
  renderWithQueryClient(<TokenList />);
  await screen.findByText("Finance S3 decoy key");
  await user.type(screen.getByPlaceholderText(/search by name/i), name);
  return await screen.findByText(name);
}

/** The card element for the only visible token. */
function soleCard(): HTMLElement {
  const buttons = screen.getAllByRole("button", { name: /disable|re-arm/i });
  expect(buttons).toHaveLength(1);
  return buttons[0].closest("[data-slot=card]") as HTMLElement;
}

describe("token status toggle — optimistic behaviour", () => {
  it("shows the new status before the write resolves", async () => {
    const user = userEvent.setup();
    const pending = deferred<{ token: unknown }>();
    updateTokenStatus.mockReturnValue(pending.promise);

    await showOnly(user, "Legacy jump-box credentials");
    expect(within(soleCard()).getByText("Armed")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /disable/i }));
    await user.click(await screen.findByRole("button", { name: /yes, disable/i }));

    // The write has NOT resolved yet — this is the optimistic window.
    await waitFor(() => expect(within(soleCard()).getByText("Disabled")).toBeInTheDocument());
    expect(updateTokenStatus).toHaveBeenCalledWith("tok_5b2e91", "disabled");

    pending.resolve({ token: null });
  });

  it("closes the confirm dialog immediately rather than waiting", async () => {
    const user = userEvent.setup();
    const pending = deferred<{ token: unknown }>();
    updateTokenStatus.mockReturnValue(pending.promise);

    await showOnly(user, "Legacy jump-box credentials");
    await user.click(screen.getByRole("button", { name: /disable/i }));
    await user.click(await screen.findByRole("button", { name: /yes, disable/i }));

    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    pending.resolve({ token: null });
  });

  /**
   * The failure that actually matters. If a re-arm fails and the UI keeps
   * showing "Armed", the user believes a token is watching when it isn't.
   */
  it("rolls back to Disabled when a re-arm fails, and says so emphatically", async () => {
    const user = userEvent.setup();
    const pending = deferred<{ token: unknown }>();
    updateTokenStatus.mockReturnValue(pending.promise);

    await showOnly(user, "Staging backup service key");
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
    const pending = deferred<{ token: unknown }>();
    updateTokenStatus.mockReturnValue(pending.promise);

    await showOnly(user, "Legacy jump-box credentials");

    await user.click(screen.getByRole("button", { name: /disable/i }));
    await user.click(await screen.findByRole("button", { name: /yes, disable/i }));
    await waitFor(() => expect(within(soleCard()).getByText("Disabled")).toBeInTheDocument());

    pending.reject(new Error("network down"));

    await waitFor(() => expect(within(soleCard()).getByText("Armed")).toBeInTheDocument());
    expect(vi.mocked(toast.error)).toHaveBeenCalled();
  });
});
