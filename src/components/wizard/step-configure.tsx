"use client";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";

import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { deployDetailsSchema, type DeployDetailsValues } from "@/lib/wizard-schemas";
import type { TokenTypeInfo } from "@/lib/api/types";

interface StepConfigureProps {
  info: TokenTypeInfo;
  defaults?: Partial<DeployDetailsValues>;
  optionValues: Record<string, string>;
  onOptionChange: (key: string, value: string) => void;
  onBack: (details: DeployDetailsValues) => void;
  onNext: (details: DeployDetailsValues) => void;
}

/**
 * One configure step for all nine token types.
 *
 * The per-type fields are rendered from `info.options`, which the backend
 * serves. There used to be four hand-written forms here; they could not
 * express nine types, and more importantly a hand-written form is a second
 * copy of the generator's contract that silently rots. The catalogue is
 * published precisely so this doesn't happen.
 *
 * Two option shapes exist, per the API docs:
 *   string  — free text, the string is the field's help text.
 *   object  — a fixed choice; keys are the values, values are per-choice hints
 *             (this is how `decoy_file.options.format` works).
 */
export function StepConfigure({
  info,
  defaults,
  optionValues,
  onOptionChange,
  onBack,
  onNext,
}: StepConfigureProps) {
  const form = useForm<DeployDetailsValues>({
    resolver: zodResolver(deployDetailsSchema),
    defaultValues: {
      name: defaults?.name ?? "",
      placement: defaults?.placement ?? "",
      description: defaults?.description ?? "",
    },
  });

  const options = Object.entries(info.options ?? {});

  return (
    <form
      onSubmit={form.handleSubmit(onNext)}
      noValidate
      className="flex flex-col gap-4"
    >
      <Field data-invalid={!!form.formState.errors.name}>
        <FieldLabel htmlFor="name">Name</FieldLabel>
        <Input
          id="name"
          placeholder="Finance share credentials"
          aria-invalid={!!form.formState.errors.name}
          {...form.register("name")}
        />
        <FieldError errors={[form.formState.errors.name]} />
      </Field>

      <Field data-invalid={!!form.formState.errors.placement}>
        <FieldLabel htmlFor="placement">Where will you plant this?</FieldLabel>
        <Textarea
          id="placement"
          rows={2}
          placeholder="\\fs01\finance\IT\passwords.txt"
          aria-invalid={!!form.formState.errors.placement}
          {...form.register("placement")}
        />
        <FieldDescription>
          This is the first line of every alert. Months from now it is the
          difference between &ldquo;a token fired&rdquo; and &ldquo;someone is on fs01&rdquo;.
        </FieldDescription>
        <FieldError errors={[form.formState.errors.placement]} />
      </Field>

      <Field>
        <FieldLabel htmlFor="description">Description (optional)</FieldLabel>
        <Input id="description" {...form.register("description")} />
      </Field>

      {options.map(([key, spec]) => {
        const label = key.replace(/_/g, " ");

        // Object spec => a fixed set of choices with a hint per choice.
        if (typeof spec === "object") {
          const choices = Object.entries(spec);
          const current = optionValues[key] ?? choices[0]?.[0] ?? "";
          return (
            <Field key={key}>
              <FieldLabel htmlFor={`option-${key}`} className="capitalize">
                {label}
              </FieldLabel>
              <Select
                value={current}
                onValueChange={(v) => v && onOptionChange(key, v)}
              >
                <SelectTrigger id={`option-${key}`} aria-label={label}>
                  <SelectValue>
                    {(v: string) => v.replace(/_/g, " ")}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {choices.map(([choice]) => (
                    <SelectItem key={choice} value={choice}>
                      {choice.replace(/_/g, " ")}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {/* The hint for the selected choice — this is the planting
                  advice, so it belongs in front of the user at choice time. */}
              {current && spec[current] && (
                <FieldDescription>{spec[current]}</FieldDescription>
              )}
            </Field>
          );
        }

        // String spec => free text, and the string itself is the help.
        return (
          <Field key={key}>
            <FieldLabel htmlFor={`option-${key}`} className="capitalize">
              {label}
            </FieldLabel>
            <Input
              id={`option-${key}`}
              value={optionValues[key] ?? ""}
              onChange={(e) => onOptionChange(key, e.target.value)}
            />
            <FieldDescription>{spec}</FieldDescription>
          </Field>
        );
      })}

      <div className="mt-2 flex justify-between">
        <Button type="button" variant="outline" onClick={() => onBack(form.getValues())}>
          Back
        </Button>
        <Button type="submit">Review</Button>
      </div>
    </form>
  );
}
