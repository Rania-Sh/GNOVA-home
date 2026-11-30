-- G-NOVA Home - database schema: CHILD MODE only
-- Follows "Backend API Specification v0.2.0" (19 November 2026):
--   3.10 Child Mode and 3.11 Nova (talking avatar), with the data models from section 4.
-- PostgreSQL (Neon). Safe to run more than once (CREATE ... IF NOT EXISTS). Synthetic data only.
--
-- Endpoints these tables serve
--   GET  /children/{childId}/today                      routines, routine_steps (+ weekly plan, Parent Mode)
--   GET/POST /children/{childId}/routines               routines, routine_steps
--   PATCH/DELETE /routines/{routineId}                  routines, routine_steps
--   POST /routines/{routineId}/runs                     routine_runs
--   POST /routine-runs/{runId}/steps/{stepId}/events    step_events
--   GET/POST /children/{childId}/child-events           child_events
--   GET  /children/{childId}/achievements               achievements
--   GET/PUT /children/{childId}/avatar                  avatar_settings
--   GET  /children/{childId}/avatar/phrase-pack         avatar_phrases (approved only) + avatar_settings (rules)
--   /avatar-phrases (+ approve, retire)                 avatar_phrases
--   PUT/POST /me/parent-gate/...  (leaving Child Mode)  users.parent_gate_pin_hash
--
-- Shared tables included because Child Mode needs them: users, children, child_links, accessibility_profiles.
--
-- Links to tables of the other modes are plain uuid columns for now, WITHOUT a foreign key:
--   routines.goal_id, child_events.mission_assignment_id  (goals / missions come with Therapist Mode).
-- Add the foreign keys when those tables are created.
--
-- Conventions
--   * Choice lists (spec enums) are CHECK constraints, so they are easy to change.
--   * Spec "order" fields are called "position" ("order" is a reserved word in SQL).
--   * client_id = idempotency key for offline sync, unique per child / run (spec 1.3).
--
-- Rules from spec 1.3 that the database enforces itself
--   * Audio is never stored: child_events keeps only the matched word (said_word).
--   * child_events.source_type is always 'child'.
--   * No streaks or scores: there are no score, points or streak columns.
--   * Nova says only approved phrases: an approved phrase must have approved_at.
--   * Every child is synthetic (is_synthetic must be true).

BEGIN;

-- ===========================================================================
-- Helper
-- ===========================================================================
CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ===========================================================================
-- Shared: users, children, who is linked to which child
-- ===========================================================================

-- User (spec 4.2). The child is NOT a user: Child Mode runs inside the parent's session (spec 1.2).
CREATE TABLE IF NOT EXISTS users (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email                 text NOT NULL UNIQUE,
  password_hash         text NOT NULL,
  full_name             text,
  role                  text NOT NULL CHECK (role IN ('parent', 'therapist', 'admin')),
  preferred_language    text CHECK (preferred_language IN ('en', 'ar', 'he')),
  parent_gate_pin_hash  text,                     -- PIN to leave Child Mode (hashed, never plain)
  created_at            timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT users_gate_pin_parents_only CHECK (parent_gate_pin_hash IS NULL OR role = 'parent')
);

-- Child (spec 4.2)
CREATE TABLE IF NOT EXISTS children (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  display_name           text NOT NULL,
  age                    integer CHECK (age BETWEEN 6 AND 10),
  languages              text[] NOT NULL DEFAULT '{}' CHECK (languages <@ ARRAY['en', 'ar', 'he']),
  assigned_therapist_id  uuid REFERENCES users(id) ON DELETE SET NULL,
  primary_guardian_id    uuid REFERENCES users(id) ON DELETE SET NULL,
  is_synthetic           boolean NOT NULL DEFAULT true CHECK (is_synthetic),  -- "must always be true"
  created_at             timestamptz NOT NULL DEFAULT now()
);

