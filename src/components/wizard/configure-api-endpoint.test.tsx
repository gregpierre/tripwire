// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { ConfigureApiEndpoint } from "./configure-api-endpoint";

async function fillCommon(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText(/^name$/i), "Admin export decoy");
  await user.type(screen.getByLabelText(/where will you plant this/i), "stale wiki page");
}

describe("ConfigureApiEndpoint", () => {
  it("defaults to GET", () => {
    render(<ConfigureApiEndpoint onBack={vi.fn()} onNext={vi.fn()} />);
    expect(screen.getByRole("combobox", { name: /method/i })).toHaveTextContent("GET");
  });

  it("submits the path and method", async () => {
    const onNext = vi.fn();
    const user = userEvent.setup();
    render(<ConfigureApiEndpoint onBack={vi.fn()} onNext={onNext} />);

    await fillCommon(user);
    await user.type(screen.getByLabelText(/^path$/i), "/v1/admin/export");
    await user.click(screen.getByRole("combobox", { name: /method/i }));
    await user.click(await screen.findByRole("option", { name: "POST" }));
    await user.click(screen.getByRole("button", { name: /review/i }));

    expect(onNext).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Admin export decoy" }),
      { type: "api-endpoint", path: "/v1/admin/export", method: "POST" },
    );
  });

  it("requires a path", async () => {
    const onNext = vi.fn();
    const user = userEvent.setup();
    render(<ConfigureApiEndpoint onBack={vi.fn()} onNext={onNext} />);

    await fillCommon(user);
    await user.click(screen.getByRole("button", { name: /review/i }));

    expect(await screen.findByText(/give it a path/i)).toBeInTheDocument();
    expect(onNext).not.toHaveBeenCalled();
  });

  it("rejects a path missing its leading slash", async () => {
    const onNext = vi.fn();
    const user = userEvent.setup();
    render(<ConfigureApiEndpoint onBack={vi.fn()} onNext={onNext} />);

    await fillCommon(user);
    await user.type(screen.getByLabelText(/^path$/i), "v1/admin/export");
    await user.click(screen.getByRole("button", { name: /review/i }));

    expect(await screen.findByText(/should start with a \//i)).toBeInTheDocument();
    expect(onNext).not.toHaveBeenCalled();
  });
});
