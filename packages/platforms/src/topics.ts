import type { TitleType } from "./index";

/** Algo que se pide en una descripción, con las palabras que usó la persona. */
export interface Idea {
  label: string;
  /** Palabras clave de TMDB, que solo existen en inglés. Basta con una. */
  keywords?: string[];
  /** Género, con el nombre que usa Orbit. */
  genre?: string;
  /** País donde se hizo. */
  origin?: string;
}

export interface Description {
  ideas: Idea[];
  /** Lo que no está en el vocabulario. */
  unknown: string[];
  /** Si pide solo películas o solo series. */
  type: TitleType | undefined;
}

/** Formas de decirlo en español: palabras clave de TMDB. */
const topics = `
carro, coche, auto, automovil: car race, street race, sports car, car
carrera de carros, carrera de autos, carrera de coches, carrera, automovilismo, formula 1: car race, street race, formula one (f1)
persecucion: car chase, chase
moto, motocicleta, motociclista: motorcycle, motorcycle gang
camion, camionero: truck driver, truck
avion, piloto, aviacion: airplane, pilot, aviation
tren, ferrocarril: train
barco, navio, crucero: ship, cruise ship
submarino: submarine
bicicleta, ciclismo: bicycle, cycling
robo, atraco, asalto, robar, roba, roban: heist, bank robbery, robbery
ladron: thief, heist
mafia, mafioso, crimen organizado: mafia, organized crime, gangster
pandilla, pandillero: gang, street gang
narco, narcotrafico, narcotraficante, cartel: drug cartel, drug trafficking, drug lord
droga, drogadiccion, adiccion: drugs, drug addiction
asesino, asesinato: murder, murderer, assassin
asesino serial, asesino en serie: serial killer
sicario, asesino a sueldo: hitman, assassin
detective, investigador: detective, investigation, private detective
policia: police, police officer
espia, espionaje, agente secreto: spy, espionage, secret agent
carcel, prision, preso, reclusorio: prison, prisoner
escape, fuga, escapar, escapa, escapan: escape, prison escape
secuestro, secuestrado: kidnapping
venganza, vengarse, venga, vengan: revenge
juicio, abogado, tribunal: courtroom, lawyer, trial
corrupcion: corruption, political corruption
estafa, estafador, fraude: con artist, fraud, scam
hacker, hackeo, ciberseguridad: hacker, computer hacker
guerra, soldado, ejercito, militar: war, soldier, military
segunda guerra mundial: world war ii
primera guerra mundial: world war i
guerra civil espanola: spanish civil war (1936-39), spanish civil war
guerra fria: cold war
vietnam: vietnam war
nazi, holocausto: nazi, holocaust (shoah)
revolucion, rebelion: revolution, rebellion
espacio, espacial, astronauta, galaxia: space, outer space, astronaut, spacecraft
nave espacial: spacecraft, spaceship
extraterrestre, alienigena, alien, ovni, marciano: alien, extraterrestrial, ufo, alien invasion
invasion extraterrestre, invasion alienigena: alien invasion
marte: planet mars
luna: moon, moon landing
robot, androide: robot, android
inteligencia artificial, ia: artificial intelligence (a.i.)
viaje en el tiempo, viajar en el tiempo, viaja en el tiempo, viajan en el tiempo, viajero del tiempo: time travel
bucle temporal: time loop
futuro, futurista: future, near future
distopia, distopico: dystopia
fin del mundo, apocalipsis, postapocaliptico: post-apocalyptic future, apocalypse, end of the world
universo paralelo, multiverso: parallel universe, multiverse
realidad virtual, videojuego: virtual reality, video game
ciberpunk: cyberpunk
superheroe, heroe: superhero
villano, supervillano: supervillain
zombi, zombie, muerto viviente: zombie, zombie apocalypse
vampiro: vampire
hombre lobo: werewolf
fantasma, espiritu, aparicion: ghost, haunting
casa embrujada, casa encantada: haunted house
bruja, brujeria, hechicera: witch, witchcraft
demonio, diablo, posesion, exorcismo: demon, exorcism, demonic possession
monstruo, criatura: monster, creature
kaiju: kaiju, giant monster
dragon: dragon
magia, mago, hechicero: magic, wizard
hada, cuento de hadas: fairy tale, fairy
princesa: princess
rey, reina, realeza: king, queen, royalty
castillo, medieval, edad media, caballero: middle ages (476-1453), knight, medieval, castle
vikingo: viking
pirata: pirate
samurai: samurai
ninja: ninja
yakuza: yakuza
gladiador, imperio romano: gladiator, roman empire
mitologia, dios griego: mythology, greek mythology
egipcio, momia, faraon: mummy, ancient egypt, pharaoh
vaquero, viejo oeste: cowboy, wild west
tesoro, buscar un tesoro: treasure hunt, treasure
dinosaurio: dinosaur
tiburon: shark, shark attack
perro, cachorro: dog
gato: cat
caballo: horse
animal, mascota: animals, pets, talking animal
lobo: wolf
oso: bear
mono, simio, chimpance, gorila: ape, monkey, gorilla
serpiente, vibora: snake
pez, peces, pesca, pescador: fish, fishing, fisherman
insecto, arana: spider, giant insect
mar, oceano: ocean, sea
playa: beach
surf, surfista: surfing
isla: island, deserted island
naufragio, naufrago: shipwreck, castaway
selva, jungla: jungle
bosque: forest
desierto: desert
montana, alpinismo, escalar: mountain, mountain climbing
nieve, invierno: snow, winter
naturaleza: nature
supervivencia, sobrevivir, sobrevive, sobreviven, superviviente: survival
desastre, catastrofe: natural disaster, disaster
terremoto, tsunami, volcan, tornado, huracan: earthquake, tsunami, volcano, tornado, hurricane
accidente de avion, avionazo: plane crash, airplane accident
viaje, viaje en carretera, viaje por carretera, carretera: road trip
boda, casarse, matrimonio: wedding, marriage
divorcio: divorce
amor, enamorarse, enamorado, enamorada, enamora, enamoran: love, falling in love
infidelidad, engano: infidelity, extramarital affair
amistad, amigo: friendship, best friend
familia: family relationships, family
hermano: sibling relationship, brother
padre e hijo: father son relationship
madre e hija: mother daughter relationship
infancia, nino: childhood, child
adolescente, juventud, joven, jovenes: teenager, high school, coming of age
huerfano: orphan
abuelo, abuela, anciano, vejez: elderly, grandfather, old age
escuela, preparatoria, secundaria, bachillerato, colegio: high school, school
universidad, universitario: college, university
maestro, profesor: teacher
doctor, medico, hospital, enfermera: doctor, hospital
enfermedad, cancer: illness, cancer
pandemia, virus, epidemia: pandemic, virus, epidemic
locura, manicomio, psiquiatrico: insanity, mental institution, psychiatric hospital
depresion: depression
sueno, pesadilla: dreams, nightmare
memoria, amnesia: amnesia, memory loss
suicidio: suicide
muerte, duelo, luto: grief, death
dia de muertos: day of the dead
religion, iglesia, cura, sacerdote, monja: religion, priest, nun, catholic church
culto, secta: cult
navidad, navideno, santa claus: christmas, santa claus
halloween: halloween
futbol: football (soccer)
futbol americano: american football
beisbol: baseball
basquetbol, baloncesto, basquet: basketball
box, boxeo, boxeador: boxing, boxer
lucha libre, luchador: wrestling, wrestler, lucha libre
artes marciales, karate, kung fu: martial arts, kung fu, karate
deporte, deportista: sports, athlete
ajedrez: chess
apuesta, casino, poker: gambling, casino, poker
baile, bailar, bailarina, danza: dance, dancer, ballet
cantante, banda, rock: singer, rock band, musician
rap, hip hop: hip-hop, rapper
piano, pianista: pianist, piano
pintor, pintura, arte, artista: painter, artist, art
escritor, libro, novela: writer, author
poeta, poesia: poet, poetry
cine, director de cine, hollywood: filmmaking, hollywood, movie business
periodista, periodismo, reportero: journalist, journalism
moda, modelo: fashion, fashion model
cocina, cocinero, chef, comida, restaurante: cooking, chef, restaurant, food
vino: wine
dinero, rico, millonario: wealth, millionaire, money
pobreza, pobre: poverty
wall street, bolsa de valores, banquero: wall street, stock market
empresa, negocio, emprendedor: entrepreneur, business
politica, politico, presidente, eleccion: politics, president, election
racismo, segregacion: racism, racial segregation
esclavo, esclavitud: slavery, slave
migrante, migracion, inmigrante, frontera: immigrant, immigration, border crossing
lgbt, gay, lesbiana, homosexual: lgbt, gay theme, lesbian
trans, transgenero: transgender
feminismo, mujer fuerte: feminism, strong woman
biografia, biografico, vida real, basada en hechos reales, caso real, historia real, hechos reales: based on true story, biography
basada en un libro, basada en una novela: based on novel or book
juguete, muneca, muneco: toy, doll
payaso: clown, evil clown
circo: circus
tecnologia, internet, redes sociales: technology, internet, social media
cientifico, ciencia, experimento: scientist, experiment
matematicas, genio: mathematician, genius
gemelo: twins
sirena: mermaid
angel: angel
nueva york: new york city
los angeles: los angeles, california
san francisco: san francisco, california
las vegas: las vegas
ciudad de mexico, cdmx: mexico city, mexico
tokio: tokyo, japan
kioto: kyoto, japan
osaka: osaka, japan
seul: seoul, south korea
pekin: beijing, china
shanghai: shanghai, china
londres: london, england
paris: paris, france
roma: rome, italy
venecia: venice, italy
napoles: naples, italy
milan: milan, italy
florencia: florence, italy
berlin: berlin, germany
moscu: moscow, russia
madrid: madrid, spain
barcelona: barcelona, spain
sevilla: seville, spain
lisboa: lisbon, portugal
atenas: athens, greece
estambul: istanbul, turkey
buenos aires: buenos aires, argentina
rio de janeiro, favela: rio de janeiro, favela
la habana: havana, cuba
bogota: bogota, colombia
hong kong: hong kong
medellin: medellín, colombia
miami: miami, florida
chicago: chicago, illinois
boston: boston, massachusetts
texas: texas
hawai: hawaii
alaska: alaska
africa: africa
europa: europe
antartida: antarctica
artico, polo norte: arctic, north pole
himalaya, everest: himalaya mountain range, mount everest
amazonas: amazon rainforest
ciudad: city, big city
pueblo: small town, village
granja, campo, rancho: farm, countryside, ranch
hotel: hotel
`;

