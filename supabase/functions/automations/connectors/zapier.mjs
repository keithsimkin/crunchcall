import { deliverHook } from './webhook.mjs'

/** Zapier Catch Hook and REST Hook target. Posts meeting.ready JSON. */
export function sendSummary(meeting, integration, options = {}, deps = {}) {
  const event = deps.event === 'action_item.created' ? 'action_item.created' : 'meeting.ready'
  return deliverHook({ provider: 'zapier', event, meeting, integration, options, deps })
}
