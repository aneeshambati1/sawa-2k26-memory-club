create extension if not exists pgcrypto;

create type public.participant_type as enum ('Student', 'Staff');

create table public.participants (
    id uuid primary key default gen_random_uuid(),
    participant_code text unique not null,
    participant_type public.participant_type not null,
    full_name text not null,
    campus text not null,
    level text,
    stream text,
    cohort text,
    role text,
    department text,
    phone text,
    instagram text,
    consent_gallery boolean not null default false,
    consent_contact boolean not null default false,
    consent_directory boolean not null default false,
    created_at timestamptz not null default now(),

    constraint valid_campus check (
        campus in ('Benz Circle', 'HT Line', 'Novotel', 'Edupugallu')
    ),

    constraint valid_student_fields check (
        participant_type <> 'Student'
        or (
            level is not null
            and stream is not null
            and cohort is not null
        )
    )
);

create table public.media (
    id uuid primary key default gen_random_uuid(),
    participant_id uuid not null references public.participants(id) on delete cascade,
    storage_path text not null,
    media_type text not null default 'photo',
    moderation_status text not null default 'pending',
    created_at timestamptz not null default now(),

    constraint valid_media_type check (
        media_type in ('photo', 'video')
    ),

    constraint valid_moderation_status check (
        moderation_status in ('pending', 'approved', 'rejected')
    )
);

create table public.group_photo_members (
    id uuid primary key default gen_random_uuid(),
    media_id uuid not null references public.media(id) on delete cascade,
    participant_id uuid not null references public.participants(id) on delete cascade,
    approval_status text not null default 'pending',
    created_at timestamptz not null default now(),

    constraint valid_approval_status check (
        approval_status in ('pending', 'approved', 'rejected')
    ),

    constraint unique_media_participant unique (media_id, participant_id)
);

create table public.admin_audit_log (
    id uuid primary key default gen_random_uuid(),
    admin_user_id uuid,
    action text not null,
    target_id uuid,
    details jsonb not null default '{}'::jsonb,
    created_at timestamptz not null default now()
);

create index participants_campus_idx
    on public.participants(campus);

create index participants_type_idx
    on public.participants(participant_type);

create index media_participant_idx
    on public.media(participant_id);

create index group_photo_members_participant_idx
    on public.group_photo_members(participant_id);

-- Enable Row Level Security.
alter table public.participants enable row level security;
alter table public.media enable row level security;
alter table public.group_photo_members enable row level security;
alter table public.admin_audit_log enable row level security;

-- No public policies are created here.
-- Access must be added through secure server-side functions and
-- authenticated, role-checked admin policies before launch.