const genres = `
accion, action: Acción
animacion, animada, animado, caricatura, dibujos animados, anime, animated, cartoon: Animación
aventura, adventure: Aventura
belica, belico: Bélica
ciencia ficcion, sci-fi, science fiction: Ciencia ficción
comedia, comico, comica, chistosa, chistoso, graciosa, gracioso, risa, reir, divertida, divertido, comedy, comedies, funny: Comedia
crimen, criminal, policiaca, policiaco: Crimen
documental, documentary, documentaries: Documental
drama, dramatica, dramatico, triste, llorar: Drama
infantil, familiar, para ninos, para toda la familia: Familia
fantasia, fantastica: Fantasía
historia, historica, historico, de epoca: Historia
misterio, mystery, mysteries: Misterio
musica, musical, concierto: Música
romance, romantica, romantico, romantic: Romance
suspenso, suspense, thriller: Suspenso
terror, miedo, horror: Terror
western: Western
`;

const origins = `
japonesa, japones: JP
coreana, coreano: KR
china, chino: CN
india, indio, hindu, bollywood: IN
mexicana, mexicano: MX
espanola, espanol: ES
argentina, argentino: AR
colombiana, colombiano: CO
chilena, chileno: CL
brasilena, brasileno: BR
francesa, frances: FR
italiana, italiano: IT
alemana, aleman: DE
britanica, britanico, inglesa, ingles: GB
rusa, ruso: RU
turca, turco: TR
sueca, sueco: SE
danesa, danes: DK
noruega, noruego: NO
estadounidense, gringa, gringo: US
`;