-- Who can reach which child (spec LinkCreate / Caregiver). Every endpoint checks this; unlinked = 404.
CREATE TABLE IF NOT EXISTS child_links (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  child_id           uuid NOT NULL REFERENCES children(id) ON DELETE CASCADE,
  user_id            uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  relationship       text NOT NULL CHECK (relationship IN ('primary_guardian', 'caregiver', 'therapist')),
  is_primary         boolean NOT NULL DEFAULT false,
  can_view           boolean NOT NULL DEFAULT true,
  can_log            boolean NOT NULL DEFAULT true,
  can_edit_routines  boolean NOT NULL DEFAULT false,
  created_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT child_links_unique UNIQUE (child_id, user_id)
);
CREATE INDEX IF NOT EXISTS child_links_user_idx ON child_links (user_id);

-- AccessibilityProfile (spec 4.2): how Child Mode looks and sounds for this child
-- (pictures / photos / text, low stimulation, language, timers). TodayView.low_stimulation comes from here.
CREATE TABLE IF NOT EXISTS accessibility_profiles (
  child_id            uuid PRIMARY KEY REFERENCES children(id) ON DELETE CASCADE,
  representation      text NOT NULL DEFAULT 'icon' CHECK (representation IN ('icon', 'photo', 'text', 'mixed')),
  reading_level       text NOT NULL DEFAULT 'pre_reader' CHECK (reading_level IN ('pre_reader', 'basic', 'standard')),
  low_stimulation     boolean NOT NULL DEFAULT false,
  sound_enabled       boolean NOT NULL DEFAULT true,
  high_contrast       boolean NOT NULL DEFAULT false,
  touch_target_size   text NOT NULL DEFAULT 'large' CHECK (touch_target_size IN ('normal', 'large', 'extra_large')),
  preferred_language  text NOT NULL DEFAULT 'en' CHECK (preferred_language IN ('en', 'ar', 'he')),
  interaction_mode    text NOT NULL DEFAULT 'with_caregiver' CHECK (interaction_mode IN ('independent', 'with_caregiver')),
  allow_timers        boolean NOT NULL DEFAULT false,
  show_garden         boolean NOT NULL DEFAULT true,   -- not in the spec model: "the child can hide it" (3.10, brief 4.10)
  updated_by          uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at          timestamptz NOT NULL DEFAULT now()
);

-- ===========================================================================
-- 3.10 Child Mode: routines, runs, step events
-- ===========================================================================

-- Routine (spec 4.2). origin=family routines can be deleted by the parent who made them;
-- origin=clinician (linked to a goal) only by the therapist (enforced in the API, 403).
CREATE TABLE IF NOT EXISTS routines (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  child_id    uuid NOT NULL REFERENCES children(id) ON DELETE CASCADE,
  name        text NOT NULL,
  type        text NOT NULL DEFAULT 'custom'
              CHECK (type IN ('morning', 'school_return', 'evening', 'bedtime', 'custom')),
  day_type    text NOT NULL DEFAULT 'weekday'
              CHECK (day_type IN ('weekday', 'weekend', 'school_holiday', 'low_energy')),
  origin      text NOT NULL DEFAULT 'family' CHECK (origin IN ('family', 'clinician')),
  goal_id     uuid,                                -- goals table comes with Therapist Mode (no FK yet)
  created_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  deleted_at  timestamptz                          -- DELETE /routines/{id} hides it; runs and step history stay
);
CREATE INDEX IF NOT EXISTS routines_child_idx ON routines (child_id);

-- RoutineStep (spec 4.2). Own table because step events and child events reference a step id.
-- A step removed in PATCH /routines/{id} is kept with removed_at set and position NULL, so the history
-- of what the child did on it is never lost (the unique position rule ignores NULLs).
CREATE TABLE IF NOT EXISTS routine_steps (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  routine_id     uuid NOT NULL REFERENCES routines(id) ON DELETE CASCADE,
  position       integer CHECK (position >= 1),                -- spec: order; NULL once removed
  label          text NOT NULL,
  symbol         text,
  image_url      text,
  audio_url      text,
  timer_seconds  integer CHECK (timer_seconds > 0),
  removed_at     timestamptz,
  CONSTRAINT routine_steps_position_unique UNIQUE (routine_id, position) DEFERRABLE INITIALLY DEFERRED,
  CONSTRAINT routine_steps_removed_no_position CHECK ((removed_at IS NULL) = (position IS NOT NULL))
);

