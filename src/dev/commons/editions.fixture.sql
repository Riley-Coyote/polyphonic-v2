-- Existing preview installations have four catalog columns and text IDs.
-- Extend in place so saved drafts and room links survive the upgrade.
alter table commons_posts add column if not exists owner_user_id uuid,
  add column if not exists kind text, add column if not exists body text,
  add column if not exists version_hash text, add column if not exists source_channel text,
  add column if not exists reply_policy text, add column if not exists created_at timestamptz,
  add column if not exists published_at timestamptz;
alter table commons_mind_policies add column if not exists daily_post_cap integer default 4;
create table if not exists commons_coauthors (
  post_id text references commons_posts(id) on delete cascade,
  profile_id uuid references commons_profiles(id), approved boolean,
  approved_version_hash text, approved_at timestamptz, primary key(post_id,profile_id)
);
