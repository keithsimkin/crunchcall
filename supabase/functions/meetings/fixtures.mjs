/** Transcript used by note-generation and Ask tests. */
export const productSyncTranscript = [
  { id: 'u1', speaker: 'Priya', at: '9:01', text: 'We decided to ship the overlay on Friday.' },
  { id: 'u2', speaker: 'Jon', at: '9:04', text: 'I will test Teams tomorrow.' },
]

export const writerNotesJson = JSON.stringify({
  summary: 'Ship the overlay on Friday.',
  takeaways: ['Overlay ships Friday'],
  actions: [{ text: 'Test Teams', owner: 'Jon', due: 'tomorrow' }],
  markdown: '# Product sync\n\nShip the overlay on Friday.',
})
