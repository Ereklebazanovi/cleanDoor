/**
 * The password-reset email, as Clean Door sends it through Resend.
 *
 * ✉️ Firebase's own template was English, from a Firebase address, with a
 * link to a firebaseapp.com page: three reasons for a careful client to
 * think it was phishing. This one is ours in every visible respect and in
 * Georgian, and its link leads to cleandoor.ge/reset-password.
 *
 * Built for email clients, which are not browsers: a table layout with every
 * style inline (Gmail drops <style> blocks in many places), system fonts, no
 * images and no tracking pixel, so it reads the same with images off and
 * tells us nothing about who opened it. One dark button, and the link
 * written out again in the plain-text part for clients that show only that.
 *
 * Pure: the link in, the three parts out. The words are the approved ones
 * and nothing else; `tests/accounts.test.mjs` holds them to that.
 */

export const PASSWORD_RESET_SUBJECT = "Clean Door: პაროლის აღდგენა";

const COPY = {
  greeting: "გამარჯობა,",
  request: "მივიღეთ მოთხოვნა თქვენი Clean Door-ის ანგარიშის პაროლის შესაცვლელად.",
  button: "ახალი პაროლის დაყენება",
  expiry: "ბმული 1 საათის განმავლობაში მოქმედებს.",
  notYou:
    "თუ ეს თქვენ არ მოგითხოვიათ, უბრალოდ უგულებელყავით ეს წერილი. პაროლი არ შეიცვლება.",
  footer: "Clean Door · cleandoor.ge",
} as const;

/** The link goes inside an attribute: `&` in it must not end the entity. */
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const FONT =
  "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Noto Sans Georgian',Helvetica,Arial,sans-serif";
const INK = "#111111";
const MUTED = "#5f5f5f";

export function renderPasswordResetEmail(link: string): {
  subject: string;
  html: string;
  text: string;
} {
  const href = escapeHtml(link);
  const text = (size: number, color: string, padding: string, body: string) =>
    `<tr><td style="padding:${padding};font-family:${FONT};font-size:${size}px;line-height:1.6;color:${color};">${body}</td></tr>`;

  const html = `<!doctype html>
<html lang="ka">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(PASSWORD_RESET_SUBJECT)}</title>
</head>
<body style="margin:0;padding:0;background-color:#ffffff;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#ffffff;">
<tr><td align="center" style="padding:40px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:480px;">
<tr><td style="padding:0 0 36px 0;font-family:${FONT};font-size:13px;font-weight:700;letter-spacing:6px;color:${INK};">CLEAN DOOR</td></tr>
${text(16, INK, "0 0 8px 0", escapeHtml(COPY.greeting))}
${text(16, INK, "0 0 28px 0", escapeHtml(COPY.request))}
<tr><td style="padding:0 0 28px 0;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
<td bgcolor="${INK}" style="border-radius:8px;background-color:${INK};">
<a href="${href}" target="_blank" style="display:inline-block;padding:14px 28px;font-family:${FONT};font-size:15px;font-weight:600;line-height:1.2;color:#ffffff;text-decoration:none;border-radius:8px;">${escapeHtml(COPY.button)}</a>
</td>
</tr></table>
</td></tr>
${text(14, MUTED, "0 0 8px 0", escapeHtml(COPY.expiry))}
${text(14, MUTED, "0 0 36px 0", escapeHtml(COPY.notYou))}
<tr><td style="padding:16px 0 0 0;border-top:1px solid #e6e6e6;font-family:${FONT};font-size:12px;line-height:1.6;color:#8a8a8a;">${escapeHtml(COPY.footer)}</td></tr>
</table>
</td></tr>
</table>
</body>
</html>
`;

  const plain = [
    COPY.greeting,
    "",
    COPY.request,
    "",
    `${COPY.button}: ${link}`,
    "",
    COPY.expiry,
    "",
    COPY.notYou,
    "",
    COPY.footer,
    "",
  ].join("\n");

  return { subject: PASSWORD_RESET_SUBJECT, html, text: plain };
}
