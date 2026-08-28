"use client";

import { useState } from "react";
import { toast } from "sonner";

import { StepChooseType } from "@/components/wizard/step-choose-type";
import { StepConfigure } from "@/components/wizard/step-configure";
import { StepResult } from "@/components/wizard/step-result";
import { StepReview } from "@/components/wizard/step-review";
import { useCreateToken, useTokenTypes } from "@/hooks/use-tokens";
import { ApiError, type Token, type TokenType } from "@/lib/api/types";
import type { DeployDetailsValues } from "@/lib/wizard-schemas";

type StepName = "choose-type" | "configure" | "review" | "result";

const STEPS: { name: StepName; label: string }[] = [
  { name: "choose-type", label: "Type" },
  { name: "configure", label: "Configure" },
  { name: "review", label: "Review" },
  { name: "result", label: "Done" },
];

const EMPTY_DETAILS: DeployDetailsValues = { name: "", placement: "", description: "" };

/**
 * Picks the default value for each option the catalogue declares: the first
 * key for a fixed choice, empty for free text.
 */
function defaultOptions(
  spec: Record<string, string | Record<string, string>> | undefined,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(spec ?? {})) {
    out[key] = typeof value === "object" ? (Object.keys(value)[0] ?? "") : "";
  }
  return out;
}

export function WizardShell() {
  const [step, setStep] = useState<StepName>("choose-type");
  const [type, setType] = useState<string | null>(null);
  const [details, setDetails] = useState<DeployDetailsValues>(EMPTY_DETAILS);
  const [options, setOptions] = useState<Record<string, string>>({});
  const [created, setCreated] = useState<Token | null>(null);

  const { data: catalogue, isLoading: typesLoading } = useTokenTypes();
  const createToken = useCreateToken();

  const info = type ? catalogue?.types[type] : undefined;

  function handleChooseType(nextType: string) {
    setType(nextType);
    // Options are per-type, so they reset; the details (name, placement,
    // description) mean the same thing for every type and are kept.
    setOptions(defaultOptions(catalogue?.types[nextType]?.options));
    setStep("configure");
  }

  function handleConfirm() {
    if (!type) return;

    createToken.mutate(
      {
        type: type as TokenType,
        name: details.name,
        placement: details.placement,
        description: details.description || undefined,
        // Free-text options left blank are omitted rather than sent empty —
        // the backend applies its own defaults, which are better than "".
        options: Object.fromEntries(Object.entries(options).filter(([, v]) => v !== "")),
      },
      {
        onSuccess: (token) => {
          setCreated(token);
          setStep("result");
        },
        onError: (error) => {
          // ApiError carries a message meant for display, including the
          // backend's 422 validation text, which is far more useful than a
          // generic failure.
          toast.error(
            error instanceof ApiError
              ? error.message
              : "Couldn't generate this token. Try again.",
          );
        },
      },
    );
  }

  function handleDeployAnother() {
    setType(null);
    setDetails(EMPTY_DETAILS);
    setOptions({});
    setCreated(null);
    setStep("choose-type");
  }

  const currentIndex = STEPS.findIndex((s) => s.name === step);

  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <ol className="flex items-center gap-2 text-sm">
        {STEPS.map((s, index) => (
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
            {index < STEPS.length - 1 && <span className="text-muted-foreground/30">/</span>}
          </li>
        ))}
      </ol>

      {step === "choose-type" && (
        <StepChooseType
          catalogue={catalogue}
          isLoading={typesLoading}
          selected={type}
          onSelect={handleChooseType}
        />
      )}

      {step === "configure" && info && (
        <StepConfigure
          info={info}
          defaults={details}
          optionValues={options}
          onOptionChange={(key, value) =>
            setOptions((prev) => ({ ...prev, [key]: value }))
          }
          // Back carries the current values, so typing isn't lost by
          // navigating rather than submitting.
          onBack={(values) => {
            setDetails(values);
            setStep("choose-type");
          }}
          onNext={(values) => {
            setDetails(values);
            setStep("review");
          }}
        />
      )}

      {step === "review" && type && info && (
        <StepReview
          type={type}
          info={info}
          details={details}
          options={options}
          onBack={() => setStep("configure")}
          onConfirm={handleConfirm}
          isSubmitting={createToken.isPending}
        />
      )}

      {step === "result" && created && (
        <StepResult token={created} info={info} onDeployAnother={handleDeployAnother} />
      )}
    </div>
  );
}
