/**
 * A specification list: index and title on the left, the explanation opposite.
 *
 * Exists to break a repetition. The benefits used to be `Plate`s in a grid,
 * which is index-over-title-over-paragraph, the same vertical shape as the
 * timeline steps and the waitlist steps. Three sections built from one form is
 * what made the page read as generated, and no amount of rewriting the words
 * fixes that.
 *
 * A list reads differently for a structural reason, not a decorative one: the
 * eye runs down a single column of titles and only crosses to the right when
 * something catches it. That is how a spec sheet or a contents page is read,
 * and it demotes the paragraphs to support without deleting a word of them.
 */
export function SpecList({
  items,
}: {
  items: readonly { n: string; title: string; text: string }[];
}) {
  return (
    <dl className="border-t border-border">
      {items.map((item) => (
        <div
          key={item.n}
          className="grid gap-3 border-b border-border py-7 md:grid-cols-12 md:gap-10 md:py-9"
        >
          <dt className="flex items-baseline gap-4 md:col-span-5">
            <span className="font-num text-[0.8rem] font-semibold leading-none text-foreground/35 tabular-nums">
              {item.n}
            </span>
            <span className="font-heading text-[1.15rem] font-semibold leading-snug md:text-[1.35rem]">
              {item.title}
            </span>
          </dt>
          <dd className="text-sm leading-[1.85] text-muted-foreground md:col-span-7">
            {item.text}
          </dd>
        </div>
      ))}
    </dl>
  );
}
