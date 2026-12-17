import { deleteStored, readStored, writeStored } from '../auth/session';
import { apiRequest } from './client';

const BOT_JOBS_KEY = 'annotated.bot_jobs';

export type ScheduleBotResult = {
  ok: boolean;
  jobId: string;
  status: number;
  reason?: string;
};

async function readJobs(): Promise<Record<string, string>> {
  try {
    const raw = await readStored(BOT_JOBS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    const jobs: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === 'string' && value) jobs[key] = value;
    }
    return jobs;
  } catch {
    return {};
  }
}

export async function readBotJobs(): Promise<Record<string, string>> {
  return readJobs();
}

export async function writeBotJob(eventId: string, jobId: string | null): Promise<void> {
  const jobs = await readJobs();
  if (jobId) jobs[eventId] = jobId;
  else delete jobs[eventId];
  if (Object.keys(jobs).length === 0) {
    await deleteStored(BOT_JOBS_KEY);
    return;
  }
  try {
    await writeStored(BOT_JOBS_KEY, JSON.stringify(jobs));
  } catch {
    /* SecureStore value limit — the switch still updates for this session. */
  }
}

export async function scheduleBot(input: { meetingUrl: string; meetingId: string }): Promise<ScheduleBotResult> {
  const result = await apiRequest<{ ok?: boolean; jobId?: string; reason?: string }>('/api/bot/schedule', {
    method: 'POST',
    body: JSON.stringify({ meetingUrl: input.meetingUrl, meetingId: input.meetingId }),
  });
  if (!result.ok || !result.data || result.data.ok !== true || typeof result.data.jobId !== 'string') {
    return { ok: false, jobId: '', status: result.status, reason: result.error || result.data?.reason || 'schedule' };
  }
  return { ok: true, jobId: result.data.jobId, status: result.status };
}
