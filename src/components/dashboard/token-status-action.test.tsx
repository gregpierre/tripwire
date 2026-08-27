// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { renderWithQueryClient } from "@/test/render-with-query-client";
import { getToken } from "@/lib/api/tokens";
import { setCurrentMockUserId } from "@/lib/mocks/current-user";
import { resetMockStore } from "@/lib/mocks/seed";

import { TokenStatusAction } from "./token-status-action";

beforeEach(() => {
  resetMockStore();
  setCurrentMockUserId("usr_demo");
});

/**
 * These exercise the real mock api layer end-to-end (component -> mutation
 * hook -> lib/api/tokens -> in-memory store), not a mocked
 * updateTokenStatus. Rendering can't be checked in an actual browser in this
 * environment, so this is the strongest available substitute: real clicks,
 * real async state, real persistence check via a second read.
 */
describe("TokenStatusAction — disable/re-arm", () => {
  it("disables an armed token after confirming", async () => {
    const user = userEvent.setup();
    const { token } = await getToken("tok_5b2e91"); // seeded as armed
    expect(token.status).toBe("armed");

    renderWithQueryClient(<TokenStatusAction token={token} />);

    await user.click(screen.getByRole("button", { name: /disable/i }));

    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent(token.name);
    expect(dialog).toHaveTextContent(/own tests/i);

    await user.click(screen.getByRole("button", { name: /yes, disable/i }));

    // Mutation latency is forced to 0 under test, so the dialog may already
    // be gone by the time we check — waitFor covers both "already gone" and
    // "gone shortly", unlike waitForElementToBeRemoved which requires the
    // element to still be present at the start of the wait.
    await waitFor(() =>
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
    );

    const { token: reread } = await getToken("tok_5b2e91");
    expect(reread.status).toBe("disabled");
  });

  it("re-arms a disabled token after confirming", async () => {
    const user = userEvent.setup();
    const { token } = await getToken("tok_16bd42"); // seeded as disabled
    expect(token.status).toBe("disabled");

    renderWithQueryClient(<TokenStatusAction token={token} />);

    await user.click(screen.getByRole("button", { name: /re-arm/i }));

    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent(/watching/i);

    await user.click(screen.getByRole("button", { name: /yes, re-arm/i }));

    // Mutation latency is forced to 0 under test, so the dialog may already
    // be gone by the time we check — waitFor covers both "already gone" and
    // "gone shortly", unlike waitForElementToBeRemoved which requires the
    // element to still be present at the start of the wait.
    await waitFor(() =>
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
    );

    const { token: reread } = await getToken("tok_16bd42");
    expect(reread.status).toBe("armed");
  });

  it("does not change status when the dialog is cancelled", async () => {
    const user = userEvent.setup();
    const { token } = await getToken("tok_5b2e91");

    renderWithQueryClient(<TokenStatusAction token={token} />);

    await user.click(screen.getByRole("button", { name: /disable/i }));
    await screen.findByRole("alertdialog");

    await user.click(screen.getByRole("button", { name: /cancel/i }));
    // Mutation latency is forced to 0 under test, so the dialog may already
    // be gone by the time we check — waitFor covers both "already gone" and
    // "gone shortly", unlike waitForElementToBeRemoved which requires the
    // element to still be present at the start of the wait.
    await waitFor(() =>
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
    );

    const { token: reread } = await getToken("tok_5b2e91");
    expect(reread.status).toBe("armed");
  });
});
