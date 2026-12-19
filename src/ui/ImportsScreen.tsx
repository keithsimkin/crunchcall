import { useRef, useState } from 'react'
import { pcm16ToWavBase64 } from '../features/audio/wav'
import { scheduleCloudBot } from '../features/bot/schedule'
import { readLocalBotJobs } from '../features/desk/localExtras'
import { importMeetingBundle } from '../features/desk/store'
import { callEngine, engineAvailable } from '../features/engines/call'
import { draftFromLines, parseWriterNotes, renderMarkdown } from '../features/notes/draft'
import { engineById } from '../features/engines/catalog'

type ProviderId = 'fathom' | 'fireflies' | 'granola' | 'readai'

const PROVIDERS: { id: ProviderId; name: string }[] = [
  { id: 'fathom', name: 'Fathom' },
  { id: 'fireflies', name: 'Fireflies' },
  { id: 'granola', name: 'Granola' },
  { id: 'readai', name: 'Read AI' },
]

type Normalized = {
  title: string
  startedAt: string | null
  endedAt: string | null
  participants: string[]
  utterances: { speaker: string; text: string; startMs: number | null }[]
  notes: {
    summary: string | null
    takeaways: string[]
    actionItems: { text: string; owner: string | null }[]
    rawMarkdown: string | null
  }
}

const CHUNK_SECONDS = 30
const MAX_FILE_BYTES = 200 * 1024 * 1024

function floatToPcm16(samples: Float32Array): Int16Array {
  const pcm = new Int16Array(samples.length)
  for (let i = 0; i < samples.length; i += 1) {
    const value = Math.max(-1, Math.min(1, samples[i] ?? 0))
    pcm[i] = value < 0 ? value * 0x8000 : value * 0x7fff
  }
  return pcm
}

