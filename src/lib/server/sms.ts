/**
 * SMSOffice — the transport. SERVER ONLY.
 *
 * The one file that knows the provider exists. Everything above it deals in
 * events and people; everything here deals in HTTP and error codes. If we ever
 * change provider, this file is the change.
 *
 * ⚠️ Never import from a client component. It reads the API key, and a key that
 * reaches a browser is a key that spends our balance for strangers.
 *
 * 🔌 Wire facts, taken from SMSOffice's own documentation (2026-08-18):
 *   · POST https://smsoffice.ge/api/v2/send/  (the trailing slash is REQUIRED
 *     for POST; without it the request is not routed)
 *   · Content-Type must be application/x-www-form-urlencoded
 *   · `destination` is `995XXXXXXXXX`: international, no `+`, no `00`. Exactly
 *     what `parsePhone` produces, which is why that function exists
 *   · `sender` is at most 11 LATIN characters. Georgian in this field is
 *     rejected outright (error 110/150)
 *   · the reply is JSON: { Success, Message, Output, ErrorCode }, and
 *     ErrorCode 0 means "accepted for delivery", NOT "delivered". Delivery is
 *     only ever learnt from the report callback
 *
 * 🚫 IP allow-listing: SMSOffice can restrict the API to named IP addresses,
 * and their panel must be left EMPTY. Vercel functions have no fixed egress IP
 * outside Enterprise, so an entry there would kill production the next day with
 * an error nothing local could reproduce.
 */
import { normalisePhone } from "@/lib/phone";

const SEND_URL = "https://smsoffice.ge/api/v2/send/";
const BALANCE_URL = "https://smsoffice.ge/api/getBalance";
const STATUS_URL = "https://smsoffice.ge/api/v2/getMessageStatus/";

/** The provider is a third party on someone else's network. Never wait forever. */
const TIMEOUT_MS = 10_000;

// ─────────────────────────────────────────────────────────────────────────────
// Configuration
// ─────────────────────────────────────────────────────────────────────────────

/**
 * How much of this is real.
 *
 *   off   nothing leaves the process. In-app notifications still work.
 *   dry   everything runs and is recorded, the HTTP call is skipped. Costs 0.
 *   live  messages are sent.
 *
 * `off` is the default and an unset variable means `off`. Same principle as
 * `CRON_SECRET`: absence is closed, never open. Someone deleting the variable
 * on Vercel by accident must stop the spending, not start it.
 */
export type SmsMode = "off" | "dry" | "live";

export interface SmsConfig {
  mode: SmsMode;
  key: string;
  sender: string;
  /** When non-empty, `live` still only sends to these numbers. */
  allowlist: string[];
  dailyCap: number;
  /**
   * Whether 21:00-09:00 delivery holding applies.
   *
   * 🧪 Exists for testing and nothing else. Nobody works only between nine and
   * nine, and a developer checking the gateway at four in the morning would
   * otherwise wait five hours to learn whether a key is valid. Turning it off
   * does NOT make messages louder or more urgent; it only stops them being
   * held, which matters to exactly one phone: the tester's own.
   *
   * ⚠️ Must be on in production. It is on unless explicitly set to `off`.
   */
  quietHours: boolean;
}

/** Read once per invocation, never at module load, so a missing key cannot break the build. */
export function smsConfig(): SmsConfig {
  const rawMode = (process.env.SMS_MODE ?? "").trim().toLowerCase();
  const mode: SmsMode =
    rawMode === "live" || rawMode === "dry" ? rawMode : "off";

  const cap = Number.parseInt(process.env.SMS_DAILY_CAP ?? "", 10);

  return {
    mode,
    key: (process.env.SMS_OFFICE_API_KEY ?? "").trim(),
    sender: (process.env.SMS_SENDER ?? "").trim(),
    allowlist: (process.env.SMS_ALLOWLIST ?? "")
      .split(",")
      .map((n) => normalisePhone(n) ?? "")
      .filter(Boolean),
    // A cap that is missing or nonsense must not become "no cap at all".
    dailyCap: Number.isFinite(cap) && cap > 0 ? cap : 200,
    // Unset means ON. The safe state is the default, as everywhere else here.
    quietHours:
      (process.env.SMS_QUIET_HOURS ?? "").trim().toLowerCase() !== "off",
  };
}

