// Things you are likely to change live here.
export const config = {
  // GitHub account whose public repos fill the handheld's screens.
  user: "chasssis",
  // Shown first, in this order, when the list is sorted by "featured".
  pinned: ["netrecon", "Relay", "packetway"],
  // Repo names to leave out entirely.
  hidden: [],
  // The visit counter. The count lives at a free public counting service;
  // namespace and key name this site's counter there. Change the namespace
  // to start again from zero, or empty it to switch the counter off.
  // start is what the wheels read for the very first visit.
  counter: {
    service: "https://abacus.jasoncameron.dev",
    namespace: "site-50fa6f07f53c",
    key: "visits",
    start: 4058,
  },
  // The music: file is the track that loops once the intro has played
  // (empty for no music), volume is where the slider starts, from 0 to 1.
  music: {
    file: "vholume.mp3",
    volume: 0.35,
  },
};
