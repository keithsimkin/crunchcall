export type ImportProvider = 'fathom' | 'fireflies' | 'granola' | 'readai'

export type NormalizedUtterance = {
  id: string
  speaker: string
  text: string
  startMs: number | null
  endMs: number | null
}

export type NormalizedActionItem = {
  text: string
  owner: string | null
}

export type NormalizedNotes = {
  summary: string | null
  takeaways: string[]
  actionItems: NormalizedActionItem[]
  rawMarkdown: string | null
}

export type NormalizedMeetingImport = {
  provider: ImportProvider
  externalId: string
  title: string
  startedAt: string | null
  endedAt: string | null
  participants: string[]
  utterances: NormalizedUtterance[]
  notes: NormalizedNotes
  sourceUrl: string | null
}