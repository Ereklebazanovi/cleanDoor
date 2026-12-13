import type { MetadataRoute } from "next";

/**
 * The web manifest — what turns the site into something with an icon on the
 * home screen.
 *
 * 📱 This is PWA and NOTHING ELSE. It does not add push notifications and it
 * must not be read as a step towards them: browser push is unreliable on the
 * budget Android phones most of this market carries, which is why the
 * critical messages go by SMS instead. What this file buys is the other half
 * of that pairing - an SMS gives the client a reason to come back, and the
 * icon gives them somewhere to come back TO, already signed in, with no
 * browser chrome in the way.
 *
 * `start_url` is `/dashboard` on purpose: it is the role router, so the
 * courier's icon opens the courier's queue and the client's opens the portal,
 * from one installed app.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Clean Door",
    // Shown under the home-screen icon, where roughly 12 characters survive.
    short_name: "Clean Door",
    description:
      "საკონსიერჟო სერვისი თქვენს კართან, ორშაბათიდან შაბათის ჩათვლით, კვირა დასვენებაა. ვიზიტის სტატუსი, ისტორია და გამოწერის მართვა.",
    lang: "ka",
    dir: "ltr",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    // One theme, and it is the near-black ground from `globals.css`. This also
    // colours the status bar once the app is launched from the home screen.
    background_color: "#0b0b0b",
    theme_color: "#0b0b0b",
    categories: ["lifestyle", "utilities"],
    icons: [
      { src: "/icons/192", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/512", sizes: "512x512", type: "image/png", purpose: "any" },
      {
        src: "/icons/maskable",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
