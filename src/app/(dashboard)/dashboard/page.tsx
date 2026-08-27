import { TokenList } from "@/components/dashboard/token-list";
import { PageHeader } from "@/components/shared/page-header";

export default function DashboardPage() {
  return (
    <>
      <PageHeader
        title="Dashboard"
        description="Your deployed honeytokens and their status."
      />
      <TokenList />
    </>
  );
}