/** En portugués, lo que se escribe distinto: su equivalente en español. */
const portuguese = `
corrida: carrera
corrida de carros: carrera de carros
perseguicao: persecucion
aviao: avion
trem: tren
caminhao: camion
roubo, assalto: robo
ladrao: ladron
assassino: asesino
assassino em serie: asesino en serie
espiao, espioes: espia
prisao, cadeia: carcel
sequestro: secuestro
vinganca: venganza
exercito: ejercito
segunda guerra: segunda guerra mundial
espaco: espacio
viagem no tempo: viaje en el tiempo
viagem: viaje
fim do mundo: fin del mundo
heroi, super-heroi, super-herois: superheroe
zumbi: zombi
lobisomem: hombre lobo
bruxa: bruja
dragao: dragon
magia, feiticeiro: magia
idade media: edad media
tubarao: tiburon
cachorro, cao, caes: perro
cavalo: caballo
ilha: isla
floresta: bosque
neve: nieve
praia: playa
sobrevivencia: supervivencia
casamento: boda
amizade: amistad
irmao, irma: hermano
crianca: nino
escola: escuela
professor: profesor
morte: muerte
igreja: iglesia
natal: navidad
futebol: futbol
danca: baile
musico: cantante
cozinha, cozinheiro: cocina
dinheiro: dinero
fatos reais, baseado em fatos reais: basada en hechos reales
toquio: tokio
nova york, nova iorque: nueva york
cidade: ciudad
fazenda: granja
acao: accion
animacao, desenho animado: animacion
ficcao cientifica: ciencia ficcion
engracado: comedia
documentario: documental
romantico: romance
japones: japonesa
coreano: coreana
`;

