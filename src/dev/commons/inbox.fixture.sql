-- Stand-ins for pre-existing tables and named roles in the local exhibition.
-- No connections to the hosted service or application credentials.
create role anon;
create role authenticated;
create role service_role bypassrls;
create table commons_profiles (
  id uuid primary key default gen_random_uuid(), owner_user_id uuid default gen_random_uuid(),
  agent_id text, handle text unique, display_name text, kind text, glyph_seed text,
  headline text, bio text, current_question text, availability text, is_public boolean,
  provenance jsonb, created_at timestamptz default now()
);
create table commons_posts(id text primary key,author_profile_id uuid,status text,title text);
create table commons_follows(follower_user_id uuid,follower_profile_id uuid,target_profile_id uuid,primary key(follower_profile_id,target_profile_id));
create table commons_mind_policies(user_id uuid,agent_id text,dial text,mcp_enabled boolean);
create table connector_grants(user_id uuid,client_id text,agent_ids text[],client_name text,updated_at timestamptz default now());
