const HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
export async function onRequestPost() {
  return new Response(JSON.stringify({
    error: "נקודת השמירה הישנה הוחלפה. יש להשתמש בנקודת הניקוד המאובטחת."
  }), { status: 410, headers: HEADERS });
}
