/**
 * The Red Mill's page in Romanian, Russian and English: every word it shows,
 * the cards of its story, and what the shared parts of the page say, put
 * into the language chosen. No Three.js.
 *
 * What the cards say of the mill's history is from Natalia Procop, "Moara cu
 * aburi, un simbol al Chișinăului industrial", Dialogica 2/2022
 * (doi.org/10.5281/zenodo.7033848). The machines within are of the page's own
 * making: how this mill was fitted out is not known to it.
 */

export const LANGUAGES = [['ro', 'Română'], ['ru', 'Русский'], ['en', 'English']];

/** The order the cards are read in, outside and within. */
export const OUTSIDE = ['stone', 'brick', 'tower', 'roof', 'wing', 'ruin'];
export const WITHIN = ['boiler', 'engine', 'belts', 'hoist', 'bins', 'stones', 'rollers', 'reels'];

export const CARDS = {
  en: {
    stone: ['White stone, 1884', 'At first the steam mill was of wood, one floor high. In 1884 it was built anew in stone, three levels in an eclectic style, and became one of the tallest buildings on Inzov Hill. The white stone gave it its first name: Moara Albă, the White Mill.'],
    brick: ['Red brick, after 1901', 'In 1901 the top floor burnt. When the mill was rebuilt, early in the new century, two floors of red brick were added. From then on it was Moara Roșie, the Red Mill. The year 1902 on this page stands for that time: the source gives no exact one.'],
    tower: ['Levenzon\'s mill', 'In 1889 or 1890 the merchant Abram Levenzon bought the mill from Alexandr Mihailovici Gudevici and Whiliem Lejinskii. It grew into a real industrial centre, and people called it Levenzon\'s mill. The shallow tower in the middle of its front rises past the eaves to a gable of its own.'],
    roof: ['The roof', 'The great roof is gone today: only broken ends of rafters are left along the eaves. Its slope can still be read from the walls at both ends. What it was covered with is a guess here: painted sheet iron.'],
    wing: ['The low wing', 'The wing at the south-east end is lower, with small round windows under its eaves, and its roof still stands. This page puts the boiler in it, which is a guess.'],
    ruin: ['As it stands today', 'Windows walled up with rubble, plaster fallen in sheets, iron ties round every floor to hold the walls. The mill is in the city\'s register of monuments of history and culture, as an industrial monument of local value. This model was measured from photographs. It is not a survey.'],
    boiler: ['The boiler', 'A fire under the long boiler makes steam. The pipe along the wall takes it to the engine.'],
    engine: ['The steam engine', 'Steam pushes a piston to and fro, and the rod and the crank turn that into a turning. The heavy flywheel keeps it even, and a broad leather belt takes it up to the floors above.'],
    belts: ['Shafts and belts', 'One engine drives everything. Belts climb from shaft to shaft, floor by floor. A small wheel driven by a large one turns faster, and so each machine gets the speed it needs.'],
    hoist: ['The sack hoist', 'A rope under the ridge lifts sacks through a trapdoor in every floor. The grain goes up once, and then comes down through the mill by its own weight.'],
    bins: ['Grain bins', 'Grain waits here, above the mills, and runs down to them through square wooden spouts.'],
    stones: ['Millstones', 'Three pairs of stones, each in its round wooden case. Grain falls through the eye of the upper stone, which turns. The lower one lies still. Meal comes out at the rim and runs down a spout into a sack.'],
    rollers: ['Roller mills', 'Iron rollers in place of stones, spreading through Europe\'s mills in the late 19th century. They open the grain a little at each pass, and the flour is whiter.'],
    reels: ['The sifting reels', 'Six-sided drums covered with fine silk turn slowly. Flour falls through the silk, and the bran travels on to the end.'],
  },
  ro: {
    stone: ['Piatra albă, 1884', 'La început, moara cu aburi era din lemn și avea un singur nivel. În 1884 a fost reconstruită din piatră, cu trei niveluri, în stil eclectic, și a ajuns una dintre cele mai înalte clădiri de pe Colina Inzov. De la piatra albă i-a venit primul nume: Moara Albă.'],
    brick: ['Cărămida roșie, după 1901', 'În 1901, ultimul etaj a ars. La reconstrucție, la începutul secolului al XX-lea, i s-au adăugat două etaje din cărămidă roșie. De atunci i se spune Moara Roșie. Anul 1902 de pe această pagină marchează acea vreme: sursa nu dă un an exact.'],
    tower: ['Moara Levenzon', 'În 1889 sau 1890, negustorul Abram Levenzon a cumpărat moara de la Alexandr Mihailovici Gudevici și Whiliem Lejinskii. Moara a devenit un adevărat centru industrial, iar oamenii îi spuneau Moara Levenzon. Turnul puțin ieșit din mijlocul fațadei trece de streașină și are un fronton al lui.'],
    roof: ['Acoperișul', 'Astăzi acoperișul mare nu mai există: de-a lungul streșinii au rămas doar capete rupte de căpriori. Panta lui se mai citește pe zidurile de la capete. Învelitoarea este aici o presupunere: tablă vopsită.'],
    wing: ['Aripa joasă', 'Aripa de la capătul de sud-est e mai joasă, cu ferestre mici, rotunde, sub streașină, iar acoperișul ei încă stă în picioare. Pagina aceasta pune aici cazanul, ceea ce e o presupunere.'],
    ruin: ['Cum arată astăzi', 'Ferestre zidite cu piatră spartă, tencuială căzută, tiranți de fier la fiecare etaj, care țin zidurile. Moara este înscrisă în Registrul monumentelor de istorie și cultură a municipiului Chișinău, ca monument de arhitectură industrială de valoare locală. Modelul a fost măsurat după fotografii. Nu este un releveu.'],
    boiler: ['Cazanul', 'Focul de sub cazanul lung face aburul. Conducta de-a lungul zidului îl duce la mașină.'],
    engine: ['Mașina cu aburi', 'Aburul împinge pistonul înainte și înapoi, iar biela și manivela prefac mișcarea în rotație. Volantul greu o ține uniformă, iar o curea lată de piele o urcă la etajele de sus.'],
    belts: ['Arbori și curele', 'O singură mașină mișcă totul. Curelele urcă de la un arbore la altul, etaj cu etaj. O roată mică mișcată de una mare se învârte mai repede, și astfel fiecare utilaj primește viteza de care are nevoie.'],
    hoist: ['Ascensorul de saci', 'O funie de sub coamă ridică sacii printr-o trapă la fiecare etaj. Boabele urcă o dată, apoi coboară prin moară sub propria greutate.'],
    bins: ['Buncărele de cereale', 'Cerealele așteaptă aici, deasupra morilor, și coboară la ele prin jgheaburi pătrate de lemn.'],
    stones: ['Pietrele de moară', 'Trei perechi de pietre, fiecare în cutia ei rotundă de lemn. Boabele cad prin ochiul pietrei de sus, care se învârte. Cea de jos stă pe loc. Făina iese pe margine și coboară pe un jgheab în sac.'],
    rollers: ['Valțurile', 'Cilindri de fier în locul pietrelor, răspândiți în morile Europei la sfârșitul secolului al XIX-lea. Deschid bobul câte puțin la fiecare trecere, iar făina iese mai albă.'],
    reels: ['Sitele rotative', 'Tobe cu șase laturi, îmbrăcate în mătase fină, se învârt încet. Făina cade prin mătase, iar tărâța merge mai departe, până la capăt.'],
  },
  ru: {
    stone: ['Белый камень, 1884', 'Сначала паровая мельница была деревянной, в один ярус. В 1884 году её отстроили заново из камня, в три яруса, в духе эклектики, и она стала одним из самых высоких зданий на Инзовой горе. По белому камню её и назвали: Moara Albă, Белая мельница.'],
    brick: ['Красный кирпич, после 1901', 'В 1901 году верхний этаж сгорел. При восстановлении, в начале нового века, к мельнице добавили два этажа из красного кирпича. С тех пор это Moara Roșie, Красная мельница. 1902 год на этой странице обозначает то время: точного года источник не называет.'],
    tower: ['Мельница Левензона', 'В 1889 или 1890 году купец Абрам Левензон купил мельницу у прежних владельцев, Гудевича и Лежинского. Она стала настоящим промышленным центром, и люди звали её мельницей Левензона. Слабо выступающая башня посреди фасада поднимается над карнизом и заканчивается собственным фронтоном.'],
    roof: ['Крыша', 'Большой крыши сегодня нет: вдоль карниза остались только обломки стропил. Её уклон ещё читается по торцевым стенам. Чем она была покрыта, здесь только догадка: крашеным листовым железом.'],
    wing: ['Низкое крыло', 'Крыло с юго-восточной стороны ниже, с маленькими круглыми окнами под карнизом, и его крыша ещё цела. Эта страница ставит сюда котёл, и это догадка.'],
    ruin: ['Как она стоит сегодня', 'Окна заложены бутовым камнем, штукатурка осыпалась, на каждом этаже стены стянуты железными тяжами. Мельница внесена в реестр памятников истории и культуры Кишинёва как памятник промышленной архитектуры местного значения. Модель измерена по фотографиям. Это не обмерный чертёж.'],
    boiler: ['Котёл', 'Огонь под длинным котлом даёт пар. Труба вдоль стены ведёт его к машине.'],
    engine: ['Паровая машина', 'Пар толкает поршень вперёд и назад, а шатун и кривошип превращают это во вращение. Тяжёлый маховик делает его ровным, а широкий кожаный ремень передаёт наверх, на этажи.'],
    belts: ['Валы и ремни', 'Одна машина приводит в движение всё. Ремни поднимаются от вала к валу, с этажа на этаж. Малое колесо, которое крутит большое, вращается быстрее, и так каждый станок получает нужную скорость.'],
    hoist: ['Подъёмник для мешков', 'Верёвка под коньком поднимает мешки через люк в каждом этаже. Зерно поднимают один раз, а дальше оно спускается через мельницу под собственным весом.'],
    bins: ['Закрома', 'Зерно ждёт здесь, над мельничными станками, и спускается к ним по квадратным деревянным желобам.'],
    stones: ['Жернова', 'Три пары жерновов, каждая в круглом деревянном кожухе. Зерно падает в отверстие верхнего камня, который вращается. Нижний лежит неподвижно. Мука выходит по краю и по желобу течёт в мешок.'],
    rollers: ['Вальцовые станки', 'Железные вальцы вместо камней: в конце XIX века они распространялись по мельницам Европы. При каждом проходе они раскрывают зерно понемногу, и мука получается белее.'],
    reels: ['Просеивающие барабаны', 'Шестигранные барабаны, обтянутые тонким шёлком, медленно вращаются. Мука проваливается сквозь шёлк, а отруби идут дальше, до конца.'],
  },
};

