// Transactional email for verification links.
// Provider priority (no new npm dependency):
//   1. Resend HTTPS API  (RESEND_API_KEY + EMAIL_FROM)
//   2. Generic SMTP via a configured URL is NOT silently supported without
//      nodemailer; set RESEND_API_KEY for production sending.
// In local development (no keys), the link is logged to the server console
// so the flow can be tested end-to-end without sending real mail.

export function mailConfigured() {
  return Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM);
}

function appBaseUrl() {
  const raw = process.env.APP_BASE_URL || process.env.VERCEL_URL || 'http://localhost:3000';
  const withProto = /^https?:\/\//.test(raw) ? raw : `https://${raw}`;
  return withProto.replace(/\/$/, '');
}

export async function sendVerificationEmail({ to, name, token }) {
  const link = `${appBaseUrl()}/verify.html?token=${encodeURIComponent(token)}&email=${encodeURIComponent(to)}`;
  const subject = 'Verify your Unconventional Chess Arena email';
  const text = [
    `Hi ${name || 'there'},`,
    '',
    'Confirm this email address to finish creating your account:',
    link,
    '',
    'This link expires in 24 hours. If you did not sign up, ignore this email.',
  ].join('\n');
  const html = `<p>Hi ${escapeHtml(name || 'there')},</p>
<p>Confirm this email address to finish creating your account:</p>
<p><a href="${link}">Verify my email</a></p>
<p>This link expires in 24 hours. If you did not sign up, ignore this email.</p>`;

  if (mailConfigured()) {
    const resp = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: process.env.EMAIL_FROM,
        to: [to],
        subject,
        text,
        html,
      }),
    });
    if (!resp.ok) {
      const detail = await resp.text().catch(() => '');
      throw new Error(`Email send failed (${resp.status}) ${detail.slice(0, 200)}`);
    }
    return { sent: true, provider: 'resend' };
  }

  // Dev/no-provider path: never fake a send. Log the link for local testing
  // and return the token so local dev servers can surface it to the
  // developer (the server only exposes it outside production).
  console.log(`[email:dev] verification for ${to}: ${link}`);
  return { sent: false, provider: 'console-dev-link', devToken: token, devLink: link };
}

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export default { mailConfigured, sendVerificationEmail };
