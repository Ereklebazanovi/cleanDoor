/**
 * 💳 Every word a client reads about paying by card, in one place.
 *
 * ✍️ Wording agreed with the user on 2026-10-23. Change it here, nowhere
 * else: the portal, the checkout and the return page all read it from this
 * file. The lexicon rules apply (no "ნაგავი" family, no long dashes).
 */
import { MONTHLY_PRICE_GEL } from "@/lib/billing";

export const PAY_COPY = {
  /** Above the button, for a client whose building has just opened. */
  firstMonthIntro:
    "თქვენი კორპუსი გაიხსნა. გადაიხადეთ პირველი თვე და ვიზიტები მეორე დღიდან დაიწყება.",
  /** The first payment. */
  payFirst: `გადახდა ბარათით: ${MONTHLY_PRICE_GEL} ₾`,
  /** Every later one: month ending, ended, paused, or closed. */
  renew: `თვის განახლება: ${MONTHLY_PRICE_GEL} ₾`,
  /** Either button on Flitt's test merchant, where no money moves. */
  sandbox: `სატესტო გადახდა (${MONTHLY_PRICE_GEL} ₾)`,
  /** The button was pressed while card payments are switched off. */
  unavailable: "ბარათით გადახდა დროებით მიუწვდომელია.",
  /** Flitt would not open a payment page, or the request did not get through. */
  checkoutFailed: "გადახდის გვერდი ვერ გაიხსნა. სცადეთ ცოტა ხანში.",
  /** Shown on Flitt's payment page, above the amount. */
  orderDescription: "Clean Door: ყოველდღიური სერვისი, 1 თვე",
} as const;

/**
 * What the return page tells the portal (`/portal?payment=…`). Set by
 * `/api/payments/return` from what Flitt reported.
 */
export type ReturnOutcome =
  | "paid"
  | "pending"
  | "declined"
  | "expired"
  | "review"
  | "error"
  | "unavailable";

const REVIEW =
  "გადახდა გადამოწმებაშია. საჭიროების შემთხვევაში დაგიკავშირდებით.";

/** The message the client sees on landing back in the portal. */
export const RETURN_COPY: Record<
  ReturnOutcome,
  { tone: "success" | "info" | "error"; text: string }
> = {
  paid: { tone: "success", text: "გადახდა მიღებულია. გმადლობთ!" },
  pending: {
    tone: "info",
    text: "გადახდა მუშავდება. რამდენიმე წუთში დადასტურდება.",
  },
  declined: {
    tone: "error",
    text: "გადახდა ვერ შესრულდა, თანხა არ ჩამოგეჭრათ. სცადეთ თავიდან ან სხვა ბარათით.",
  },
  expired: {
    tone: "error",
    text: "გადახდის გვერდს ვადა გაუვიდა. სცადეთ თავიდან.",
  },
  review: { tone: "info", text: REVIEW },
  // Neither tells the client anything they could act on, and the money may
  // well have moved: "it is being checked" is the honest sentence.
  error: { tone: "info", text: REVIEW },
  unavailable: { tone: "info", text: REVIEW },
};

export function isReturnOutcome(value: unknown): value is ReturnOutcome {
  return typeof value === "string" && value in RETURN_COPY;
}
