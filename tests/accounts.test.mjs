/**
 * Clean Door — accounts: the password-reset email and its rate limit, and
 * what deleting a client's account deletes, anonymises and keeps.
 *
 * ✉️ Everything about a reset that can be decided without a network: whether
 * another email may go to an address, how the address becomes a document id,
 * what the email says and that the link inside it survives being HTML.
 * Resend itself is a mocked fetch here; the owner checks a real send.
 *
 * Run with: npm run test:accounts
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  decideResetRate,
  isEmailAddress,
  oobCodeFrom,
  RESET_FROM,
  RESET_MAX_PER_DAY,
  resetKey,
  resetPageUrl,
  sendWithResend,
} from "@/lib/server/passwordReset.ts";
import {
  PASSWORD_RESET_SUBJECT,
  renderPasswordResetEmail,
} from "@/lib/email/passwordResetEmail.ts";
import {
  accountDeletionPlan,
  decideAccountDeletion,
} from "@/lib/server/accountDeletion.ts";

describe("the reset rate limit", () => {
  // 16:00 in Tbilisi on the 25th.
  const NOW = new Date("2026-10-25T12:00:00.000Z");
  const at = (ms) => new Date(NOW.getTime() + ms);

  test("a first request is allowed and counted", () => {
    assert.deepEqual(decideResetRate(null, NOW), {
      allowed: true,
      next: { lastAt: NOW.toISOString(), day: "2026-10-25", count: 1 },
    });
  });

  test("at most one a minute, and a refusal does not move the minute", () => {
    const sent = decideResetRate(null, NOW).next;
    assert.deepEqual(decideResetRate(sent, at(59_999)), { allowed: false });
    assert.equal(decideResetRate(sent, at(60_000)).allowed, true);
  });

  test("at most five in a Tbilisi day", () => {
    let state = null;
    for (let i = 0; i < RESET_MAX_PER_DAY; i++) {
      const d = decideResetRate(state, at(i * 120_000));
      assert.equal(d.allowed, true, `request ${i + 1}`);
      state = d.next;
    }
    assert.equal(state.count, 5);
    assert.deepEqual(decideResetRate(state, at(3_600_000)), { allowed: false });
  });

  test("the count starts again at Tbilisi midnight, not UTC midnight", () => {
    const full = { lastAt: "2026-10-25T19:00:00.000Z", day: "2026-10-25", count: 5 };
    // 19:59 UTC is still the 25th in UTC but already 23:59 in Tbilisi...
    assert.equal(decideResetRate(full, new Date("2026-10-25T19:59:00.000Z")).allowed, false);
    // ...and 20:00 UTC is midnight in Tbilisi: a new day.
    assert.deepEqual(decideResetRate(full, new Date("2026-10-25T20:00:00.000Z")), {
      allowed: true,
      next: { lastAt: "2026-10-25T20:00:00.000Z", day: "2026-10-26", count: 1 },
    });
  });

  test("the key is a hash of the lowercased address: no address is stored", () => {
    const expected = createHash("sha256").update("nino@example.ge").digest("hex");
    assert.equal(resetKey("nino@example.ge"), expected);
    assert.equal(resetKey("  Nino@Example.GE "), expected);
    assert.match(resetKey("x@y.ge"), /^[0-9a-f]{64}$/);
  });

  test("an email address, and nothing more is asked of it", () => {
    for (const ok of ["a@b.ge", " nino.k+cd@example.com "]) assert.equal(isEmailAddress(ok), true, ok);
    for (const bad of ["", "nino", "a@b", "a b@c.ge", `${"a".repeat(200)}@b.ge`, null, 42]) {
      assert.equal(isEmailAddress(bad), false, String(bad));
    }
  });
});

describe("the reset link", () => {
  test("only the one-time code is taken from Firebase's link", () => {
    const firebase =
      "https://cleandoor-9d21e.firebaseapp.com/__/auth/action?mode=resetPassword&oobCode=AbC-123_xyz&apiKey=k&lang=en";
    assert.equal(oobCodeFrom(firebase), "AbC-123_xyz");
    assert.equal(oobCodeFrom("https://x.ge/?mode=resetPassword"), null);
    assert.equal(oobCodeFrom("not a url"), null);
  });

  test("and it opens on our own page, on the origin the request came to", () => {
    assert.equal(
      resetPageUrl("https://cleandoor.ge", "AbC-123_xyz"),
      "https://cleandoor.ge/reset-password?oobCode=AbC-123_xyz",
    );
  });
});

describe("the reset email", () => {
  const LINK = "https://cleandoor.ge/reset-password?oobCode=AbC-123&x=<1>";
  const { subject, html, text } = renderPasswordResetEmail(LINK);

  test("the approved subject and words, in both parts", () => {
    assert.equal(subject, "Clean Door: პაროლის აღდგენა");
    assert.equal(PASSWORD_RESET_SUBJECT, subject);
    for (const line of [
      "გამარჯობა,",
      "მივიღეთ მოთხოვნა თქვენი Clean Door-ის ანგარიშის პაროლის შესაცვლელად.",
      "ახალი პაროლის დაყენება",
      "ბმული 1 საათის განმავლობაში მოქმედებს.",
      "თუ ეს თქვენ არ მოგითხოვიათ, უბრალოდ უგულებელყავით ეს წერილი. პაროლი არ შეიცვლება.",
      "Clean Door · cleandoor.ge",
    ]) {
      assert.ok(html.includes(line), `html: ${line}`);
      assert.ok(text.includes(line), `text: ${line}`);
    }
  });

  test("the link is in both, and survives being put in an HTML attribute", () => {
    assert.ok(text.includes(LINK));
    assert.ok(html.includes('href="https://cleandoor.ge/reset-password?oobCode=AbC-123&amp;x=&lt;1&gt;"'));
    assert.ok(!html.includes("x=<1>"), "the raw link must not be inlined unescaped");
  });

  test("built for email clients: inline styles, no images, no pixels, one button", () => {
    assert.ok(!/<img\b/i.test(html), "no images");
    assert.ok(!/<style\b/i.test(html), "no <style> block: Gmail drops them");
    assert.ok(!/<script\b/i.test(html));
    assert.ok(/<table role="presentation"/.test(html));
    assert.equal((html.match(/<a /g) ?? []).length, 1, "one link: the button");
    assert.ok(html.includes("CLEAN DOOR") && /letter-spacing:\s*\d/.test(html), "the wordmark as spaced text");
  });

  test("no long dashes anywhere", () => {
    assert.ok(!html.includes("—") && !text.includes("—") && !subject.includes("—"));
  });
});

describe("sending through Resend (mocked)", () => {
  const MSG = { to: "nino@example.ge", subject: "s", html: "<p>h</p>", text: "t" };

  test("one POST to Resend with the key, the sender and both parts", async (t) => {
    const sent = [];
    t.mock.method(globalThis, "fetch", async (url, init) => {
      sent.push({ url, init });
      return new Response(JSON.stringify({ id: "re_123" }), { status: 200 });
    });
    assert.deepEqual(await sendWithResend("re_key", MSG), { ok: true, id: "re_123" });
    assert.equal(sent[0].url, "https://api.resend.com/emails");
    assert.equal(sent[0].init.headers.Authorization, "Bearer re_key");
    assert.deepEqual(JSON.parse(sent[0].init.body), {
      from: RESET_FROM,
      to: ["nino@example.ge"],
      subject: "s",
      html: "<p>h</p>",
      text: "t",
    });
    assert.equal(RESET_FROM, "Clean Door <noreply@cleandoor.ge>");
  });

  test("a refusal comes back as a reason that carries no link", async (t) => {
    t.mock.method(globalThis, "fetch", async () =>
      new Response(JSON.stringify({ name: "validation_error", message: "domain not verified" }), { status: 403 }),
    );
    const result = await sendWithResend("re_key", { ...MSG, html: "<a href=https://x/?oobCode=SECRET>" });
    assert.deepEqual(result, { ok: false, reason: "http_403 validation_error" });
    assert.ok(!JSON.stringify(result).includes("SECRET"));
  });

  test("a network failure is reported, never thrown", async (t) => {
    t.mock.method(globalThis, "fetch", async () => {
      throw new TypeError("fetch failed");
    });
    const result = await sendWithResend("re_key", MSG);
    assert.equal(result.ok, false);
    assert.match(result.reason, /^network/);
  });
});

describe("🗑 deleting a client's account: who may be deleted", () => {
  const CLIENT = { role: "user", email: "Nino@Example.ge" };

  test("a client, when the admin typed their address", () => {
    assert.deepEqual(decideAccountDeletion(CLIENT, "nino@example.ge"), { ok: true });
    assert.deepEqual(decideAccountDeletion(CLIENT, "  NINO@example.GE "), { ok: true });
  });

  test("never staff", () => {
    for (const role of ["admin", "courier"]) {
      assert.deepEqual(decideAccountDeletion({ ...CLIENT, role }, "nino@example.ge"), {
        ok: false,
        reason: "not_a_client",
      });
    }
  });

  test("not on a wrong, empty or missing address, nor an account that is not there", () => {
    for (const typed of ["nina@example.ge", "", "   ", null, undefined, 42]) {
      assert.deepEqual(decideAccountDeletion(CLIENT, typed), { ok: false, reason: "email_mismatch" }, String(typed));
    }
    assert.deepEqual(decideAccountDeletion({ role: "user" }, ""), { ok: false, reason: "email_mismatch" });
    assert.deepEqual(decideAccountDeletion(null, "nino@example.ge"), { ok: false, reason: "no_such_user" });
  });
});

describe("🗑 deleting a client's account: the plan", () => {
  const UID = "u_nino";
  const plan = accountDeletionPlan(UID, "Nino@Example.ge");
  const deleted = new Set([
    ...plan.deleteByOwner.map((s) => s.collection),
    ...plan.deleteDocs.map((p) => p.split("/")[0]),
    ...plan.deleteSubcollections,
  ]);
  const anonymised = new Set(plan.anonymise.map((s) => s.collection));

  test("the person goes: profile, login, subscription and credits, notices, requests", () => {
    assert.equal(plan.authUid, UID);
    assert.ok(plan.deleteDocs.includes(`users/${UID}`));
    assert.ok(plan.deleteDocs.includes(`subscriptions/${UID}`));
    assert.deepEqual(plan.deleteSubcollections, [`subscriptions/${UID}/credits`]);
    for (const c of ["notifications", "bagRequests", "problemReports", "leads"]) {
      assert.ok(deleted.has(c), c);
    }
    // The reset-email counter, keyed on a hash of the (lowercased) address.
    assert.ok(plan.deleteDocs.includes(`passwordResets/${resetKey("nino@example.ge")}`));
  });

  test("the record stays, nobody's: visits and the SMS log are anonymised, not deleted", () => {
    assert.deepEqual(plan.anonymise, [
      { collection: "pickups", field: "userId", set: { userId: "deleted", addressSnapshot: "-" } },
      { collection: "sms", field: "userId", set: { to: "-", providerMessage: "-" } },
    ]);
    assert.ok(!deleted.has("pickups") && !deleted.has("sms"));
  });

  test("payments are kept exactly as they are: accounting", () => {
    assert.deepEqual(plan.keep, ["payments"]);
    assert.ok(!deleted.has("payments") && !anonymised.has("payments"));
  });

  test("nothing is both deleted and anonymised", () => {
    for (const c of anonymised) assert.ok(!deleted.has(c), c);
  });

  test("the profile goes last, so a run cut short can be pressed again", () => {
    assert.equal(plan.deleteDocs.at(-1), `users/${UID}`);
  });
});