/** Países que son tema de una historia: su nombre en inglés lo da el sistema. */
const countries =
  "AF AR AU AT BE BO BR CA CL CN CO CR CU DE DK DO EC EG ES FI FR GB GR GT HU IE IL IN IQ IR IS IT JM JP KE KP KR MA MX NG NL NO NZ PE PH PK PL PR PT RO RU SA SE SV TH TR UA US UY VE VN ZA".split(
    " ",
  );

const types: Record<string, TitleType> = { pelicula: "movie", peli: "movie", serie: "series", movie: "movie", film: "movie", filme: "movie" };

const empty = new Set(
  `a al algo alguna alguno como con cosas cual cuyo de del donde e el ella en entre es esa ese esta
  este estan gente gusta hacen hay la las lo los mas me mi muy no o para persona personas por
  protagonista que quiero quien relacionada relacionado salen sale se ser si sin sobre su sus tema
  tenga tengan tiene tienen trata traten tipo tu un una uno ver va van y ya buena bueno mejor mundo
  ocurre pasa quieren titulo historia vive viven
  mujer mujeres hombre hombres chica chico chicas chicos woman man women men girl boy people
  about and in of on the to where who with
  com em dos das na nas nos num numa os uma umas que`
    .split(/\s+/)
    .map((word) => word.trim()),
);

export const plainWord = (word: string) =>
  word.toLowerCase().normalize("NFD").replace(/\p{Mn}/gu, "");

/** Quita el plural: «carros» y «carro» son lo mismo, y «camiones» y «camión». */
const singular = (word: string) =>
  word.length > 4 && /[^aeiou]es$/.test(word)
    ? [word.slice(0, -2), word.slice(0, -1)]
    : word.length > 3 && word.endsWith("s")
      ? [word.slice(0, -1)]
      : [];

const vocabulary = new Map<string, Omit<Idea, "label">>();

