const { createClient } = require("@supabase/supabase-js");

// Calendar feed of APPROVED time off, for subscribing in Outlook / Google / Apple Calendar.
// Added 2026-12-15. Each user has a private random token (table calendar_feed_tokens).
//   GET /api/pto-calendar?token=<token>
//   - Employee token -> that employee's own approved time off.
//   - Manager token (profiles.is_manager) -> own time off + every employee's approved time off.
// Only status='approved' rows are published. A request that's later rejected or deleted drops
// off the next time the calendar app refreshes the feed. The token is the only credential, so
// "Reset link" in the app (delete + recreate the row) is how a leaked link is revoked.

const LOOKBACK_DAYS = 180; // keep recent past time off visible; older entries drop off the feed

function esc(text) {
  return String(text ?? "")
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

// RFC 5545: lines longer than 75 octets are folded with CRLF + space
function fold(line) {
  const bytes = Buffer.from(line, "utf8");
  if (bytes.length <= 75) return line;
  const out = [];
  let chunk = "";
  let chunkBytes = 0;
  for (const ch of line) {
    const b = Buffer.byteLength(ch, "utf8");
    const limit = out.length === 0 ? 75 : 74; // continuation lines start with a space
    if (chunkBytes + b > limit) {
      out.push(chunk);
      chunk = "";
      chunkBytes = 0;
    }
    chunk += ch;
    chunkBytes += b;
  }
  out.push(chunk);
  return out.join("\r\n ");
}

const ymd = (s) => String(s).slice(0, 10).replace(/-/g, "");

function nextDay(dateStr) {
  const d = new Date(`${String(dateStr).slice(0, 10)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10).replace(/-/g, "");
}

function stamp(iso) {
  const d = iso ? new Date(iso) : new Date();
  return (isNaN(d) ? new Date() : d).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

module.exports = async function handler(req, res) {
  const token = String(req.query?.token || "").trim();
  if (!/^[0-9a-f-]{36}$/i.test(token)) {
    return res.status(404).send("Not found");
  }
  const missingEnv = ["REACT_APP_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"].filter((k) => !process.env[k]);
  if (missingEnv.length) {
    return res.status(500).send(`Missing env vars: ${missingEnv.join(", ")}`);
  }

  const supabase = createClient(process.env.REACT_APP_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);

  const { data: feed } = await supabase.from("calendar_feed_tokens").select("user_id").eq("token", token).maybeSingle();
  if (!feed) return res.status(404).send("Not found");

  const { data: me } = await supabase.from("profiles").select("id,name,is_manager").eq("id", feed.user_id).maybeSingle();
  if (!me) return res.status(404).send("Not found");

  const since = new Date();
  since.setDate(since.getDate() - LOOKBACK_DAYS);
  const sinceStr = since.toISOString().slice(0, 10);

  let query = supabase
    .from("pto_requests")
    .select("*,profiles(name)")
    .eq("status", "approved")
    .gte("end_date", sinceStr)
    .order("start_date", { ascending: true });
  if (!me.is_manager) query = query.eq("employee_id", me.id);

  const { data: rows, error } = await query;
  if (error) return res.status(500).send("Could not load time off");

  const calName = me.is_manager ? "BeardONE - VDC Team Time Off" : `BeardONE - ${me.name || "My"} Time Off`;
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Beard Integrated Systems//BeardONE Timesheet//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${esc(calName)}`,
    "X-WR-TIMEZONE:America/Chicago",
    "REFRESH-INTERVAL;VALUE=DURATION:PT1H",
    "X-PUBLISHED-TTL:PT1H",
  ];

  for (const r of rows || []) {
    if (!r.start_date || !r.end_date) continue;
    const mine = r.employee_id === me.id;
    const type = r.request_type || "PTO";
    const who = r.profiles?.name || "Employee";
    const summary = mine ? `Time Off (${type})` : `${who} - Time Off (${type})`;
    const details = [
      `${who}: ${type}`,
      r.hours ? `Hours: ${r.hours}` : null,
      r.reason || r.note ? `Note: ${r.reason || r.note}` : null,
      "Approved in BeardONE",
    ].filter(Boolean).join("\n");

    lines.push(
      "BEGIN:VEVENT",
      `UID:pto-${r.id}@beardone-timesheet`,
      `DTSTAMP:${stamp(r.reviewed_at || r.created_at)}`,
      `DTSTART;VALUE=DATE:${ymd(r.start_date)}`,
      `DTEND;VALUE=DATE:${nextDay(r.end_date)}`,
      `SUMMARY:${esc(summary)}`,
      `DESCRIPTION:${esc(details)}`,
      mine ? "TRANSP:OPAQUE" : "TRANSP:TRANSPARENT",
      `X-MICROSOFT-CDO-BUSYSTATUS:${mine ? "OOF" : "FREE"}`,
      "X-MICROSOFT-CDO-ALLDAYEVENT:TRUE",
      "END:VEVENT"
    );
  }
  lines.push("END:VCALENDAR");

  res.setHeader("Content-Type", "text/calendar; charset=utf-8");
  res.setHeader("Content-Disposition", 'inline; filename="beardone-time-off.ics"');
  res.setHeader("Cache-Control", "no-store");
  return res.status(200).send(lines.map(fold).join("\r\n") + "\r\n");
};
