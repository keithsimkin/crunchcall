import { deliverHook } from './webhook.mjs'

/** Make custom webhook. Same meeting.ready JSON as the Zapier connector. */
export function sendSummary(meeting, integration, options = {}, deps = {}) {
  const event = deps.event === 'action_item.created' ? 'action_item.created' : 'meeting.ready'
  return deliverHook({ provider: 'make', event, meeting, integration, options, deps })
}
