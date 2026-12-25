-- =============================================================================
-- Migration 4: KYC (build step 3)
--
-- In simple words: where we keep what a customer tells us and shows us before
-- they may invest, and who on staff may check it.
--
--   customer_details   name, date of birth, gender, phone, GhanaPost address,
--                      investment goals, profile picture, "onboarding finished"
--   kyc_submissions    one ID check: which document, the photos (paths in private
--                      storage), and the staff decision
--   risk_profiles      every investor-profile questionnaire, kept forever
--                      (suitability record), never edited
--   staff_roles        which staff member may do what (kyc_reviewer, admin, ...)
--   storage buckets    "kyc-documents" (ID photos, selfies) and "avatars", both
--                      PRIVATE: only our server can read or write them
--
-- Users may READ only their own rows, and only the columns they need. Nobody
-- but our server writes. Records needed by anti-money-laundering rules
-- (customer_details, kyc_submissions, risk_profiles) block deleting the user
-- ("on delete restrict"): they must be kept for years after an account closes.
-- =============================================================================


-- ----------------------------------------------------------------------------
-- Staff roles (docs/2-backend-architecture.md, section 2.6)
-- Added by an admin with SQL for now; the staff console comes in build step 7.
-- ----------------------------------------------------------------------------

create table public.staff_roles (
  user_id    uuid        not null references auth.users (id) on delete cascade,
  role       text        not null check (role in ('support', 'kyc_reviewer', 'finance_maker', 'finance_checker', 'admin')),
  granted_at timestamptz not null default now(),
  granted_by uuid        references auth.users (id) on delete set null,
  primary key (user_id, role)
);

alter table public.staff_roles enable row level security;
revoke all on public.staff_roles from anon, authenticated;
-- No policies: only our server (secret key) reads it.


-- ----------------------------------------------------------------------------
-- Customer details ("Why are you investing?" and "Fill Your Profile")
-- ----------------------------------------------------------------------------

create table public.customer_details (
  user_id                uuid        primary key references auth.users (id) on delete restrict,
  investment_goals       text[]      not null default '{}'
    check (
      investment_goals <@ array['grow-wealth', 'retirement', 'regular-income', 'children-education', 'home-property', 'other']::text[]
      and cardinality(investment_goals) <= 6
    ),
  goals_saved_at         timestamptz,
  full_name              text        check (char_length(full_name) between 3 and 120),
  date_of_birth          date        check (date_of_birth >= date '1960-01-01'),
  gender                 text        check (gender in ('male', 'female')),
  -- 9 digits without +233 or the leading 0, e.g. 241234567
  phone                  text        check (phone ~ '^[0-9]{9}$'),
  digital_address        text        check (digital_address ~ '^[A-Z]{2}-[0-9]{3,4}-[0-9]{4}$'),
  -- Path in the private "avatars" bucket: <user id>/avatar-<time>.jpg
  avatar_path            text        check (avatar_path ~ '^[0-9a-f-]{36}/avatar-[0-9]{10,16}\.jpg$'),
  details_saved_at       timestamptz,
  onboarding_finished_at timestamptz,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  -- "Fill Your Profile" saves all of these together, or none.
  constraint customer_details_profile_complete check (
    (full_name is null) = (date_of_birth is null)
    and (full_name is null) = (gender is null)
    and (full_name is null) = (phone is null)
    and (full_name is null) = (digital_address is null)
    and (full_name is null) = (details_saved_at is null)
  )
);

-- One phone number, one account.
create unique index customer_details_phone_unique on public.customer_details (phone) where phone is not null;

create trigger customer_details_set_updated_at
  before update on public.customer_details
  for each row execute function public.set_updated_at();

alter table public.customer_details enable row level security;
revoke all on public.customer_details from anon, authenticated;
grant select on public.customer_details to authenticated;

create policy "customer_details: read own row"
  on public.customer_details for select to authenticated
  using (user_id = (select auth.uid()));


-- ----------------------------------------------------------------------------
-- KYC submissions (one ID check each)
--
-- collecting      → the customer is taking the photos
-- pending-review  → selfie sent, waiting for a kyc_reviewer (or, later, the provider)
-- approved / rejected → decided; a rejected customer may start a new submission
-- ----------------------------------------------------------------------------

create table public.kyc_submissions (
  id                  uuid        primary key default gen_random_uuid(),
  user_id             uuid        not null references auth.users (id) on delete restrict,
  nationality         text        not null check (nationality ~ '^[A-Z]{2}$'),
  document_type       text        not null check (document_type in ('ghana-card', 'drivers-licence', 'non-citizen-ghana-card', 'passport')),
  status              text        not null default 'collecting' check (status in ('collecting', 'pending-review', 'approved', 'rejected')),
  -- Paths in the private "kyc-documents" bucket: <user id>/<submission id>/<part>.<jpg|png|webp>
  id_front_path       text,
  id_back_path        text,
  id_photo_page_path  text,
  selfie_path         text,
  selfie_source       text        check (selfie_source in ('camera', 'upload')),
  submitted_at        timestamptz,
  reviewed_at         timestamptz,
  reviewed_by         uuid        references auth.users (id) on delete restrict,
  -- For staff only (never shown to the customer):
  review_note         text        check (char_length(review_note) <= 1000),
  -- Shown to the customer when rejected, e.g. "The photo of your card is blurry."
  rejection_reason    text        check (char_length(rejection_reason) <= 300),
  -- Filled in once a KYC provider is connected (decision 17):
  provider            text        check (char_length(provider) <= 40),
  provider_reference  text        check (char_length(provider_reference) <= 200),
  provider_result     jsonb,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),

  constraint kyc_submissions_paths_in_own_folder check (
    coalesce(id_front_path, '') || coalesce(id_back_path, '') || coalesce(id_photo_page_path, '') || coalesce(selfie_path, '')
      !~ '\.\.'
  ),
  constraint kyc_submissions_sent_has_selfie check (
    status = 'collecting' or (submitted_at is not null and selfie_path is not null and selfie_source is not null)
  ),
  constraint kyc_submissions_decided_has_reviewer check (
    status not in ('approved', 'rejected') or (reviewed_at is not null and reviewed_by is not null)
  ),
  -- Nobody reviews their own ID check.
  constraint kyc_submissions_not_own_review check (reviewed_by is null or reviewed_by <> user_id)
);

