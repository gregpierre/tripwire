import { Controller, type FieldErrors, type UseFormRegister } from "react-hook-form";

import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { CommonFieldsValues } from "@/lib/wizard-schemas";
import type { AlertChannel } from "@/lib/api/types";

/**
 * This fragment mounts inside four *different* react-hook-form instances
 * (one per token type), each extending `CommonFieldsValues` with its own
 * `config` shape. RHF's `Control`/`UseFormRegister`/`FieldErrors` generics are
 * invariant, so e.g. `Control<AwsKeyStepValues>` is not assignable to
 * `Control<CommonFieldsValues>` even though every field this component
 * touches exists on both — TypeScript has no way to know the extra `config`
 * field is irrelevant here.
 *
 * `any` on the props is a deliberate, narrow escape valve for exactly that
 * mismatch. It's cast back to `FieldErrors<CommonFieldsValues>` immediately
 * below so the JSX still gets real field-name checking; every parent form
 * separately gets full zodResolver validation for its own complete shape
 * (these fields included) via `commonFieldsSchema.extend(...)` in
 * wizard-schemas.ts.
 */
// Bare `any` throughout, not `UseFormRegister<any>`/`Control<any>`/
// `FieldErrors<any>` — those generic *instantiations* still carry structural
// constraints derived from their type parameter (e.g. `Control<any>`'s
// internal `validate` callback narrows its `name` param to that shape's
// field paths), so a concretely-typed Control<SomeStepValues> still fails to
// satisfy them. Bare `any` is the actual escape hatch: assigning any value to
// an `any`-typed property is unconditionally allowed.
/* eslint-disable @typescript-eslint/no-explicit-any */
type CommonFormLike = {
  register: UseFormRegister<any>;
  control: any;
  errors: FieldErrors<any>;
};
/* eslint-enable @typescript-eslint/no-explicit-any */

const ALERT_CHANNELS: { value: AlertChannel; label: string }[] = [
  { value: "email", label: "Email" },
  { value: "slack", label: "Slack" },
  { value: "sns", label: "SNS" },
];

/** The fields every token type shares: name, alert channels, tags, placement. */
export function CommonFields({ register, control, errors }: CommonFormLike) {
  const fieldErrors = errors as FieldErrors<CommonFieldsValues>;

  return (
    <>
      <Field data-invalid={!!fieldErrors.name}>
        <FieldLabel htmlFor="name">Name</FieldLabel>
        <Input
          id="name"
          placeholder="Finance S3 decoy key"
          aria-invalid={!!fieldErrors.name}
          {...register("name")}
        />
        <FieldError errors={[fieldErrors.name]} />
      </Field>

      <Field data-invalid={!!fieldErrors.placementHint}>
        <FieldLabel htmlFor="placementHint">Where will you plant this?</FieldLabel>
        <Textarea
          id="placementHint"
          rows={2}
          placeholder="~/.aws/credentials on jump-box-03, profile [finance-reporting]"
          aria-invalid={!!fieldErrors.placementHint}
          {...register("placementHint")}
        />
        <FieldError errors={[fieldErrors.placementHint]} />
      </Field>

      <Field data-invalid={!!fieldErrors.alertChannels}>
        <FieldLabel>Alert channels</FieldLabel>
        <Controller
          control={control}
          name="alertChannels"
          render={({ field }) => (
            <div className="flex flex-col gap-2">
              {ALERT_CHANNELS.map((channel) => {
                const checked: boolean = field.value?.includes(channel.value) ?? false;
                return (
                  <label
                    key={channel.value}
                    className="flex items-center gap-2 text-sm font-normal"
                  >
                    <Checkbox
                      checked={checked}
                      onCheckedChange={(next) => {
                        const current: AlertChannel[] = field.value ?? [];
                        field.onChange(
                          next
                            ? [...current, channel.value]
                            : current.filter((c: AlertChannel) => c !== channel.value),
                        );
                      }}
                    />
                    {channel.label}
                  </label>
                );
              })}
            </div>
          )}
        />
        <FieldError errors={[fieldErrors.alertChannels]} />
      </Field>

      <Field>
        <FieldLabel htmlFor="tags">Tags (comma-separated, optional)</FieldLabel>
        <Input id="tags" placeholder="prod, finance" {...register("tags")} />
      </Field>
    </>
  );
}
