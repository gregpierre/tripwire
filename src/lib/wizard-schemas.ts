import { z } from "zod";

import type { DeployTokenConfig } from "@/lib/api/types";

/**
 * Validation for the deploy wizard's "configure" step.
 *
 * Split into a `commonFieldsSchema` (name, alert channels, tags, placement —
 * meaningful for every token type) and one schema per type's `config`. The
 * configure step merges the two for whichever type was chosen in step 1.
 */

export const commonFieldsSchema = z.object({
  name: z.string().min(1, "Give this token a name.").max(80, "Keep it under 80 characters."),
  alertChannels: z
    .array(z.enum(["email", "sns", "slack"]))
    .min(1, "Pick at least one alert channel."),
  // Comma-separated in the UI; split into Token.tags on submit.
  tags: z.string(),
  placementHint: z
    .string()
    .min(1, "Say where you're planting this — it's the difference between an alert and a mystery."),
});

export type CommonFieldsValues = z.infer<typeof commonFieldsSchema>;

export const awsKeyConfigSchema = z.object({
  region: z.string().min(1, "Pick a region."),
});

export const dbRowConfigSchema = z.object({
  tableName: z.string().min(1, "Name the table this row pretends to live in."),
  fields: z
    .array(
      z.object({
        key: z.string().min(1, "Field name can't be empty."),
        value: z.string().min(1, "Field value can't be empty."),
      }),
    )
    .min(1, "Add at least one fake field."),
});

export const decoyFileConfigSchema = z.object({
  fileName: z.string().min(1, "Name the file."),
  template: z.enum(["passwords", "ssh-keys", "customer-export"]),
});

export const apiEndpointConfigSchema = z.object({
  path: z
    .string()
    .min(1, "Give it a path.")
    .refine((v) => v.startsWith("/"), "Should start with a /, e.g. /v1/admin/export"),
  method: z.enum(["GET", "POST"]),
});

export type AwsKeyConfigValues = z.infer<typeof awsKeyConfigSchema>;
export type DbRowConfigValues = z.infer<typeof dbRowConfigSchema>;
export type DecoyFileConfigValues = z.infer<typeof decoyFileConfigSchema>;
export type ApiEndpointConfigValues = z.infer<typeof apiEndpointConfigSchema>;

/**
 * The full "configure" step is common fields + one type's config, nested
 * under `config` to mirror `DeployTokenRequest`'s own shape. One combined
 * schema per type, so each configure form gets full zodResolver validation
 * rather than validating the two halves separately.
 */
export const awsKeyStepSchema = commonFieldsSchema.extend({ config: awsKeyConfigSchema });
export const dbRowStepSchema = commonFieldsSchema.extend({ config: dbRowConfigSchema });
export const decoyFileStepSchema = commonFieldsSchema.extend({ config: decoyFileConfigSchema });
export const apiEndpointStepSchema = commonFieldsSchema.extend({ config: apiEndpointConfigSchema });

export type AwsKeyStepValues = z.infer<typeof awsKeyStepSchema>;
export type DbRowStepValues = z.infer<typeof dbRowStepSchema>;
export type DecoyFileStepValues = z.infer<typeof decoyFileStepSchema>;
export type ApiEndpointStepValues = z.infer<typeof apiEndpointStepSchema>;

/** Turns the comma-separated tags input into Token.tags. */
export function parseTags(raw: string): string[] {
  return raw
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);
}

/**
 * Summarizes a raw, pre-generation `DeployTokenConfig` for the review step.
 *
 * Deliberately separate from `getMetadataFields` in `lib/token-display.ts`,
 * which formats a *generated* Token's metadata (including fields like the
 * generated access key that don't exist yet at review time). This one only
 * ever sees what the user actually typed.
 */
export function getConfigSummaryFields(
  config: DeployTokenConfig,
): { label: string; value: string }[] {
  switch (config.type) {
    case "aws-access-key":
      return [
        { label: "Region", value: config.region },
        { label: "Mode", value: "Simulated" },
      ];
    case "database-row":
      return [
        { label: "Table", value: config.tableName },
        ...Object.entries(config.fields).map(([key, value]) => ({ label: key, value })),
      ];
    case "decoy-file":
      return [
        { label: "File name", value: config.fileName },
        { label: "Template", value: config.template },
      ];
    case "api-endpoint":
      return [
        { label: "Path", value: config.path },
        { label: "Method", value: config.method },
      ];
  }
}
