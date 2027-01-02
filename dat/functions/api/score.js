import { calculateScores } from "../_shared/scoring.js";

const HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store"
};
const fail = (message, status = 400) =>
  new Response(JSON.stringify({ error: message }), { status, headers: HEADERS });

export async function onRequestPost({ request, env }) {
  if (!env.DAT_MODEL) return fail("מודל הניקוד אינו מחובר לשרת", 503);
  if (!env.DAT_RESULTS) return fail("מסד הנתונים אינו מחובר", 503);
  if (!request.headers.get("content-type")?.includes("application/json")) return fail("בקשה לא תקינה");

  let body;
  try {
    const raw = await request.text();
    if (raw.length > 20000) return fail("הנתונים חורגים מהגודל המותר", 413);
    body = JSON.parse(raw);
  } catch {
    return fail("לא ניתן לקרוא את הנתונים");
  }

  const age = Number(body.age);
  const genders = new Set(["male", "female", "other", "prefer_not"]);
  if (!Number.isInteger(age) || age < 8 || age > 120) return fail("יש להזין גיל תקין");
  if (!genders.has(body.gender)) return fail("יש לבחור מין");
  if (!Array.isArray(body.words) || body.words.length !== 10 ||
      body.words.some(w => typeof w !== "string" || !w.trim() || w.length > 40 ||
        !/^[\u0590-\u05FF]+(?:[-־][\u0590-\u05FF]+)*$/.test(w.trim()))) {
    return fail("נדרשות עשר מילים תקינות בעברית");
  }
  const normalized = body.words.map(w => w.normalize("NFKC").replace(/[\u0591-\u05C7]/g, "").trim().toLocaleLowerCase("he"));
  if (new Set(normalized).size !== 10) return fail("הרשימה מכילה מילים כפולות");

  const elapsed = Math.max(0, Math.min(86400, Math.round(Number(body.elapsedSeconds) || 0)));
  const timedOut = body.timedOut === true ? 1 : 0;

  let calculated;
  try {
    calculated = await calculateScores(env.DAT_MODEL, body.words);
  } catch (error) {
    return fail(error?.message || "חישוב הציון נכשל", error?.status || 503);
  }

  const { meanScore, pairs } = calculated;
  try {
    const result = await env.DAT_RESULTS.prepare(
      "INSERT INTO test_results (age, gender, word_count, words_json, pair_scores_json, mean_score, elapsed_seconds, timed_out) VALUES (?, ?, 10, ?, ?, ?, ?, ?)"
    ).bind(age, body.gender, JSON.stringify(body.words), JSON.stringify(pairs), meanScore, elapsed, timedOut).run();

    const id = result.meta?.last_row_id;
    const baseline = await env.DAT_RESULTS.prepare(
      "SELECT COUNT(*) AS sample_size, AVG(mean_score) AS average_score FROM test_results WHERE id <> ?"
    ).bind(id).first();
    const sampleSize = Number(baseline?.sample_size || 0);
    const average = sampleSize ? Number(baseline.average_score) : null;

    return new Response(JSON.stringify({
      saved: true, meanScore, pairs, sampleSize, averageScore: average,
      differencePercent: average && average !== 0 ? ((meanScore - average) / average) * 100 : null
    }), { status: 201, headers: HEADERS });
  } catch (error) {
    return new Response(JSON.stringify({
      saved: false, meanScore, pairs, sampleSize: 0, averageScore: null,
      error: "הציון חושב, אך שמירת התוצאה נכשלה"
    }), { status: 200, headers: HEADERS });
  }
}
