const { createClient } = require("@supabase/supabase-js");

// Emails an employee when their time-off request is approved or denied (added 2026-12-15).
//   POST /api/pto-decision-email   body: { requestId, note? }   header: Authorization: Bearer <session token>
// Called by Manager Review right after it sets pto_requests.status. The email follows the
// request's *saved* status (approved / rejected), not anything the client claims.
//
// On approval, two Outlook calendar invites go out (revised 2026-12-15, replaces the
// subscription calendar feed):
//   1. Employee - all-day event, Show As "Out of Office", on their own calendar once accepted.
//   2. Approving manager - a separate all-day event, Show As "Free", no reminder, titled
//      "<Name> - OOO". All-day events sit in the thin banner at the top of the day, so the
//      manager sees who's out without it blocking or crowding the working day.
// Each invite has a fixed UID per request, so re-sending updates the same event instead of
// duplicating it. RSVP is off, so accepting doesn't try to reply to the no-reply sender.

const fmtDate = (s) =>
  new Date(`${String(s).slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-US", {
    weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC",
  });
const shortDate = (s) => {
  const [y, m, d] = String(s).slice(0, 10).split("-").map(Number);
  return `${m}/${d}/${String(y).slice(2)}`;
};
const icsDate = (s) => String(s).slice(0, 10).replace(/-/g, "");
const dayAfter = (s) => {
  const d = new Date(`${String(s).slice(0, 10)}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};
const icsText = (s) => String(s).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const fromAddress = (from) => (String(from).match(/<([^>]+)>/) || [null, from])[1].trim();

