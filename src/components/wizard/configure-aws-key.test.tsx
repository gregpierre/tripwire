// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { ConfigureAwsKey } from "./configure-aws-key";

describe("ConfigureAwsKey", () => {
  it("submits common fields plus a simulated-mode config", async () => {
    const onNext = vi.fn();
    const user = userEvent.setup();
    render(<ConfigureAwsKey onBack={vi.fn()} onNext={onNext} />);

    await user.type(screen.getByLabelText(/^name$/i), "Finance key");
    await user.type(
      screen.getByLabelText(/where will you plant this/i),
      "~/.aws/credentials",
    );
    // email is pre-checked by default; leave it and submit.
    await user.click(screen.getByRole("button", { name: /review/i }));

    expect(onNext).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Finance key",
        placementHint: "~/.aws/credentials",
        alertChannels: ["email"],
      }),
      { type: "aws-access-key", region: "us-east-1", mode: "simulated" },
    );
  });

  it("blocks submission without a name, and never calls onNext", async () => {
    const onNext = vi.fn();
    const user = userEvent.setup();
    render(<ConfigureAwsKey onBack={vi.fn()} onNext={onNext} />);

    await user.click(screen.getByRole("button", { name: /review/i }));

    expect(await screen.findByText(/give this token a name/i)).toBeInTheDocument();
    expect(onNext).not.toHaveBeenCalled();
  });

  it("requires at least one alert channel", async () => {
    const onNext = vi.fn();
    const user = userEvent.setup();
    render(<ConfigureAwsKey onBack={vi.fn()} onNext={onNext} />);

    await user.type(screen.getByLabelText(/^name$/i), "x");
    await user.type(screen.getByLabelText(/where will you plant this/i), "x");
    // Uncheck the default "email" so zero channels are selected.
    await user.click(screen.getByRole("checkbox", { name: /email/i }));
    await user.click(screen.getByRole("button", { name: /review/i }));

    expect(await screen.findByText(/pick at least one alert channel/i)).toBeInTheDocument();
    expect(onNext).not.toHaveBeenCalled();
  });

  /**
   * The wizard's UI never lets the user pick "live" mode — Person A's
   * backend doesn't exist yet — but the option is still shown, visibly
   * disabled, rather than hidden, so the design intent is legible.
   */
  it("shows live mode as visibly disabled, not hidden", () => {
    render(<ConfigureAwsKey onBack={vi.fn()} onNext={vi.fn()} />);

    // Base UI's RadioGroupItem renders a <span role="radio">, not a native
    // <input>, so it signals disabled via aria-disabled rather than the
    // native `disabled` attribute jest-dom's toBeDisabled() checks for.
    const liveOption = screen.getByRole("radio", { name: /live/i });
    expect(liveOption).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("radio", { name: /simulated/i })).toBeChecked();
  });

  it("calls onBack when Back is clicked", async () => {
    const onBack = vi.fn();
    const user = userEvent.setup();
    render(<ConfigureAwsKey onBack={onBack} onNext={vi.fn()} />);

    await user.click(screen.getByRole("button", { name: /back/i }));
    expect(onBack).toHaveBeenCalled();
  });

  it("restores previously entered values when navigating back to this step", () => {
    render(
      <ConfigureAwsKey
        onBack={vi.fn()}
        onNext={vi.fn()}
        defaults={{
          name: "Existing name",
          placementHint: "Existing hint",
          alertChannels: ["slack"],
          tags: "prod",
          config: { region: "eu-west-1" },
        }}
      />,
    );

    expect(screen.getByLabelText(/^name$/i)).toHaveValue("Existing name");
    expect(screen.getByLabelText(/tags/i)).toHaveValue("prod");
  });
});
