import { useMemo, useState } from 'react'
import { readActionState } from '../features/desk/localExtras'
import { initials, type MeetingRow, type ProjectFolder, type RichNotes } from './fixtures'

type PersonAgg = {
  name: string
  meetings: MeetingRow[]
  openActions: number
}

type CompanyAgg = {
  name: string
  kind: 'Project' | 'Topic'
  meetings: MeetingRow[]
}

function aggregatePeople(rows: MeetingRow[], notesById: Record<string, RichNotes>): PersonAgg[] {
  const state = readActionState()
  const byName = new Map<string, PersonAgg>()
  const ensure = (name: string): PersonAgg => {
    const key = name.trim()
    let agg = byName.get(key)
    if (!agg) {
      agg = { name: key, meetings: [], openActions: 0 }
      byName.set(key, agg)
    }
    return agg
  }
  for (const row of rows) {
    for (const person of row.people) {
      const agg = ensure(person)
      if (!agg.meetings.some((m) => m.id === row.id)) agg.meetings.push(row)
    }
    const notes = notesById[row.id]
    if (notes) {
      for (const action of notes.actions) {
        if (!action.owner) continue
        const done = state[action.id]?.done ?? action.done === true
        if (!done) ensure(action.owner).openActions += 1
      }
    }
  }
  return [...byName.values()]
    .filter((agg) => agg.name && agg.name.toLowerCase() !== 'room')
    .sort((a, b) => b.meetings.length - a.meetings.length || a.name.localeCompare(b.name))
}

function aggregateCompanies(rows: MeetingRow[], folders: ProjectFolder[]): CompanyAgg[] {
  const byKey = new Map<string, CompanyAgg>()
  const ensure = (name: string, kind: CompanyAgg['kind']): CompanyAgg => {
    const key = `${kind}:${name}`
    let agg = byKey.get(key)
    if (!agg) {
      agg = { name, kind, meetings: [] }
      byKey.set(key, agg)
    }
    return agg
  }
  for (const folder of folders) {
    const meetings = rows.filter((row) => folder.meetingIds.includes(row.id))
    if (meetings.length) ensure(folder.name, 'Project').meetings.push(...meetings)
  }
  for (const row of rows) {
    for (const topic of row.topics) ensure(topic, 'Topic').meetings.push(row)
  }
  return [...byKey.values()].sort((a, b) => b.meetings.length - a.meetings.length || a.name.localeCompare(b.name))
}

export function PeopleScreen({
  rows,
  folders,
  notesById,
  onOpen,
}: {
  rows: MeetingRow[]
  folders: ProjectFolder[]
  notesById: Record<string, RichNotes>
  onOpen: (id: string) => void
}) {
  const [tab, setTab] = useState<'people' | 'companies'>('people')
  const people = useMemo(() => aggregatePeople(rows, notesById), [rows, notesById])
  const companies = useMemo(() => aggregateCompanies(rows, folders), [rows, folders])

  return (
    <section aria-labelledby="people-title">
      <div className="page-head">
        <div>
          <h1 id="people-title" className="page-title">
            People &amp; companies
          </h1>
          <p className="lede">
            Everyone you have met with, gathered from your notes on this PC. Companies come from your projects and
            topics until account sync connects a CRM.
          </p>
        </div>
      </div>

      <div className="tabs" role="tablist" aria-label="People or companies">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'people'}
          className={tab === 'people' ? 'tab on' : 'tab'}
          onClick={() => setTab('people')}
        >
          People
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'companies'}
          className={tab === 'companies' ? 'tab on' : 'tab'}
          onClick={() => setTab('companies')}
        >
          Companies
        </button>
      </div>

      {tab === 'people' ? (
        people.length === 0 ? (
          <p className="empty">No people named yet. Finish a meeting and speaker names will collect here.</p>
        ) : (
          <div className="people-grid">
            {people.map((person) => (
              <article key={person.name} className="panel person-card">
                <div className="person-head">
                  <span className="mini-avatar" aria-hidden="true">
                    {initials(person.name)}
                  </span>
                  <div>
                    <h2>{person.name}</h2>
                    <p className="muted">
                      {person.meetings.length} {person.meetings.length === 1 ? 'meeting' : 'meetings'}
                      {person.openActions > 0 ? ` · ${person.openActions} open action${person.openActions === 1 ? '' : 's'}` : ''}
                    </p>
                  </div>
                </div>
                <ul className="person-meetings">
                  {person.meetings.slice(0, 5).map((meeting) => (
                    <li key={meeting.id}>
                      <button type="button" className="btn ghost small" onClick={() => onOpen(meeting.id)}>
                        {meeting.title}
                      </button>
                      <span className="muted">{meeting.when}</span>
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        )
      ) : companies.length === 0 ? (
        <p className="empty">No projects or topics yet. File meetings into projects and they will collect here.</p>
      ) : (
        <div className="people-grid">
          {companies.map((company) => (
            <article key={`${company.kind}-${company.name}`} className="panel person-card">
              <div className="person-head">
                <span className="mini-avatar" aria-hidden="true">
                  {company.name.slice(0, 1).toUpperCase()}
                </span>
                <div>
                  <h2>{company.name}</h2>
                  <p className="muted">
                    {company.kind} · {company.meetings.length} {company.meetings.length === 1 ? 'meeting' : 'meetings'}
                  </p>
                </div>
              </div>
              <ul className="person-meetings">
                {company.meetings.slice(0, 5).map((meeting) => (
                  <li key={meeting.id}>
                    <button type="button" className="btn ghost small" onClick={() => onOpen(meeting.id)}>
                      {meeting.title}
                    </button>
                    <span className="muted">{meeting.when}</span>
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      )}
    </section>
  )
}
