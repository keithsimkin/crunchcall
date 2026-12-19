/** @typedef {'slack' | 'notion' | 'linear' | 'hubspot' | 'webhook' | 'zapier' | 'make' | 'salesforce' | 'attio' | 'gmail' | 'outlook' | 'asana' | 'monday' | 'zoho' | 'folk' | 'intercom' | 'plain' | 'posthog' | 'ashby'} ConnectorProvider */

/**
 * @typedef {object} MeetingSummary
 * @property {string} id
 * @property {string} title
 * @property {string} [summary]
 * @property {string[]} [takeaways]
 * @property {{ id: string, text: string, owner?: string | null, due?: string | null }[]} [actionItems]
 * @property {number | null} [startedAt]
 * @property {number | null} [endedAt]
 */

/**
 * @typedef {object} IntegrationRow
 * @property {string} id
 * @property {ConnectorProvider} provider
 * @property {Record<string, unknown>} config
 * @property {string | null} credentialsEncrypted
 */

/**
 * @typedef {object} ConnectorResult
 * @property {ConnectorProvider} provider
 * @property {'skipped' | 'ok' | 'failed'} status
 * @property {string} [message]
 */