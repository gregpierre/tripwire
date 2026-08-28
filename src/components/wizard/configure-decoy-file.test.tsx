// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { ConfigureDecoyFile } from "./configure-decoy-file";

async function fillCommon(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText(/^name$/i), "Ops share decoy");
  await user.type(screen.getByLabelText(/where will you plant this/i), "shared drive");
}

describe("ConfigureDecoyFile", () => {
  it("defaults to the passwords template", () => {
    render(<ConfigureDecoyFile onBack={vi.fn()} onNext={vi.fn()} />);

    expect(screen.getByLabelText(/file name/i)).toHaveValue("passwords.txt");
    expect(screen.getByRole("radio", { name: /passwords\.txt/i })).toBeChecked();
  });

  it("submits the chosen file name and template", async () => {
    const onNext = vi.fn();
    const user = userEvent.setup();
    render(<ConfigureDecoyFile onBack={vi.fn()} onNext={onNext} />);

    await fillCommon(user);
    await user.click(screen.getByRole("radio", { name: /ssh private key/i }));
    await user.click(screen.getByRole("button", { name: /review/i }));

    expect(onNext).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Ops share decoy" }),
      { type: "decoy-file", fileName: "passwords.txt", template: "ssh-keys" },
    );
  });

  it("requires a file name", async () => {
    const onNext = vi.fn();
    const user = userEvent.setup();
    render(<ConfigureDecoyFile onBack={vi.fn()} onNext={onNext} />);

    await fillCommon(user);
    await user.clear(screen.getByLabelText(/file name/i));
    await user.click(screen.getByRole("button", { name: /review/i }));

    expect(await screen.findByText(/name the file/i)).toBeInTheDocument();
    expect(onNext).not.toHaveBeenCalled();
  });

  it("switching templates changes which radio is checked", async () => {
    const user = userEvent.setup();
    render(<ConfigureDecoyFile onBack={vi.fn()} onNext={vi.fn()} />);

    await user.click(screen.getByRole("radio", { name: /customer export/i }));

    expect(screen.getByRole("radio", { name: /customer export/i })).toBeChecked();
    expect(screen.getByRole("radio", { name: /passwords\.txt/i })).not.toBeChecked();
  });
});