/**
 * Why a configured sender would be rejected, or `null` if it is fine.
 * Checked before sending because errors 110 and 150 arrive AFTER the request,
 * and a misconfigured sender fails every single message rather than one.
 */
export function senderProblem(sender: string): string | null {
  if (!sender) return "SMS_SENDER არ არის მითითებული.";
  if (sender.length > 11) return "სათაური 11 სიმბოლოზე გრძელია.";
  if (!/^[A-Za-z0-9.-]+$/.test(sender)) {
    return "სათაური მხოლოდ ლათინურ ასოებს, ციფრებს, წერტილს და ტირეს იღებს.";
  }
  return null;
}

// ─────────────────────────────────────────────────────────────────────────────
// Error codes
// ─────────────────────────────────────────────────────────────────────────────

/**
 * SMSOffice's send codes, in Georgian, for the admin screen.
 *
 * Split deliberately by who can fix it. A client-side problem (75, 76) is one
 * subscriber's bad number; a configuration problem (80, 120, 150, 500) means
 * EVERY message is failing and somebody must open a panel right now. Showing
 * both as "gaigzavna ver moxerxda" would hide a total outage behind a typo.
 */
export const SMS_ERROR: Record<number, string> = {
  0: "მიღებულია გასაგზავნად",
  10: "ნომერი არ არის ქართული",
  20: "ბალანსი არასაკმარისია",
  40: "ტექსტი ძალიან გრძელია",
  60: "ტექსტი ცარიელია",
  70: "ნომერი არ არის მითითებული",
  75: "ნომერი სტოპ სიაშია",
  76: "ნომრის ფორმატი არასწორია",
  77: "ნომერი სტოპ სიაშია ან ფორმატი არასწორია",
  80: "API გასაღები არ მოიძებნა",
  110: "სათაური გაუგებარია",
  120: "API-ის უფლება პროფილში არ არის ჩართული",
  150: "სათაური სისტემაში არ იძებნება",
  500: "მოთხოვნას აკლია გასაღები",
  600: "მოთხოვნას აკლია ნომერი",
  700: "მოთხოვნას აკლია სათაური",
  800: "მოთხოვნას აკლია ტექსტი",
  [-100]: "პროვაიდერის დროებითი შეფერხება",
};

/**
 * Codes that mean the whole integration is down, not one message.
 * These deserve an alert; the rest deserve a row in a log.
 */
const CONFIG_ERRORS = new Set([20, 80, 110, 120, 150, 500, 700]);

export function isConfigError(code: number): boolean {
  return CONFIG_ERRORS.has(code);
}

/** Worth trying again later; everything else is permanent for this message. */
export function isRetryable(code: number): boolean {
  return code === -100;
}

// ─────────────────────────────────────────────────────────────────────────────
// Sending
// ─────────────────────────────────────────────────────────────────────────────

export interface SendRequest {
  /** Already normalised: `995XXXXXXXXX`. */
  to: string;
  text: string;
  /** The 20-character id from `smsReference`. Required, or no delivery report. */
  reference: string;
  /**
   * Deliver even to a number that has blocked marketing messages.
   *
   * ⚠️ A judgement call per event, never a global default. "Your subscription
   * expired" is a fact about someone's own account and arguably belongs through
   * that block; a nudge to renew does not.
   */
  urgent?: boolean;
  /** Hand to the provider now, ask it to deliver later. Unix SECONDS. */
  scheduledAt?: number;
}

export interface SendResult {
  ok: boolean;
  /** Provider code. 0 is accepted. `null` when we never reached them. */
  code: number | null;
  /** Georgian, ready to show an admin. */
  message: string;
  /** True when nothing was actually sent because the mode said not to. */
  skipped?: SmsMode | "not-allowlisted";
}

/**
 * Hand one message to SMSOffice.
 *
 * Does NOT decide whether the message should exist, whether it was already
 * sent, or whether the daily cap allows it. Those belong to the layer above:
 * this function's only promise is that if it is called, it tries once and
 * reports honestly what happened.
 *
 * POST rather than GET on purpose. GET is capped at 4096 bytes and puts the API
 * key straight into every proxy log and access log between here and Tbilisi.
 */
