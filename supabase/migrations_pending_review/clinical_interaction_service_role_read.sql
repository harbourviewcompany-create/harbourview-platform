-- Pending review: explicit base-table access for the existing service-role
-- query and security-invoker API view. No data, policies or write grants.
grant select on table public.clinical_medication_interactions to service_role;
