import { useMemo, useState } from 'react'
import { readActionState, setActionDone, type ActionStateMap } from '../features/desk/localExtras'
import type { MeetingRow, RichNotes } from './fixtures'

type FlatAction = {
  actionId: string
  text: string
  owner: string | null
  due: string | null
  done: boolean
  meetingId: string
  meetingTitle: string
  when: string
}

type Filter = 'open' | 'done' | 'all'

function flattenActions(rows: MeetingRow[], notesById: Record<string, RichNotes>): FlatAction[] {
  const out: FlatAction[] = []
  for (const row of rows) {
    const notes = notesById[row.id]
    if (!notes) continue
    for (const action of notes.actions) {
      out.push({
        actionId: action.id,
        text: action.text,
        owner: action.owner,
        due: action.due,
        done: action.done === true,
        meetingId: row.id,
        meetingTitle: row.title,
        when: row.when,
      })
    }
  }
  return out
}

export function ActionsScreen({
  rows,
  notesById,
  onOpen,
}: {
  rows: MeetingRow[]
  notesById: Record<string, RichNotes>
  onOpen: (id: string) => void
}) {
  const [filter, setFilter] = useState<Filter>('open')
  const [query, setQuery] = useState('')
  const [state, setState] = useState<ActionStateMap>(() => readActionState())

  const all = useMemo(() => {
    const flat = flattenActions(rows, notesById).map((item) => ({
      ...item,
      done: state[item.actionId]?.done ?? item.done,
    }))
    const q = query.trim().toLowerCase()
    return flat.filter((item) => {
      if (filter === 'open' && item.done) return false
      if (filter === 'done' && !item.done) return false
      if (!q) return true
      return `${item.text} ${item.owner ?? ''} ${item.meetingTitle}`.toLowerCase().includes(q)
    })
  }, [rows, notesById, state, filter, query])

  const openCount = useMemo(
    () => flattenActions(rows, notesById).filter((item) => !(state[item.actionId]?.done ?? item.done)).length,
    [rows, notesById, state],
  )

  function toggle(item: FlatAction) {
    setState(setActionDone(item.actionId, !item.done))
  }

  return (
    <section aria-labelledby="actions-title">
      <div className="page-head">
        <div>
          <h1 id="actions-title" className="page-title">
            Action items
          </h1>
          <p className="lede">
            Every next step across your meetings in one list. {openCount} open.
          </p>
        </div>
      </div>

      <div className="tabs" role="tablist" aria-label="Filter actions">
        {(
          [
            ['open', 'Open'],
            ['done', 'Done'],
            ['all', 'All'],
          ] as [Filter, string][]
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={filter === id}
            className={filter === id ? 'tab on' : 'tab'}
            onClick={() => setFilter(id)}
          >
            {label}
          </button>
        ))}
        <label className="search actions-search">
          <span className="sr">Search actions</span>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search actions, owners, meetings…"
            autoComplete="off"
          />
        </label>
      </div>

      {all.length === 0 ? (
        <p className="empty">
          {filter === 'open'
            ? 'Nothing open. Next steps you capture will land here.'
            : 'No action items match that filter.'}
        </p>
      ) : (
        <ul className="actions-list">
          {all.map((item) => (
            <li key={`${item.meetingId}-${item.actionId}`} className={item.done ? 'action-row done' : 'action-row'}>
              <button
                type="button"
                className={item.done ? 'check on' : 'check'}
                aria-pressed={item.done}
                aria-label={item.done ? `Reopen: ${item.text}` : `Mark done: ${item.text}`}
                onClick={() => toggle(item)}
              >
                <span aria-hidden="true">{item.done ? '✓' : ''}</span>
              </button>
              <div className="action-row-main">
                <p className="action-text">{item.text}</p>
                <p className="action-meta">
                  {item.owner ?? 'Unassigned'}
                  <span aria-hidden="true"> · </span>
                  {item.due ?? 'No date'}
                  <span aria-hidden="true"> · </span>
                  {item.when}
                </p>
              </div>
              <button type="button" className="btn ghost small" onClick={() => onOpen(item.meetingId)}>
                {item.meetingTitle}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
