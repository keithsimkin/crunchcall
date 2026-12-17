import { Clipboard, showHUD, showToast, Toast } from "@raycast/api";
import { getMeeting, listMeetings } from "./api";

export default async function CopyLastSummary() {
  try {
    const meetings = await listMeetings();
    const latest = meetings[0];
    if (!latest) {
      await showToast({ style: Toast.Style.Failure, title: "No meetings yet" });
      return;
    }
    const detail = await getMeeting(latest.id);
    const summary = detail.notes?.summary || latest.preview || latest.title || "";
    if (!summary) {
      await showToast({ style: Toast.Style.Failure, title: "That meeting has no summary" });
      return;
    }
    await Clipboard.copy(summary);
    await showHUD("Copied last summary");
  } catch (error) {
    const message = error instanceof Error ? error.message : "Request failed";
    await showToast({ style: Toast.Style.Failure, title: "Could not copy summary", message });
  }
}
