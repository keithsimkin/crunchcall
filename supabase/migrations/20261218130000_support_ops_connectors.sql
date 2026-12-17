-- Allow support and ops connectors on integrations.provider.
-- API keys are stored with the same enc:v1 helper as the other connectors.

alter table public.integrations drop constraint if exists integrations_provider_check;

alter table public.integrations add constraint integrations_provider_check check (
  provider = any (array[
    'slack',
    'notion',
    'linear',
    'hubspot',
    'webhook',
    'folk',
    'intercom',
    'plain',
    'posthog',
    'ashby'
  ]::text[])
);
