// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { renderWithQueryClient } from "@/test/render-with-query-client";
import { getTokens } from "@/lib/api/tokens";
import { setCurrentMockUserId } from "@/lib/mocks/current-user";
import { resetMockStore } from "@/lib/mocks/seed";

import { WizardShell } from "./wizard-shell";

beforeEach(() => {
  resetMockStore();
  setCurrentMockUserId("usr_demo");
});

describe("WizardShell", () => {
  it("deploys an AWS key token end to end and lands on the result step", async () => {
    const user = userEvent.setup();
    renderWithQueryClient(<WizardShell />);

    // Step 1: choose type.
    await user.click(screen.getByText("AWS access key"));

    // Step 2: configure.
    await user.type(screen.getByLabelText(/^name$/i), "Brand new AWS key");
    await user.type(screen.getByLabelText(/where will you plant this/i), "~/.aws/credentials");
    await user.click(screen.getByRole("button", { name: /review/i }));

    // Step 3: review — shows what was entered.
    expect(await screen.findByText("Brand new AWS key")).toBeInTheDocument();
    expect(screen.getByText("us-east-1")).toBeInTheDocument(); // default region
    await user.click(screen.getByRole("button", { name: /generate/i }));

    // Step 4: result.
    expect(await screen.findByText("Brand new AWS key is deployed")).toBeInTheDocument();
    expect(screen.getByText(/AKIA-/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^copy$/i })).toBeInTheDocument();
    // Not a decoy file — no download button.
    expect(screen.queryByRole("button", { name: /download/i })).not.toBeInTheDocument();

    // The token genuinely exists now, in the real mock store.
    const { tokens, total } = await getTokens({ search: "Brand new AWS key" });
    expect(total).toBe(1);
    expect(tokens[0].type).toBe("aws-access-key");
    expect(tokens[0].status).toBe("armed");
  });

  it("offers a download button only for decoy-file tokens", async () => {
    const user = userEvent.setup();
    renderWithQueryClient(<WizardShell />);

    await user.click(screen.getByText("Decoy file"));
    await user.type(screen.getByLabelText(/^name$/i), "Ops share decoy");
    await user.type(screen.getByLabelText(/where will you plant this/i), "shared drive");
    await user.click(screen.getByRole("button", { name: /review/i }));
    await user.click(await screen.findByRole("button", { name: /generate/i }));

    expect(
      await screen.findByRole("button", { name: /download passwords\.txt/i }),
    ).toBeInTheDocument();
  });

  it("preserves common fields but clears config when the type changes", async () => {
    const user = userEvent.setup();
    renderWithQueryClient(<WizardShell />);

    await user.click(screen.getByText("AWS access key"));
    await user.type(screen.getByLabelText(/^name$/i), "Reused name");
    await user.type(screen.getByLabelText(/where will you plant this/i), "Reused hint");
    await user.click(screen.getByRole("button", { name: /back/i }));

    // Back at step 1 — pick a different type entirely.
    await user.click(screen.getByText("API endpoint"));

    // The name/placement typed for the previous type are still there...
    expect(screen.getByLabelText(/^name$/i)).toHaveValue("Reused name");
    expect(screen.getByLabelText(/where will you plant this/i)).toHaveValue("Reused hint");
    // ...but this is genuinely the api-endpoint form, not leftover AWS fields.
    expect(screen.getByLabelText(/^path$/i)).toBeInTheDocument();
    expect(screen.queryByLabelText(/region/i)).not.toBeInTheDocument();
  });

  it("resets everything after 'Deploy another'", async () => {
    const user = userEvent.setup();
    renderWithQueryClient(<WizardShell />);

    await user.click(screen.getByText("AWS access key"));
    await user.type(screen.getByLabelText(/^name$/i), "First token");
    await user.type(screen.getByLabelText(/where will you plant this/i), "x");
    await user.click(screen.getByRole("button", { name: /review/i }));
    await user.click(await screen.findByRole("button", { name: /generate/i }));
    await screen.findByText("First token is deployed");

    await user.click(screen.getByRole("button", { name: /deploy another/i }));

    // Back at step 1, and the old name must NOT leak into a fresh form.
    expect(screen.getByText("AWS access key")).toBeInTheDocument();
    expect(screen.queryByLabelText(/^name$/i)).not.toBeInTheDocument();
    await user.click(screen.getByText("AWS access key"));
    expect(screen.getByLabelText(/^name$/i)).toHaveValue("");
  });

  it("shows a progress indicator that advances with each step", async () => {
    const user = userEvent.setup();
    renderWithQueryClient(<WizardShell />);

    expect(screen.getByText("1. Type")).toHaveClass("font-medium");

    await user.click(screen.getByText("AWS access key"));
    expect(screen.getByText("2. Configure")).toHaveClass("font-medium");
  });
});
