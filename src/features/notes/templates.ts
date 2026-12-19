/** Note templates: section layout + writer instruction per meeting kind. */

export type NoteTemplate = {
  id: string
  name: string
  blurb: string
  sections: string[]
  instruction: string
}

export const NOTE_TEMPLATES: NoteTemplate[] = [
  {
    id: 'general',
    name: 'General',
    blurb: 'Summary, takeaways, and next steps for any call.',
    sections: ['Takeaways', 'Next steps', 'Transcript'],
    instruction: 'Write meeting notes with a short summary, the key takeaways, and concrete next steps with owners and due dates when stated.',
  },
  {
    id: 'sales',
    name: 'Sales call',
    blurb: 'Pain, objections, decision process, and the next step.',
    sections: ['Customer goals', 'Objections & risks', 'Decisions', 'Next steps', 'Transcript'],
    instruction: 'Write a sales-call note: customer goals and pain, objections or risks raised, decisions made, and next steps with owners and dates. Note the buying process and any competitor mentions.',
  },
  {
    id: 'customer-success',
    name: 'Customer success',
    blurb: 'Health, asks, commitments, and follow-ups.',
    sections: ['Status', 'Asks & commitments', 'Risks', 'Next steps', 'Transcript'],
    instruction: 'Write a customer-success note: current status, the customer\'s asks and any commitments made to them, risks, and next steps with owners and dates.',
  },
  {
    id: 'interview',
    name: 'Interview',
    blurb: 'Questions asked, evidence, and recommendation signals.',
    sections: ['Questions asked', 'Evidence', 'Concerns', 'Next steps', 'Transcript'],
    instruction: 'Write an interview note: questions asked, concrete evidence from the answers, concerns, and a clear next step. Quote short evidence rather than paraphrase when it matters.',
  },
  {
    id: 'standup',
    name: 'Standup',
    blurb: 'Done, doing, blocked — terse by design.',
    sections: ['Done', 'Doing', 'Blocked', 'Next steps', 'Transcript'],
    instruction: 'Write a standup note grouped by done, doing, and blocked, with owners. Keep it terse; then list next steps with dates.',
  },
  {
    id: 'decision',
    name: 'Decision review',
    blurb: 'Options, trade-offs, the call made, and who owns it.',
    sections: ['Options considered', 'Trade-offs', 'Decision', 'Next steps', 'Transcript'],
    instruction: 'Write a decision-review note: options considered, trade-offs argued, the decision made (or that it was deferred), and next steps with owners and dates.',
  },
]

export function templateById(id: string | null | undefined): NoteTemplate {
  return NOTE_TEMPLATES.find((template) => template.id === id) ?? NOTE_TEMPLATES[0]
}

export function templateSections(id: string | null | undefined): string[] {
  return templateById(id).sections
}
