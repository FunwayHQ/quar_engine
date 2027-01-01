/**
 * Speleorex AR's facts: what is said of the cave's sixteen animals and its bacteria, each
 * with the paper or page it was read in. Nothing goes in here that was not
 * read there: where no measured length was found, or nobody has written down
 * what an animal eats, it says so.
 *
 * `mm` is how long the body is shown at its true size; `measured` is false
 * where that is a guess of ours. `at` is a place in a joint's own room, in the
 * units of the shape (quar-speleorex-shapes.js). `eats` names the others by
 * their id, or says in words what is not among them.
 */

/** Where the facts were read. */
export const SOURCES = {
  cave: { title: 'Brad, Iepure and Sarbu 2021, Diversity 13, 128', url: 'https://www.mdpi.com/1424-2818/13/3/128' },
  rex: { title: 'Vahtera, Stoev and Akkari 2020, ZooKeys 1004', url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC7758309/' },
  riders: { title: 'Flot and others 2014, Molecular Ecology 23', url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC4282457/' },
  copepod: { title: 'Pop and others 2025, Karst Science Days 3' },
  worm: { title: 'Muschiol and Traunspurger 2007, Nematology 9', url: 'https://doi.org/10.1163/156854107780739117' },
  rotifers: { title: 'Quekett Microscopical Club, Bdelloid rotifers', url: 'https://www.quekett.org/starting/microscopic-life/bdelloid-rotifers-old' },
  snail: { title: 'Falniowski and others 2008, Molluscan Research 28' },
  scorpion: { title: 'Ćurčić, Poinar and Sarbu 1993, Bijdragen tot de Dierkunde 63' },
  dipluran: { title: 'Condé 1996, Revue suisse de Zoologie' },
  flatworm: { title: 'Stocchino and others 2017, European Journal of Taxonomy 342', url: 'https://doi.org/10.5852/ejt.2017.342' },
  woodlouse: { title: 'Gruia, Iavorschi and Sarbu 1994, Proc. Biol. Soc. Washington 107' },
  spider: { title: 'World of spiders in Europe, species 2633', url: 'https://araneae.nmbe.ch/data/2633' },
  millipede: { title: 'Giurginca and others 2020, Zootaxa 4802' },
  nepa: { title: 'Wikipedia, Nepa anophthalma', url: 'https://en.wikipedia.org/wiki/Nepa_anophthalma' },
  leech: { title: 'Manoleli, Klemm and Sarbu 1998, Proc. Biol. Soc. Washington 111' },
};
const wiki = (name) => ({ title: `Wikipedia, ${name}`, url: `https://en.wikipedia.org/wiki/${name.replace(/ /g, '_')}` });
for (const [key, name] of Object.entries({
  thiothrix: 'Thiothrix', nematodes: 'Nematode', copepods: 'Copepod', springtails: 'Springtail', radula: 'Radula',
  operculum: 'Operculum (gastropod)', pseudoscorpions: 'Pseudoscorpion', rove: 'Rove beetle', diplura: 'Diplura', amphipods: 'Amphipoda', niphargus: 'Niphargus', mudsnails: 'Hydrobiidae',
  planarians: 'Planarian', isopods: 'Woodlouse', spiders: 'Spider', millipedes: 'Millipede', nepidae: 'Nepidae', leeches: 'Leech', centipedes: 'Centipede',
})) SOURCES[key] = wiki(name);

/** In the order they are shown: from the bacteria up to the king of the cave. */
export const ANIMALS = [
  {
    id: 'bacterium', name: 'Bacterium', latin: 'Thiothrix', mm: 0.04, measured: false, length: 'drawn 0.04 mm long',
    tale: 'No sunlight reaches this cave, and no plant grows in it. Bacteria do a plant’s work: they get their energy from the hydrogen sulfide in the water, and every animal here lives on them, or on something that did.',
    source: 'cave', eats: ['hydrogen sulfide'],
    parts: [
      { joint: 1, at: [0, 0.15, 0], title: 'A chain of cells', text: 'One thread is many rod-shaped cells in a row, inside a thin sheath. A single cell is about 2 thousandths of a millimetre long.', source: 'thiothrix' },
      { joint: 3, at: [0.07, 0.12, 0], title: 'Grains of sulfur', text: 'What is left of the sulfide is kept as sulfur, in small pockets of the cell.', source: 'thiothrix' },
      { joint: 7, at: [0, 0.13, -0.05], title: 'The end that holds on', text: 'Threads of its kind stand on something. In this cave some ride on amphipods, held to the hairs and spines of their legs and antennae.', source: 'riders' },
    ],
  },
  {
    id: 'rotifer', name: 'Rotifer', latin: 'Habrotrocha', mm: 0.2, measured: false, length: 'drawn 0.2 mm long',
    tale: 'The smallest of the cave’s grazers, feeding on loose bacteria and on the films they grow in. Two species of Habrotrocha have been found here.',
    source: 'cave', touch: 'It pulls its crown in.', eats: ['bacterium'],
    parts: [
      { joint: 9, at: [0, 0.03, 0.03], title: 'Two beating crowns', text: 'Rings of tiny beating hairs. It opens them only to swim and to feed.', source: 'rotifers' },
      { joint: 6, at: [0, 0.14, 0], title: 'Jaws in its throat', text: 'Under the crowns sit hard jaws with teeth, a hundredth to a thirtieth of a millimetre long.', source: 'rotifers' },
      { joint: 4, at: [0.16, 0.04, 0], title: 'Never a male', text: 'Nobody has ever seen a male of its whole group. The females have daughters by themselves.', source: 'rotifers' },
      { joint: 0, at: [0.04, 0, 0.02], title: 'A foot that grips', text: 'With its toes, or a sticky plate in some species, it holds on while it feeds.', source: 'rotifers' },
    ],
  },
  {
    id: 'nematode', name: 'Nematode', latin: 'Panagrolaimus', mm: 1, measured: false, length: 'drawn 1 mm long',
    tale: 'A worm that eats bacteria, living in the films on the water. In the laboratory the next generation began within ten days. In the cave they are food for the copepods.',
    source: 'worm', eats: ['bacterium'],
    parts: [
      { joint: 1, at: [0, 0.014, 0], title: 'A mouth with lips', text: 'Three or six lips stand round the mouth of a nematode.', source: 'nematodes' },
      { joint: 10, at: [0, 0.022, 0], title: 'Muscles one way only', text: 'All the muscles in its wall run along the body, none around it. It can only bend, and so it winds.', source: 'nematodes' },
      { joint: 18, at: [0, 0.022, 0], title: 'A coat it grows out of', text: 'Its tough skin is one thick coat of collagen, which is shed as the worm grows.', source: 'nematodes' },
    ],
  },
  {
    id: 'copepod', name: 'Copepod', latin: 'Eucyclops subterraneus scythicus', mm: 1.25, measured: false, length: 'drawn 1.25 mm long',
    tale: 'A crustacean, abundant in the sulfidic water, hunting nematodes. It was described from this cave and has since been found in wells near by.',
    source: 'copepod', touch: 'It kicks and is gone.', eats: ['nematode'],
    parts: [
      { joint: 0, at: [0, 0.09, 0.27], title: 'No eye at all', text: 'Most copepods have one bright red eye in the middle of the head. This one has none, and no colour either.', source: 'copepod' },
      { joint: 7, at: [0, 0, 0.13], title: 'Antennae', text: 'The long first pair. In copepods of its order it is still shorter than the head and thorax together.', source: 'copepods' },
      { joint: 1, at: [0.1, 0.05, -0.13], title: 'Bags of eggs', text: 'Many female copepods carry their eggs in sacs on the body until they hatch.', source: 'copepods' },
      { joint: 8, at: [0.07, -0.13, -0.05], title: 'Swimming legs', text: 'When a hunter comes near, some copepods jump a few millimetres faster than it can follow.', source: 'copepods' },
    ],
  },
  {
    id: 'springtail', name: 'Springtail', latin: 'Collembola', mm: 1.9, measured: false, length: 'drawn 1.9 mm long',
    tale: 'It walks on the films that float on the water. Three species live here, two of which jump all the time and in every direction. Many of the cave’s small hunters depend on them.',
    source: 'cave', touch: 'It jumps.', eats: ['bacterium'],
    parts: [
      { joint: 3, at: [0.02, -0.01, 0.18], title: 'The spring', text: 'A forked tail, folded under the body. Let go, it throws the animal into the air.', source: 'springtails' },
      { joint: 0, at: [0, 0.03, 0.1], title: 'A tube under the belly', text: 'It takes up water with it, and may use it to hold on to smooth ground.', source: 'springtails' },
      { joint: 0, at: [0, 0.3, -0.1], title: 'Without colour', text: 'Springtails that live below the ground are mostly white. Those of the surface are darker.', source: 'springtails' },
    ],
  },
  {
    id: 'pseudoscorpion', name: 'Pseudoscorpion', latin: 'Roncus dragobete', mm: 1.89, measured: true, length: '1.9 mm long',
    tale: 'One of the small hunters. It was described in 1993 from this cave. What it catches here has not been written down.',
    source: 'scorpion', touch: 'It opens its pincers.', eats: ['not recorded'],
    parts: [
      { joint: 8, at: [0, 0.035, 0.26], title: 'Pincers with venom', text: 'In most pseudoscorpions the gland is in the finger that moves.', source: 'pseudoscorpions' },
      { joint: 0, at: [-0.04, 0.035, 0.235], title: 'Silk from the jaws', text: 'It spins from its jaws, not from its tail: small cocoons, to shed its skin in and to wait out the cold.', source: 'pseudoscorpions' },
      { joint: 0, at: [0.1, 0.1, 0], title: 'Neither eyes nor eye spots', text: 'Whoever described it looked for both and found no trace.', source: 'scorpion' },
      { joint: 1, at: [0, 0.1, -0.5], title: 'No sting', text: 'The pincers are a scorpion’s, but the flat body ends here, without a tail to sting with.', source: 'pseudoscorpions' },
    ],
  },
  {
    id: 'snail', name: 'Snail', latin: 'Heleobia dobrogica', mm: 2.6, measured: false, length: 'drawn 2.6 mm long',
    tale: 'The only snail in the cave. Hundreds gather at the water’s edge and graze on the films. Its line parted from its nearest relatives’ a little over two million years ago.',
    source: 'cave', touch: 'It shuts its door.', eats: ['bacterium'],
    parts: [
      { joint: 4, at: [0.1, 0.85, 0], title: 'A tiny shell', text: 'The shells of mud snails, its nearest kind, are less than 8 mm high.', source: 'mudsnails' },
      { joint: 8, at: [0, 0.02, 0], title: 'The door', text: 'A lid it carries on its foot. When the snail draws in, the lid closes the shell behind it.', source: 'operculum' },
      { joint: 5, at: [0, -0.04, 0.2], title: 'A tongue with teeth', text: 'A ribbon set with minute teeth, which scrapes the food off.', source: 'radula' },
    ],
  },
  {
    id: 'dipluran', name: 'Dipluran', latin: 'Plusiocampa euxina', mm: 4.4, measured: true, length: '4.4 mm long, without its tails',
    tale: 'A wingless relative of the insects. What it eats here has not been written down, but we know what eats it: the speleorex.',
    source: 'rex', eats: ['not recorded'],
    parts: [
      { joint: 19, at: [0, 0.02, 0], title: 'Tails longer than itself', text: 'The body of the first one described was 4.4 mm long, each of its tail threads 10.6 mm.', source: 'dipluran' },
      { joint: 12, at: [0, 0.02, 0], title: 'Antennae like strings of beads', text: 'Its near relative in the same cave has 23 beads in each. This one has 44 or 45.', source: 'dipluran' },
      { joint: 0, at: [0, 0.055, 0.06], title: 'No eyes', text: 'No dipluran living today has any, not even those outside caves.', source: 'diplura' },
    ],
  },
  {
    id: 'beetle', name: 'Rove beetle', latin: 'Medon dobrogicus', mm: 5, measured: false, length: 'drawn 5 mm long',
    tale: 'Large numbers run over the walls of the cave’s air bells, hunting springtails, young woodlice and small pseudoscorpions.',
    source: 'cave', touch: 'It lifts its tail.', eats: ['springtail', 'woodlouse', 'pseudoscorpion'],
    parts: [
      { joint: 1, at: [0, 0.09, -0.2], title: 'Short wing cases', text: 'In most rove beetles they leave more than half of the abdomen bare.', source: 'rove' },
      { joint: 4, at: [0, 0.055, 0], title: 'A body that bends', text: 'The abdomen of a rove beetle can be very long and flexible: some are taken for earwigs.', source: 'rove' },
    ],
  },
  {
    id: 'amphipod', name: 'Amphipod', latin: 'Niphargus racovitzai', mm: 6.2, measured: false, length: 'drawn 6.2 mm long',
    tale: 'It swims at the surface or creeps along the walls under water, grazing on the films. The water scorpion and the leech both hunt it.',
    source: 'cave', eats: ['bacterium'],
    parts: [
      { joint: 0, at: [-0.02, 0.29, 0.21], title: 'Neither eyes nor colour', text: 'True of its whole genus: whitish animals without a trace of an eye.', source: 'niphargus' },
      { joint: 10, at: [0.035, -0.135, -0.4], title: 'Passengers', text: 'Threads of sulfur bacteria grow on the hairs and spines of its legs.', source: 'riders' },
      { joint: 0, at: [0.02, 0.1, -0.135], title: 'A pouch for the young', text: 'A female amphipod carries her eggs beneath her until the young are ready to hatch.', source: 'amphipods' },
    ],
  },
  {
    id: 'flatworm', name: 'Flatworm', latin: 'Dendrocoelum obstinatum', mm: 8, measured: true, length: '3 to 8 mm long',
    tale: 'It glides over the mud in water never deeper than a centimetre. It grazes on the films, and may take worms and small crustaceans.',
    source: 'cave', eats: ['bacterium', 'nematode', 'copepod'],
    parts: [
      { joint: 1, at: [0.06, 0.02, 0], title: 'Lobes, no eyes', text: 'The head is cut off straight, with a round lobe on either side. Flatworms of the surface have two eyes there.', source: 'flatworm' },
      { joint: 0, at: [0, 0.01, -0.01], title: 'A sticky cup', text: 'A shallow cup under the front end, with which it holds on.', source: 'flatworm' },
      { joint: 7, at: [0, 0.022, 0], title: 'It glides on hairs', text: 'Its underside is covered with tiny beating hairs. It breathes through its skin and has no blood.', source: 'planarians' },
      { joint: 11, at: [0, 0.022, 0], title: 'The mouth is here', text: 'Not in the head but under the body: a throat a sixth as long as the worm comes out of it to feed.', source: 'flatworm' },
    ],
  },
  {
    id: 'woodlouse', name: 'Woodlouse', latin: 'Armadillidium tabacarui', mm: 6.7, measured: true, length: '6.5 to 6.7 mm long',
    tale: 'A crustacean that lives on land, up to two hundred of them on a square metre. It grazes on the films and feeds most of the cave’s hunters.',
    source: 'cave', eats: ['bacterium'],
    parts: [
      { joint: 0, at: [0.12, 0.09, -0.04], title: 'What is left of an eye', text: 'Sixteen to eighteen small facets, with only traces of colour in them.', source: 'woodlouse' },
      { joint: 4, at: [0, 0.18, -0.09], title: 'Plates that roll', text: 'It can roll itself into a ball, with its smooth white back outside.', source: 'woodlouse' },
      { joint: 10, at: [0, 0.1, -0.05], title: 'It breathes at this end', text: 'Under the tail sit five pairs of small flaps: legs that have become its breathing organs.', source: 'isopods' },
      { joint: 6, at: [0.22, 0.05, -0.08], title: 'A pouch of water', text: 'A female carries her eggs beneath her in a pouch that gives them water, air and food.', source: 'isopods' },
    ],
  },
  {
    id: 'spider', name: 'Spider', latin: 'Agraecina cristiani', mm: 6.68, measured: true, length: '6.5 to 6.7 mm long',
    tale: 'It lives mostly on springtails, and takes smaller woodlice too.',
    source: 'cave', touch: 'It bares its fangs.', eats: ['springtail', 'woodlouse'],
    parts: [
      { joint: 4, at: [0, 0, 0.05], title: 'Fangs', text: 'Most spiders inject venom through them.', source: 'spiders' },
      { joint: 20, at: [0, 0.04, 0.3], title: 'Legs worked by pressure', text: 'Spiders have muscles that bend these joints but none to straighten them. They pump them straight, like a hose.', source: 'spiders' },
      { joint: 1, at: [0, 0.02, -0.64], title: 'Spinnerets', text: 'Small fingers at the end of the abdomen, where the silk comes out.', source: 'spiders' },
      { joint: 21, at: [0, 0, 0.1], title: 'Bristles that feel', text: 'Bristles tell a spider of a touch, and of the faintest breath of air.', source: 'spiders' },
    ],
  },
  {
    id: 'millipede', name: 'Millipede', latin: 'Archiboreoiulus serbansarbui', mm: 14, measured: false, length: 'drawn 14 mm long',
    tale: 'Described in 2020 and named after Șerban Sârbu, who first collected it. It grazes near the banks, where the water scorpion can reach it.',
    source: 'cave', touch: 'It coils up.', eats: ['bacterium'],
    parts: [
      { joint: 12, at: [0, 0.024, 0], title: 'More than sixty rings', text: 'It is the longest species of its genus.', source: 'millipede' },
      { joint: 7, at: [0.045, -0.015, 0], title: 'Two pairs of legs a ring', text: 'Each ring is two segments grown together, and most carry four legs.', source: 'millipedes' },
      { joint: 0, at: [0, 0.018, 0], title: 'A head for pushing', text: 'Millipedes of its order lower the head and barge their way into the ground.', source: 'millipedes' },
      { joint: 19, at: [0.024, 0.004, 0], title: 'Pores along its sides', text: 'Most millipedes defend themselves with chemicals that seep out of them.', source: 'millipedes' },
    ],
  },
  {
    id: 'waterScorpion', name: 'Water scorpion', latin: 'Nepa anophthalma', mm: 18, measured: true, length: '17 to 20 mm long',
    tale: 'An insect that hides just under the surface, without eyes, and waits for an amphipod or a woodlouse to pass.',
    source: 'cave', touch: 'It strikes.', eats: ['amphipod', 'woodlouse', 'millipede'],
    parts: [
      { joint: 4, at: [0, 0.02, 0.1], title: 'Legs that catch', text: 'The front pair has become a pair of grabs, for seizing prey.', source: 'nepidae' },
      { joint: 0, at: [0, 0.03, -0.85], title: 'A snorkel', text: 'Not a sting: two half-tubes locked together. Held out of the water, they bring down the air it breathes.', source: 'nepidae' },
      { joint: 0, at: [0, 0.03, 0.27], title: 'A beak', text: 'It feeds through a pointed beak. The bite of a water scorpion is painful.', source: 'nepidae' },
    ],
  },
  {
    id: 'leech', name: 'Leech', latin: 'Haemopis caeca', mm: 56, measured: true, length: '50 to 63 mm long',
    tale: 'The top hunter of the water. It does not suck blood: it swallows earthworms, and has been seen doing so above the shoreline.',
    source: 'leech', eats: ['earthworms', 'amphipod'],
    parts: [
      { joint: 0, at: [0, 0.012, 0], title: 'A mouth without jaws', text: 'No jaws and no teeth, and no eyes above it.', source: 'leech' },
      { joint: 9, at: [0, 0.032, 0], title: 'Red from within', text: 'Its skin has no colour. The red-brown of a living one is the blood in its own vessels.', source: 'leech' },
      { joint: 21, at: [0, 0.024, 0], title: 'The other sucker', text: 'Leeches have one at each end. This one is 3 to 4 mm wide.', source: 'leech' },
    ],
  },
  {
    id: 'speleorex', name: 'Speleorex', latin: 'Cryptops speleorex', mm: 52, measured: true, length: '46 to 52 mm long',
    tale: 'Its name means king of the cave. A centipede, found in 2014 and described in 2020: the largest hunter out of the water, taking anything from the smallest springtail to a stout woodlouse.',
    source: 'rex', touch: 'It rears up.', eats: ['woodlouse', 'beetle', 'dipluran', 'spider'],
    parts: [
      { joint: 0, at: [0.02, -0.005, 0.005], title: 'Claws with venom', text: 'Not jaws: a pair of legs under the head that has become two claws with venom in them.', source: 'centipedes' },
      { joint: 109, at: [0, 0.01, 0], title: 'Longer antennae', text: 'Bent back, they reach the fifth plate of its back. Those of its nearest relative above ground end at the third.', source: 'rex' },
      { joint: 9, at: [0.034, 0.004, -0.02], title: 'Wide breathing holes', text: 'They are larger and longer than its relative’s.', source: 'rex' },
      { joint: 105, at: [0, 0.012, 0.05], title: 'Saw teeth on the last legs', text: 'The last pair does not walk. Each leg is 13 mm long, with 13 to 17 teeth on one joint and 5 or 6 on the next.', source: 'rex' },
    ],
  },
];

/** The others that eat this one. */
export const eatenBy = (id) => ANIMALS.filter((one) => one.eats.includes(id));
/** The one of that name. */
export const animalOf = (id) => ANIMALS.find((one) => one.id === id);
