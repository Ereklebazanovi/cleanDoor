/**
 * მიღებული ბარათები, საიტის ძირში.
 *
 * ეს დიზაინის დამატება არ არის. ეკვაირერი მერჩანტის დამტკიცებამდე საიტს
 * თვალით ამოწმებს და ერთ-ერთი პუნქტი სწორედ ეს არის: ჩანს თუ არა, რომელი
 * ბარათებით შეიძლება გადახდა. ასეთ წვრილმანზე განაცხადი ბრუნდება.
 *
 * მონოქრომში დახატულია განზრახ. ორივე ბრენდს აქვს ოფიციალური ერთფეროვანი
 * ვერსია ბნელი ფონისთვის, ანუ ეს დაშვებული გამოყენებაა და არა თვითნებობა.
 * ფერადი ლოგოები ღამის ლენდინგზე ერთადერთი ჭრელი ლაქა იქნებოდა.
 *
 * ⚠️ ესენი გამარტივებული ნიშნებია. თუ ბანკი ოფიციალურ ფაილებს მოითხოვს
 * (ხშირად აძლევენ brand kit-ს), აქ ჩანაცვლდება და სხვაგან არაფერი იცვლება.
 */
const MARK =
  "flex h-7 items-center gap-1.5 rounded-md border border-border/70 px-2.5 text-muted-foreground";

export function PaymentMarks() {
  return (
    <div className="flex items-center gap-3">
      <span className="font-plate text-[0.6rem] tracking-[0.22em] text-muted-foreground">
        გადახდა
      </span>
      <ul className="flex items-center gap-2" aria-label="მიღებული ბარათები">
        <li className={MARK}>
          {/* ორი გადამკვეთი წრე: Mastercard-ის ნიშნის გეომეტრია. გამჭვირვალობა
              კვეთას მუქად ტოვებს, ანუ ფორმა ფერის გარეშეც იკითხება. */}
          {/* პროპორცია მნიშვნელოვანია: ორიგინალში წრეები დიამეტრის დაახლოებით
              ნახევრით გადაფარავს ერთმანეთს. პირველ ვერსიაში ცენტრები ძალიან
              ახლოს იდგა და ორივე ერთ ლაქად იკითხებოდა. */}
          <svg
            viewBox="0 0 31 20"
            width="18"
            height="12"
            aria-hidden="true"
            focusable="false"
          >
            <circle cx="10" cy="10" r="10" fill="currentColor" opacity="0.5" />
            <circle cx="21" cy="10" r="10" fill="currentColor" opacity="0.5" />
          </svg>
          <span className="font-num text-[0.58rem] font-semibold tracking-[0.1em]">
            MASTERCARD
          </span>
        </li>
        <li className={MARK}>
          <span className="font-num text-[0.72rem] font-bold tracking-[0.08em]">
            VISA
          </span>
        </li>
      </ul>
    </div>
  );
}
