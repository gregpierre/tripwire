// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";

import { renderWithQueryClient } from "@/test/render-with-query-client";
import { resetMockStore } from "@/lib/mocks/mock-api";

import { TokenDetailView } from "./token-detail-view";

const AWS_KEY = "tkn_79f8f3ed27f841f1"; // armed, aws_keys, simulated mode
const DB_ROW = "tkn_9adc02b1c9464d05"; // armed, db_row

beforeEach(() => {
  resetMockStore();
});

describe("TokenDetailView", () => {
  it("renders the token's name, status, and type-specific artifact fields", async () => {
    renderWithQueryClient(<TokenDetailView tokenId={AWS_KEY} />);

    expect(await screen.findByText("Break-glass AWS key")).toBeInTheDocument();
    expect(screen.getByText("Armed")).toBeInTheDocument();
    // artifacts bag, flattened by getArtifactFields.
    expect(screen.getByText("AKIA-XVNR3OB5-DECOY44")).toBeInTheDocument();
    expect(screen.getByText("us-east-1")).toBeInTheDocument();
  });

  /**
   * A simulated AWS key looks real but AWS has never heard of it, so it can
   * never fire. A token that silently cannot work is worse than no token —
   * the detail page has to say so.
   */
  it("warns that a simulated AWS key can never fire", async () => {
    renderWithQueryClient(<TokenDetailView tokenId={AWS_KEY} />);
    await screen.findByText("Break-glass AWS key");

    expect(screen.getByText("This key is simulated.")).toBeInTheDocument();
    expect(screen.getByText(/cannot fire/i)).toBeInTheDocument();
  });

  it("renders per-field artifacts for a database row, not a JSON blob", async () => {
    renderWithQueryClient(<TokenDetailView tokenId={DB_ROW} />);

    expect(await screen.findByText("prod.users honeyrow")).toBeInTheDocument();
    expect(screen.getByText("l.chen.xxxernoilvc38j7vwlfmlryv@localhost")).toBeInTheDocument();
    expect(screen.getByText("users")).toBeInTheDocument();
  });

  /**
   * The backend answers 404 for both "no such token" and "not yours", so the
   * UI can't distinguish them either — and must not try. Ownership scoping
   * lives in the server's owner_id filter, not here.
   */
  it("shows a not-found state, with no disable/re-arm action, for an unknown id", async () => {
    renderWithQueryClient(<TokenDetailView tokenId="tkn_does_not_exist" />);

    expect(await screen.findByText("Token not found")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /disable|re-arm/i })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /back to dashboard/i })).toHaveAttribute(
      "href",
      "/dashboard",
    );
  });
});
