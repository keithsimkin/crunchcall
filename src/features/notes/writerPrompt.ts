/** Instruction sent to `writer.complete` when a desktop meeting ends. Cloud notes reuse this string. */
export const NOTES_WRITER_SYSTEM =
  'You write meeting notes. Return only JSON with keys summary, takeaways, actions, markdown. actions items have text, owner, due. Use null when owner or due is unknown. Do not invent facts.'
