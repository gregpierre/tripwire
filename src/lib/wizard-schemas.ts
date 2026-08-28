import { z } from "zod";

/**
 * Validation for the deploy wizard.
 *
 * Only the fields that mean the same thing for every token type are validated
 * here. Per-type `options` come from GET /api/token-types and are validated by
 * the backend, which is the only place that knows what a given type accepts —
 * duplicating those rules client-side is exactly how a wizard drifts away from
 * its generator.
 */
export const deployDetailsSchema = z.object({
  name: z
    .string()
    .min(1, "Give this token a name.")
    .max(120, "Keep it under 120 characters."),
  /**
   * Required here even though the API allows it empty. It is the first line of
   * every alert, and at 3am "where did I put this" is the question that has to
   * be answered instantly.
   */
  placement: z
    .string()
    .min(1, "Say where you're planting this — it's the first line of every alert."),
  description: z.string(),
});

export type DeployDetailsValues = z.infer<typeof deployDetailsSchema>;
