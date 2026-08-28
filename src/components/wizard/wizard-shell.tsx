"use client";

import { useState } from "react";
import { toast } from "sonner";

import { ConfigureApiEndpoint } from "@/components/wizard/configure-api-endpoint";
import { ConfigureAwsKey } from "@/components/wizard/configure-aws-key";
import { ConfigureDbRow } from "@/components/wizard/configure-db-row";
import { ConfigureDecoyFile } from "@/components/wizard/configure-decoy-file";
import { StepChooseType } from "@/components/wizard/step-choose-type";
import { StepResult } from "@/components/wizard/step-result";
import { StepReview } from "@/components/wizard/step-review";
import { useDeployToken } from "@/hooks/use-tokens";
import { parseTags, type CommonFieldsValues } from "@/lib/wizard-schemas";
import {
  ApiError,
  type DeployTokenConfig,
  type DeployTokenResponse,
  type TokenType,
} from "@/lib/api/types";

type WizardStepName = "choose-type" | "configure" | "review" | "result";

const STEP_ORDER: { name: WizardStepName; label: string }[] = [
  { name: "choose-type", label: "Type" },
  { name: "configure", label: "Configure" },
  { name: "review", label: "Review" },
  { name: "result", label: "Done" },
];

interface WizardData {
  type: TokenType | null;
  common: CommonFieldsValues | null;
  config: DeployTokenConfig | null;
}

const INITIAL_DATA: WizardData = { type: null, common: null, config: null };

export function WizardShell() {
  const [step, setStep] = useState<WizardStepName>("choose-type");
  const [data, setData] = useState<WizardData>(INITIAL_DATA);
  const [result, setResult] = useState<DeployTokenResponse | null>(null);
  const deployToken = useDeployToken();

  function handleChooseType(type: TokenType) {
    // Only the type-specific config resets on a type change — the common
    // fields (name/alerts/tags/placement) mean the same thing regardless of
    // type, so re-picking a type shouldn't make the user retype them.
    setData((prev) => ({ ...prev, type, config: null }));
    setStep("configure");
  }

  function handleConfigureNext(common: CommonFieldsValues, config: DeployTokenConfig) {
    setData((prev) => ({ ...prev, common, config }));
    setStep("review");
  }

  // Preserves whatever the user typed even though they left via Back rather
  // than a valid submit — losing typed text just because someone clicked
  // Back (e.g. to re-pick the type) would be a bad surprise, and it directly
  // contradicts common fields being type-agnostic in the first place.
  function handleConfigureBack(common: CommonFieldsValues) {
    setData((prev) => ({ ...prev, common }));
    setStep("choose-type");
  }

  function handleConfirm() {
    if (!data.common || !data.config) return; // unreachable via the UI's own flow

    deployToken.mutate(
      {
        name: data.common.name,
        alertChannels: data.common.alertChannels,
        tags: parseTags(data.common.tags),
        placementHint: data.common.placementHint,
        config: data.config,
      },
      {
        onSuccess: (response) => {
          setResult(response);
          setStep("result");
        },
        onError: (error) => {
          // ApiError carries a message meant for display (e.g. the 501 a
          // rejected "live" mode request would carry, though the wizard
          // never actually sends one). Anything else is unexpected — show a
          // generic message rather than a raw error string.
          const message =
            error instanceof ApiError
              ? error.message
              : "Couldn't generate this token. Try again.";
          toast.error(message);
        },
      },
    );
  }

  function handleDeployAnother() {
    setData(INITIAL_DATA);
    setResult(null);
    setStep("choose-type");
  }

  const currentIndex = STEP_ORDER.findIndex((s) => s.name === step);

  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <ol className="flex items-center gap-2 text-sm">
        {STEP_ORDER.map((s, index) => (
          <li key={s.name} className="flex items-center gap-2">
            <span
              className={
                index === currentIndex
                  ? "text-foreground font-medium"
                  : index < currentIndex
                    ? "text-muted-foreground"
                    : "text-muted-foreground/50"
              }
            >
              {index + 1}. {s.label}
            </span>
            {index < STEP_ORDER.length - 1 && <span className="text-muted-foreground/30">/</span>}
          </li>
        ))}
      </ol>

      {step === "choose-type" && (
        <StepChooseType selected={data.type} onSelect={handleChooseType} />
      )}

      {step === "configure" && data.type === "aws-access-key" && (
        <ConfigureAwsKey
          defaults={data.common ?? undefined}
          onBack={handleConfigureBack}
          onNext={handleConfigureNext}
        />
      )}
      {step === "configure" && data.type === "database-row" && (
        <ConfigureDbRow
          defaults={data.common ?? undefined}
          onBack={handleConfigureBack}
          onNext={handleConfigureNext}
        />
      )}
      {step === "configure" && data.type === "decoy-file" && (
        <ConfigureDecoyFile
          defaults={data.common ?? undefined}
          onBack={handleConfigureBack}
          onNext={handleConfigureNext}
        />
      )}
      {step === "configure" && data.type === "api-endpoint" && (
        <ConfigureApiEndpoint
          defaults={data.common ?? undefined}
          onBack={handleConfigureBack}
          onNext={handleConfigureNext}
        />
      )}

      {step === "review" && data.common && data.config && (
        <StepReview
          common={data.common}
          config={data.config}
          onBack={() => setStep("configure")}
          onConfirm={handleConfirm}
          isSubmitting={deployToken.isPending}
        />
      )}

      {step === "result" && result && (
        <StepResult result={result} onDeployAnother={handleDeployAnother} />
      )}
    </div>
  );
}
