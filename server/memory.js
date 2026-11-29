import { consent, now, oneOf, optional, required, uid } from './store.js';

export const languageOptions = ['en-IN', 'hi-IN', 'te-IN', 'multi'];

export function profile(store) {
  return {
    ...store.get('SELECT name, personalization, cloud_reasoning, language FROM journalist WHERE id=1'),
    preferences: store.all('SELECT * FROM preferences ORDER BY key').map(row => ({ ...row, value: JSON.parse(row.value) }))
  };
}

export function saveSettings(store, input) {
  const before = profile(store);
  const name = input.name === undefined ? before.name : required(input.name, 'Display name', 100);
  const language = input.language === undefined ? before.language : oneOf(input.language, languageOptions, 'speech language');
  const personalization = input.personalization === undefined ? before.personalization : Number(input.personalization === true);
  const cloud = input.cloud_reasoning === undefined ? before.cloud_reasoning : Number(input.cloud_reasoning === true);
  store.tx(() => {
    if (personalization !== before.personalization) consent(store, null, 'personalization', Boolean(personalization));
    if (cloud !== before.cloud_reasoning) consent(store, null, 'external_reasoning', Boolean(cloud));
    store.run('UPDATE journalist SET name=?, personalization=?, cloud_reasoning=?, language=? WHERE id=1',
      name, personalization, cloud, language);
    if (input.reset === true) {
      store.run('DELETE FROM preferences');
      store.run("DELETE FROM editorial_feedback WHERE action='approved_headline'");
    }
    if (input.prefer_short !== undefined) {
      store.run(`INSERT INTO preferences VALUES ('short_headlines', ?, 0, 1)
        ON CONFLICT(key) DO UPDATE SET value=excluded.value, approved=1`, JSON.stringify(input.prefer_short === true));
    }
    if (input.term !== undefined) {
      const term = required(input.term, 'Preferred local term', 100);
      store.run(`INSERT INTO preferences VALUES (?, ?, 0, 1)
        ON CONFLICT(key) DO UPDATE SET value=excluded.value, approved=1`, `term:${term.toLowerCase()}`, JSON.stringify(term));
    }
  });
  return profile(store);
}

export function learnFromApproval(store, article, headline) {
  const settings = profile(store);
  if (!settings.personalization) return;
  const length = headline.trim().split(/\s+/u).length;
  const result = store.run(`INSERT OR IGNORE INTO editorial_feedback VALUES (?, ?, ?, 'approved_headline', ?, ?)`,
    uid(), article.id, article.current_version, JSON.stringify({ length }), now());
  if (!result.changes) return;
  const rows = store.all(`SELECT value FROM editorial_feedback e WHERE action='approved_headline'
    AND e.rowid=(SELECT MAX(x.rowid) FROM editorial_feedback x WHERE x.article_id=e.article_id AND x.action=e.action)
    ORDER BY e.rowid DESC LIMIT 5`);
  const observations = rows.length;
  const short = rows.filter(row => JSON.parse(row.value).length <= 7).length;
  const learned = observations >= 2 && short >= 2 && short / observations >= 0.66;
  store.run(`INSERT INTO preferences VALUES ('short_headlines', ?, ?, 0)
    ON CONFLICT(key) DO UPDATE SET observations=excluded.observations,
    value=CASE WHEN approved=1 THEN value ELSE excluded.value END`, JSON.stringify(learned), observations);
}

export function preferShort(store) {
  const settings = profile(store);
  return Boolean(settings.personalization && settings.preferences.find(pref => pref.key === 'short_headlines')?.value);
}

export function searchHistory(store, input) {
  const query = optional(input, 'Search', 200);
  const term = `%${query.replace(/[\%_\\]/g, '\\$&')}%`;
  const investigations = store.all(`SELECT i.*, a.status AS article_status, a.id AS article_id, v.headline
    FROM investigations i LEFT JOIN articles a ON a.investigation_id=i.id
    LEFT JOIN article_versions v ON v.article_id=a.id AND v.version=a.current_version
    WHERE i.title LIKE ? ESCAPE '\\' OR i.description LIKE ? ESCAPE '\\' OR v.headline LIKE ? ESCAPE '\\'
    ORDER BY i.updated_at DESC LIMIT 60`, term, term, term);
  const recordings = store.all(`SELECT r.id, r.title, r.created_at, r.investigation_id, i.title AS investigation_title
    FROM recordings r JOIN investigations i ON i.id=r.investigation_id
    WHERE r.title LIKE ? ESCAPE '\\' OR i.title LIKE ? ESCAPE '\\' OR EXISTS (
      SELECT 1 FROM interviewees p WHERE p.recording_id=r.id AND p.confidential=0
      AND (p.name LIKE ? ESCAPE '\\' OR p.role LIKE ? ESCAPE '\\' OR p.label LIKE ? ESCAPE '\\'))
    ORDER BY r.created_at DESC LIMIT 60`, term, term, term, term, term);
  return { investigations, recordings };
}
