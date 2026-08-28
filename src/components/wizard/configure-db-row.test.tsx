// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { ConfigureDbRow } from "./configure-db-row";

async function fillCommon(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText(/^name$/i), "Customer honeyrow");
  await user.type(screen.getByLabelText(/where will you plant this/i), "row 4411");
}

describe("ConfigureDbRow", () => {
  it("starts with exactly one empty field row", () => {
    render(<ConfigureDbRow onBack={vi.fn()} onNext={vi.fn()} />);

    expect(screen.getByLabelText("Field 1 name")).toBeInTheDocument();
    expect(screen.queryByLabelText("Field 2 name")).not.toBeInTheDocument();
    // Removing the only row would leave zero, so it starts disabled.
    expect(screen.getByRole("button", { name: /remove field 1/i })).toBeDisabled();
  });

  it("adds and removes field rows", async () => {
    const user = userEvent.setup();
    render(<ConfigureDbRow onBack={vi.fn()} onNext={vi.fn()} />);

    await user.click(screen.getByRole("button", { name: /add field/i }));
    expect(screen.getByLabelText("Field 2 name")).toBeInTheDocument();
    // With two rows, removal is allowed again.
    expect(screen.getByRole("button", { name: /remove field 1/i })).toBeEnabled();

    await user.click(screen.getByRole("button", { name: /remove field 2/i }));
    expect(screen.queryByLabelText("Field 2 name")).not.toBeInTheDocument();
  });

  it("builds a fields object from the key/value rows and submits", async () => {
    const onNext = vi.fn();
    const user = userEvent.setup();
    render(<ConfigureDbRow onBack={vi.fn()} onNext={onNext} />);

    await fillCommon(user);
    await user.type(screen.getByLabelText(/table name/i), "customers.billing_contacts");
    await user.type(screen.getByLabelText("Field 1 name"), "email");
    await user.type(screen.getByLabelText("Field 1 value"), "a@example.com");

    await user.click(screen.getByRole("button", { name: /add field/i }));
    await user.type(screen.getByLabelText("Field 2 name"), "role");
    await user.type(screen.getByLabelText("Field 2 value"), "admin");

    await user.click(screen.getByRole("button", { name: /review/i }));

    expect(onNext).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Customer honeyrow" }),
      {
        type: "database-row",
        tableName: "customers.billing_contacts",
        fields: { email: "a@example.com", role: "admin" },
      },
    );
  });

  it("rejects a row with an empty value", async () => {
    const onNext = vi.fn();
    const user = userEvent.setup();
    render(<ConfigureDbRow onBack={vi.fn()} onNext={onNext} />);

    await fillCommon(user);
    await user.type(screen.getByLabelText(/table name/i), "t");
    await user.type(screen.getByLabelText("Field 1 name"), "email");
    // Field 1 value left blank.
    await user.click(screen.getByRole("button", { name: /review/i }));

    expect(await screen.findByText(/field value can't be empty/i)).toBeInTheDocument();
    expect(onNext).not.toHaveBeenCalled();
  });

  it("requires a table name", async () => {
    const onNext = vi.fn();
    const user = userEvent.setup();
    render(<ConfigureDbRow onBack={vi.fn()} onNext={onNext} />);

    await fillCommon(user);
    await user.type(screen.getByLabelText("Field 1 name"), "email");
    await user.type(screen.getByLabelText("Field 1 value"), "a@example.com");
    await user.click(screen.getByRole("button", { name: /review/i }));

    expect(await screen.findByText(/name the table/i)).toBeInTheDocument();
    expect(onNext).not.toHaveBeenCalled();
  });
});
