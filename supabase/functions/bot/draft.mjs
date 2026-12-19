/** Extractive first-draft notes for bot meetings (server-side, no LLM key needed).
 * When an LLM writer is configured later it can rewrite this draft; the
 * transcript itself is always stored verbatim. */

const ACTION = /\b(i will|i'll|we'll|we will|will|action|next step|own(?:s|er)?)\b/i
const TAKE = /\b(decided|agree|agreed|ship|send|deadline|next|lock|move)\b/i
const DUE = /\b(today|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|\d{1,2}\/\d{1,2})\b/i

function clip(text, max) {
  const trimmed = String(text || '').trim()
  return trimmed.length <= max ? trimmed : `${trimmed.slice(0, max - 1).trimEnd()}…`
}

function unique(values) {
  const seen = new Set()
  const out = []
  for (const value of values) {
    const key = value.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(value)
  }
  return out
}

export function draftBotNotes(utterances, title = 'Bot meeting') {
  const lines = (utterances || [])
    .map((line) => ({ speaker: String(line.speaker || 'Unknown').trim() || 'Unknown', text: String(line.text || '').trim() }))
    .filter((line) => line.text)
  const summary = lines.length ? clip(lines.map((line) => line.text).join(' '), 420) : 'Nothing was captured.'
  const takeaways = unique(lines.filter((line) => TAKE.test(line.text)).map((line) => line.text)).slice(0, 5)
  const seenActions = new Set()
  const actionItems = lines
    .filter((line) => ACTION.test(line.text))
    .map((line) => ({
      text: line.text,
      owner: line.speaker.toLowerCase() === 'unknown' ? null : line.speaker,
      due: DUE.exec(line.text)?.[0] ?? null,
    }))
    .filter((item) => {
      const key = item.text.toLowerCase()
      if (seenActions.has(key)) return false
      seenActions.add(key)
      return true
    })
    .slice(0, 20)

  const take = takeaways.length ? takeaways.map((item) => `- ${item}`).join('\n') : '- None yet.'
  const next = actionItems.length
    ? actionItems.map((a) => `- [ ] ${a.text} — ${a.owner ?? 'Unassigned'} — ${a.due ?? 'No date'}`).join('\n')
    : '- None yet.'
  const transcript = lines.length ? lines.map((line) => `- ${line.speaker}: ${line.text}`).join('\n') : '- None yet.'
  const markdown = `# ${title}\n\n${summary}\n\n## Takeaways\n\n${take}\n\n## Next steps\n\n${next}\n\n## Transcript\n\n${transcript}`

  return { summary, takeaways, actionItems, markdown }
}
