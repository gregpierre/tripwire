import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getConfigSummaryFields, type CommonFieldsValues, parseTags } from "@/lib/wizard-schemas";
import { TOKEN_TYPE_META } from "@/lib/token-display";
import type { DeployTokenConfig } from "@/lib/api/types";

interface StepReviewProps {
  common: CommonFieldsValues;
  config: DeployTokenConfig;
  onBack: () => void;
  onConfirm: () => void;
  isSubmitting: boolean;
}

export function StepReview({ common, config, onBack, onConfirm, isSubmitting }: StepReviewProps) {
  const typeLabel = TOKEN_TYPE_META[config.type].label;
  const tags = parseTags(common.tags);

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-sm">{typeLabel}</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid grid-cols-1 gap-x-4 gap-y-3 text-sm sm:grid-cols-[max-content_1fr]">
            <dt className="text-muted-foreground">Name</dt>
            <dd>{common.name}</dd>

            <dt className="text-muted-foreground">Alert channels</dt>
            <dd>{common.alertChannels.join(", ")}</dd>

            <dt className="text-muted-foreground">Placement</dt>
            <dd className="whitespace-pre-wrap">{common.placementHint}</dd>

            {getConfigSummaryFields(config).map((field) => (
              <div key={field.label} className="contents">
                <dt className="text-muted-foreground capitalize">{field.label}</dt>
                <dd className="font-mono text-xs break-all sm:text-sm">{field.value}</dd>
              </div>
            ))}
          </dl>

          {tags.length > 0 && (
            <div className="mt-4 flex flex-wrap gap-1">
              {tags.map((tag) => (
                <Badge key={tag} variant="secondary" className="font-normal">
                  {tag}
                </Badge>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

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