export const WORDS = {
  en: {
    title: 'Moara Roșie', under: 'The Red Mill of Chișinău', language: 'Language',
    lede: 'A steam mill in Chișinău, a ruin today. Stand it on your table, or lay it over the real walls on Inzov Hill: slide from today back to 1902, open its front, and let evening come.',
    note: 'Not yet tried on a phone, nor at the mill. Uses the camera and the motion sensor, and your location only at the mill. Nothing leaves this device.',
    where: 'Where are you?', table: 'Anywhere: on a table', site: 'At the mill, in Chișinău',
    siteNote: 'The page then asks where you are. If you are far from the mill, it goes on a table.',
    start: 'Start the camera', startVR: 'Start in VR', starting: 'Starting…', all: 'All demos',
    making: { stone: 'Laying the stone and firing the brick', then: 'Building the mill of 1902', now: 'Building the ruin of today', inside: 'Setting up the engine and the stones', light: 'Lighting the lamps' },
    picture: 'The Red Mill: the left half as it was about 1902, the right half as it stands today',
    state: 'State', time: 'Time there', more: 'More',
    states: { tracking: 'Tracking', limited: 'Looking', lost: 'Lost', starting: 'Starting' },
    place: 'Put the mill here', smaller: 'Smaller', larger: 'Larger',
    today: 'Today', then: '1902', years: 'From today to 1902', yearsAt: (share) => (share < 0.02 ? 'Today' : share > 0.98 ? '1902' : `${Math.round(share * 100)}% of it as in 1902`),
    day: 'Day', evening: 'Evening', hours: 'From day into evening', look: 'Look inside', close: 'Close the front', story: 'Its story', move: 'Move', again: 'Line it up again',
    next: 'Next', shut: 'Close', of: (n, all) => `${n} of ${all}`, invented: 'These machines are of a steam mill of about 1900. How this one was fitted out is not known.',
    here: 'Here', instead: 'On a table instead', good: 'It fits', restart: 'Start again',
    marks: {
      'front-left': 'Put the cross on the top of the tall wall\'s left corner, by the low wing.', 'front-tower': 'Now on the very tip of the tower\'s roof.', 'front-right': 'Now on the top of the tall wall\'s right corner.',
      'back-left': 'Put the cross on the top of the tall wall\'s left corner.', 'back-right': 'Now on the top of its right corner, by the low wing.', 'back-ledge': 'Now on its left corner, where the brick begins above the stone.',
    },
    markOf: (n) => `Point ${n} of 3`, fingers: 'Or drag the lines with one finger, turn them with two, and pinch them nearer or further.',
    lined: 'The mill is laid over the real one.', poor: 'Those three points do not fit the mill. Try them again.', moved: 'Moved. Press “It fits” when the lines lie on the real mill.',
    farOff: (far) => `The mill is ${far} from here, so it goes on a table.`, noPlace: 'Where you are is not known, so the mill goes on a table.', found: (far) => `The mill is ${far} from you. Lay its lines over the real one.`,
    geo: { asking: 'Allow this page to know where you are: the browser asks once.', fixing: 'Finding where you are. Under open sky it takes a few seconds.', turning: 'Finding north: hold the phone up and turn slowly round.', walking: 'Finding north: walk 20 metres or so in a straight line, the phone held up.' },
    aim: 'Point the camera at a table or the floor.', assumed: 'Move the phone a step to the side to find what is under the outline.', put: 'Put the mill where the outline is.', set: 'The mill is now on the surface found under it.', waits: 'Move the phone a step to the side to find the surface under the mill.',
    play: 'Slide from today to 1902. Tap a wall to hear its story.', playIn: 'Tap a machine to see what it does.', gone: 'Point the camera back at the mill.',
    headset: { aim: 'Point a controller at the floor or a table.', put: 'Pull a trigger to put the mill where the outline is.', play: 'Pull a trigger on a wall for its story. The panel has the rest.', playIn: 'Pull a trigger on a machine to see what it does.', gone: 'Look back at the mill.' },
    gaze: { aim: 'Look at the floor or a table.', put: 'Pinch to put the mill where the outline is.', play: 'Look at a wall and pinch for its story. The panel has the rest.', playIn: 'Look at a machine and pinch to see what it does.', gone: 'Look back at the mill.' },
    coaching: { tooFast: 'Slow down: the phone is moving too fast to follow.', detail: 'Point the camera at something with more detail, in good light.', slowly: 'Move the phone slowly to look around.', lookBack: 'Point the camera back at the mill.', depth: 'Move the phone a little to one side, keeping the same things in view.', surfaces: 'Point at the floor or a table, and move the phone a little to one side.', room: 'This headset has no room set up: set it up, and its floor and tables are known.', metres: 'Move the phone side to side for a few seconds to measure distances.' },
    placedSaid: 'The mill stands. Slide from today to 1902.', openSaid: 'The front is open: the engine is running.', shutSaid: 'The front is closed.',
    rows: { on: 'The outline lands on', size: 'Size', lay: 'Laid over the real mill', sun: 'The sun', drawing: 'Drawing', sounds: 'Sounds' },
    nothing: 'Nothing level yet', guessedFloor: 'A floor taken to be there', wall: 'A wall', onFloor: 'The floor', onTable: 'Something level', notPlaced: 'Not placed', guessedSize: 'Guessed, by how far away it looks',
    long: (ratio, long) => `1:${ratio}, ${long} long`, full: 'Its real size', ifHeld: 'if the phone is held 1.4 m above the floor',
    byMap: 'By the map and the compass', byPoints: (off) => `By three points, within ${off}°`, byHand: 'By hand', notLaid: 'No',
    sunUp: (up, way) => `${up}° up in the ${way}`, sunDown: 'Below the horizon', ways: ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'],
    fullDetail: 'Full detail', lighter: 'Lighter', whole: 'Full', on: 'On', off: 'Off', madeHere: 'Made as they play', silent: 'Not started',
    about: [
      'The mill was measured from photographs, a map and an aerial picture by this page\'s maker, to a few per cent: 21.5 m long and 11.7 m wide, its ridge 17.6 m up. It is not a survey.',
      'Guessed, because no photograph used shows it: the windows of the ground floor at the north-west end and low down behind, how the panes were divided, the roof\'s painted iron, the rain pipes, and everything inside.',
      'At the mill, the phone\'s location is right to some metres and its compass to some degrees, so the lines land near the real walls, not on them. Three points aimed at put them right. The sun is where it stands now over Chișinău. On a table it is a midsummer\'s day.',
    ],
    sources: 'History: Natalia Procop, “Moara cu aburi, un simbol al Chișinăului industrial”, Dialogica 2/2022. The mill\'s place: © OpenStreetMap contributors.',
    developers: 'For developers', metres: (v) => (v < 1 ? `${Math.round(v * 100)} cm` : v < 10 ? `${v.toFixed(1)} m` : v < 1000 ? `${Math.round(v)} m` : `${Math.round(v / 1000).toLocaleString('en-GB')} km`),
  },
  ro: {
    title: 'Moara Roșie', under: 'Moara cu aburi din Chișinău', language: 'Limba',
    lede: 'O moară cu aburi din Chișinău, astăzi o ruină. Așaz-o pe masă sau suprapune-o peste zidurile adevărate de pe Colina Inzov: glisează de astăzi până în 1902, deschide-i fațada și lasă să vină seara.',
    note: 'Încă neîncercată pe un telefon și nici la moară. Folosește camera și senzorul de mișcare, iar locația doar la moară. Nimic nu pleacă de pe acest dispozitiv.',
    where: 'Unde ești?', table: 'Oriunde: pe o masă', site: 'La moară, în Chișinău',
    siteNote: 'Pagina întreabă atunci unde ești. Dacă ești departe de moară, o pune pe o masă.',
    start: 'Pornește camera', startVR: 'Pornește în VR', starting: 'Pornește…', all: 'Toate demonstrațiile',
    making: { stone: 'Se cioplește piatra și se arde cărămida', then: 'Se ridică moara din 1902', now: 'Se ridică ruina de astăzi', inside: 'Se montează mașina și pietrele', light: 'Se aprind lămpile' },
    picture: 'Moara Roșie: jumătatea stângă ca prin 1902, jumătatea dreaptă cum arată astăzi',
    state: 'Stare', time: 'Ora acolo', more: 'Detalii',
    states: { tracking: 'Urmărește', limited: 'Caută', lost: 'Pierdut', starting: 'Pornește' },
    place: 'Pune moara aici', smaller: 'Mai mică', larger: 'Mai mare',
    today: 'Astăzi', then: '1902', years: 'De astăzi până în 1902', yearsAt: (share) => (share < 0.02 ? 'Astăzi' : share > 0.98 ? '1902' : `${Math.round(share * 100)}% ca în 1902`),
    day: 'Zi', evening: 'Seară', hours: 'De la zi la seară', look: 'Privește înăuntru', close: 'Închide fațada', story: 'Povestea', move: 'Mută', again: 'Aliniază din nou',
    next: 'Mai departe', shut: 'Închide', of: (n, all) => `${n} din ${all}`, invented: 'Utilajele sunt ale unei mori cu aburi de pe la 1900. Cum era echipată aceasta nu se știe.',
    here: 'Aici', instead: 'Mai bine pe o masă', good: 'Se potrivește', restart: 'De la început',
    marks: {
      'front-left': 'Pune crucea pe vârful colțului stâng al zidului înalt, lângă aripa joasă.', 'front-tower': 'Acum chiar pe vârful acoperișului turnului.', 'front-right': 'Acum pe vârful colțului drept al zidului înalt.',
      'back-left': 'Pune crucea pe vârful colțului stâng al zidului înalt.', 'back-right': 'Acum pe vârful colțului drept, lângă aripa joasă.', 'back-ledge': 'Acum pe colțul stâng, acolo unde deasupra pietrei începe cărămida.',
    },
    markOf: (n) => `Punctul ${n} din 3`, fingers: 'Sau trage liniile cu un deget, rotește-le cu două și apropie-le sau depărtează-le ciupind.',
    lined: 'Moara stă peste cea adevărată.', poor: 'Cele trei puncte nu se potrivesc cu moara. Încearcă din nou.', moved: 'Mutată. Apasă „Se potrivește” când liniile stau pe moara adevărată.',
    farOff: (far) => `Moara e la ${far} de aici, așa că o punem pe o masă.`, noPlace: 'Nu se știe unde ești, așa că moara merge pe o masă.', found: (far) => `Moara e la ${far} de tine. Așază liniile peste cea adevărată.`,
    geo: { asking: 'Permite paginii să știe unde ești: browserul întreabă o singură dată.', fixing: 'Se caută locul în care ești. Sub cerul liber durează câteva secunde.', turning: 'Se caută nordul: ține telefonul ridicat și rotește-te încet.', walking: 'Se caută nordul: mergi vreo 20 de metri în linie dreaptă, cu telefonul ridicat.' },
    aim: 'Îndreaptă camera spre o masă sau spre podea.', assumed: 'Mută telefonul un pas într-o parte, ca să se afle ce e sub contur.', put: 'Pune moara acolo unde e conturul.', set: 'Moara stă acum pe suprafața găsită sub ea.', waits: 'Mută telefonul un pas într-o parte, ca să se găsească suprafața de sub moară.',
    play: 'Glisează de astăzi până în 1902. Atinge un zid ca să-i afli povestea.', playIn: 'Atinge un utilaj ca să vezi ce face.', gone: 'Îndreaptă camera înapoi spre moară.',
    headset: { aim: 'Îndreaptă un controler spre podea sau spre o masă.', put: 'Apasă trăgaciul ca să pui moara acolo unde e conturul.', play: 'Apasă trăgaciul pe un zid ca să-i afli povestea. Restul e pe panou.', playIn: 'Apasă trăgaciul pe un utilaj ca să vezi ce face.', gone: 'Uită-te înapoi spre moară.' },
    gaze: { aim: 'Privește spre podea sau spre o masă.', put: 'Ciupește ca să pui moara acolo unde e conturul.', play: 'Privește un zid și ciupește ca să-i afli povestea. Restul e pe panou.', playIn: 'Privește un utilaj și ciupește ca să vezi ce face.', gone: 'Uită-te înapoi spre moară.' },
    coaching: { tooFast: 'Mai încet: telefonul se mișcă prea repede.', detail: 'Îndreaptă camera spre ceva cu mai multe detalii, la lumină bună.', slowly: 'Mișcă telefonul încet și privește în jur.', lookBack: 'Îndreaptă camera înapoi spre moară.', depth: 'Mută puțin telefonul într-o parte, cu aceleași lucruri în cadru.', surfaces: 'Îndreaptă-l spre podea sau spre o masă și mută-l puțin într-o parte.', room: 'Camera ta nu e configurată în această cască: configureaz-o, ca să se știe podeaua și mesele.', metres: 'Mișcă telefonul dintr-o parte în alta câteva secunde, ca să măsoare distanțele.' },
    placedSaid: 'Moara stă la locul ei. Glisează de astăzi până în 1902.', openSaid: 'Fațada e deschisă: mașina merge.', shutSaid: 'Fațada e închisă.',
    rows: { on: 'Conturul cade pe', size: 'Mărime', lay: 'Suprapusă peste moara adevărată', sun: 'Soarele', drawing: 'Desen', sounds: 'Sunete' },
    nothing: 'Încă nimic orizontal', guessedFloor: 'O podea presupusă', wall: 'Un perete', onFloor: 'Podeaua', onTable: 'Ceva orizontal', notPlaced: 'Neașezată', guessedSize: 'Ghicită, după cât de departe pare',
    long: (ratio, long) => `1:${ratio}, ${long} lungime`, full: 'Mărimea ei reală', ifHeld: 'dacă telefonul e ținut la 1,4 m de podea',
    byMap: 'După hartă și busolă', byPoints: (off) => `După trei puncte, cu o abatere de cel mult ${off}°`, byHand: 'Cu mâna', notLaid: 'Nu',
    sunUp: (up, way) => `La ${up}° deasupra orizontului, spre ${way}`, sunDown: 'Sub orizont', ways: ['nord', 'nord-est', 'est', 'sud-est', 'sud', 'sud-vest', 'vest', 'nord-vest'],
    fullDetail: 'Toate detaliile', lighter: 'Mai simplu', whole: 'Complet', on: 'Pornite', off: 'Oprite', madeHere: 'Create pe loc, în timp ce se aud', silent: 'Nepornite',
    about: [
      'Moara a fost măsurată după fotografii, o hartă și o imagine aeriană, de autorul paginii, cu o abatere de câteva procente: 21,5 m lungime, 11,7 m lățime, coama la 17,6 m. Nu este un releveu.',
      'Presupuse, fiindcă nu apar în fotografiile folosite: ferestrele parterului de la capătul de nord-vest și cele de jos, din spate, împărțirea geamurilor, tabla vopsită a acoperișului, burlanele și tot ce e înăuntru.',
      'La moară, locația telefonului e corectă cu o abatere de câțiva metri, iar busola de câteva grade, așa că liniile cad lângă zidurile adevărate, nu pe ele. Trei puncte ochite le pun la loc. Soarele e acolo unde stă acum deasupra Chișinăului. Pe masă e o zi din toiul verii.',
    ],
    sources: 'Istoria: Natalia Procop, „Moara cu aburi, un simbol al Chișinăului industrial”, Dialogica 2/2022. Locul morii: © contribuitorii OpenStreetMap.',
    developers: 'Pentru programatori (în engleză)', metres: (v) => (v < 1 ? `${Math.round(v * 100)} cm` : v < 10 ? `${v.toFixed(1).replace('.', ',')} m` : v < 1000 ? `${Math.round(v)} m` : `${Math.round(v / 1000).toLocaleString('ro')} km`),
  },
  ru: {
    title: 'Moara Roșie', under: 'Красная мельница в Кишинёве', language: 'Язык',
    lede: 'Паровая мельница в Кишинёве, сегодня руина. Поставьте её на стол или наложите на настоящие стены на Инзовой горе: проведите от сегодняшнего дня к 1902 году, откройте фасад и дождитесь вечера.',
    note: 'Ещё не проверено ни на телефоне, ни у мельницы. Использует камеру и датчик движения, а местоположение только у мельницы. Ничего не покидает это устройство.',
    where: 'Где вы?', table: 'Где угодно: на столе', site: 'У мельницы, в Кишинёве',
    siteNote: 'Тогда страница спросит, где вы. Если мельница далеко, она встанет на стол.',
    start: 'Включить камеру', startVR: 'Начать в VR', starting: 'Запускается…', all: 'Все демо',
    making: { stone: 'Тешем камень и обжигаем кирпич', then: 'Строим мельницу 1902 года', now: 'Строим сегодняшнюю руину', inside: 'Ставим машину и жернова', light: 'Зажигаем лампы' },
    picture: 'Красная мельница: левая половина как около 1902 года, правая как сегодня',
    state: 'Состояние', time: 'Время там', more: 'Ещё',
    states: { tracking: 'Следит', limited: 'Ищет', lost: 'Потеряно', starting: 'Запуск' },
    place: 'Поставить здесь', smaller: 'Меньше', larger: 'Больше',
    today: 'Сегодня', then: '1902', years: 'От сегодняшнего дня к 1902 году', yearsAt: (share) => (share < 0.02 ? 'Сегодня' : share > 0.98 ? '1902' : `${Math.round(share * 100)}% как в 1902 году`),
    day: 'День', evening: 'Вечер', hours: 'От дня к вечеру', look: 'Внутрь', close: 'Закрыть фасад', story: 'Её история', move: 'Переставить', again: 'Совместить заново',
    next: 'Дальше', shut: 'Закрыть', of: (n, all) => `${n} из ${all}`, invented: 'Это машины паровой мельницы примерно 1900 года. Как была оборудована эта, неизвестно.',
    here: 'Здесь', instead: 'Лучше на стол', good: 'Совпадает', restart: 'Начать заново',
    marks: {
      'front-left': 'Наведите крест на верх левого угла высокой стены, у низкого крыла.', 'front-tower': 'Теперь на самый кончик крыши башни.', 'front-right': 'Теперь на верх правого угла высокой стены.',
      'back-left': 'Наведите крест на верх левого угла высокой стены.', 'back-right': 'Теперь на верх правого угла, у низкого крыла.', 'back-ledge': 'Теперь на левый угол, где над камнем начинается кирпич.',
    },
    markOf: (n) => `Точка ${n} из 3`, fingers: 'Или двигайте линии одним пальцем, поворачивайте двумя, а щипком приближайте и отдаляйте.',
    lined: 'Мельница наложена на настоящую.', poor: 'Эти три точки не подходят к мельнице. Попробуйте ещё раз.', moved: 'Сдвинуто. Нажмите «Совпадает», когда линии лягут на настоящую мельницу.',
    farOff: (far) => `До мельницы ${far}, поэтому ставим её на стол.`, noPlace: 'Неизвестно, где вы, поэтому мельница встанет на стол.', found: (far) => `До мельницы ${far}. Наложите линии на настоящую.`,
    geo: { asking: 'Разрешите странице узнать, где вы: браузер спросит один раз.', fixing: 'Определяем, где вы. Под открытым небом это занимает несколько секунд.', turning: 'Ищем север: держите телефон поднятым и медленно повернитесь.', walking: 'Ищем север: пройдите метров 20 по прямой, держа телефон поднятым.' },
    aim: 'Наведите камеру на стол или на пол.', assumed: 'Сдвиньте телефон на шаг в сторону, чтобы найти, что под контуром.', put: 'Поставьте мельницу туда, где контур.', set: 'Теперь мельница стоит на найденной под ней поверхности.', waits: 'Сдвиньте телефон на шаг в сторону, чтобы найти поверхность под мельницей.',
    play: 'Проведите от сегодняшнего дня к 1902 году. Коснитесь стены, чтобы узнать её историю.', playIn: 'Коснитесь машины, чтобы узнать, что она делает.', gone: 'Наведите камеру обратно на мельницу.',
    headset: { aim: 'Наведите контроллер на пол или на стол.', put: 'Нажмите на курок, чтобы поставить мельницу туда, где контур.', play: 'Нажмите на курок, наведя его на стену, чтобы узнать её историю. Остальное на панели.', playIn: 'Нажмите на курок, наведя его на машину, чтобы узнать, что она делает.', gone: 'Посмотрите обратно на мельницу.' },
    gaze: { aim: 'Посмотрите на пол или на стол.', put: 'Сведите пальцы, чтобы поставить мельницу туда, где контур.', play: 'Посмотрите на стену и сведите пальцы, чтобы узнать её историю. Остальное на панели.', playIn: 'Посмотрите на машину и сведите пальцы, чтобы узнать, что она делает.', gone: 'Посмотрите обратно на мельницу.' },
    coaching: { tooFast: 'Медленнее: телефон движется слишком быстро.', detail: 'Наведите камеру на что-нибудь с деталями, при хорошем свете.', slowly: 'Медленно ведите телефоном вокруг.', lookBack: 'Наведите камеру обратно на мельницу.', depth: 'Сдвиньте телефон немного в сторону, не теряя из виду те же предметы.', surfaces: 'Наведите телефон на пол или стол и сдвиньте его немного в сторону.', room: 'В этом шлеме комната не настроена: настройте её, и пол со столами станут известны.', metres: 'Поводите телефоном из стороны в сторону несколько секунд, чтобы измерить расстояния.' },
    placedSaid: 'Мельница стоит. Проведите от сегодняшнего дня к 1902 году.', openSaid: 'Фасад открыт: машина работает.', shutSaid: 'Фасад закрыт.',
    rows: { on: 'Контур лежит на', size: 'Размер', lay: 'Наложена на настоящую', sun: 'Солнце', drawing: 'Рисунок', sounds: 'Звуки' },
    nothing: 'Пока ничего ровного', guessedFloor: 'Предполагаемый пол', wall: 'Стена', onFloor: 'Пол', onTable: 'Что-то ровное', notPlaced: 'Не поставлена', guessedSize: 'На глаз, по тому, как далеко она кажется',
    long: (ratio, long) => `1:${ratio}, длина ${long}`, full: 'Настоящий размер', ifHeld: 'если телефон держат в 1,4 м над полом',
    byMap: 'По карте и компасу', byPoints: (off) => `По трём точкам, с точностью до ${off}°`, byHand: 'От руки', notLaid: 'Нет',
    sunUp: (up, way) => `${up}° над горизонтом, на ${way}`, sunDown: 'За горизонтом', ways: ['севере', 'северо-востоке', 'востоке', 'юго-востоке', 'юге', 'юго-западе', 'западе', 'северо-западе'],
    fullDetail: 'Все детали', lighter: 'Проще', whole: 'Полный', on: 'Включены', off: 'Выключены', madeHere: 'Создаются на ходу', silent: 'Не начаты',
    about: [
      'Мельницу автор страницы измерил по фотографиям, карте и аэроснимку, с точностью до нескольких процентов: длина 21,5 м, ширина 11,7 м, конёк на высоте 17,6 м. Это не обмерный чертёж.',
      'Предположения, потому что на этих фотографиях их не видно: окна первого этажа с северо-западного торца и нижние сзади, переплёты рам, крашеное железо крыши, водосточные трубы и всё, что внутри.',
      'У мельницы телефон знает своё место с точностью до нескольких метров, а направление до нескольких градусов, поэтому линии ложатся рядом с настоящими стенами, а не на них. Три точки, на которые вы наведёте крест, ставят их на место. Солнце там, где оно сейчас над Кишинёвом. На столе это день в середине лета.',
    ],
    sources: 'История: Наталия Прокоп, «Moara cu aburi, un simbol al Chișinăului industrial», Dialogica 2/2022. Место мельницы: © участники OpenStreetMap.',
    developers: 'Для разработчиков (на английском)', metres: (v) => (v < 1 ? `${Math.round(v * 100)} см` : v < 10 ? `${v.toFixed(1).replace('.', ',')} м` : v < 1000 ? `${Math.round(v)} м` : `${Math.round(v / 1000).toLocaleString('ru')} км`),
  },
};

