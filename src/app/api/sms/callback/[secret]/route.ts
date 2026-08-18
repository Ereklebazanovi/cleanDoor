import { timingSafeEqual } from "node:crypto";
import { getAdmin } from "@/lib/firebaseAdmin";
import { parseReference } from "@/lib/server/reference";
import { SMS_COLLECTION } from "@/lib/server/notify";

export const runtime = "nodejs";
/** A delivery report is news about one message; nothing here may be cached. */
export const dynamic = "force-dynamic";

/**
 * SMSOffice delivery reports — how we learn whether a message actually arrived.
 *
 * 📊 This endpoint is why the contract's 50-70% delivery clause is measurable at
 * all. `sendSms` only ever learns that the gateway ACCEPTED a message; whether
 * it reached a phone is knowledge that exists solely here. Without this route
 * we would be reporting sends and calling them deliveries, and the risk sits on
 * our side of that contract.
 *
 * 🔓 The secret is in the PATH, not a query string, and that is deliberate.
 * SMSOffice signs nothing: the panel takes one URL and appends its own
 * `?reference=…&status=…`, so a secret of ours living in the query would be
 * either overwritten or turned into a malformed URL. A path segment survives
 * that untouched.
 *
 * Without it, the endpoint is world-writable: anyone who guessed the address
 * could post "Delivered" for references they invented and quietly corrupt the
 * only number we report to the founders.
 *
 * ⚠️ Answers with the literal body `OK`, which their documentation requires.
 * Anything else is read as a failed report and retried, so an unknown reference
 * still answers OK: we want the retry loop to stop, not to hammer us forever
 * over a message we have no record of.
 */

/** What the provider may tell us. Anything else is stored as-is and ignored. */
const KNOWN = ["delivered", "undelivered", "expired", "pending", "unknown"];

/** `yyyyMMddhhmmss` → ISO, or null. Their clock, their format, our problem. */
function parseProviderTime(raw: string | null): string | null {
  if (!raw || !/^\d{14}$/.test(raw)) return null;
  const [y, mo, d, h, mi, s] = [
    raw.slice(0, 4),
    raw.slice(4, 6),
    raw.slice(6, 8),
    raw.slice(8, 10),
    raw.slice(10, 12),
    raw.slice(12, 14),
  ];
  // Documented without a timezone. Tbilisi is the only place this product runs,
  // and the provider is in it, so the stamp is read as local (+04:00) rather
  // than silently treated as UTC and reported four hours early.
  const iso = `${y}-${mo}-${d}T${h}:${mi}:${s}+04:00`;
  const t = new Date(iso);
  return Number.isNaN(t.getTime()) ? null : t.toISOString();
}

function secretMatches(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/** Their documented reply. Plain text, exactly two characters. */
const OK = new Response("OK", {
  headers: { "content-type": "text/plain; charset=utf-8" },
});

async function handle(
  request: Request,
  ctx: { params: Promise<{ secret: string }> },
): Promise<Response> {
  const expected = process.env.SMS_CALLBACK_SECRET?.trim();
  const { secret } = await ctx.params;

  // Unset means the endpoint does not exist, never that it is open. Same rule
  // as CRON_SECRET, and 404 rather than 401 so a scanner learns nothing.
  if (!expected || !secretMatches(secret, expected)) {
    return new Response("Not found", { status: 404 });
  }

  // GET is what their example sends; POST costs one line to also accept and
  // saves an outage if they ever change it.
  const url = new URL(request.url);
  let fields = url.searchParams;
  if (request.method === "POST") {
    try {
      const body = await request.text();
      const posted = new URLSearchParams(body);
      // A POST with an empty body but populated query is still a valid report.
      if ([...posted.keys()].length > 0) fields = posted;
    } catch {
      // Unreadable body, fall through to whatever the query string held.
    }
  }

  const reference = parseReference(fields.get("reference"));
  const rawStatus = (fields.get("status") ?? "").trim();
  const status = rawStatus.toLowerCase();

  // A malformed reference is refused before it can become a document path. It
  // still answers OK: this is a stranger's request, and the honest response to
  // "I have news about a message you never sent" is to stop them retrying.
  if (!reference || !KNOWN.includes(status)) return OK;

  try {
    const { db } = getAdmin();
    const ref = db.collection(SMS_COLLECTION).doc(reference);
    const snap = await ref.get();
    // Only ever updates a message we actually sent. `update` on a missing
    // document throws, and creating one would let anyone with the URL invent
    // rows in the collection our delivery rate is computed from.
    if (!snap.exists) return OK;

    const reason = (fields.get("reason") ?? "").trim();
    const operator = (fields.get("operator") ?? "").trim();
    const at = parseProviderTime(fields.get("timestamp"));

    await ref.update({
      // Stored in the provider's own vocabulary, capitalised as documented, so
      // a number in an admin screen can always be traced back to their panel.
      delivery: status.charAt(0).toUpperCase() + status.slice(1),
      deliveryAt: at ?? new Date().toISOString(),
      /** True only when their clock told us; otherwise the field above is ours. */
      deliveryAtFromProvider: at !== null,
      ...(reason ? { deliveryReason: reason } : {}),
      ...(operator ? { operator } : {}),
      reportedAt: new Date().toISOString(),
    });
  } catch {
    // Their retry is a better recovery than our 500, and a report we failed to
    // record must never look to them like a report they failed to send.
  }

  return OK;
}

export async function GET(
  request: Request,
  ctx: { params: Promise<{ secret: string }> },
) {
  return handle(request, ctx);
}

export async function POST(
  request: Request,
  ctx: { params: Promise<{ secret: string }> },
) {
  return handle(request, ctx);
}
