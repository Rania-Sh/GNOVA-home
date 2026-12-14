-- G-NOVA Home - synthetic demo data for Child Mode. No real people.
-- Run: npm run db:seed   (safe to run again: fixed ids + ON CONFLICT DO NOTHING)
--
-- The user and child ids are the same as the demo ids in server.js and server.test.js:
--   child         11111111-1111-4111-8111-111111111111  Maya
--   parent        22222222-2222-4222-8222-222222222222  demo-parent-token        (Dad, linked)
--   therapist     33333333-3333-4333-8333-333333333333  demo-therapist-token     (Lina, linked)
--   other parent  44444444-4444-4444-8444-444444444444  demo-other-parent-token  (NOT linked -> 404)

BEGIN;

-- ---------- users (login with password comes later; password_hash is a placeholder) ----------
INSERT INTO users (id, email, password_hash, full_name, role, preferred_language) VALUES
  ('22222222-2222-4222-8222-222222222222', 'dad@demo.gnova.test',          'demo-no-password', 'Dad (demo)',          'parent',    'en'),
  ('33333333-3333-4333-8333-333333333333', 'lina@demo.gnova.test',         'demo-no-password', 'Lina (demo)',         'therapist', 'en'),
  ('44444444-4444-4444-8444-444444444444', 'other-parent@demo.gnova.test', 'demo-no-password', 'Other parent (demo)', 'parent',    'en')
ON CONFLICT (id) DO NOTHING;

-- ---------- child + links ----------
INSERT INTO children (id, display_name, age, languages, assigned_therapist_id, primary_guardian_id, is_synthetic) VALUES
  ('11111111-1111-4111-8111-111111111111', 'Maya', 7, ARRAY['en', 'ar'],
   '33333333-3333-4333-8333-333333333333', '22222222-2222-4222-8222-222222222222', true)
ON CONFLICT (id) DO NOTHING;

INSERT INTO child_links (child_id, user_id, relationship, is_primary, can_view, can_log, can_edit_routines) VALUES
  ('11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222', 'primary_guardian', true,  true, true,  true),
  ('11111111-1111-4111-8111-111111111111', '33333333-3333-4333-8333-333333333333', 'therapist',        false, true, false, true)
ON CONFLICT (child_id, user_id) DO NOTHING;

-- ---------- how Child Mode looks for Maya ----------
INSERT INTO accessibility_profiles (child_id, representation, reading_level, low_stimulation, sound_enabled,
                                    touch_target_size, preferred_language, interaction_mode, allow_timers, show_garden, updated_by) VALUES
  ('11111111-1111-4111-8111-111111111111', 'icon', 'pre_reader', false, true,
   'extra_large', 'en', 'with_caregiver', false, true, '22222222-2222-4222-8222-222222222222')
ON CONFLICT (child_id) DO NOTHING;

INSERT INTO avatar_settings (child_id, enabled, name, show_text, speak_phrases, animation_level,
                             voice_input_enabled, talk_speed, updated_by) VALUES
  ('11111111-1111-4111-8111-111111111111', true, 'Nova', true, true, 'normal',
   true, 'normal', '22222222-2222-4222-8222-222222222222')
ON CONFLICT (child_id) DO NOTHING;

