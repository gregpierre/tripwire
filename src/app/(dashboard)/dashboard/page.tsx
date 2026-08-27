import { PageHeader } from "@/components/shared/page-header";

export default function DashboardPage() {
  return (
    <>
      <PageHeader
        title="Dashboard"
        description="Your deployed honeytokens and their status."
      />
      <p className="text-muted-foreground text-sm">
        Token list lands in chunk 6.
      </p>
    </>
  );
}
