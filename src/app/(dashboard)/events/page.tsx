import { EventFeed } from "@/components/events/event-feed";
import { PageHeader } from "@/components/shared/page-header";

export default function EventsPage() {
  return (
    <>
      <PageHeader
        title="Event Feed"
        description="Every trigger across all of your honeytokens."
      />
      <EventFeed />
    </>
  );
}
