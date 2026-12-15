const { createClient } = require("@supabase/supabase-js");

// Company holiday calendar invites (added 2026-12-15).
//   POST /api/holiday-invites   body: { holidayId, cancel? }   header: Authorization: Bearer <session token>
// Sends one all-day Outlook invite (Show As "Out of Office") for one company holiday to every
// employee with an email (demo logins excluded). Everyone gets it, paid or unpaid: the office
// is closed either way. Admin -> Holidays calls this once per holiday, so each call stays small
// (Resend allows ~2 sends/second, so sends are spaced out).
// UID is fixed per holiday + employee, so re-sending after a date/name change updates the
// existing event; cancel:true sends METHOD:CANCEL, which removes it from their calendars.
// The email subject is the event title (Outlook uses the subject, not the invite's SUMMARY).

const NO_INVITE_EMAILS = ["demo@beardint.com"];
const SEND_GAP_MS = 600;

const icsDate = (s) => String(s).slice(0, 10).replace(/-/g, "");
const dayAfter = (s) => {
  const d = new Date(`${String(s).slice(0, 10)}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};
const fmtDate = (s) =>
  new Date(`${String(s).slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-US", {
    weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC",
  });
const icsText = (s) => String(s).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const fromAddress = (from) => (String(from).match(/<([^>]+)>/) || [null, from])[1].trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function buildInvite({ method, uid, summary, description, date, attendee, attendeeName, organizer }) {
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const cancel = method === "CANCEL";
  return [
    "BEGIN:VCALENDAR",
    "PRODID:-//Beard Integrated Systems//BeardONE Timesheet//EN",
    "VERSION:2.0",
    "CALSCALE:GREGORIAN",
    `METHOD:${method}`,
    "BEGIN:VEVENT",
    `UID:${uid}`,
    `DTSTAMP:${stamp}`,
    `SEQUENCE:${Math.floor(Date.now() / 1000)}`,
    `DTSTART;VALUE=DATE:${icsDate(date)}`,
    `DTEND;VALUE=DATE:${icsDate(dayAfter(date))}`,
    `SUMMARY:${icsText(summary)}`,
    `DESCRIPTION:${icsText(description)}`,
    `ORGANIZER;CN=BeardONE Timesheet:mailto:${organizer}`,
    `ATTENDEE;CN=${icsText(attendeeName || attendee)};ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=FALSE:mailto:${attendee}`,
    "TRANSP:OPAQUE",
    "X-MICROSOFT-CDO-BUSYSTATUS:OOF",
    "X-MICROSOFT-CDO-INTENDEDSTATUS:OOF",
    "X-MICROSOFT-CDO-ALLDAYEVENT:TRUE",
    "X-MICROSOFT-DISALLOW-COUNTER:TRUE",
    `STATUS:${cancel ? "CANCELLED" : "CONFIRMED"}`,
    "CLASS:PUBLIC",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n") + "\r\n";
}

async function sendEmail({ to, subject, text, ics, method }) {
  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: process.env.REMINDER_FROM_EMAIL, to: [to], subject, text,
        attachments: [{
          filename: "invite.ics",
          content: Buffer.from(ics, "utf8").toString("base64"),
          content_type: `text/calendar; charset=utf-8; method=${method}`,
        }],
      }),
    });
    if (r.ok) return { to, ok: true };
    let detail;
    try { detail = (await r.json())?.message; } catch { detail = r.statusText; }
    return { to, ok: false, error: detail || `Resend ${r.status}` };
  } catch (err) {
    return { to, ok: false, error: err.message };
  }
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  const missingEnv = ["REACT_APP_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "RESEND_API_KEY", "REMINDER_FROM_EMAIL"]
    .filter((k) => !process.env[k]);
  if (missingEnv.length) return res.status(500).json({ error: `Missing env vars: ${missingEnv.join(", ")}` });

  const authHeader = req.headers["authorization"] || "";
  const session = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : null;
  if (!session) return res.status(401).json({ error: "Missing bearer token" });

  const supabase = createClient(process.env.REACT_APP_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
  const { data: userData, error: userErr } = await supabase.auth.getUser(session);
  if (userErr || !userData?.user) return res.status(401).json({ error: "Invalid session" });
  const { data: requester } = await supabase.from("profiles").select("is_manager").eq("id", userData.user.id).maybeSingle();
  if (!requester?.is_manager) return res.status(403).json({ error: "Manager access required" });

  const { holidayId, cancel } = req.body || {};
  if (!holidayId) return res.status(400).json({ error: "holidayId is required" });
  const { data: holiday } = await supabase.from("company_holidays").select("*").eq("id", holidayId).maybeSingle();
  if (!holiday) return res.status(404).json({ error: "Holiday not found" });

  const { data: profiles } = await supabase.from("profiles").select("id,name,email");
  const recipients = (profiles || []).filter(
    (p) => p.email && !NO_INVITE_EMAILS.includes(p.email.trim().toLowerCase())
  );

  const method = cancel ? "CANCEL" : "REQUEST";
  const title = `BIS Holiday - ${holiday.name}`;
  const organizer = fromAddress(process.env.REMINDER_FROM_EMAIL);
  const when = fmtDate(holiday.holiday_date);

  const results = [];
  for (let i = 0; i < recipients.length; i++) {
    const p = recipients[i];
    if (i > 0) await sleep(SEND_GAP_MS);
    results.push(await sendEmail({
      to: p.email,
      method,
      subject: cancel ? `Canceled: ${title}` : title,
      text: cancel
        ? [`${holiday.name} (${when}) has been removed from the company holiday schedule.`, "", "The calendar event will be removed when you open this email.", "", "- BeardONE Timesheet"].join("\n")
        : [`${holiday.name} - ${when} - is a company holiday. The office is closed.`, "", "Click Accept to put it on your Outlook calendar.", "", "- BeardONE Timesheet"].join("\n"),
      ics: buildInvite({
        method,
        uid: `holiday-${holiday.id}-${p.id}@beardone`,
        summary: title,
        description: cancel ? `${holiday.name} - removed from the company holiday schedule.` : `${holiday.name} - company holiday, office closed.`,
        date: holiday.holiday_date,
        attendee: p.email, attendeeName: p.name, organizer,
      }),
    }));
  }

  const sent = results.filter((r) => r.ok).length;
  if (!cancel && sent > 0) {
    await supabase.from("company_holidays").update({ invites_sent_at: new Date().toISOString() }).eq("id", holiday.id);
  }
  return res.status(200).json({ ok: sent === results.length, sent, total: results.length, results });
};
