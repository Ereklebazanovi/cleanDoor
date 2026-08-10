import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "კავშირი არ არის · Clean Door",
};

/**
 * The page the service worker shows when a navigation fails.
 *
 * Deliberately plain markup with no client components, no images and no data:
 * it is served from the cache with the network already gone, so anything that
 * needs to be fetched would simply not arrive. What renders is the HTML and
 * nothing else, and that has to be enough on its own.
 */
export default function OfflinePage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-5 px-6 text-center">
      <span className="font-plate text-[0.65rem] tracking-[0.22em] text-muted-foreground">
        CLEAN DOOR
      </span>

      <h1 className="font-heading text-2xl leading-tight">კავშირი არ არის</h1>

      <p className="text-sm leading-relaxed text-muted-foreground">
        ინტერნეტთან წვდომა დროებით დაიკარგა. სერვისი ჩვეულებრივ გრძელდება:
        ვიზიტები ჩვენს მხარეს იგეგმება და კავშირის აღდგენისთანავე ყველაფერს
        ჩვეულ ადგილას ნახავთ.
      </p>

      <p className="text-xs text-muted-foreground">
        შეამოწმეთ Wi-Fi ან მობილური ინტერნეტი და გადატვირთეთ გვერდი.
      </p>
    </main>
  );
}
