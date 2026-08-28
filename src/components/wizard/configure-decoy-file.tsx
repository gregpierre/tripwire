"use client";

import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";

import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { CommonFields } from "@/components/wizard/common-fields";
import {
  decoyFileStepSchema,
  type CommonFieldsValues,
  type DecoyFileStepValues,
} from "@/lib/wizard-schemas";
import type { DeployTokenConfig } from "@/lib/api/types";

const TEMPLATES: {
  value: DecoyFileStepValues["config"]["template"];
  label: string;
  description: string;
}[] = [
  { value: "passwords", label: "passwords.txt", description: "A handful of plausible-looking credential lines." },
  { value: "ssh-keys", label: "SSH private key", description: "Fake OpenSSH key block — header, footer, garbage inside." },
  { value: "customer-export", label: "Customer export (CSV)", description: "A few rows of fake customer records." },
];

interface ConfigureDecoyFileProps {
  defaults?: Partial<DecoyFileStepValues>;
  // See the same-named prop in configure-aws-key.tsx for why this carries
  // the current values rather than being a bare signal.
  onBack: (common: CommonFieldsValues) => void;
  onNext: (common: CommonFieldsValues, config: DeployTokenConfig) => void;
}

export function ConfigureDecoyFile({ defaults, onBack, onNext }: ConfigureDecoyFileProps) {
  const form = useForm<DecoyFileStepValues>({
    resolver: zodResolver(decoyFileStepSchema),
    defaultValues: {
      name: defaults?.name ?? "",
      placementHint: defaults?.placementHint ?? "",
      alertChannels: defaults?.alertChannels ?? ["email"],
      tags: defaults?.tags ?? "",
      config: {
        fileName: defaults?.config?.fileName ?? "passwords.txt",
        template: defaults?.config?.template ?? "passwords",
      },
    },
  });

  function onSubmit(values: DecoyFileStepValues) {
    const { config, tags, ...common } = values;
    onNext(
      { ...common, tags },
      { type: "decoy-file", fileName: config.fileName, template: config.template },
    );
  }

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="flex flex-col gap-4">
      <CommonFields
        register={form.register}
        control={form.control}
        errors={form.formState.errors}
      />

      <Field data-invalid={!!form.formState.errors.config?.fileName}>
        <FieldLabel htmlFor="fileName">File name</FieldLabel>
        <Input
          id="fileName"
          placeholder="passwords.txt"
          aria-invalid={!!form.formState.errors.config?.fileName}
          {...form.register("config.fileName")}
        />
        <FieldError errors={[form.formState.errors.config?.fileName]} />
      </Field>

      <Field data-invalid={!!form.formState.errors.config?.template}>
        <FieldLabel>Template</FieldLabel>
        <Controller
          control={form.control}
          name="config.template"
          render={({ field }) => (
            <RadioGroup value={field.value} onValueChange={field.onChange} aria-label="Template">
              {TEMPLATES.map((template) => (
                <label
                  key={template.value}
                  className="flex items-start gap-2 text-sm font-normal"
                >
                  <RadioGroupItem value={template.value} className="mt-0.5" />
                  <span>
                    <span className="font-medium">{template.label}</span> — {template.description}
                  </span>
                </label>
              ))}
            </RadioGroup>
          )}
        />
        <FieldError errors={[form.formState.errors.config?.template]} />
      </Field>

      <FieldDescription>
        You&apos;ll get the file to download on the next step, right after generating it.
      </FieldDescription>

      <div className="mt-2 flex justify-between">
        <Button type="button" variant="outline" onClick={() => onBack(form.getValues())}>
          Back
        </Button>
        <Button type="submit">Review</Button>
      </div>
    </form>
  );
}
