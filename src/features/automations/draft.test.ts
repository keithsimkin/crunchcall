import { expect, test } from 'bun:test'
import { buildRule, emptyForm, formFromRemote } from './draft'

test('buildRule includes only the destinations that are set', () => {
  const built = buildRule(
    {
      ...emptyForm(),
      slackChannel: '#notes',
      notionDatabaseId: 'abc',
      webhookUrl: 'https://hooks.example/post',
      trigger: 'action_item.created',
      enabled: false,
    },
    { slack: 'int-slack' },
  )
  expect(built.ok).toBe(true)
  if (!built.ok) return
  expect(built.enabled).toBe(false)
  expect(built.rule.trigger.type).toBe('action_item.created')
  expect(built.rule.actions.map((action) => action.connector)).toEqual(['slack', 'notion', 'webhook'])
  expect(built.rule.actions[0]).toEqual({ connector: 'slack', integrationId: 'int-slack', options: { channel: 'notes' } })
})

test('formFromRemote reads the saved post-meeting rule', () => {
  const loaded = formFromRemote(
    [
      {
        id: 'rule_1',
        name: 'Post meeting notes',
        enabled: true,
        rule: {
          trigger: { type: 'meeting.ready' },
          actions: [
            { connector: 'slack', options: { channel: 'product' } },
            { connector: 'hubspot', options: { email: 'ada@example.com' } },
          ],
        },
      },
    ],
    [],
  )
  expect(loaded.ruleId).toBe('rule_1')
  expect(loaded.form.slackChannel).toBe('product')
  expect(loaded.form.logHubspot).toBe(true)
  expect(loaded.form.hubspotEmail).toBe('ada@example.com')
})

test('buildRule rejects an empty destination list', () => {
  expect(buildRule(emptyForm(), {}).ok).toBe(false)
})