-- Upgrade for databases created before deleted_at / removed_at existed (safe to run again).
ALTER TABLE routines ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
ALTER TABLE routine_steps ADD COLUMN IF NOT EXISTS removed_at timestamptz;
ALTER TABLE routine_steps ALTER COLUMN position DROP NOT NULL;
DO $$ BEGIN
  ALTER TABLE routine_steps ADD CONSTRAINT routine_steps_removed_no_position
    CHECK ((removed_at IS NULL) = (position IS NOT NULL));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- RoutineRun (spec 4.2)
CREATE TABLE IF NOT EXISTS routine_runs (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  routine_id  uuid NOT NULL REFERENCES routines(id) ON DELETE CASCADE,
  child_id    uuid NOT NULL REFERENCES children(id) ON DELETE CASCADE,
  mode        text NOT NULL CHECK (mode IN ('child_autonomy', 'family_co_play')),
  status      text NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'finished', 'stopped')),
  started_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  started_at  timestamptz NOT NULL DEFAULT now(),
  ended_at    timestamptz,
  CONSTRAINT routine_runs_times CHECK (ended_at IS NULL OR ended_at >= started_at)
);
CREATE INDEX IF NOT EXISTS routine_runs_child_idx ON routine_runs (child_id, started_at DESC);

-- StepEventCreate (spec 4.2): done | need_help | skip. need_help and skip are never a failure.
CREATE TABLE IF NOT EXISTS step_events (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id       uuid NOT NULL REFERENCES routine_runs(id) ON DELETE CASCADE,
  step_id      uuid NOT NULL REFERENCES routine_steps(id) ON DELETE CASCADE,
  action       text NOT NULL CHECK (action IN ('done', 'need_help', 'skip')),
  occurred_at  timestamptz NOT NULL DEFAULT now(),
  client_id    text,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS step_events_run_idx ON step_events (run_id);
CREATE UNIQUE INDEX IF NOT EXISTS step_events_client_id ON step_events (run_id, client_id) WHERE client_id IS NOT NULL;

-- ===========================================================================
-- 3.10 Child Mode: child events (talking with Nova) and the garden
-- ===========================================================================

-- ChildEvent (spec 4.2): the child's answer or action with Nova, by voice or tap.
-- Only the matched word is stored, never audio. dont_want starts the parent's Plan B.
-- help, break and stop are never recorded as failure.
CREATE TABLE IF NOT EXISTS child_events (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  child_id               uuid NOT NULL REFERENCES children(id) ON DELETE CASCADE,
  type                   text NOT NULL CHECK (type IN (
                           'help', 'break', 'stop', 'done', 'yes', 'not_yet', 'dont_want', 'liked_it', 'okay',
                           'not_for_me', 'good', 'tired', 'too_loud', 'need_space')),
  input_method           text NOT NULL DEFAULT 'tap' CHECK (input_method IN ('voice', 'tap')),
  said_word              text,                    -- the matched expected word only
  mission_assignment_id  uuid,                    -- missions table comes with Therapist Mode (no FK yet)
  routine_step_id        uuid REFERENCES routine_steps(id) ON DELETE SET NULL,
  source_type            text NOT NULL DEFAULT 'child' CHECK (source_type = 'child'),
  reported_by            uuid REFERENCES users(id) ON DELETE SET NULL,  -- the parent session the tablet runs in
  occurred_at            timestamptz NOT NULL DEFAULT now(),
  created_at             timestamptz NOT NULL DEFAULT now(),
  client_id              text
);
CREATE INDEX IF NOT EXISTS child_events_child_idx ON child_events (child_id, occurred_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS child_events_client_id ON child_events (child_id, client_id) WHERE client_id IS NOT NULL;

-- Achievement = My Progress Garden (spec 4.2). No streaks, scores or rankings.
CREATE TABLE IF NOT EXISTS achievements (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  child_id        uuid NOT NULL REFERENCES children(id) ON DELETE CASCADE,
  kind            text NOT NULL CHECK (kind IN ('participation', 'self_advocacy', 'preferred_activity')),
  label           text NOT NULL,
  child_event_id  uuid REFERENCES child_events(id) ON DELETE SET NULL,
  routine_run_id  uuid REFERENCES routine_runs(id) ON DELETE SET NULL,
  achieved_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS achievements_child_idx ON achievements (child_id, achieved_at DESC);

-- ===========================================================================
-- 3.11 Nova (talking avatar)
-- ===========================================================================

-- AvatarSettings + the per-child AvatarRules (spec 4.2).
-- AvatarRules.allow_streaks and allow_negative_feedback are always false, so they are not stored.
CREATE TABLE IF NOT EXISTS avatar_settings (
  child_id                   uuid PRIMARY KEY REFERENCES children(id) ON DELETE CASCADE,
  enabled                    boolean NOT NULL DEFAULT true,
  character                  text NOT NULL DEFAULT 'nova' CHECK (character = 'nova'),
  name                       text NOT NULL DEFAULT 'Nova',
  show_text                  boolean NOT NULL DEFAULT true,
  speak_phrases              boolean NOT NULL DEFAULT true,
  animation_level            text NOT NULL DEFAULT 'normal' CHECK (animation_level IN ('off', 'low', 'normal')),
  voice_input_enabled        boolean NOT NULL DEFAULT true,   -- tapping always works
  talk_speed                 text NOT NULL DEFAULT 'normal' CHECK (talk_speed IN ('slow', 'normal')),
  min_seconds_between_cues   integer NOT NULL DEFAULT 8  CHECK (min_seconds_between_cues >= 0),
  idle_seconds_before_offer  integer NOT NULL DEFAULT 20 CHECK (idle_seconds_before_offer >= 0),
  max_idle_offers_per_step   integer NOT NULL DEFAULT 2  CHECK (max_idle_offers_per_step >= 0),
  updated_by                 uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at                 timestamptz NOT NULL DEFAULT now()
);

-- AvatarPhrase (spec 4.2). Only status=approved phrases go into a child's phrase pack.
-- expected_words = array of ExpectedWord {word, picture, action}, at most 5 per phrase.
-- approved_by is kept, but becomes NULL if that account is deleted, so the rule checks approved_at.
CREATE TABLE IF NOT EXISTS avatar_phrases (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category        text NOT NULL CHECK (category IN (
                    'greeting', 'step_intro', 'effort_recognition', 'help_offer', 'break_support', 'change_notice', 'closing')),
  trigger         text NOT NULL CHECK (trigger IN (
                    'routine_start', 'step_start', 'step_done', 'need_help', 'skip', 'break', 'resume_after_break',
                    'plan_changed', 'idle_offer_help', 'routine_finished', 'mission_intro', 'mission_stopped',
                    'plan_b_offer', 'voice_no_match')),
  language        text NOT NULL CHECK (language IN ('en', 'ar', 'he')),
  reading_level   text CHECK (reading_level IN ('pre_reader', 'basic', 'standard')),
  text            text NOT NULL,
  expected_words  jsonb NOT NULL DEFAULT '[]'
                  CHECK (jsonb_typeof(expected_words) = 'array' AND jsonb_array_length(expected_words) <= 5),
  audio_url       text,
  status          text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'retired')),
  version         integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_by      uuid REFERENCES users(id) ON DELETE SET NULL,
  approved_by     uuid REFERENCES users(id) ON DELETE SET NULL,
  approved_at     timestamptz,
  retired_at      timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT avatar_phrases_approval CHECK (status <> 'approved' OR approved_at IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS avatar_phrases_pack_idx ON avatar_phrases (status, language, reading_level, trigger);

-- ===========================================================================
-- updated_at triggers
-- ===========================================================================
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['accessibility_profiles', 'routines', 'avatar_settings']
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON %I', t || '_updated_at', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION set_updated_at()',
                   t || '_updated_at', t);
  END LOOP;
END $$;

COMMIT;