-- ---------- routines ----------
INSERT INTO routines (id, child_id, name, type, day_type, origin, created_by) VALUES
  ('aaaaaaaa-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'Morning routine',            'morning', 'weekday',    'family', '22222222-2222-4222-8222-222222222222'),
  ('aaaaaaaa-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', 'Morning routine (low energy)', 'morning', 'low_energy', 'family', '22222222-2222-4222-8222-222222222222')
ON CONFLICT (id) DO NOTHING;

INSERT INTO routine_steps (id, routine_id, position, label, symbol, timer_seconds) VALUES
  ('aaaaaaaa-0000-4000-8000-000000000101', 'aaaaaaaa-0000-4000-8000-000000000001', 1, 'Breakfast',  'bowl',  NULL),
  ('aaaaaaaa-0000-4000-8000-000000000102', 'aaaaaaaa-0000-4000-8000-000000000001', 2, 'Clothes',    'shirt', NULL),
  ('aaaaaaaa-0000-4000-8000-000000000103', 'aaaaaaaa-0000-4000-8000-000000000001', 3, 'My bag',     'bag',   NULL),
  ('aaaaaaaa-0000-4000-8000-000000000104', 'aaaaaaaa-0000-4000-8000-000000000001', 4, 'Shoes',      'shoe',  NULL),
  ('aaaaaaaa-0000-4000-8000-000000000105', 'aaaaaaaa-0000-4000-8000-000000000001', 5, 'Leave home', 'door',  NULL),
  ('aaaaaaaa-0000-4000-8000-000000000201', 'aaaaaaaa-0000-4000-8000-000000000002', 1, 'Breakfast',  'bowl',  NULL),
  ('aaaaaaaa-0000-4000-8000-000000000202', 'aaaaaaaa-0000-4000-8000-000000000002', 2, 'Clothes',    'shirt', NULL),
  ('aaaaaaaa-0000-4000-8000-000000000203', 'aaaaaaaa-0000-4000-8000-000000000002', 3, 'Leave home', 'door',  NULL)
ON CONFLICT (id) DO NOTHING;

-- ---------- Nova's approved phrases (approved by Lina) ----------
-- expected_words: the words Maya can answer with; each has a picture for tapping and an action.
INSERT INTO avatar_phrases (id, category, trigger, language, reading_level, text, expected_words, status,
                            created_by, approved_by, approved_at) VALUES
  ('bbbbbbbb-0000-4000-8000-000000000001', 'greeting', 'routine_start', 'en', 'pre_reader',
   'Good morning, Maya! First, breakfast. Then we get ready for school. Are you ready?',
   '[{"word":"Yes","picture":"check","action":"yes"},{"word":"Not yet","picture":"clock","action":"not_yet"},{"word":"I don''t want to","picture":"cross","action":"dont_want"}]',
   'approved', '33333333-3333-4333-8333-333333333333', '33333333-3333-4333-8333-333333333333', now()),
  ('bbbbbbbb-0000-4000-8000-000000000002', 'step_intro', 'step_start', 'en', 'pre_reader',
   'Now, the next step. How is it going?',
   '[{"word":"Done","picture":"check","action":"done"},{"word":"Help me","picture":"hand","action":"help"},{"word":"Skip","picture":"skip","action":"custom"}]',
   'approved', '33333333-3333-4333-8333-333333333333', '33333333-3333-4333-8333-333333333333', now()),
  ('bbbbbbbb-0000-4000-8000-000000000003', 'effort_recognition', 'step_done', 'en', 'pre_reader',
   'You did it!', '[]',
   'approved', '33333333-3333-4333-8333-333333333333', '33333333-3333-4333-8333-333333333333', now()),
  ('bbbbbbbb-0000-4000-8000-000000000004', 'help_offer', 'need_help', 'en', 'pre_reader',
   'Thank you for telling me. I let Dad know. Do you want help?',
   '[{"word":"Yes","picture":"check","action":"yes"},{"word":"No","picture":"cross","action":"custom"}]',
   'approved', '33333333-3333-4333-8333-333333333333', '33333333-3333-4333-8333-333333333333', now()),
  ('bbbbbbbb-0000-4000-8000-000000000005', 'effort_recognition', 'skip', 'en', 'pre_reader',
   'That''s okay. Let''s go to the next one.', '[]',
   'approved', '33333333-3333-4333-8333-333333333333', '33333333-3333-4333-8333-333333333333', now()),
  ('bbbbbbbb-0000-4000-8000-000000000006', 'break_support', 'break', 'en', 'pre_reader',
   'Okay, we''ll take a break. I told Dad. Nothing is waiting.',
   '[{"word":"I''m ready","picture":"check","action":"done"},{"word":"I want Dad","picture":"person","action":"custom"}]',
   'approved', '33333333-3333-4333-8333-333333333333', '33333333-3333-4333-8333-333333333333', now()),
  ('bbbbbbbb-0000-4000-8000-000000000007', 'break_support', 'resume_after_break', 'en', 'pre_reader',
   'Welcome back. Shall we keep going?',
   '[{"word":"Yes","picture":"check","action":"yes"},{"word":"Not yet","picture":"clock","action":"not_yet"}]',
   'approved', '33333333-3333-4333-8333-333333333333', '33333333-3333-4333-8333-333333333333', now()),
  ('bbbbbbbb-0000-4000-8000-000000000008', 'change_notice', 'plan_changed', 'en', 'pre_reader',
   'Today is a little different. Let me show you what happens.',
   '[{"word":"Okay","picture":"check","action":"yes"},{"word":"Question","picture":"question","action":"custom"},{"word":"Break","picture":"pause","action":"break"}]',
   'approved', '33333333-3333-4333-8333-333333333333', '33333333-3333-4333-8333-333333333333', now()),
  ('bbbbbbbb-0000-4000-8000-000000000009', 'help_offer', 'idle_offer_help', 'en', 'pre_reader',
   'I''m here if you want help.',
   '[{"word":"Help me","picture":"hand","action":"help"},{"word":"Done","picture":"check","action":"done"}]',
   'approved', '33333333-3333-4333-8333-333333333333', '33333333-3333-4333-8333-333333333333', now()),
  ('bbbbbbbb-0000-4000-8000-000000000010', 'closing', 'routine_finished', 'en', 'pre_reader',
   'You''re all ready for school. Well done! How was it?',
   '[{"word":"I liked it","picture":"heart","action":"custom"},{"word":"Okay","picture":"neutral","action":"custom"},{"word":"Not for me","picture":"sad","action":"custom"}]',
   'approved', '33333333-3333-4333-8333-333333333333', '33333333-3333-4333-8333-333333333333', now()),
  ('bbbbbbbb-0000-4000-8000-000000000011', 'step_intro', 'mission_intro', 'en', 'pre_reader',
   'Dad picked something for us: let''s pack your bag together! Ready?',
   '[{"word":"Yes","picture":"check","action":"yes"},{"word":"Not now","picture":"clock","action":"not_yet"},{"word":"I don''t want to","picture":"cross","action":"dont_want"}]',
   'approved', '33333333-3333-4333-8333-333333333333', '33333333-3333-4333-8333-333333333333', now()),
  ('bbbbbbbb-0000-4000-8000-000000000012', 'closing', 'mission_stopped', 'en', 'pre_reader',
   'Thank you for telling me. We can stop now.', '[]',
   'approved', '33333333-3333-4333-8333-333333333333', '33333333-3333-4333-8333-333333333333', now()),
  ('bbbbbbbb-0000-4000-8000-000000000013', 'help_offer', 'plan_b_offer', 'en', 'pre_reader',
   'That''s okay, Maya. Thank you for telling me. Dad said we can do something easier instead. Is that okay?',
   '[{"word":"Okay","picture":"check","action":"yes"},{"word":"Break","picture":"pause","action":"break"},{"word":"Not now","picture":"clock","action":"not_yet"}]',
   'approved', '33333333-3333-4333-8333-333333333333', '33333333-3333-4333-8333-333333333333', now()),
  ('bbbbbbbb-0000-4000-8000-000000000014', 'help_offer', 'voice_no_match', 'en', 'pre_reader',
   'I didn''t catch that. You can say it again, or tap a picture.', '[]',
   'approved', '33333333-3333-4333-8333-333333333333', '33333333-3333-4333-8333-333333333333', now()),
  -- Arabic
  ('bbbbbbbb-0000-4000-8000-000000000021', 'greeting', 'routine_start', 'ar', 'pre_reader',
   'صباح الخير يا مايا! أولاً الفطور. هل أنتِ جاهزة؟',
   '[{"word":"نعم","picture":"check","action":"yes"},{"word":"ليس بعد","picture":"clock","action":"not_yet"},{"word":"لا أريد","picture":"cross","action":"dont_want"}]',
   'approved', '33333333-3333-4333-8333-333333333333', '33333333-3333-4333-8333-333333333333', now()),
  ('bbbbbbbb-0000-4000-8000-000000000022', 'step_intro', 'step_start', 'ar', 'pre_reader',
   'الآن الخطوة التالية. كيف تسير الأمور؟',
   '[{"word":"انتهيت","picture":"check","action":"done"},{"word":"ساعدني","picture":"hand","action":"help"}]',
   'approved', '33333333-3333-4333-8333-333333333333', '33333333-3333-4333-8333-333333333333', now()),
  -- a draft: must NOT appear in the phrase pack until Lina approves it
  ('bbbbbbbb-0000-4000-8000-000000000099', 'effort_recognition', 'step_done', 'en', 'pre_reader',
   'Great job finishing that step!', '[]',
   'draft', '33333333-3333-4333-8333-333333333333', NULL, NULL)
ON CONFLICT (id) DO NOTHING;

-- ---------- a few garden flowers so My Progress Garden is not empty ----------
INSERT INTO achievements (id, child_id, kind, label, achieved_at) VALUES
  ('cccccccc-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'preferred_activity', 'Chose my snack',   now() - interval '2 days'),
  ('cccccccc-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', 'self_advocacy',      'Said "too loud"', now() - interval '1 day')
ON CONFLICT (id) DO NOTHING;

COMMIT;
