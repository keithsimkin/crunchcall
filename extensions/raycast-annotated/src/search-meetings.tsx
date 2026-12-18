import { Action, ActionPanel, List, showToast, Toast } from "@raycast/api";
import { useEffect, useState } from "react";
import { listMeetings, type Meeting } from "./api";

export default function SearchMeetings() {
  const [items, setItems] = useState<Meeting[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");

  useEffect(() => {
    let cancelled = false;
    listMeetings()
      .then((meetings) => {
        if (!cancelled) setItems(meetings);
      })
      .catch((error: Error) => {
        showToast({ style: Toast.Style.Failure, title: "Could not load meetings", message: error.message });
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const needle = query.trim().toLowerCase();
  const filtered = items.filter((meeting) => {
    const hay = `${meeting.title || ""} ${meeting.status || ""} ${(meeting.people || []).join(" ")} ${(meeting.topics || []).join(" ")}`.toLowerCase();
    return hay.includes(needle);
  });

  return (
    <List isLoading={loading} searchBarPlaceholder="Search meetings" onSearchTextChange={setQuery} throttle>
      {filtered.map((meeting) => (
        <List.Item
          key={meeting.id}
          title={meeting.title || "Untitled"}
          subtitle={meeting.status}
          accessories={[{ text: meeting.id }]}
          actions={
            <ActionPanel>
              <Action.CopyToClipboard title="Copy Title" content={meeting.title || ""} />
              <Action.CopyToClipboard title="Copy Meeting Id" content={meeting.id} />
            </ActionPanel>
          }
        />
      ))}
    </List>
  );
}