// One all-day VEVENT as a METHOD:REQUEST invite. busy = "OOF" or "FREE".
function buildInvite({ uid, summary, description, start, end, attendee, attendeeName, organizer, busy }) {
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const lines = [
    "BEGIN:VCALENDAR",
    "PRODID:-//Beard Integrated Systems//BeardONE Timesheet//EN",
    "VERSION:2.0",
    "CALSCALE:GREGORIAN",
    "METHOD:REQUEST",
    "BEGIN:VEVENT",
    `UID:${uid}`,
    `DTSTAMP:${stamp}`,
    `SEQUENCE:${Math.floor(Date.now() / 1000)}`,
    `DTSTART;VALUE=DATE:${icsDate(start)}`,
    `DTEND;VALUE=DATE:${icsDate(dayAfter(end))}`,
    `SUMMARY:${icsText(summary)}`,
    `DESCRIPTION:${icsText(description)}`,
    `ORGANIZER;CN=BeardONE Timesheet:mailto:${organizer}`,
    `ATTENDEE;CN=${icsText(attendeeName || attendee)};ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=FALSE:mailto:${attendee}`,
    `TRANSP:${busy === "FREE" ? "TRANSPARENT" : "OPAQUE"}`,
    `X-MICROSOFT-CDO-BUSYSTATUS:${busy}`,
    `X-MICROSOFT-CDO-INTENDEDSTATUS:${busy}`,
    "X-MICROSOFT-CDO-ALLDAYEVENT:TRUE",
    "X-MICROSOFT-DISALLOW-COUNTER:TRUE",
    "STATUS:CONFIRMED",
    "CLASS:PUBLIC",
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.join("\r\n") + "\r\n";
}

async function sendEmail({ to, subject, text, ics }) {
  const body = { from: process.env.REMINDER_FROM_EMAIL, to: [to], subject, text };
  if (ics) {
    body.attachments = [{
      filename: "invite.ics",
      content: Buffer.from(ics, "utf8").toString("base64"),
      content_type: "text/calendar; charset=utf-8; method=REQUEST",
    }];
  }
  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (r.ok) return { ok: true, to };
    let detail;
    try { detail = (await r.json())?.message; } catch { detail = r.statusText; }
    return { ok: false, to, error: detail || `Resend ${r.status}` };
  } catch (err) {
    return { ok: false, to, error: err.message };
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
  const { data: requester } = await supabase.from("profiles").select("is_manager,name,email").eq("id", userData.user.id).maybeSingle();
  if (!requester?.is_manager) return res.status(403).json({ error: "Manager access required" });

  const { requestId, note } = req.body || {};
  if (!requestId) return res.status(400).json({ error: "requestId is required" });

  const { data: pto } = await supabase.from("pto_requests").select("*").eq("id", requestId).maybeSingle();
  if (!pto) return res.status(404).json({ error: "Request not found" });
  if (pto.status !== "approved" && pto.status !== "rejected") {
    return res.status(409).json({ error: `Request is still ${pto.status}` });
  }
  const approved = pto.status === "approved";

  const { data: emp } = await supabase.from("profiles").select("id,name,email").eq("id", pto.employee_id).maybeSingle();
  if (!emp?.email) return res.status(200).json({ skipped: "no employee email on file" });

  const type = pto.request_type || "PTO";
  const start = fmtDate(pto.start_date);
  const end = fmtDate(pto.end_date);
  const oneDay = String(pto.start_date).slice(0, 10) === String(pto.end_date).slice(0, 10);
  const dates = oneDay ? start : `${start} - ${end}`;
  const shortDates = oneDay ? shortDate(pto.start_date) : `${shortDate(pto.start_date)} - ${shortDate(pto.end_date)}`;
  const firstName = (emp.name || "").split(" ")[0] || "there";
  const managerNote = String(note || "").trim().slice(0, 500);
  const hoursText = pto.hours ? ` (${pto.hours} hrs)` : "";
  const organizer = fromAddress(process.env.REMINDER_FROM_EMAIL);
  const oooTitle = `${emp.name} - OOO (${shortDates})`;

  const lines = approved
    ? [
        `Hi ${firstName},`,
        "",
        `Your ${type} request for ${dates}${hoursText} was approved.`,
        "",
        "A calendar invite is attached. Click Accept to put it on your Outlook calendar as Out of Office.",
        "",
        "Remember to log those hours on your BeardONE timesheet against the PTO charge code.",
        ...(managerNote ? ["", `Note from ${requester.name || "your manager"}: ${managerNote}`] : []),
      ]
    : [
        `Hi ${firstName},`,
        "",
        `Your ${type} request for ${dates}${hoursText} was not approved.`,
        ...(managerNote ? ["", `Note from ${requester.name || "your manager"}: ${managerNote}`] : []),
        "",
        "Please talk with your manager if you have questions.",
      ];
  lines.push("", "- BeardONE Timesheet");

  const employeeResult = await sendEmail({
    to: emp.email,
    // Outlook uses the email subject as the event title, so approvals use "<Name> - OOO (dates)".
    subject: approved ? oooTitle : `Time Off Not Approved: ${dates}`,
    text: lines.join("\n"),
    ics: approved
      ? buildInvite({
          uid: `pto-${pto.id}@beardone`,
          summary: oooTitle,
          description: `Approved ${type}${hoursText}.`,
          start: pto.start_date, end: pto.end_date,
          attendee: emp.email, attendeeName: emp.name, organizer, busy: "OOF",
        })
      : null,
  });

  // Manager's low-profile copy: approvals only, and not when approving your own request.
  let managerResult = null;
  const mgrEmail = requester.email;
  if (approved && mgrEmail && mgrEmail.toLowerCase() !== emp.email.toLowerCase()) {
    managerResult = await sendEmail({
      to: mgrEmail,
      subject: oooTitle,
      text: [
        `${emp.name}'s ${type} for ${dates}${hoursText} is approved.`,
        "",
        "Accept the attached invite to add it to your calendar. It shows as an all-day event marked Free, so it stays in the banner at the top of the day and won't block your schedule.",
        "",
        "- BeardONE Timesheet",
      ].join("\n"),
      ics: buildInvite({
        uid: `pto-${pto.id}-mgr@beardone`,
        summary: oooTitle,
        description: `${emp.name} - approved ${type}${hoursText}.`,
        start: pto.start_date, end: pto.end_date,
        attendee: mgrEmail, attendeeName: requester.name, organizer, busy: "FREE",
      }),
    });
  }

  const status = employeeResult.ok ? 200 : 502;
  return res.status(status).json({
    ok: employeeResult.ok, to: emp.email, approved,
    ...(employeeResult.ok ? {} : { error: employeeResult.error }),
    manager: managerResult,
  });
};
