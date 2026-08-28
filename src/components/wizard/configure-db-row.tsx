"use client";

import { Trash2 } from "lucide-react";
import { useFieldArray, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";

import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { CommonFields } from "@/components/wizard/common-fields";
import {
  dbRowStepSchema,
  type CommonFieldsValues,
  type DbRowStepValues,
} from "@/lib/wizard-schemas";
import type { DeployTokenConfig } from "@/lib/api/types";

interface ConfigureDbRowProps {
  defaults?: Partial<DbRowStepValues>;
  // See the same-named prop in configure-aws-key.tsx for why this carries
  // the current values rather than being a bare signal.
  onBack: (common: CommonFieldsValues) => void;
  onNext: (common: CommonFieldsValues, config: DeployTokenConfig) => void;
}

export function ConfigureDbRow({ defaults, onBack, onNext }: ConfigureDbRowProps) {
  const form = useForm<DbRowStepValues>({
    resolver: zodResolver(dbRowStepSchema),
    defaultValues: {
      name: defaults?.name ?? "",
      placementHint: defaults?.placementHint ?? "",
      alertChannels: defaults?.alertChannels ?? ["email"],
      tags: defaults?.tags ?? "",
      config: {
        tableName: defaults?.config?.tableName ?? "",
        fields: defaults?.config?.fields ?? [{ key: "", value: "" }],
      },
    },
  });

  const fieldArray = useFieldArray({ control: form.control, name: "config.fields" });

  function onSubmit(values: DbRowStepValues) {
    const { config, tags, ...common } = values;
    const fields = Object.fromEntries(config.fields.map((f) => [f.key, f.value]));
    onNext({ ...common, tags }, { type: "database-row", tableName: config.tableName, fields });
  }

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="flex flex-col gap-4">
      <CommonFields
        register={form.register}
        control={form.control}
        errors={form.formState.errors}
      />

      <Field data-invalid={!!form.formState.errors.config?.tableName}>
        <FieldLabel htmlFor="tableName">Table name</FieldLabel>
        <Input
          id="tableName"
          placeholder="customers.billing_contacts"
          aria-invalid={!!form.formState.errors.config?.tableName}
          {...form.register("config.tableName")}
        />
        <FieldError errors={[form.formState.errors.config?.tableName]} />
      </Field>

      <Field data-invalid={!!form.formState.errors.config?.fields}>
        <FieldLabel>Fake row fields</FieldLabel>
        <div className="flex flex-col gap-2">
          {fieldArray.fields.map((field, index) => {
            const rowError = form.formState.errors.config?.fields?.[index];
            return (
              <div key={field.id} className="flex flex-col gap-1">
                <div className="flex gap-2">
                  <Input
                    placeholder="column name"
                    aria-label={`Field ${index + 1} name`}
                    aria-invalid={!!rowError?.key}
                    {...form.register(`config.fields.${index}.key`)}
                  />
                  <Input
                    placeholder="fake value"
                    aria-label={`Field ${index + 1} value`}
                    aria-invalid={!!rowError?.value}
                    {...form.register(`config.fields.${index}.value`)}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Remove field ${index + 1}`}
                    disabled={fieldArray.fields.length === 1}
                    onClick={() => fieldArray.remove(index)}
                  >
                    <Trash2 className="text-muted-foreground size-4" />
                  </Button>
                </div>
                <FieldError errors={[rowError?.key, rowError?.value]} />
              </div>
            );
          })}
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="w-fit"
          onClick={() => fieldArray.append({ key: "", value: "" })}
        >
          Add field
        </Button>
        <FieldError
          errors={[
            // A base-level array error (e.g. "add at least one field") lands
            // on `.root`, not on any individual row.
            form.formState.errors.config?.fields?.root ?? form.formState.errors.config?.fields,
          ]}
        />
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
