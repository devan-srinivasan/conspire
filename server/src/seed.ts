import { openDb } from "./db/index.js";
import { addSource, createCard, type Kind, type SourceInput } from "./services/cards.js";

/**
 * Loads the Moon-landings topic from the mockup (plus the other topic tiles, empty).
 * NOTE: source URLs are site-level placeholders, not verified citations, and the
 * placeholder verifier approves them. Replace with real, checked sources before launch.
 */
const db = openDb();
if ((db.prepare("SELECT COUNT(*) AS n FROM topics").get() as { n: number }).n > 0) {
  console.log("Database already has topics; delete data/redstring.db to reseed.");
  process.exit(0);
}

const topic = (slug: string, title: string, description: string) =>
  Number(db.prepare("INSERT INTO topics (slug, title, description) VALUES (?, ?, ?)").run(slug, title, description).lastInsertRowid);

const moon = topic("the-moon-landings", "The Moon landings", "Did Apollo really land on the Moon? The six missions, the hoax theories, and the evidence on each side.");
topic("the-jfk-assassination", "The JFK assassination", "Lone gunman or conspiracy? The Warren Commission, the House inquiry, and the records released since.");
topic("roswell-1947", "Roswell, 1947", "A crashed flying disc or a classified balloon? What witnesses said, and what the Air Force reports found.");
topic("mkultra", "MKUltra", "The CIA's mind-control research program: what the declassified records confirm, and what remains speculation.");
topic("the-bermuda-triangle", "The Bermuda Triangle", "Do ships and planes really vanish there more often than anywhere else at sea?");
topic("area-51", "Area 51", "A secret test site the CIA officially acknowledged in 2013. What was actually tested there?");

const NASA = (title: string, path = ""): SourceInput => ({ url: `https://www.nasa.gov/${path}`, title, relation: "supports" });
const src = (relation: SourceInput["relation"], url: string, title: string): SourceInput => ({ url, title, relation });

interface Seed {
  key: string; kind: Kind; title: string; summary?: string; eventAt?: string;
  sources: SourceInput[]; body?: object; contradicts?: string; // key of the theory it counts against
}

const cards: Seed[] = [
  { key: "studio", kind: "theory", title: "The landings were filmed in a studio",
    summary: "Supporters say the Apollo footage was staged on a film set, often arguing that 1960s technology could not have reached the Moon and returned safely.",
    sources: [src("contradicts", "https://www.nasa.gov/mission/apollo-11/", "Apollo 11 mission overview"),
              src("contradicts", "https://www.lroc.asu.edu/", "LROC images of the Apollo landing sites"),
              src("contradicts", "https://physics.ucsd.edu/", "APOLLO lunar laser-ranging project")],
    body: { arguments: [
      { quote: "The flag waves, so there must have been air.", rebuttal: "a rod held it out" },
      { quote: "There are no stars in the photos.", rebuttal: "short exposures" },
      { quote: "Shadows point in different directions, so there were studio lights.", rebuttal: "uneven ground" } ] } },
  { key: "flagwaves", kind: "theory", title: "The flag waves, so there was air", summary: "", sources: [src("contradicts", "https://www.nasa.gov/", "NASA")] },
  { key: "nostars", kind: "theory", title: "No stars in the photos proves they're fake", summary: "Argues the black sky should be full of stars.", sources: [src("contradicts", "https://www.nasa.gov/", "NASA")] },
  { key: "apollo11", kind: "event", title: "Apollo 11 lands on the Moon", eventAt: "1969-07-20", sources: [NASA("Apollo 11 mission overview", "mission/apollo-11/")] },
  { key: "lro", kind: "event", title: "LRO photographs the landing sites", eventAt: "2009-07", sources: [src("supports", "https://www.lroc.asu.edu/", "LROC images of the Apollo landing sites")] },
  { key: "apollo17", kind: "event", title: "Apollo 17, the last crewed landing", summary: "Cernan and Schmitt spend three days exploring the Taurus–Littrow valley.", eventAt: "1972-12-11", sources: [NASA("Apollo 17 mission", "mission/apollo-17/")] },
  { key: "laser", kind: "fact", title: "Laser ranging still uses Apollo reflectors", sources: [src("supports", "https://physics.ucsd.edu/", "APOLLO lunar laser-ranging project")], contradicts: "studio" },
  { key: "samples", kind: "fact", title: "382 kg of lunar samples were returned", summary: "Studied by independent labs in many countries for over 50 years.", sources: [NASA("Lunar sample laboratory", "")], contradicts: "studio" },
  { key: "observatories", kind: "fact", title: "Observatories outside the US tracked the missions", sources: [NASA("Apollo tracking network", "")], contradicts: "studio" },
  { key: "flagrod", kind: "fact", title: "The flag hung from a horizontal rod", summary: "It moved only while astronauts twisted the pole into the ground.", sources: [NASA("Apollo flag assembly", "")], contradicts: "flagwaves" },
  { key: "exposures", kind: "fact", title: "Short exposures can't capture faint stars", summary: "Cameras were set for the bright, sunlit surface.", sources: [NASA("Apollo photography", "")], contradicts: "nostars" },
];

const ids = new Map<string, number>();
for (const c of cards) {
  const { cardId, claimId } = await createCard(db, {
    topicId: moon, userId: null, kind: c.kind, title: c.title, summary: c.summary, eventAt: c.eventAt,
    body: c.body, source: c.sources[0],
  });
  ids.set(c.key, cardId);
  for (const s of c.sources.slice(1)) await addSource(db, claimId, null, s);
}
const idOf = (key: string) => ids.get(key)!;

const edge = db.prepare("INSERT INTO edges (from_card_id, to_card_id, relation) VALUES (?, ?, ?)");
for (const c of cards) if (c.contradicts) edge.run(idOf(c.key), idOf(c.contradicts), "contradicts");
edge.run(idOf("apollo11"), idOf("studio"), "contradicts");
edge.run(idOf("lro"), idOf("studio"), "contradicts");

console.log(`Seeded ${cards.length} cards in "The Moon landings".`);