-- At most one open (or approved) check per customer.
create unique index kyc_submissions_one_open_per_user
  on public.kyc_submissions (user_id)
  where status in ('collecting', 'pending-review', 'approved');

create index kyc_submissions_waiting on public.kyc_submissions (submitted_at) where status = 'pending-review';

create trigger kyc_submissions_set_updated_at
  before update on public.kyc_submissions
  for each row execute function public.set_updated_at();

alter table public.kyc_submissions enable row level security;
revoke all on public.kyc_submissions from anon, authenticated;
-- The customer sees where their check stands, never the photos' paths, the
-- reviewer or the staff note.
grant select (id, nationality, document_type, status, submitted_at, reviewed_at, rejection_reason, created_at)
  on public.kyc_submissions to authenticated;

create policy "kyc_submissions: read own rows"
  on public.kyc_submissions for select to authenticated
  using (user_id = (select auth.uid()));


-- ----------------------------------------------------------------------------
-- Risk profiles (the investor-profile questionnaire), never edited
-- ----------------------------------------------------------------------------

create table public.risk_profiles (
  id          bigint      generated always as identity primary key,
  user_id     uuid        not null references auth.users (id) on delete restrict,
  segment     text        not null check (segment in ('student', 'investor', 'business-owner')),
  -- { "horizon": 2, "income": 0, ... }: the option chosen for each question
  answers     jsonb       not null check (jsonb_typeof(answers) = 'object'),
  score       smallint    not null check (score between 6 and 18),
  level       text        not null check (level in ('conservative', 'moderate', 'aggressive')),
  answered_at timestamptz not null default now()
);

create index risk_profiles_latest on public.risk_profiles (user_id, answered_at desc);

-- A suitability record is evidence: it is never changed. A new answer is a new row.
create function public.refuse_risk_profile_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'risk_profiles rows are never changed; add a new row instead';
end;
$$;

create trigger risk_profiles_never_updated
  before update on public.risk_profiles
  for each row execute function public.refuse_risk_profile_update();

alter table public.risk_profiles enable row level security;
revoke all on public.risk_profiles from anon, authenticated;
grant select on public.risk_profiles to authenticated;

create policy "risk_profiles: read own rows"
  on public.risk_profiles for select to authenticated
  using (user_id = (select auth.uid()));


-- ----------------------------------------------------------------------------
-- Deciding an ID check, in one step
--
-- Only a submission waiting for review can be decided, only once (two reviewers
-- at the same moment: the second one gets an error), never by the customer
-- themself, and only by someone with the kyc_reviewer or admin role.
-- ----------------------------------------------------------------------------

create function public.review_kyc_submission(
  p_submission_id uuid,
  p_reviewer      uuid,
  p_decision      text,
  p_note          text,
  p_reason        text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
begin
  if p_decision not in ('approved', 'rejected') then
    raise exception 'review_kyc_submission: unknown decision';
  end if;
  if p_decision = 'rejected' and coalesce(btrim(p_reason), '') = '' then
    raise exception 'review_kyc_submission: a rejection needs a reason for the customer';
  end if;
  if not exists (
    select 1 from public.staff_roles
     where user_id = p_reviewer and role in ('kyc_reviewer', 'admin')
  ) then
    raise exception 'review_kyc_submission: not a reviewer';
  end if;

  update public.kyc_submissions
     set status           = p_decision,
         reviewed_at      = now(),
         reviewed_by      = p_reviewer,
         review_note      = nullif(btrim(p_note), ''),
         rejection_reason = case when p_decision = 'rejected' then btrim(p_reason) end
   where id = p_submission_id
     and status = 'pending-review'
     and user_id <> p_reviewer
  returning user_id into v_user_id;

  if v_user_id is null then
    raise exception 'review_kyc_submission: not waiting for review';
  end if;
  return v_user_id;
end;
$$;

revoke all on function public.review_kyc_submission(uuid, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.review_kyc_submission(uuid, uuid, text, text, text) to service_role;


-- ----------------------------------------------------------------------------
-- Private storage for the photos
--
-- No storage policies for users at all: a logged-in user can't list, read or
-- upload anything in these buckets. Our server uploads after checking each
-- file, and staff see photos only through links that expire after 60 seconds.
-- ----------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('kyc-documents', 'kyc-documents', false, 3145728, array['image/jpeg', 'image/png', 'image/webp']),
  ('avatars',       'avatars',       false, 524288,  array['image/jpeg'])
on conflict (id) do nothing;
