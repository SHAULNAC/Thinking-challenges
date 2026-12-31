const JSON_HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
const fail = (message, status=400) => new Response(JSON.stringify({error:message}), {status, headers:JSON_HEADERS});
export async function onRequestPost({request, env}) {
  if (!env.DAT_RESULTS) return fail("מסד הנתונים אינו מחובר", 503);
  if (!request.headers.get("content-type")?.includes("application/json")) return fail("בקשה לא תקינה");
  let body;
  try {
    const raw = await request.text();
    if (raw.length > 20000) return fail("הנתונים חורגים מהגודל המותר", 413);
    body = JSON.parse(raw);
  } catch { return fail("לא ניתן לקרוא את הנתונים"); }

  const age = Number(body.age);
  const genders = new Set(["male","female","other","prefer_not"]);
  if (!Number.isInteger(age) || age < 8 || age > 120) return fail("יש להזין גיל תקין");
  if (!genders.has(body.gender)) return fail("יש לבחור מין");
  if (!Array.isArray(body.words) || body.words.length !== 10 || body.words.some(w => typeof w !== "string" || !w.trim() || w.length > 40)) return fail("נדרשות עשר מילים תקינות");
  const normalized = body.words.map(w => w.normalize("NFKC").replace(/[\u0591-\u05C7]/g,"").trim().toLocaleLowerCase("he"));
  if (new Set(normalized).size !== 10) return fail("הרשימה מכילה מילים כפולות");
  if (!Array.isArray(body.pairs) || body.pairs.length !== 45) return fail("נתוני המרחק בין המילים אינם מלאים");
  const seen = new Set();
  let total = 0;
  for (const p of body.pairs) {
    if (!Number.isInteger(p.i) || !Number.isInteger(p.j) || p.i < 0 || p.j > 9 || p.j <= p.i || !Number.isFinite(p.distance) || p.distance < 0 || p.distance > 2) return fail("נתוני אחד ממרחקי המילים אינם תקינים");
    const key = p.i + ":" + p.j;
    if (seen.has(key)) return fail("נתוני מרחק כפולים");
    seen.add(key); total += p.distance;
  }
  if (seen.size !== 45) return fail("חסרים מרחקים בין זוגות מילים");
  const mean = total / 45;
  const elapsed = Math.max(0, Math.min(86400, Math.round(Number(body.elapsedSeconds) || 0)));
  const timedOut = body.timedOut === true ? 1 : 0;

  try {
    const result = await env.DAT_RESULTS.prepare(
      "INSERT INTO test_results (age, gender, word_count, words_json, pair_scores_json, mean_score, elapsed_seconds, timed_out) VALUES (?, ?, 10, ?, ?, ?, ?, ?)"
    ).bind(age, body.gender, JSON.stringify(body.words), JSON.stringify(body.pairs), mean, elapsed, timedOut).run();
    const id = result.meta?.last_row_id;
    const baseline = await env.DAT_RESULTS.prepare(
      "SELECT COUNT(*) AS sample_size, AVG(mean_score) AS average_score FROM test_results WHERE id <> ?"
    ).bind(id).first();
    const sampleSize = Number(baseline?.sample_size || 0);
    const average = sampleSize ? Number(baseline.average_score) : null;
    return new Response(JSON.stringify({
      saved: true,
      sampleSize,
      averageScore: average,
      differencePercent: average && average !== 0 ? ((mean - average) / average) * 100 : null
    }), {status:201, headers:JSON_HEADERS});
  } catch (error) {
    return fail("שמירת התוצאה נכשלה. " + (error?.message || ""), 500);
  }
}
