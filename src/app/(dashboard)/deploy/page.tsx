import { PageHeader } from "@/components/shared/page-header";
import { WizardShell } from "@/components/wizard/wizard-shell";

export default function DeployPage() {
  return (
    <>
      <PageHeader
        title="Deploy a Honeytoken"
        description="Generate a new fake credential, file, or endpoint to plant."
      />
      <WizardShell />
    </>
  );
}
