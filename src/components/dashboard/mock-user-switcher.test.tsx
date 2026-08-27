// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { renderWithQueryClient } from "@/test/render-with-query-client";
import { getTokens } from "@/lib/api/tokens";
import {
  getCurrentMockUserId,
  resetCurrentMockUser,
} from "@/lib/mocks/current-user";
import { resetMockStore } from "@/lib/mocks/seed";

import { MockUserSwitcher } from "./mock-user-switcher";

beforeEach(() => {
  resetMockStore();
  resetCurrentMockUser();
});

describe("MockUserSwitcher", () => {
  it("defaults to the demo account", () => {
    renderWithQueryClient(<MockUserSwitcher />);
    expect(screen.getByLabelText(/mock data account/i)).toHaveTextContent(/demo account/i);
  });

  /**
   * The point of the switcher: per-user isolation becomes something you can
   * demonstrate live, not just assert in a unit test. Switching must actually
   * change what the api layer returns.
   */
  it("switches which account's tokens the api layer returns", async () => {
    const user = userEvent.setup();
    renderWithQueryClient(<MockUserSwitcher />);

    expect((await getTokens()).total).toBe(8); // usr_demo

    await user.click(screen.getByLabelText(/mock data account/i));
    await user.click(await screen.findByRole("option", { name: /second account/i }));

    await waitFor(() => expect(getCurrentMockUserId()).toBe("usr_second"));
    expect((await getTokens()).total).toBe(3); // usr_second
  });

  it("persists the choice so it survives a reload", async () => {
    const user = userEvent.setup();
    renderWithQueryClient(<MockUserSwitcher />);

    await user.click(screen.getByLabelText(/mock data account/i));
    await user.click(await screen.findByRole("option", { name: /second account/i }));

    await waitFor(() =>
      expect(window.localStorage.getItem("tripwire_mock_user")).toBe("usr_second"),
    );
  });

  /**
   * Cached responses belong to the previous identity, so leaving them in place
   * would show one account's tokens under another account's name — exactly the
   * leak this switcher exists to disprove.
   */
  it("clears the query cache on switch so no stale data survives", async () => {
    const user = userEvent.setup();
    const { queryClient } = renderWithQueryClient(<MockUserSwitcher />);

    queryClient.setQueryData(["tokens", "list", {}], { tokens: [], total: 99 });
    expect(queryClient.getQueryData(["tokens", "list", {}])).toBeDefined();

    await user.click(screen.getByLabelText(/mock data account/i));
    await user.click(await screen.findByRole("option", { name: /second account/i }));

    await waitFor(() =>
      expect(queryClient.getQueryData(["tokens", "list", {}])).toBeUndefined(),
    );
  });
});
