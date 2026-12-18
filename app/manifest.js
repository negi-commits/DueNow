// Lets people "install" DueNow on their phone (Add to Home Screen).
// On iPhones this is REQUIRED before notifications can work.
export default function manifest() {
  return {
    name: "DueNow - Operations Tracker",
    short_name: "DueNow",
    start_url: "/",
    display: "standalone",
    background_color: "#f4f6fa",
    theme_color: "#eb0a1e",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" }],
  };
}