export function ImportsScreen({
  speechId,
  writerId,
  hasWriterKey,
  language,
  onImported,
}: {
  speechId: string
  writerId: string
  hasWriterKey: boolean
  language: string
  onImported: (meetingId: string) => void
}) {
  const [provider, setProvider] = useState<ProviderId>('fathom')
  const [busy, setBusy] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [botUrl, setBotUrl] = useState('')
  const [botTitle, setBotTitle] = useState('')
  const [botJobs, setBotJobs] = useState(() => readLocalBotJobs())
  const providerFile = useRef<HTMLInputElement>(null)
  const mediaFile = useRef<HTMLInputElement>(null)

  async function importProviderFile(file: File) {
    setBusy('provider')
    setMessage(null)
    try {
      const rawText = await file.text()
      let raw: unknown
      try {
        raw = JSON.parse(rawText)
      } catch {
        raw = rawText
      }
      const mod = (await import('../../imports/providers/index.mjs')) as unknown as {
        parseProviderExport: (provider: string, raw: unknown) => Normalized
      }
      const normalized = mod.parseProviderExport(provider, raw)
      if (!normalized.utterances.length && !normalized.notes.rawMarkdown) {
        throw new Error('That export had no transcript or notes we could read.')
      }
      const lines = normalized.utterances.map((line) => ({ speaker: line.speaker, text: line.text }))
      const fallback = draftFromLines(lines)
      const startedAt = normalized.startedAt ? Date.parse(normalized.startedAt) : null
      const id = await importMeetingBundle({
        title: normalized.title || 'Imported meeting',
        startedAt: Number.isFinite(startedAt) ? startedAt : null,
        endedAt: normalized.endedAt ? Date.parse(normalized.endedAt) : null,
        source: PROVIDERS.find((p) => p.id === provider)?.name ?? 'Import',
        utterances: normalized.utterances.map((line) => ({
          speaker: line.speaker,
          text: line.text,
          startedAt: line.startMs != null && Number.isFinite(startedAt) ? (startedAt as number) + line.startMs : null,
        })),
        summary: normalized.notes.summary ?? fallback.summary,
        takeaways: normalized.notes.takeaways.length ? normalized.notes.takeaways : fallback.takeaways,
        markdown:
          normalized.notes.rawMarkdown ??
          renderMarkdown(normalized.title, normalized.notes.summary ?? fallback.summary, fallback.takeaways, fallback.actions, lines),
        actions: normalized.notes.actionItems.length
          ? normalized.notes.actionItems.map((a) => ({ text: a.text, owner: a.owner, due: null }))
          : fallback.actions,
      })
      setMessage(`Imported “${normalized.title}” with ${lines.length} transcript lines.`)
      onImported(id)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Import failed.')
    } finally {
      setBusy(null)
    }
  }

  async function importMediaFile(file: File) {
    setBusy('media')
    setMessage(null)
    try {
      if (file.size > MAX_FILE_BYTES) throw new Error('That file is over 200 MB. Trim it or split it, then try again.')
      if (!engineAvailable()) throw new Error('Transcribing a recording needs the desktop engine. Open annotated on Windows, or import a provider export instead.')
      const speech = engineById(speechId)
      if (speech && !speech.clientReady) throw new Error(`${speech.name} is not linked yet. Pick a cloud speech model under Settings → Models.`)
      const buffer = await file.arrayBuffer()
      const context = new AudioContext({ sampleRate: 16000 })
      const audio = await context.decodeAudioData(buffer.slice(0))
      const channel = audio.getChannelData(0)
      const sampleRate = audio.sampleRate
      const chunkSamples = sampleRate * CHUNK_SECONDS
      const chunks = Math.ceil(channel.length / chunkSamples)
      const lines: { speaker: string; text: string }[] = []
      for (let i = 0; i < chunks; i += 1) {
        setMessage(`Transcribing ${file.name} — part ${i + 1} of ${chunks}…`)
        const slice = channel.subarray(i * chunkSamples, (i + 1) * chunkSamples)
        const result = await callEngine('speech.transcribe', {
          moduleId: speechId,
          language,
          wavBase64: pcm16ToWavBase64(floatToPcm16(slice), sampleRate),
        })
        if (!result.ok) throw new Error(result.message)
        const text =
          result.result && typeof result.result === 'object' && 'text' in result.result
            ? String((result.result as { text?: unknown }).text ?? '').trim()
            : ''
        if (text) lines.push({ speaker: 'Room', text })
      }
      await context.close().catch(() => {})
      if (!lines.length) throw new Error('No speech was recognized in that recording.')
      const title = `Imported recording · ${file.name.replace(/\.[^.]+$/, '')}`
      const fallback = draftFromLines(lines)
      fallback.markdown = renderMarkdown(title, fallback.summary, fallback.takeaways, fallback.actions, lines)
      let draft = fallback
      const writer = engineById(writerId)
      if (writer?.clientReady && (!writer.needsKey || hasWriterKey)) {
        const written = await callEngine('writer.complete', {
          moduleId: writerId,
          system: 'You write meeting notes. Return only JSON with keys summary, takeaways, actions, markdown. actions items have text, owner, due. Use null when owner or due is unknown. Do not invent facts.',
          prompt: lines.map((line) => `${line.speaker}: ${line.text}`).join('\n'),
        })
        if (written.ok && written.result && typeof written.result === 'object' && 'text' in written.result) {
          draft = parseWriterNotes(String((written.result as { text?: unknown }).text ?? ''), fallback)
        }
      }
      const id = await importMeetingBundle({
        title,
        source: 'Recording import',
        utterances: lines.map((line) => ({ speaker: line.speaker, text: line.text })),
        summary: draft.summary,
        takeaways: draft.takeaways,
        markdown: draft.markdown,
        actions: draft.actions,
      })
      setMessage(`Imported “${title}” with ${lines.length} transcript lines. Speaker names are labelled “Room” — rename them on the transcript if you know who is talking.`)
      onImported(id)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Recording import failed.')
    } finally {
      setBusy(null)
    }
  }

  async function scheduleBot() {
    setBusy('bot')
    setMessage(null)
    try {
      const result = await scheduleCloudBot(botUrl, botTitle)
      setBotJobs(readLocalBotJobs())
      setMessage(result.message)
      if (result.ok) {
        setBotUrl('')
        setBotTitle('')
      }
    } finally {
      setBusy(null)
    }
  }

  return (
    <section aria-labelledby="imports-title">
      <div className="page-head">
        <div>
          <h1 id="imports-title" className="page-title">
            Imports &amp; bot
          </h1>
          <p className="lede">Bring history in, or let the optional cloud bot capture a call when you cannot run the desktop.</p>
        </div>
      </div>

      <div className="set-card">
        <h2>Import from another notetaker</h2>
        <p className="help">Export JSON from Fathom, Fireflies, Granola, or Read AI, then import it here. It lands in your library like a recorded meeting.</p>
        <label className="field">
          <span>Provider</span>
          <select value={provider} onChange={(e) => setProvider(e.target.value as ProviderId)}>
            {PROVIDERS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <div className="head-actions">
          <button type="button" className="btn primary" disabled={busy !== null} onClick={() => providerFile.current?.click()}>
            {busy === 'provider' ? 'Importing…' : 'Choose export file'}
          </button>
        </div>
        <input
          ref={providerFile}
          type="file"
          accept=".json,application/json"
          className="sr"
          aria-label="Provider export file"
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) void importProviderFile(file)
          }}
        />
      </div>

      <div className="set-card">
        <h2>Import a recording</h2>
        <p className="help">
          Audio or video up to 200 MB (mp4 audio is extracted). Transcription runs chunk by chunk with your selected
          speech model; speaker diarization is not available yet, so lines arrive as “Room”.
        </p>
        <div className="head-actions">
          <button type="button" className="btn ghost" disabled={busy !== null} onClick={() => mediaFile.current?.click()}>
            {busy === 'media' ? 'Transcribing…' : 'Choose audio or video'}
          </button>
        </div>
        <input
          ref={mediaFile}
          type="file"
          accept="audio/*,video/*"
          className="sr"
          aria-label="Recording file"
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) void importMediaFile(file)
          }}
        />
      </div>

      <div className="set-card">
        <h2>Schedule the meeting bot</h2>
        <p className="help">
          Optional Pro bot joins Zoom, Meet, Teams, or Webex as a guest, then delivers notes to your synced library.
          Desktop capture remains the no-bot path.
        </p>
        <label className="field">
          <span>Meeting link</span>
          <input value={botUrl} onChange={(e) => setBotUrl(e.target.value)} placeholder="https://meet.google.com/… or https://zoom.us/j/…" autoComplete="off" />
        </label>
        <label className="field">
          <span>Title (optional)</span>
          <input value={botTitle} onChange={(e) => setBotTitle(e.target.value)} placeholder="Customer demo" autoComplete="off" />
        </label>
        <div className="head-actions">
          <button type="button" className="btn primary" disabled={busy !== null || !botUrl.trim()} onClick={() => void scheduleBot()}>
            {busy === 'bot' ? 'Scheduling…' : 'Schedule bot'}
          </button>
        </div>
        {botJobs.length ? (
          <>
            <h3>Bot jobs on this PC</h3>
            {botJobs.slice(0, 5).map((job) => (
              <div key={job.id} className="set-row">
                <div>
                  <p className="set-label">{job.title || job.url}</p>
                  <p className="help">{new Date(job.at).toLocaleString()}</p>
                </div>
                <span className="pill">{job.status}</span>
              </div>
            ))}
          </>
        ) : null}
      </div>

      {message ? (
        <p className="help" role="status">
          {message}
        </p>
      ) : null}
    </section>
  )
}
