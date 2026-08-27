import { PageHeader } from "@/components/shared/page-header";

// Next.js 16: params is always a Promise, no synchronous fallback — must await it.
export default async function TokenDetailPage({
  params,
}: PageProps<"/tokens/[id]">) {
  const { id } = await params;

  return (
    <>
      <PageHeader title={id} description="Token detail and its event history." />
      <p className="text-muted-foreground text-sm">
        Filled in alongside the dashboard token list in chunk 6.
      </p>
    </>
  );
}
