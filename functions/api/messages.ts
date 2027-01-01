interface Env {
  RESEND_API_KEY?: string;
  RESEND_FROM?: string;
  RESEND_TO?: string;
  TURNSTILE_SECRET_KEY?: string;
}

interface MessagePayload {
  data?: {
    type?: string;
    name?: string;
    email?: string;
    country?: string;
    phone?: string;
    message?: string;
    website?: string;
    turnstileToken?: string;
  };
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export const onRequestPost = async (context: {
  request: Request;
  env: Env;
}): Promise<Response> => {
  const { request, env } = context;

  const apiKey = (env.RESEND_API_KEY || '').trim();
  const from = (env.RESEND_FROM || '').trim();
  const toRaw = (env.RESEND_TO || '').trim();

  if (!apiKey || !from || !toRaw) {
    return jsonResponse(
      { error: { message: 'Email service is not configured on the server.' } },
      500
    );
  }

  let body: MessagePayload;
  try {
    body = (await request.json()) as MessagePayload;
  } catch {
    return jsonResponse({ error: { message: 'Invalid JSON request body.' } }, 400);
  }

  const d = body?.data;

  // Honeypot anti-spam trap: silently accept bot submissions without sending email
  if (typeof d?.website === 'string' && d.website.trim().length > 0) {
    return jsonResponse({ data: { ok: true, id: null } }, 200);
  }

  // Optional Cloudflare Turnstile verification when TURNSTILE_SECRET_KEY is configured
  const turnstileSecret = (env.TURNSTILE_SECRET_KEY || '').trim();
  if (turnstileSecret) {
    const token = (d?.turnstileToken || '').trim();
    if (!token) {
      return jsonResponse({ error: { message: 'Security verification failed. Please retry.' } }, 400);
    }
    const verifyRes = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        secret: turnstileSecret,
        response: token,
        remoteip: request.headers.get('cf-connecting-ip') || '',
      }),
    });
    const verifyJson = (await verifyRes.json().catch(() => ({}))) as { success?: boolean };
    if (!verifyJson.success) {
      return jsonResponse({ error: { message: 'Security verification failed. Please retry.' } }, 400);
    }
  }

  const type = (d?.type || 'Website Inquiry').trim().slice(0, 100);
  const name = (d?.name || '').trim().slice(0, 160);
  const email = (d?.email || '').trim().slice(0, 200);
  const country = (d?.country || '').trim().slice(0, 120);
  const phone = (d?.phone || '').trim().slice(0, 80);
  const message = (d?.message || '').trim().slice(0, 5000);

  if (!name || !email || !message) {
    return jsonResponse(
      { error: { message: 'Name, email, and message are required.' } },
      400
    );
  }

  if (!EMAIL_RE.test(email)) {
    return jsonResponse(
      { error: { message: 'Please provide a valid email address.' } },
      400
    );
  }

  const toList = toRaw
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

  const pageUrl = request.headers.get('referer') || '';
  const cfCountry = request.headers.get('cf-ipcountry') || '';
  const submittedAt = new Date().toISOString();

  const subject = `[Gloris Website] ${type} - ${name}${country ? ` (${country})` : ''}`;

  const rows: Array<[string, string]> = [
    ['Type / 类型', type],
    ['Name / 姓名', name],
    ['Email / 邮箱', email],
    ...(phone ? [['Phone / 电话', phone] as [string, string]] : []),
    ...(country ? [['Country / 国家地区', country] as [string, string]] : []),
    ...(cfCountry && !country ? [['Visitor Country', cfCountry] as [string, string]] : []),
    ...(pageUrl ? [['Source Page / 来源页', pageUrl] as [string, string]] : []),
    ['Submitted At (UTC)', submittedAt],
  ];

  const html = `
    <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:640px;margin:0 auto;color:#0f172a;">
      <h2 style="margin:0 0 16px;font-size:20px;border-bottom:2px solid #f97316;padding-bottom:10px;">
        ${escapeHtml(type)}
      </h2>
      <table style="width:100%;border-collapse:collapse;font-size:14px;">
        ${rows
          .map(
            ([label, value]) => `
          <tr>
            <td style="padding:8px 12px 8px 0;color:#64748b;white-space:nowrap;vertical-align:top;width:160px;">${escapeHtml(label)}</td>
            <td style="padding:8px 0;color:#0f172a;font-weight:500;">${escapeHtml(value)}</td>
          </tr>`
          )
          .join('')}
      </table>
      <div style="margin-top:20px;padding:16px;background:#f8fafc;border-left:3px solid #f97316;border-radius:4px;">
        <div style="font-size:12px;font-weight:700;color:#64748b;text-transform:uppercase;margin-bottom:8px;">Message / 留言内容</div>
        <div style="white-space:pre-wrap;font-size:14px;line-height:1.65;color:#1e293b;">${escapeHtml(message)}</div>
      </div>
    </div>
  `.trim();

  const text = [
    ...rows.map(([label, value]) => `${label}: ${value}`),
    '',
    'Message:',
    message,
  ].join('\n');

  const resendRes = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from,
      to: toList,
      reply_to: email,
      subject,
      html,
      text,
    }),
  });

  if (!resendRes.ok) {
    const errText = await resendRes.text().catch(() => '');
    console.error('[api/messages] Resend error:', resendRes.status, errText);
    return jsonResponse(
      { error: { message: 'Failed to send inquiry email. Please try again later.' } },
      502
    );
  }

  const resendData = (await resendRes.json().catch(() => ({}))) as { id?: string };
  return jsonResponse({ data: { ok: true, id: resendData.id || null } }, 200);
};