function learn(lines: string, idea: (meaning: string) => Omit<Idea, "label">) {
  for (const line of lines.trim().split("\n")) {
    const [words, meaning] = line.split(": ") as [string, string];
    for (const word of words.split(", ")) vocabulary.set(word, idea(meaning));
  }
}

const inSpanish = new Intl.DisplayNames("es", { type: "region" });
const inPortuguese = new Intl.DisplayNames("pt", { type: "region" });
const inEnglish = new Intl.DisplayNames("en", { type: "region" });
for (const code of countries) {
  const keywords = [plainWord(inEnglish.of(code)!)];
  for (const names of [inSpanish, inPortuguese]) {
    vocabulary.set(plainWord(names.of(code)!), { keywords });
  }
}
learn(origins, (origin) => ({ origin }));
learn(genres, (genre) => ({ genre }));
learn(topics, (keywords) => ({ keywords: splitKeywords(keywords) }));

// En inglés también se puede: las palabras clave ya lo están, sin su país ni aclaración.
// Significan todo su grupo; si están en varios, el que empieza con ellas.
const groups = [...vocabulary.values()].flatMap(({ keywords }) => (keywords ? [keywords] : []));
for (const words of [groups.map((group) => group.slice(0, 1)), groups]) {
  words.forEach((some, index) => {
    for (const keyword of some) {
      const word = plainWord(keyword).replace(/,.*| \(.*/, "");
      if (!vocabulary.has(word)) vocabulary.set(word, { keywords: groups[index]! });
    }
  });
}

for (const line of portuguese.trim().split("\n")) {
  const [words, spanish] = line.split(": ") as [string, string];
  const meaning = vocabulary.get(spanish)!;
  // «robo» ya significa otra cosa en español.
  for (const word of words.split(", ")) {
    if (!vocabulary.has(word)) vocabulary.set(word, meaning);
  }
}

/** «tokyo, japan» es una sola palabra clave: la coma separa la ciudad de su país. */
function splitKeywords(text: string): string[] {
  const places = /^(.+), (japan|south korea|china|england|france|italy|germany|russia|spain|portugal|greece|turkey|argentina|cuba|colombia|mexico|california|florida|illinois|massachusetts)$/;
  return places.test(text) ? [text] : text.split(", ");
}

/** Cuántas palabras seguidas puede tener lo que se busca en el vocabulario. */
const LONGEST = 5;

function meaningOf(words: string[]): Omit<Idea, "label"> | undefined {
  const exact = vocabulary.get(words.join(" "));
  if (exact) return exact;
  // El plural puede ir en la primera palabra o en todas: «carreras de carros».
  const each = words.map((word) => [word, ...singular(word)]);
  const forms = each.reduce<string[]>(
    (all, options) =>
      all.length === 0
        ? options
        : all.flatMap((start) => options.map((option) => `${start} ${option}`)),
    [],
  );
  return forms.map((form) => vocabulary.get(form)).find((it) => it);
}

/** Separa una descripción en ideas que se pueden buscar. No sale de la computadora. */
export function understand(text: string): Description {
  const words = text.match(/[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*/gu) ?? [];
  const plain = words.map(plainWord);
  const ideas: Idea[] = [];
  const unknown: string[] = [];
  let type: TitleType | undefined;
  for (let start = 0; start < words.length; ) {
    let size = Math.min(LONGEST, words.length - start);
    let meaning: Omit<Idea, "label"> | undefined;
    for (; size > 0; size -= 1) {
      meaning = meaningOf(plain.slice(start, start + size));
      if (meaning) break;
    }
    const word = plain[start]!;
    if (meaning) {
      const label = words.slice(start, start + size).join(" ");
      if (!ideas.some((it) => plainWord(it.label) === plainWord(label))) {
        ideas.push({ label, ...meaning });
      }
    } else {
      const wanted = types[word] ?? singular(word).map((it) => types[it]).find((it) => it);
      if (wanted) type = wanted;
      else if (!empty.has(word)) unknown.push(words[start]!);
    }
    start += Math.max(size, 1);
  }
  return { ideas, unknown, type };
}
