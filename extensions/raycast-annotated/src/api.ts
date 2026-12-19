import { getPreferenceValues } from "@raycast/api";

type Preferences = {
  apiBase: string;
  token: string;
};

export type Meeting = {
  id: string;
  title?: string;
  status?: string;
  preview?: string;
  people?: string[];
  topics?: string[];
};

type MeetingBundle = {
  meeting?: Meeting;
  notes?: { summary?: string } | null;
};

function prefs() {
  const values = getPreferenceValues<Preferences>();
  return {
    base: (values.apiBase || "https://annotated.click").replace(/\/$/, ""),
    token: values.token,
  };
}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const { base, token } = prefs();
  const response = await fetch(`${base}${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      ...(init?.headers || {}),
    },
  });
  const body = (await response.json().catch(() => ({}))) as { ok?: boolean; reason?: string };
  if (!response.ok || body.ok === false) {
    throw new Error(body.reason || `http_${response.status}`);
  }
  return body as T;
}

export async function listMeetings(): Promise<Meeting[]> {
  const body = await api<{ meetings?: Meeting[] }>("/api/meetings");
  return body.meetings || [];
}

export async function getMeeting(id: string): Promise<MeetingBundle> {
  return api<MeetingBundle>(`/api/meetings/${encodeURIComponent(id)}`);
}

export async function ask(question: string): Promise<{ text: string }> {
  return api<{ text: string }>("/api/meetings/ask", {
    method: "POST",
    body: JSON.stringify({ question }),
  });
}
