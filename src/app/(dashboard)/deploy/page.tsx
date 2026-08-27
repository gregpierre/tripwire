import { PageHeader } from "@/components/shared/page-header";

export default function DeployPage() {
  return (
    <>
      <PageHeader
        title="Deploy a Honeytoken"
        description="Generate a new fake credential, file, or endpoint to plant."
      />
      <p className="text-muted-foreground text-sm">
        The 4-step wizard lands in chunk 8.
      </p>
    </>
  );
}
