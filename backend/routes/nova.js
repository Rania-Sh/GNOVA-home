// Nova, the talking avatar (spec 3.11):
//   GET /children/:childId/avatar               Nova settings for the child
//   PUT /children/:childId/avatar               change Nova settings
//   GET /children/:childId/avatar/phrase-pack   approved phrases + anti-nagging rules, cached on the tablet
// Child Mode runs inside the parent's session on the family tablet, so these are parent-only (spec 1.2).
import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { asyncRoute, authenticate, parse, requireChildAccess, requireRole } from '../http.js';

// Same defaults as the avatar_settings table, used when a child has no settings row yet.
export const DEFAULT_AVATAR = Object.freeze({
  enabled: true,
  character: 'nova',
  name: 'Nova',
  show_text: true,
  speak_phrases: true,
  animation_level: 'normal',
  voice_input_enabled: true,
  talk_speed: 'normal',
});
const DEFAULT_RULES = Object.freeze({ min_seconds_between_cues: 8, idle_seconds_before_offer: 20, max_idle_offers_per_step: 2 });

const LANGUAGES = ['en', 'ar', 'he'];
const READING_LEVELS = ['pre_reader', 'basic', 'standard'];

// PUT body (AvatarSettings). Every field is optional: fields that are left out keep their current value.
// character is read-only (Nova is the one character in the MVP): only "nova" is accepted.
const AvatarSettingsUpdate = z
  .object({
    enabled: z.boolean(),
    character: z.literal('nova'),
    name: z.string().trim().min(1).max(30),
    show_text: z.boolean(),
    speak_phrases: z.boolean(),
    animation_level: z.enum(['off', 'low', 'normal']),
    voice_input_enabled: z.boolean(),
    talk_speed: z.enum(['slow', 'normal']),
  })
  .partial()
  .strict(); // unknown fields -> 422

const PhrasePackQuery = z.object({
  language: z.enum(LANGUAGES).optional(),
  reading_level: z.enum(READING_LEVELS).optional(),
});

const ChildIdParam = z.string().uuid();

// Parent linked to the child: the check every endpoint here starts with.
async function parentForChild(req) {
  const user = await authenticate(req);
  requireRole(user, 'parent');
  const childId = parse(ChildIdParam, req.params.childId);
  await requireChildAccess(user, childId);
  return { user, childId };
}

async function loadSettingsRow(childId) {
  const { rows } = await query('SELECT * FROM avatar_settings WHERE child_id = $1', [childId]);
  return rows[0] ?? null;
}

function toAvatarSettings(row) {
  if (!row) return { ...DEFAULT_AVATAR };
  return Object.fromEntries(Object.keys(DEFAULT_AVATAR).map((k) => [k, row[k]]));
}

function toRules(row) {
  const src = row ?? DEFAULT_RULES;
  return {
    min_seconds_between_cues: src.min_seconds_between_cues,
    idle_seconds_before_offer: src.idle_seconds_before_offer,
    max_idle_offers_per_step: src.max_idle_offers_per_step,
    allow_streaks: false, // always false (spec AvatarRules)
    allow_negative_feedback: false, // always false (spec AvatarRules)
  };
}

export function novaRoutes() {
  const r = Router();

  r.get('/children/:childId/avatar', asyncRoute(async (req, res) => {
    const { childId } = await parentForChild(req);
    res.json(toAvatarSettings(await loadSettingsRow(childId)));
  }));

  r.put('/children/:childId/avatar', asyncRoute(async (req, res) => {
    const { user, childId } = await parentForChild(req);
    const changes = parse(AvatarSettingsUpdate, req.body ?? {});
    const next = { ...toAvatarSettings(await loadSettingsRow(childId)), ...changes };

    const { rows } = await query(
      `INSERT INTO avatar_settings (child_id, enabled, name, show_text, speak_phrases, animation_level,
                                    voice_input_enabled, talk_speed, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (child_id) DO UPDATE SET
         enabled = EXCLUDED.enabled, name = EXCLUDED.name, show_text = EXCLUDED.show_text,
         speak_phrases = EXCLUDED.speak_phrases, animation_level = EXCLUDED.animation_level,
         voice_input_enabled = EXCLUDED.voice_input_enabled, talk_speed = EXCLUDED.talk_speed,
         updated_by = EXCLUDED.updated_by
       RETURNING *`,
      [childId, next.enabled, next.name, next.show_text, next.speak_phrases, next.animation_level,
        next.voice_input_enabled, next.talk_speed, user.id],
    );
    res.json(toAvatarSettings(rows[0]));
  }));

  r.get('/children/:childId/avatar/phrase-pack', asyncRoute(async (req, res) => {
    const { childId } = await parentForChild(req);
    const q = parse(PhrasePackQuery, { language: req.query.language, reading_level: req.query.reading_level });

    // Language and reading level default to the child's accessibility profile.
    const profile = (await query(
      'SELECT preferred_language, reading_level FROM accessibility_profiles WHERE child_id = $1', [childId],
    )).rows[0];
    const language = q.language ?? profile?.preferred_language ?? 'en';
    const readingLevel = q.reading_level ?? profile?.reading_level ?? null;

    // Only approved phrases ever reach a child. A phrase without a reading level suits every level.
    const { rows: phrases } = await query(
      `SELECT id, category, trigger, language, reading_level, text, expected_words, audio_url,
              status, version, approved_by, approved_at
       FROM avatar_phrases
       WHERE status = 'approved' AND language = $1
         AND ($2::text IS NULL OR reading_level IS NULL OR reading_level = $2)
       ORDER BY trigger, approved_at, id`,
      [language, readingLevel],
    );
    const settings = await loadSettingsRow(childId);

    // version changes whenever the pack would change (a phrase approved or retired, or the rules edited),
    // so the tablet knows when to download it again.
    const { rows: [v] } = await query(
      `SELECT floor(extract(epoch FROM greatest(
                (SELECT max(greatest(approved_at, coalesce(retired_at, approved_at))) FROM avatar_phrases WHERE language = $1),
                (SELECT updated_at FROM avatar_settings WHERE child_id = $2),
                'epoch'::timestamptz)))::bigint AS version`,
      [language, childId],
    );

    res.json({
      child_id: childId,
      version: Number(v.version),
      language,
      generated_at: new Date().toISOString(),
      phrases,
      rules: toRules(settings),
    });
  }));

  return r;
}
