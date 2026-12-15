const { createClient } = require("@supabase/supabase-js");

// Emails an employee when their time-off request is approved or denied (added 2026-12-15).
//   POST /api/pto-decision-email   body: { requestId, note? }   header: Authorization: Bearer <session token>
// Called by Manager Review right after it sets pto_requests.status. The email follows the
// request's *saved* status (approved / rejected), not anything the client claims.
// Approved emails include the employee's private calendar link (calendar_feed_tokens),
// created here if they don't have one yet, so they can subscribe in Outlook.

const fmtDate = (s) =>
  new Date(`${String(s).slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-US", {
    weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC",
  });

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
  const { data: requester } = await supabase.from("profiles").select("is_manager,name").eq("id", userData.user.id).maybeSingle();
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
  const dates = String(pto.start_date).slice(0, 10) === String(pto.end_date).slice(0, 10) ? start : `${start} - ${end}`;
  const firstName = (emp.name || "").split(" ")[0] || "there";
  const managerNote = String(note || "").trim().slice(0, 500);

  let calendarLink = null;
  if (approved) {
    let { data: feed } = await supabase.from("calendar_feed_tokens").select("token").eq("user_id", emp.id).maybeSingle();
    if (!feed) {
      const { data: created } = await supabase.from("calendar_feed_tokens").insert({ user_id: emp.id }).select("token").single();
      feed = created;
    }
    const host = req.headers["x-forwarded-host"] || req.headers.host;
    if (feed?.token && host) calendarLink = `https://${host}/api/pto-calendar?token=${feed.token}`;
  }

  const lines = approved
    ? [
        `Hi ${firstName},`,
        "",
        `Your ${type} request for ${dates}${pto.hours ? ` (${pto.hours} hrs)` : ""} was approved.`,
        "",
        "Remember to log those hours on your BeardONE timesheet against the PTO charge code.",
        ...(managerNote ? ["", `Note from ${requester.name || "your manager"}: ${managerNote}`] : []),
        ...(calendarLink
          ? [
              "",
              "Put your approved time off on your Outlook calendar (one-time setup):",
              "1. Copy this private link:",
              `   ${calendarLink}`,
              "2. New Outlook / Outlook on the web: Calendar > Add calendar > Subscribe from web > paste the link > Import.",
              "   Classic Outlook: Calendar > Add Calendar > From Internet > paste the link > OK.",
              "Already subscribed? Nothing to do. This request will appear on its own within a few hours.",
              "Keep the link private. If it gets shared, open BeardONE > Calendar Link > Reset Link.",
            ]
          : []),
      ]
    : [
        `Hi ${firstName},`,
        "",
        `Your ${type} request for ${dates}${pto.hours ? ` (${pto.hours} hrs)` : ""} was not approved.`,
        ...(managerNote ? ["", `Note from ${requester.name || "your manager"}: ${managerNote}`] : []),
        "",
        "Please talk with your manager if you have questions.",
      ];
  lines.push("", "- BeardONE Timesheet");

  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: process.env.REMINDER_FROM_EMAIL,
        to: [emp.email],
        subject: `Time Off ${approved ? "Approved" : "Not Approved"}: ${dates}`,
        text: lines.join("\n"),
      }),
    });
    if (r.ok) return res.status(200).json({ ok: true, to: emp.email, approved });
    let detail;
    try { detail = (await r.json())?.message; } catch { detail = r.statusText; }
    return res.status(502).json({ ok: false, to: emp.email, error: detail || `Resend ${r.status}` });
  } catch (err) {
    return res.status(502).json({ ok: false, to: emp.email, error: err.message });
  }
};