/** What the shared parts of the page say (photos and video, the made-up room), in the other two languages. */
const SHARED = {
  Photo: ['Foto', 'Фото'], Record: ['Filmează', 'Видео'], Share: ['Trimite', 'Поделиться'], Save: ['Salvează', 'Сохранить'], Close: ['Închide', 'Закрыть'], Video: ['Video', 'Видео'], 'No photo': ['Nicio fotografie', 'Фото нет'], 'No video': ['Niciun video', 'Видео нет'], 'The photo just taken': ['Fotografia făcută acum', 'Только что снятое фото'],
  'No phone to hand? Try it in a made-up room': ['Nu ai telefonul la îndemână? Încearcă într-o cameră imaginară', 'Нет телефона под рукой? Попробуйте в придуманной комнате'], 'Set up the room': ['Configurează camera', 'Настроить комнату'], 'All demos': ['Toate demonstrațiile', 'Все демо'],
};
const STOP = { ro: 'Oprește', ru: 'Стоп' };

/** A shared part's words in a language, or null where they are to be left. */
export function sharedWords(words, language) {
  const at = ['ro', 'ru'].indexOf(language); if (at < 0) return null;
  const plain = words.trim(); if (SHARED[plain]) return SHARED[plain][at];
  const stop = plain.match(/^Stop (\d+:\d+)$/); if (stop) return `${STOP[language]} ${stop[1]}`;
  const video = plain.match(/^Video, (.+)$/); return video ? `${SHARED.Video[at]}, ${video[1]}` : null;
}

/** The language to begin in: the one asked for, the one kept, else the phone's own where the page has it. */
export function firstLanguage(asked, kept, spoken = []) {
  const has = (one) => LANGUAGES.some(([id]) => id === one);
  if (has(asked)) return asked; if (has(kept)) return kept;
  for (const one of spoken) { const id = String(one).slice(0, 2).toLowerCase(); if (has(id)) return id; if (id === 'mo') return 'ro'; }
  return 'en';
}
