// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { renderWithQueryClient } from "@/test/render-with-query-client";
import { resetMockStore, setMockTokens } from "@/lib/mocks/mock-api";

import { TokenList } from "./token-list";

/**
 * Fixture facts (mocks/data/tokens.json, generated from the real backend):
 * 7 tokens — 3 armed, 3 triggered, 1 disabled. Two decoy_file tokens share
 * the name "Finance share credentials", so tests anchor on a unique name.
 */
const TOTAL = 7;
const TRIGGERED = 3;
const UNIQUE_NAME = "Break-glass AWS key"; // armed, aws_keys

beforeEach(() => {
  resetMockStore();
});

/** Every card carries exactly one status action, so this counts visible cards. */
function visibleCards(): HTMLElement[] {
  return screen.getAllByRole("button", { name: /disable|re-arm/i });
}

describe("TokenList", () => {
  it("renders every token the backend returned", async () => {
    renderWithQueryClient(<TokenList />);

    expect(await screen.findByText(UNIQUE_NAME)).toBeInTheDocument();
    expect(visibleCards()).toHaveLength(TOTAL);
  });

  it("filters to only triggered tokens via the status tabs", async () => {
    const user = userEvent.setup();
    renderWithQueryClient(<TokenList />);
    await screen.findByText(UNIQUE_NAME);

    await user.click(screen.getByRole("tab", { name: "Triggered" }));

    await waitFor(() => expect(visibleCards()).toHaveLength(TRIGGERED));
    // The armed AWS key is filtered out.
    expect(screen.queryByText(UNIQUE_NAME)).not.toBeInTheDocument();
  });

  /**
   * Regression: Base UI's SelectValue renders the raw value unless given a
   * function child to format it, so the trigger read "aws_keys" instead of
   * "AWS access key".
   */
  it("shows the human label, not the raw enum value, in the type filter", async () => {
    const user = userEvent.setup();
    renderWithQueryClient(<TokenList />);
    await screen.findByText(UNIQUE_NAME);

    const typeFilter = screen.getByRole("combobox", { name: /token type/i });
    await user.click(typeFilter);
    await user.click(await screen.findByRole("option", { name: "AWS access key" }));

    await waitFor(() => expect(typeFilter).toHaveTextContent("AWS access key"));
    expect(typeFilter).not.toHaveTextContent("aws_keys");
  });

  it("filters by name search, case-insensitively", async () => {
    const user = userEvent.setup();
    renderWithQueryClient(<TokenList />);
    await screen.findByText(UNIQUE_NAME);

    await user.type(screen.getByPlaceholderText(/search name or placement/i), "HONEYROW");

    expect(await screen.findByText("prod.users honeyrow")).toBeInTheDocument();
    expect(screen.queryByText(UNIQUE_NAME)).not.toBeInTheDocument();
  });

  it("shows a dedicated empty state when no tokens exist yet, with a deploy link", async () => {
    setMockTokens([]);
    renderWithQueryClient(<TokenList />);

    expect(await screen.findByText("No honeytokens deployed yet")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /deploy a honeytoken/i })).toHaveAttribute(
      "href",
      "/deploy",
    );
  });

  /**
   * Two different empty states. "You have none" needs a deploy link; "your
   * filters match none" needs a way back — offering "deploy a token" to
   * someone who has seven would be actively misleading.
   */
  it("shows a different empty state, with a clear-filters action, when filters match nothing", async () => {
    const user = userEvent.setup();
    renderWithQueryClient(<TokenList />);
    await screen.findByText(UNIQUE_NAME);

    await user.type(screen.getByPlaceholderText(/search name or placement/i), "no such token");

    expect(await screen.findByText("No tokens match these filters")).toBeInTheDocument();
    expect(screen.getByText(/nothing matches this combination/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /clear filters/i }));
    expect(await screen.findByText(UNIQUE_NAME)).toBeInTheDocument();
  });
});
