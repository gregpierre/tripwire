// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";

import { renderWithQueryClient } from "@/test/render-with-query-client";
import { setCurrentMockUserId } from "@/lib/mocks/current-user";
import { resetMockStore } from "@/lib/mocks/seed";

import { TokenDetailView } from "./token-detail-view";

beforeEach(() => {
  resetMockStore();
  setCurrentMockUserId("usr_demo");
});

describe("TokenDetailView", () => {
  it("renders the token's name, status, and type-specific metadata fields", async () => {
    renderWithQueryClient(<TokenDetailView tokenId="tok_a71f03" />);

    expect(await screen.findByText("Finance S3 decoy key")).toBeInTheDocument();
    expect(screen.getByText("Triggered")).toBeInTheDocument();
    // aws-access-key metadata fields, flattened by getMetadataFields.
    expect(screen.getByText("AKIA-TW7X2QMD-DECOY41")).toBeInTheDocument();
    expect(screen.getByText("us-east-1")).toBeInTheDocument();
  });

  it("renders a per-field database row preview, not a JSON blob", async () => {
    renderWithQueryClient(<TokenDetailView tokenId="tok_c40d7a" />);

    expect(await screen.findByText("customers.billing_contacts honeyrow")).toBeInTheDocument();
    expect(screen.getByText("m.delacroix-webb@northgate-holdings.example")).toBeInTheDocument();
  });

  it("shows a not-found state, with no disable/re-arm action, for an unknown id", async () => {
    renderWithQueryClient(<TokenDetailView tokenId="tok_does_not_exist" />);

    expect(await screen.findByText("Token not found")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /disable|re-arm/i })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /back to dashboard/i })).toHaveAttribute(
      "href",
      "/dashboard",
    );
  });

  it("shows a not-found state for a token owned by another user", async () => {
    setCurrentMockUserId("usr_second");

    renderWithQueryClient(<TokenDetailView tokenId="tok_a71f03" />); // belongs to usr_demo

    expect(await screen.findByText("Token not found")).toBeInTheDocument();
  });
});
