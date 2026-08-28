// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { renderWithQueryClient } from "@/test/render-with-query-client";
import { setCurrentMockUserId } from "@/lib/mocks/current-user";
import { resetMockStore, setUserTokens } from "@/lib/mocks/seed";

import { TokenList } from "./token-list";

beforeEach(() => {
  resetMockStore();
  setCurrentMockUserId("usr_demo");
});

describe("TokenList", () => {
  it("renders every seeded token for the current user", async () => {
    renderWithQueryClient(<TokenList />);

    expect(await screen.findByText("Finance S3 decoy key")).toBeInTheDocument();
    // 8 seeded tokens for usr_demo (see mocks/data/tokens.json).
    expect(screen.getAllByRole("button", { name: /disable|re-arm/i })).toHaveLength(8);
  });

  it("filters to only triggered tokens via the status tabs", async () => {
    const user = userEvent.setup();
    renderWithQueryClient(<TokenList />);
    await screen.findByText("Finance S3 decoy key");

    await user.click(screen.getByRole("tab", { name: "Triggered" }));

    // 6 tokens are seeded as triggered.
    expect(await screen.findByText("customers.billing_contacts honeyrow")).toBeInTheDocument();
    expect(screen.queryByText("Legacy jump-box credentials")).not.toBeInTheDocument(); // armed
    expect(screen.getAllByRole("button", { name: /disable|re-arm/i })).toHaveLength(6);
  });

  /**
   * Regression: Base UI's SelectValue renders the raw value unless given a
   * function child to format it, so the trigger read "aws-access-key" instead
   * of "AWS access key".
   */
  it("shows the human label, not the raw enum value, in the type filter", async () => {
    const user = userEvent.setup();
    renderWithQueryClient(<TokenList />);
    await screen.findByText("Finance S3 decoy key");

    const typeFilter = screen.getByRole("combobox", { name: /token type/i });
    await user.click(typeFilter);
    await user.click(await screen.findByRole("option", { name: "AWS access key" }));

    await waitFor(() => expect(typeFilter).toHaveTextContent("AWS access key"));
    expect(typeFilter).not.toHaveTextContent("aws-access-key");
  });

  it("filters by name search, case-insensitively", async () => {
    const user = userEvent.setup();
    renderWithQueryClient(<TokenList />);
    await screen.findByText("Finance S3 decoy key");

    await user.type(screen.getByPlaceholderText(/search by name/i), "HONEYROW");

    expect(await screen.findByText("customers.billing_contacts honeyrow")).toBeInTheDocument();
    expect(screen.getByText("prod.users honeyrow")).toBeInTheDocument();
    expect(screen.queryByText("Finance S3 decoy key")).not.toBeInTheDocument();
  });

  it("shows a dedicated empty state when no tokens exist yet, with a deploy link", async () => {
    setUserTokens("usr_demo", []);
    renderWithQueryClient(<TokenList />);

    expect(await screen.findByText("No honeytokens deployed yet")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /deploy a honeytoken/i })).toHaveAttribute(
      "href",
      "/deploy",
    );
  });

  it("shows a different empty state, with a clear-filters action, when filters match nothing", async () => {
    const user = userEvent.setup();
    renderWithQueryClient(<TokenList />);
    await screen.findByText("Finance S3 decoy key");

    await user.type(screen.getByPlaceholderText(/search by name/i), "no such token");

    expect(await screen.findByText("No tokens match these filters")).toBeInTheDocument();
    expect(
      screen.getByText(/nothing matches this combination/i),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /clear filters/i }));
    expect(await screen.findByText("Finance S3 decoy key")).toBeInTheDocument();
  });
});
