-- Zapier and Make subscriptions are their own integration rows so one account can keep several hooks.

alter table public.integrations drop constraint if exists integrations_provider_check;

alter table public.integrations add constraint integrations_provider_check check (
  provider = any (array[
    'slack',
    'notion',
    'linear',
    'hubspot',
    'webhook',
    'zapier',
    'make',
    'salesforce',
    'attio',
    'gmail',
    'outlook',
    'asana',
    'monday',
    'zoho',
    'folk',
    'intercom',
    'plain',
    'posthog',
    'ashby'
  ]::text[])
);
