delete from "connector_rules" where "connector_id" = 'twitter';

update "subscriptions"
set "status" = 'expired',
	"deleted_at" = coalesce("deleted_at", now())
where "connectors"::text like '%"connector_id":"twitter"%';

delete from "connectors" where "id" = 'twitter';

drop table if exists "twitter_filter_rules";
drop table if exists "credit_transactions";

alter table "deliveries" drop column if exists "credits_before";
alter table "deliveries" drop column if exists "credits_after";
alter table "accounts" drop column if exists "credits";
