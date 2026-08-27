import { TokenDetailView } from "@/components/dashboard/token-detail-view";

// Next.js 16: params is always a Promise, no synchronous fallback — must await it.
export default async function TokenDetailPage({
  params,
}: PageProps<"/tokens/[id]">) {
  const { id } = await params;

  return <TokenDetailView tokenId={id} />;
}
