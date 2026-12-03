/** @typedef {'fathom' | 'fireflies' | 'granola' | 'readai'} ImportProvider */

/** @typedef {{ id: string, speaker: string, text: string, startMs: number | null, endMs: number | null }} NormalizedUtterance */

/** @typedef {{ text: string, owner: string | null }} NormalizedActionItem */

/**
 * @typedef {{
 *   summary: string | null,
 *   takeaways: string[],
 *   actionItems: NormalizedActionItem[],
 *   rawMarkdown: string | null,
 * }} NormalizedNotes
 */

/**
 * Canonical shape for meeting imports (staging + future meetings table).
 * @typedef {{
 *   provider: ImportProvider,
 *   externalId: string,
 *   title: string,
 *   startedAt: string | null,
 *   endedAt: string | null,
 *   participants: string[],
 *   utterances: NormalizedUtterance[],
 *   notes: NormalizedNotes,
 *   sourceUrl: string | null,
 * }} NormalizedMeetingImport
 */

export const IMPORT_PROVIDERS = /** @type {const} */ (['fathom', 'fireflies', 'granola', 'readai'])