export async function sendSms(req: SendRequest): Promise<SendResult> {
  const cfg = smsConfig();

  if (cfg.mode === "off") {
    return { ok: false, code: null, message: "SMS გამორთულია", skipped: "off" };
  }

  const senderIssue = senderProblem(cfg.sender);
  if (senderIssue) return { ok: false, code: null, message: senderIssue };
  if (!cfg.key) return { ok: false, code: null, message: SMS_ERROR[500] };

  // The allowlist is what makes testing affordable: `live` mode with two
  // numbers in it exercises the real provider on the real key while the other
  // ninety-eight subscribers hear nothing.
  if (cfg.allowlist.length > 0 && !cfg.allowlist.includes(req.to)) {
    return {
      ok: false,
      code: null,
      message: "ნომერი სატესტო სიაში არ არის",
      skipped: "not-allowlisted",
    };
  }

  if (cfg.mode === "dry") {
    return {
      ok: true,
      code: null,
      message: `dry: ${req.to} ← ${req.text}`,
      skipped: "dry",
    };
  }

  const body = new URLSearchParams({
    key: cfg.key,
    destination: req.to,
    sender: cfg.sender,
    content: req.text,
    reference: req.reference,
  });
  if (req.urgent) body.set("urgent", "true");
  if (req.scheduledAt) body.set("scheduledAt", String(req.scheduledAt));

  let raw: unknown;
  try {
    const res = await fetch(SEND_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    // A non-JSON body from a 200 is still a failure we must not crash on: the
    // caller is usually the cron job, and one bad reply cannot end the run.
    raw = await res.json();
  } catch (e) {
    return {
      ok: false,
      code: null,
      message: `პროვაიდერს ვერ დავუკავშირდით: ${(e as Error).message}`,
    };
  }

  const reply = raw as { Success?: boolean; Message?: string; ErrorCode?: number };
  const code = typeof reply.ErrorCode === "number" ? reply.ErrorCode : null;

  // Both signals have to agree. Trusting `Success` alone would let an
  // undocumented shape read as a send; trusting the code alone would miss a
  // failure they chose to report only in the boolean.
  const ok = reply.Success === true && code === 0;

  return {
    ok,
    code,
    message:
      (code !== null ? SMS_ERROR[code] : undefined) ??
      reply.Message ??
      "პროვაიდერის უცნობი პასუხი",
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Reading back
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Messages left on the balance.
 *
 * Not decoration: the founders are running on 100 free messages, and error 20
 * ("insufficient balance") arrives only once every message has already started
 * failing. This is how the admin screen warns before that happens.
 */
export async function smsBalance(): Promise<number | null> {
  const cfg = smsConfig();
  if (!cfg.key) return null;
  try {
    const res = await fetch(`${BALANCE_URL}?key=${encodeURIComponent(cfg.key)}`, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    // Documented as returning the remaining count and nothing else, so it is
    // read as text and coerced. A future JSON body would still yield a number
    // through the same parse rather than throwing.
    const n = Number.parseInt((await res.text()).replace(/[^\d-]/g, ""), 10);
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}

export type DeliveryStatus =
  | "Delivered"
  | "Undelivered"
  | "Expired"
  | "Pending"
  | "Unknown";

/**
 * Ask what became of one message, by the reference it was sent with.
 *
 * The delivery-report callback is the primary source; this is the fallback for
 * a report that never arrived. Without it, a callback outage would show up in
 * our numbers as messages that failed, which is a worse lie than admitting we
 * do not know.
 */
export async function smsStatus(
  destination: string,
  reference: string,
): Promise<DeliveryStatus | null> {
  const cfg = smsConfig();
  if (!cfg.key) return null;
  const url = `${STATUS_URL}?key=${encodeURIComponent(cfg.key)}&destination=${encodeURIComponent(destination)}&reference=${encodeURIComponent(reference)}`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    const json = (await res.json()) as {
      Success?: boolean;
      Output?: { Status?: string };
    };
    const status = json.Output?.Status;
    return status ? (status as DeliveryStatus) : null;
  } catch {
    return null;
  }
}
