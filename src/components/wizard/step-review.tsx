import { TriangleAlert } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { TokenTypeInfo } from "@/lib/api/types";
import type { DeployDetailsValues } from "@/lib/wizard-schemas";

interface StepReviewProps {
  type: string;
  info: TokenTypeInfo;
  details: DeployDetailsValues;
  options: Record<string, string>;
  onBack: () => void;
  onConfirm: () => void;
  isSubmitting: boolean;
}

export function StepReview({
  type,
  info,
  details,
  options,
  onBack,
  onConfirm,
  isSubmitting,
}: StepReviewProps) {
  // `aws_keys` in simulated mode produces a key AWS has never heard of, so it
  // can never fire. Warning before generation is better than explaining after.
  const willBeInert = type === "aws_keys";

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader>
          <CardTitle className="eyebrow">{info.label}</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid grid-cols-1 gap-x-4 gap-y-3 text-sm sm:grid-cols-[max-content_1fr]">
            <dt className="text-muted-foreground">Name</dt>
            <dd>{details.name}</dd>

            <dt className="text-muted-foreground">Detects</dt>
            <dd>{info.detects}</dd>

            <dt className="text-muted-foreground">Planted at</dt>
            <dd className="data-value text-xs break-all sm:text-sm">{details.placement}</dd>

            {details.description && (
              <>
                <dt className="text-muted-foreground">Description</dt>
                <dd>{details.description}</dd>
              </>
            )}

            {Object.entries(options).map(([key, value]) => (
              <div key={key} className="contents">
                <dt className="text-muted-foreground capitalize">{key.replace(/_/g, " ")}</dt>
                <dd className="data-value text-xs break-all sm:text-sm">{value}</dd>
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>

      {willBeInert && (
        <div className="border-severity-warning/40 bg-severity-warning/10 flex items-start gap-2 rounded-lg border p-3 text-sm">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-amber-400" />
          <span>
            This will be generated in <strong className="font-medium">simulated</strong> mode:
            the key looks real but AWS has never heard of it, so CloudTrail will never see it
            used and the token cannot fire. Live mode needs an IAM user provisioned by the
            backend.
          </span>
        </div>
      )}

      <div className="flex justify-between">
        <Button type="button" variant="outline" onClick={onBack} disabled={isSubmitting}>
          Back
        </Button>
        <Button type="button" onClick={onConfirm} disabled={isSubmitting}>
          {isSubmitting ? "Generating…" : "Generate"}
        </Button>
      </div>
    </div>
  );
}
