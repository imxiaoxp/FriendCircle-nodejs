-- FriendCircle 关系型分表（Supabase / PostgreSQL）
-- 在 Supabase 控制台 → SQL Editor 中执行本文件。
-- 应用以 SUPABASE_SERVICE_ROLE_KEY 访问，service_role 会绕过 RLS；
-- 开启 RLS 可防止 anon/authenticated 直接读写这些表。

create table if not exists fc_meta (
  k text primary key,
  v text
);

create table if not exists fc_settings (
  k text primary key,
  v text
);

create table if not exists fc_users (
  uid integer primary key,
  username text,
  mail text,
  data text not null
);

create table if not exists fc_posts (
  cid integer primary key,
  created bigint,
  updated bigint,
  data text not null
);

create table if not exists fc_comments (
  coid integer primary key,
  cid integer,
  created bigint,
  data text not null
);

create table if not exists fc_pages (
  slug text primary key,
  data text not null
);

create table if not exists fc_likes (
  cid integer primary key,
  n integer not null default 0
);

create table if not exists fc_visits (
  day text primary key,
  data text not null
);

create index if not exists fc_posts_created on fc_posts (created);
create index if not exists fc_comments_cid on fc_comments (cid);

-- 阻止匿名/普通登录用户直接访问（service_role 不受影响）
alter table fc_meta enable row level security;
alter table fc_settings enable row level security;
alter table fc_users enable row level security;
alter table fc_posts enable row level security;
alter table fc_comments enable row level security;
alter table fc_pages enable row level security;
alter table fc_likes enable row level security;
alter table fc_visits enable row level security;
