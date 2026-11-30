import { requireSession } from '../../../lib/auth.js';
import { MAX_CATEGORIES, categoryJson, validateCategory } from '../../../lib/categories.js';
import { error, json, readJson, sameOrigin } from '../../../lib/util.js';

// Add a category. Categories are shared by both people.
export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return error('來源不正確', 403);
  const auth = await requireSession(env, request);
  if (auth.response) return auth.response;

  const { value, error: message } = validateCategory(await readJson(request));
  if (message) return error(message, 400, auth.headers);

  const count = (await env.DB.prepare('SELECT COUNT(*) AS n FROM categories').first()).n;
  if (count >= MAX_CATEGORIES) return error('分類已經太多了，先隱藏或整理一些吧', 400, auth.headers);

  // New ids start at 1000 so they never collide with the built-in ones.
  const row = await env.DB.prepare(
    `INSERT INTO categories (id, type, name, icon, sort_order, daily)
     VALUES ((SELECT MAX(1000, COALESCE(MAX(id), 0) + 1) FROM categories), ?, ?, ?,
             (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM categories WHERE type = ?), ?)
     RETURNING id, type, name, icon, archived, daily`
  )
    // New expense categories count toward the daily budget unless switched off.
    .bind(value.type, value.name, value.icon, value.type, value.type === 'expense' ? (value.daily ?? 1) : 0)
    .first();

  return json(categoryJson(row), 201, auth.headers);
}
