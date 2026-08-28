"use client";

import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";

import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { CommonFields } from "@/components/wizard/common-fields";
import {
  awsKeyStepSchema,
  type AwsKeyStepValues,
  type CommonFieldsValues,
} from "@/lib/wizard-schemas";
import type { DeployTokenConfig } from "@/lib/api/types";

const AWS_REGIONS = ["us-east-1", "us-east-2", "us-west-2", "eu-west-1"];

interface ConfigureAwsKeyProps {
  defaults?: Partial<AwsKeyStepValues>;
  // Receives the current (possibly invalid/unsubmitted) common-field values,
  // not just a bare signal — so the parent can preserve name/alerts/tags/
  // placement even when the user leaves via Back rather than a valid submit.
  onBack: (common: CommonFieldsValues) => void;
  onNext: (common: CommonFieldsValues, config: DeployTokenConfig) => void;
}

export function ConfigureAwsKey({ defaults, onBack, onNext }: ConfigureAwsKeyProps) {
  const form = useForm<AwsKeyStepValues>({
    resolver: zodResolver(awsKeyStepSchema),
    defaultValues: {
      name: defaults?.name ?? "",
      placementHint: defaults?.placementHint ?? "",
      alertChannels: defaults?.alertChannels ?? ["email"],
      tags: defaults?.tags ?? "",
      config: { region: defaults?.config?.region ?? "us-east-1" },
    },
  });

  function onSubmit(values: AwsKeyStepValues) {
    const { config, tags, ...common } = values;
    onNext(
      { ...common, tags },
      // mode is fixed to "simulated" here — the UI below never lets it be
      // anything else. See docs/token-types/aws-access-key.md for why "live"
      // needs Person A's backend and isn't offered as a real choice yet.
      { type: "aws-access-key", region: config.region, mode: "simulated" },
    );
  }

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="flex flex-col gap-4">
      <CommonFields
        register={form.register}
        control={form.control}
        errors={form.formState.errors}
      />

      <Field data-invalid={!!form.formState.errors.config?.region}>
        <FieldLabel htmlFor="region">Region</FieldLabel>
        <Controller
          control={form.control}
          name="config.region"
          render={({ field }) => (
            <Select value={field.value} onValueChange={field.onChange}>
              <SelectTrigger id="region" aria-label="Region">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {AWS_REGIONS.map((region) => (
                  <SelectItem key={region} value={region}>
                    {region}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        />
        <FieldError errors={[form.formState.errors.config?.region]} />
      </Field>

      <Field>
        <FieldLabel>Mode</FieldLabel>
        <RadioGroup value="simulated" aria-label="Key mode">
          <label className="flex items-start gap-2 text-sm font-normal">
            <RadioGroupItem value="simulated" className="mt-0.5" />
            <span>
              <span className="font-medium">Simulated</span> — a fabricated, inert key. No AWS
              resources created.
            </span>
          </label>
          <label className="text-muted-foreground flex items-start gap-2 text-sm font-normal opacity-60">
            <RadioGroupItem value="live" disabled className="mt-0.5" />
            <span>
              <span className="font-medium">Live</span> — a real IAM user with a deny-all
              boundary, detected via CloudTrail. Needs Person A&apos;s backend — not available yet.
            </span>
          </label>
        </RadioGroup>
        <FieldDescription>
          See docs/token-types/aws-access-key.md for what each mode actually detects.
        </FieldDescription>
      </Field>

      <div className="mt-2 flex justify-between">
        <Button type="button" variant="outline" onClick={() => onBack(form.getValues())}>
          Back
        </Button>
        <Button type="submit">Review</Button>
      </div>
    </form>
  );
}
