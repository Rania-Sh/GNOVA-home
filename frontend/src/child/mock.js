// Stand-in data for endpoints the backend hasn't built yet (and for when the server is off).
// Shapes match openapi.yaml, so removing a mock later changes nothing in the screens.
// Demo PIN: accepted ONLY on a developer machine (npm run dev) when the server has no gate endpoint (404).
// Never in a built app. The real PIN lives hashed in users.parent_gate_pin_hash.
export const DEMO_PIN = '1234';

const W = {
  yes: { word: 'Yes', picture: 'check', action: 'yes' },
  notYet: { word: 'Not yet', picture: 'clock', action: 'not_yet' },
  dont: { word: "I don't want to", picture: 'cross', action: 'dont_want' },
};
const p = (id, category, trigger, text, expected_words = []) =>
  ({ id, category, trigger, language: 'en', reading_level: 'pre_reader', text, expected_words, audio_url: null, status: 'approved', version: 1 });

export const MOCK_PACK = {
  child_id: 'mock', version: 0, language: 'en',
  rules: { min_seconds_between_cues: 8, idle_seconds_before_offer: 20, max_idle_offers_per_step: 2, allow_streaks: false, allow_negative_feedback: false },
  phrases: [
    p('m1', 'greeting', 'routine_start', 'Good morning, Maya! First, breakfast. Then we get ready for school. Are you ready?', [W.yes, W.notYet, W.dont]),
    p('m2', 'step_intro', 'step_start', 'Now, the next step. How is it going?', [
      { word: 'Done', picture: 'check', action: 'done' }, { word: 'Help me', picture: 'hand', action: 'help' }, { word: 'Skip', picture: 'skip', action: 'custom' }]),
    p('m3', 'effort_recognition', 'step_done', 'You did it!'),
    p('m4', 'help_offer', 'need_help', 'Thank you for telling me. I let Dad know. Do you want help?', [W.yes, { word: 'No', picture: 'cross', action: 'custom' }]),
    p('m5', 'effort_recognition', 'skip', "That's okay. Let's go to the next one."),
    p('m6', 'break_support', 'break', "Okay, we'll take a break. I told Dad. Nothing is waiting.", [
      { word: "I'm ready", picture: 'check', action: 'done' }, { word: 'I want Dad', picture: 'person', action: 'custom' }]),
    p('m7', 'break_support', 'resume_after_break', 'Welcome back. Shall we keep going?', [W.yes, W.notYet]),
    p('m8', 'change_notice', 'plan_changed', 'Today is a little different. Let me show you what happens.', [
      { word: 'Okay', picture: 'check', action: 'yes' }, { word: 'Question', picture: 'question', action: 'custom' }, { word: 'Break', picture: 'pause', action: 'break' }]),
    p('m9', 'help_offer', 'idle_offer_help', "I'm here if you want help.", [
      { word: 'Help me', picture: 'hand', action: 'help' }, { word: 'Done', picture: 'check', action: 'done' }]),
    p('m10', 'closing', 'routine_finished', "You're all ready for school. Well done! How was it?", [
      { word: 'I liked it', picture: 'heart', action: 'custom' }, { word: 'Okay', picture: 'neutral', action: 'custom' }, { word: 'Not for me', picture: 'sad', action: 'custom' }]),
    p('m11', 'step_intro', 'mission_intro', "Dad picked something for us: let's pack your bag together! Ready?", [
      W.yes, { word: 'Not now', picture: 'clock', action: 'not_yet' }, W.dont]),
    p('m12', 'closing', 'mission_stopped', 'Thank you for telling me. We can stop now.'),
    p('m13', 'help_offer', 'plan_b_offer', "That's okay, Maya. Thank you for telling me. Dad said we can do something easier instead. Is that okay?", [
      { word: 'Okay', picture: 'check', action: 'yes' }, { word: 'Break', picture: 'pause', action: 'break' }, { word: 'Not now', picture: 'clock', action: 'not_yet' }]),
    p('m14', 'help_offer', 'voice_no_match', "I didn't catch that. You can say it again, or tap a picture."),
  ],
};

export const MOCK_AVATAR = { enabled: true, character: 'nova', name: 'Nova', show_text: true, speak_phrases: true, animation_level: 'normal', voice_input_enabled: true, talk_speed: 'normal' };

export const MOCK_ROUTINE = {
  id: 'aaaaaaaa-0000-4000-8000-000000000001', name: 'Morning routine', type: 'morning', day_type: 'weekday', origin: 'family',
  steps: [
    { id: 'aaaaaaaa-0000-4000-8000-000000000101', order: 1, label: 'Breakfast', symbol: 'bowl' },
    { id: 'aaaaaaaa-0000-4000-8000-000000000102', order: 2, label: 'Clothes', symbol: 'shirt' },
    { id: 'aaaaaaaa-0000-4000-8000-000000000103', order: 3, label: 'My bag', symbol: 'bag' },
    { id: 'aaaaaaaa-0000-4000-8000-000000000104', order: 4, label: 'Shoes', symbol: 'shoe' },
    { id: 'aaaaaaaa-0000-4000-8000-000000000105', order: 5, label: 'Leave home', symbol: 'door' },
  ],
};

const s = MOCK_ROUTINE.steps;
export const MOCK_TODAY = {
  child_id: 'mock', date: new Date().toISOString().slice(0, 10), plan_changed_today: false, low_stimulation: false,
  now: { kind: 'routine_step', id: s[0].id, label: s[0].label, symbol: s[0].symbol, plan_b: { kind: 'routine_step', id: 'planb', label: 'Toast and juice', symbol: 'bowl' } },
  next: { kind: 'routine_step', id: s[1].id, label: s[1].label, symbol: s[1].symbol, plan_b: null },
  later: { kind: 'routine_step', id: s[4].id, label: s[4].label, symbol: s[4].symbol, plan_b: null },
};

export const MOCK_ACHIEVEMENTS = [
  { id: 'a1', kind: 'preferred_activity', label: 'Chose my snack', achieved_at: new Date(Date.now() - 2 * 864e5).toISOString() },
  { id: 'a2', kind: 'self_advocacy', label: 'Said "too loud"', achieved_at: new Date(Date.now() - 864e5).toISOString() },
];
