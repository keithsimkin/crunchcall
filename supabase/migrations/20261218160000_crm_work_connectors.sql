-- Allow CRM and work-tool connectors on integrations.provider.

alter table public.integrations drop constraint if exists integrations_provider_check;

alter table public.integrations add constraint integrations_provider_check check (
  provider = any (array[
    'slack',
    'notion',
    'linear',
    'hubspot',
    'webhook',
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
