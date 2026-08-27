import { PageHeader } from "@/components/shared/page-header";

export default function EventsPage() {
  return (
    <>
      <PageHeader
        title="Event Feed"
        description="Every trigger across all of your honeytokens."
      />
      <p className="text-muted-foreground text-sm">
        The table, time-series chart, and map land in chunk 9.
      </p>
    </>
  );
}
