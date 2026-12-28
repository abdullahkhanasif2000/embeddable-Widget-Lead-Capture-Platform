const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// Non-critical side effect: emails the widget owner. Never throws; records the outcome on the submission.
export async function notifyOwner(svc, widget, sub, settings) {
  let status = "sent";
  try {
    if (settings.email_fail) throw new Error("simulated email failure");
    const owner = await svc.entities.User.get(widget.created_by_id);
    const rows = Object.entries(sub.payload).map(([k, v]) => `<li><b>${esc(k)}:</b> ${esc(v)}</li>`).join("");
    await svc.integrations.Core.SendEmail({
      to: owner.email,
      subject: `New lead from "${widget.name}"`,
      body: `<p>You received a new submission.</p><ul>${rows}</ul>`,
    });
  } catch {
    status = "failed";
  }
  try {
    await svc.entities.Submission.update(sub.id, { notify_status: status });
  } catch {
    // ignore
  }
}