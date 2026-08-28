"use client";

import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";

import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { CommonFields } from "@/components/wizard/common-fields";
import {
  apiEndpointStepSchema,
  type ApiEndpointStepValues,
  type CommonFieldsValues,
} from "@/lib/wizard-schemas";
import type { DeployTokenConfig } from "@/lib/api/types";

interface ConfigureApiEndpointProps {
  defaults?: Partial<ApiEndpointStepValues>;
  // See the same-named prop in configure-aws-key.tsx for why this carries
  // the current values rather than being a bare signal.
  onBack: (common: CommonFieldsValues) => void;
  onNext: (common: CommonFieldsValues, config: DeployTokenConfig) => void;
}

export function ConfigureApiEndpoint({ defaults, onBack, onNext }: ConfigureApiEndpointProps) {
  const form = useForm<ApiEndpointStepValues>({
    resolver: zodResolver(apiEndpointStepSchema),
    defaultValues: {
      name: defaults?.name ?? "",
      placementHint: defaults?.placementHint ?? "",
      alertChannels: defaults?.alertChannels ?? ["email"],
      tags: defaults?.tags ?? "",
      config: {
        path: defaults?.config?.path ?? "",
        method: defaults?.config?.method ?? "GET",
      },
    },
  });

  function onSubmit(values: ApiEndpointStepValues) {
    const { config, tags, ...common } = values;
    onNext(
      { ...common, tags },
      { type: "api-endpoint", path: config.path, method: config.method },
    );
  }

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="flex flex-col gap-4">
      <CommonFields
        register={form.register}
        control={form.control}
        errors={form.formState.errors}
      />

      <Field data-invalid={!!form.formState.errors.config?.path}>
        <FieldLabel htmlFor="path">Path</FieldLabel>
        <Input
          id="path"
          placeholder="/v1/admin/export"
          aria-invalid={!!form.formState.errors.config?.path}
          {...form.register("config.path")}
        />
        <FieldError errors={[form.formState.errors.config?.path]} />
      </Field>

      <Field data-invalid={!!form.formState.errors.config?.method}>
        <FieldLabel htmlFor="method">Method</FieldLabel>
        <Controller
          control={form.control}
          name="config.method"
          render={({ field }) => (
            <Select value={field.value} onValueChange={field.onChange}>
              <SelectTrigger id="method" aria-label="Method">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="GET">GET</SelectItem>
                <SelectItem value="POST">POST</SelectItem>
              </SelectContent>
            </Select>
          )}
        />
        <FieldError errors={[form.formState.errors.config?.method]} />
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
