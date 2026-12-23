/**
 * Offline baseline League of Legends game data catalog for RiftLink:
 * - 170 champions with accurate numeric IDs, DDragon keys, titles, roles, and tags
 * - Core Summoner Spells with exact DDragon image filenames, cooldowns, and valid modes
 * - All 5 Runes Reforged trees (Keystones + 3 minor rows) with authentic perk IDs & icon paths
 * - Stat Shards metadata with exact CommunityDragon icon mappings
 */

export type ChampionRole = "TOP" | "JUNGLE" | "MIDDLE" | "BOTTOM" | "UTILITY";

export interface ChampionMetadata {
  id: number;
  key: string;
  name: string;
  title: string;
  roles: Array<"TOP" | "JUNGLE" | "MIDDLE" | "BOTTOM" | "UTILITY">;
  tags: string[];
}

export interface SummonerSpellMetadata {
  id: number;
  key: string;
  name: string;
  description: string;
  imageFile: string;
  cooldown: number;
  modes: string[];
}

export interface RuneMetadata {
  id: number;
  key: string;
  name: string;
  icon: string;
  shortDesc: string;
  longDesc?: string;
}

export interface RuneSlotMetadata {
  runes: RuneMetadata[];
}

export interface RuneTreeMetadata {
  id: number;
  key: string;
  name: string;
  icon: string;
  slots: RuneSlotMetadata[];
}

export interface StatShardMetadata {
  id: number;
  key: string;
  name: string;
  shortDesc: string;
  cdragonIconFile: string;
  ddragonIconFile: string;
}

/**
 * Comprehensive baseline catalog of 170 League of Legends champions
 * with exact Riot numeric IDs, DDragon keys, and primary/secondary lane roles.
 */
export const DEFAULT_CHAMPIONS: ChampionMetadata[] = [
  { id: 266, key: "Aatrox", name: "Aatrox", title: "the Darkin Blade", roles: ["TOP"], tags: ["Fighter"] },
  { id: 103, key: "Ahri", name: "Ahri", title: "the Nine-Tailed Fox", roles: ["MIDDLE"], tags: ["Mage", "Assassin"] },
  { id: 84, key: "Akali", name: "Akali", title: "the Rogue Assassin", roles: ["MIDDLE", "TOP"], tags: ["Assassin"] },
  { id: 166, key: "Akshan", name: "Akshan", title: "the Rogue Sentinel", roles: ["MIDDLE", "TOP"], tags: ["Marksman", "Assassin"] },
  { id: 12, key: "Alistar", name: "Alistar", title: "the Minotaur", roles: ["UTILITY"], tags: ["Tank", "Support"] },
  { id: 799, key: "Ambessa", name: "Ambessa", title: "Matriarch of War", roles: ["TOP", "JUNGLE"], tags: ["Fighter", "Assassin"] },
  { id: 32, key: "Amumu", name: "Amumu", title: "the Sad Mummy", roles: ["JUNGLE", "UTILITY"], tags: ["Tank", "Support"] },
  { id: 34, key: "Anivia", name: "Anivia", title: "the Cryophoenix", roles: ["MIDDLE"], tags: ["Mage"] },
  { id: 1, key: "Annie", name: "Annie", title: "the Dark Child", roles: ["MIDDLE", "UTILITY"], tags: ["Mage", "Support"] },
  { id: 523, key: "Aphelios", name: "Aphelios", title: "the Weapon of the Faithful", roles: ["BOTTOM"], tags: ["Marksman"] },
  { id: 22, key: "Ashe", name: "Ashe", title: "the Frost Archer", roles: ["BOTTOM", "UTILITY"], tags: ["Marksman", "Support"] },
  { id: 136, key: "AurelionSol", name: "Aurelion Sol", title: "The Star Forger", roles: ["MIDDLE"], tags: ["Mage"] },
  { id: 893, key: "Aurora", name: "Aurora", title: "the Witch Between Worlds", roles: ["MIDDLE", "TOP"], tags: ["Mage", "Assassin"] },
  { id: 268, key: "Azir", name: "Azir", title: "the Emperor of the Sands", roles: ["MIDDLE"], tags: ["Mage", "Marksman"] },
  { id: 432, key: "Bard", name: "Bard", title: "the Wandering Caretaker", roles: ["UTILITY"], tags: ["Support", "Mage"] },
  { id: 200, key: "Belveth", name: "Bel'Veth", title: "the Empress of the Void", roles: ["JUNGLE"], tags: ["Fighter"] },
  { id: 53, key: "Blitzcrank", name: "Blitzcrank", title: "the Great Steam Golem", roles: ["UTILITY"], tags: ["Tank", "Support"] },
  { id: 63, key: "Brand", name: "Brand", title: "the Burning Vengeance", roles: ["UTILITY", "JUNGLE", "MIDDLE"], tags: ["Mage", "Support"] },
  { id: 201, key: "Braum", name: "Braum", title: "the Heart of the Freljord", roles: ["UTILITY"], tags: ["Tank", "Support"] },
  { id: 233, key: "Briar", name: "Briar", title: "the Restrained Hunger", roles: ["JUNGLE"], tags: ["Fighter", "Assassin"] },
  { id: 51, key: "Caitlyn", name: "Caitlyn", title: "the Sheriff of Piltover", roles: ["BOTTOM"], tags: ["Marksman"] },
  { id: 164, key: "Camille", name: "Camille", title: "the Steel Shadow", roles: ["TOP", "UTILITY"], tags: ["Fighter", "Assassin"] },
  { id: 69, key: "Cassiopeia", name: "Cassiopeia", title: "the Serpent's Embrace", roles: ["MIDDLE", "TOP"], tags: ["Mage"] },
  { id: 31, key: "Chogath", name: "Cho'Gath", title: "the Terror of the Void", roles: ["TOP", "MIDDLE"], tags: ["Tank", "Mage"] },
  { id: 42, key: "Corki", name: "Corki", title: "the Daring Bombardier", roles: ["BOTTOM", "MIDDLE"], tags: ["Marksman", "Mage"] },
  { id: 122, key: "Darius", name: "Darius", title: "the Hand of Noxus", roles: ["TOP"], tags: ["Fighter", "Tank"] },
  { id: 131, key: "Diana", name: "Diana", title: "Scorn of the Moon", roles: ["JUNGLE", "MIDDLE"], tags: ["Fighter", "Assassin"] },
  { id: 119, key: "Draven", name: "Draven", title: "the Glorious Executioner", roles: ["BOTTOM"], tags: ["Marksman"] },
  { id: 36, key: "DrMundo", name: "Dr. Mundo", title: "the Madman of Zaun", roles: ["TOP", "JUNGLE"], tags: ["Tank", "Fighter"] },
  { id: 245, key: "Ekko", name: "Ekko", title: "the Boy Who Shattered Time", roles: ["JUNGLE", "MIDDLE"], tags: ["Assassin", "Mage"] },
  { id: 60, key: "Elise", name: "Elise", title: "the Spider Queen", roles: ["JUNGLE", "UTILITY"], tags: ["Assassin", "Mage"] },
  { id: 28, key: "Evelynn", name: "Evelynn", title: "Agony's Embrace", roles: ["JUNGLE"], tags: ["Assassin", "Mage"] },
  { id: 81, key: "Ezreal", name: "Ezreal", title: "the Prodigal Explorer", roles: ["BOTTOM"], tags: ["Marksman", "Mage"] },
  { id: 9, key: "Fiddlesticks", name: "Fiddlesticks", title: "the Ancient Fear", roles: ["JUNGLE", "UTILITY"], tags: ["Mage", "Support"] },
  { id: 114, key: "Fiora", name: "Fiora", title: "the Grand Duelist", roles: ["TOP"], tags: ["Fighter", "Assassin"] },
  { id: 105, key: "Fizz", name: "Fizz", title: "the Tidal Trickster", roles: ["MIDDLE"], tags: ["Assassin", "Fighter"] },
  { id: 3, key: "Galio", name: "Galio", title: "the Colossus", roles: ["MIDDLE", "UTILITY"], tags: ["Tank", "Mage"] },
  { id: 41, key: "Gangplank", name: "Gangplank", title: "the Saltwater Scourge", roles: ["TOP"], tags: ["Fighter"] },
  { id: 86, key: "Garen", name: "Garen", title: "The Might of Demacia", roles: ["TOP", "MIDDLE"], tags: ["Fighter", "Tank"] },
  { id: 150, key: "Gnar", name: "Gnar", title: "the Missing Link", roles: ["TOP"], tags: ["Fighter", "Tank"] },
  { id: 79, key: "Gragas", name: "Gragas", title: "the Rabble Rouser", roles: ["TOP", "JUNGLE", "MIDDLE"], tags: ["Fighter", "Mage"] },
  { id: 104, key: "Graves", name: "Graves", title: "the Outlaw", roles: ["JUNGLE"], tags: ["Marksman"] },
  { id: 887, key: "Gwen", name: "Gwen", title: "The Hallowed Seamstress", roles: ["TOP", "JUNGLE"], tags: ["Fighter"] },
  { id: 120, key: "Hecarim", name: "Hecarim", title: "the Shadow of War", roles: ["JUNGLE"], tags: ["Fighter", "Tank"] },
  { id: 74, key: "Heimerdinger", name: "Heimerdinger", title: "the Revered Inventor", roles: ["TOP", "MIDDLE", "UTILITY"], tags: ["Mage", "Support"] },
  { id: 910, key: "Hwei", name: "Hwei", title: "the Visionary", roles: ["MIDDLE", "UTILITY", "BOTTOM"], tags: ["Mage", "Support"] },
  { id: 420, key: "Illaoi", name: "Illaoi", title: "the Kraken Priestess", roles: ["TOP"], tags: ["Fighter", "Tank"] },
  { id: 39, key: "Irelia", name: "Irelia", title: "the Blade Dancer", roles: ["TOP", "MIDDLE"], tags: ["Fighter", "Assassin"] },
  { id: 427, key: "Ivern", name: "Ivern", title: "the Green Father", roles: ["JUNGLE"], tags: ["Support", "Mage"] },
  { id: 40, key: "Janna", name: "Janna", title: "the Storm's Fury", roles: ["UTILITY"], tags: ["Support", "Mage"] },
  { id: 59, key: "JarvanIV", name: "Jarvan IV", title: "the Exemplar of Demacia", roles: ["JUNGLE"], tags: ["Fighter", "Tank"] },
  { id: 24, key: "Jax", name: "Jax", title: "Grandmaster at Arms", roles: ["TOP", "JUNGLE"], tags: ["Fighter"] },
  { id: 126, key: "Jayce", name: "Jayce", title: "the Defender of Tomorrow", roles: ["TOP", "MIDDLE"], tags: ["Fighter", "Marksman"] },
  { id: 202, key: "Jhin", name: "Jhin", title: "the Virtuoso", roles: ["BOTTOM"], tags: ["Marksman", "Mage"] },
  { id: 222, key: "Jinx", name: "Jinx", title: "the Loose Cannon", roles: ["BOTTOM"], tags: ["Marksman"] },
  { id: 145, key: "Kaisa", name: "Kai'Sa", title: "Daughter of the Void", roles: ["BOTTOM"], tags: ["Marksman", "Mage"] },
  { id: 429, key: "Kalista", name: "Kalista", title: "the Spear of Vengeance", roles: ["BOTTOM"], tags: ["Marksman"] },
  { id: 43, key: "Karma", name: "Karma", title: "the Enlightened One", roles: ["UTILITY", "MIDDLE", "TOP"], tags: ["Mage", "Support"] },
  { id: 30, key: "Karthus", name: "Karthus", title: "the Deathsinger", roles: ["JUNGLE", "BOTTOM"], tags: ["Mage"] },
  { id: 38, key: "Kassadin", name: "Kassadin", title: "the Void Walker", roles: ["MIDDLE"], tags: ["Assassin", "Mage"] },
  { id: 55, key: "Katarina", name: "Katarina", title: "the Sinister Blade", roles: ["MIDDLE"], tags: ["Assassin", "Mage"] },
  { id: 10, key: "Kayle", name: "Kayle", title: "the Righteous", roles: ["TOP", "MIDDLE"], tags: ["Mage", "Marksman"] },
  { id: 141, key: "Kayn", name: "Kayn", title: "the Shadow Reaper", roles: ["JUNGLE"], tags: ["Fighter", "Assassin"] },
  { id: 85, key: "Kennen", name: "Kennen", title: "the Heart of the Tempest", roles: ["TOP", "MIDDLE"], tags: ["Mage"] },
  { id: 121, key: "Khazix", name: "Kha'Zix", title: "the Voidreaver", roles: ["JUNGLE"], tags: ["Assassin"] },
  { id: 203, key: "Kindred", name: "Kindred", title: "The Eternal Hunters", roles: ["JUNGLE"], tags: ["Marksman"] },
  { id: 240, key: "Kled", name: "Kled", title: "the Cantankerous Cavalier", roles: ["TOP"], tags: ["Fighter"] },
  { id: 96, key: "KogMaw", name: "Kog'Maw", title: "the Mouth of the Abyss", roles: ["BOTTOM"], tags: ["Marksman", "Mage"] },
  { id: 897, key: "KSante", name: "K'Sante", title: "the Pride of Nazumah", roles: ["TOP"], tags: ["Tank", "Fighter"] },
  { id: 7, key: "Leblanc", name: "LeBlanc", title: "the Deceiver", roles: ["MIDDLE", "UTILITY"], tags: ["Assassin", "Mage"] },
  { id: 64, key: "LeeSin", name: "Lee Sin", title: "the Blind Monk", roles: ["JUNGLE"], tags: ["Fighter", "Assassin"] },
  { id: 89, key: "Leona", name: "Leona", title: "the Radiant Dawn", roles: ["UTILITY"], tags: ["Tank", "Support"] },
  { id: 876, key: "Lillia", name: "Lillia", title: "the Bashful Bloom", roles: ["JUNGLE"], tags: ["Fighter", "Mage"] },
  { id: 127, key: "Lissandra", name: "Lissandra", title: "the Ice Witch", roles: ["MIDDLE"], tags: ["Mage"] },
  { id: 236, key: "Lucian", name: "Lucian", title: "the Purifier", roles: ["BOTTOM", "MIDDLE"], tags: ["Marksman", "Assassin"] },
  { id: 117, key: "Lulu", name: "Lulu", title: "the Fae Sorceress", roles: ["UTILITY"], tags: ["Support", "Mage"] },
  { id: 99, key: "Lux", name: "Lux", title: "the Lady of Luminosity", roles: ["UTILITY", "MIDDLE"], tags: ["Mage", "Support"] },
  { id: 54, key: "Malphite", name: "Malphite", title: "Shard of the Monolith", roles: ["TOP", "MIDDLE", "UTILITY"], tags: ["Tank", "Mage"] },
  { id: 90, key: "Malzahar", name: "Malzahar", title: "the Prophet of the Void", roles: ["MIDDLE"], tags: ["Mage"] },
  { id: 57, key: "Maokai", name: "Maokai", title: "the Twisted Treant", roles: ["UTILITY", "JUNGLE", "TOP"], tags: ["Tank", "Support"] },
  { id: 11, key: "MasterYi", name: "Master Yi", title: "the Wuju Bladesman", roles: ["JUNGLE"], tags: ["Assassin", "Fighter"] },
  { id: 800, key: "Mel", name: "Mel", title: "the Soul's Reflection", roles: ["MIDDLE", "UTILITY"], tags: ["Mage", "Support"] },
  { id: 902, key: "Milio", name: "Milio", title: "The Gentle Flame", roles: ["UTILITY"], tags: ["Support", "Mage"] },
  { id: 21, key: "MissFortune", name: "Miss Fortune", title: "the Bounty Hunter", roles: ["BOTTOM"], tags: ["Marksman", "Mage"] },
  { id: 62, key: "MonkeyKing", name: "Wukong", title: "the Monkey King", roles: ["JUNGLE", "TOP"], tags: ["Fighter", "Tank"] },
  { id: 82, key: "Mordekaiser", name: "Mordekaiser", title: "the Iron Revenant", roles: ["TOP", "JUNGLE"], tags: ["Fighter", "Mage"] },
  { id: 25, key: "Morgana", name: "Morgana", title: "the Fallen", roles: ["UTILITY", "MIDDLE", "JUNGLE"], tags: ["Support", "Mage"] },
  { id: 950, key: "Naafiri", name: "Naafiri", title: "the Hound of a Hundred Bites", roles: ["MIDDLE", "JUNGLE"], tags: ["Assassin", "Fighter"] },
  { id: 267, key: "Nami", name: "Nami", title: "the Tidecaller", roles: ["UTILITY"], tags: ["Support", "Mage"] },
  { id: 75, key: "Nasus", name: "Nasus", title: "the Curator of the Sands", roles: ["TOP", "MIDDLE"], tags: ["Fighter", "Tank"] },
  { id: 111, key: "Nautilus", name: "Nautilus", title: "the Titan of the Depths", roles: ["UTILITY"], tags: ["Tank", "Support"] },
  { id: 518, key: "Neeko", name: "Neeko", title: "the Curious Chameleon", roles: ["UTILITY", "MIDDLE"], tags: ["Mage", "Support"] },
  { id: 76, key: "Nidalee", name: "Nidalee", title: "the Bestial Huntress", roles: ["JUNGLE"], tags: ["Assassin", "Mage"] },
  { id: 895, key: "Nilah", name: "Nilah", title: "the Joy Unbound", roles: ["BOTTOM"], tags: ["Fighter", "Assassin"] },
  { id: 56, key: "Nocturne", name: "Nocturne", title: "the Eternal Nightmare", roles: ["JUNGLE"], tags: ["Fighter", "Assassin"] },
  { id: 20, key: "Nunu", name: "Nunu & Willump", title: "the Boy and His Yeti", roles: ["JUNGLE"], tags: ["Tank", "Mage"] },
  { id: 2, key: "Olaf", name: "Olaf", title: "the Berserker", roles: ["TOP", "JUNGLE"], tags: ["Fighter", "Tank"] },
  { id: 61, key: "Orianna", name: "Orianna", title: "the Lady of Clockwork", roles: ["MIDDLE"], tags: ["Mage", "Support"] },
  { id: 516, key: "Ornn", name: "Ornn", title: "The Fire below the Mountain", roles: ["TOP"], tags: ["Tank"] },
  { id: 80, key: "Pantheon", name: "Pantheon", title: "the Unbreakable Spear", roles: ["UTILITY", "TOP", "JUNGLE", "MIDDLE"], tags: ["Fighter", "Assassin"] },
  { id: 78, key: "Poppy", name: "Poppy", title: "Keeper of the Hammer", roles: ["UTILITY", "TOP", "JUNGLE"], tags: ["Tank", "Fighter"] },
  { id: 555, key: "Pyke", name: "Pyke", title: "the Bloodharbor Ripper", roles: ["UTILITY"], tags: ["Support", "Assassin"] },
  { id: 246, key: "Qiyana", name: "Qiyana", title: "Empress of the Elements", roles: ["MIDDLE", "JUNGLE"], tags: ["Assassin"] },
  { id: 133, key: "Quinn", name: "Quinn", title: "Demacia's Wings", roles: ["TOP"], tags: ["Marksman", "Assassin"] },
  { id: 497, key: "Rakan", name: "Rakan", title: "The Charmer", roles: ["UTILITY"], tags: ["Support"] },
  { id: 33, key: "Rammus", name: "Rammus", title: "the Armordillo", roles: ["JUNGLE"], tags: ["Tank"] },
  { id: 421, key: "RekSai", name: "Rek'Sai", title: "the Void Burrower", roles: ["JUNGLE", "TOP"], tags: ["Fighter", "Tank"] },
  { id: 526, key: "Rell", name: "Rell", title: "the Iron Maiden", roles: ["UTILITY"], tags: ["Tank", "Support"] },
  { id: 888, key: "Renata", name: "Renata Glasc", title: "the Chem-Baroness", roles: ["UTILITY"], tags: ["Support", "Mage"] },
  { id: 58, key: "Renekton", name: "Renekton", title: "the Butcher of the Sands", roles: ["TOP"], tags: ["Fighter", "Tank"] },
  { id: 107, key: "Rengar", name: "Rengar", title: "the Pridestalker", roles: ["JUNGLE", "TOP"], tags: ["Assassin", "Fighter"] },
  { id: 92, key: "Riven", name: "Riven", title: "the Exile", roles: ["TOP"], tags: ["Fighter", "Assassin"] },
  { id: 68, key: "Rumble", name: "Rumble", title: "the Mechanized Menace", roles: ["TOP", "MIDDLE"], tags: ["Fighter", "Mage"] },
  { id: 13, key: "Ryze", name: "Ryze", title: "the Rune Mage", roles: ["MIDDLE", "TOP"], tags: ["Mage"] },
  { id: 360, key: "Samira", name: "Samira", title: "the Desert Rose", roles: ["BOTTOM"], tags: ["Marksman", "Assassin"] },
  { id: 113, key: "Sejuani", name: "Sejuani", title: "Fury of the North", roles: ["JUNGLE", "TOP"], tags: ["Tank"] },
  { id: 235, key: "Senna", name: "Senna", title: "the Redeemer", roles: ["UTILITY", "BOTTOM"], tags: ["Support", "Marksman"] },
  { id: 147, key: "Seraphine", name: "Seraphine", title: "the Starry-Eyed Songstress", roles: ["UTILITY", "BOTTOM", "MIDDLE"], tags: ["Support", "Mage"] },
  { id: 875, key: "Sett", name: "Sett", title: "the Boss", roles: ["TOP", "UTILITY"], tags: ["Fighter", "Tank"] },
  { id: 35, key: "Shaco", name: "Shaco", title: "the Demon Jester", roles: ["JUNGLE", "UTILITY"], tags: ["Assassin"] },
  { id: 98, key: "Shen", name: "Shen", title: "the Eye of Twilight", roles: ["TOP", "UTILITY"], tags: ["Tank"] },
  { id: 102, key: "Shyvana", name: "Shyvana", title: "the Half-Dragon", roles: ["JUNGLE"], tags: ["Fighter", "Mage"] },
  { id: 27, key: "Singed", name: "Singed", title: "the Mad Chemist", roles: ["TOP"], tags: ["Tank", "Mage"] },
  { id: 14, key: "Sion", name: "Sion", title: "The Undead Juggernaut", roles: ["TOP"], tags: ["Tank", "Fighter"] },
  { id: 15, key: "Sivir", name: "Sivir", title: "the Battle Mistress", roles: ["BOTTOM"], tags: ["Marksman"] },
  { id: 72, key: "Skarner", name: "Skarner", title: "the Primordial Sovereign", roles: ["JUNGLE", "TOP"], tags: ["Tank", "Fighter"] },
  { id: 901, key: "Smolder", name: "Smolder", title: "the Fiery Fledgling", roles: ["BOTTOM", "MIDDLE", "TOP"], tags: ["Marksman", "Mage"] },
  { id: 37, key: "Sona", name: "Sona", title: "Maven of the Strings", roles: ["UTILITY"], tags: ["Support", "Mage"] },
  { id: 16, key: "Soraka", name: "Soraka", title: "the Starchild", roles: ["UTILITY"], tags: ["Support", "Mage"] },
  { id: 50, key: "Swain", name: "Swain", title: "the Noxian Grand General", roles: ["UTILITY", "MIDDLE", "BOTTOM"], tags: ["Mage", "Support"] },
  { id: 517, key: "Sylas", name: "Sylas", title: "the Unshackled", roles: ["MIDDLE", "JUNGLE", "UTILITY"], tags: ["Mage", "Assassin"] },
  { id: 134, key: "Syndra", name: "Syndra", title: "the Dark Sovereign", roles: ["MIDDLE"], tags: ["Mage"] },
  { id: 223, key: "TahmKench", name: "Tahm Kench", title: "The River King", roles: ["TOP", "UTILITY"], tags: ["Tank", "Support"] },
  { id: 163, key: "Taliyah", name: "Taliyah", title: "the Stoneweaver", roles: ["JUNGLE", "MIDDLE"], tags: ["Mage", "Support"] },
  { id: 91, key: "Talon", name: "Talon", title: "the Blade's Shadow", roles: ["JUNGLE", "MIDDLE"], tags: ["Assassin"] },
  { id: 44, key: "Taric", name: "Taric", title: "the Shield of Valoran", roles: ["UTILITY"], tags: ["Support", "Tank"] },
  { id: 17, key: "Teemo", name: "Teemo", title: "the Swift Scout", roles: ["TOP", "JUNGLE", "UTILITY"], tags: ["Marksman", "Mage"] },
  { id: 412, key: "Thresh", name: "Thresh", title: "the Chain Warden", roles: ["UTILITY"], tags: ["Support", "Tank"] },
  { id: 18, key: "Tristana", name: "Tristana", title: "the Yordle Gunner", roles: ["BOTTOM", "MIDDLE"], tags: ["Marksman", "Assassin"] },
  { id: 48, key: "Trundle", name: "Trundle", title: "the Troll King", roles: ["TOP", "JUNGLE"], tags: ["Fighter", "Tank"] },
  { id: 23, key: "Tryndamere", name: "Tryndamere", title: "the Barbarian King", roles: ["TOP"], tags: ["Fighter", "Assassin"] },
  { id: 4, key: "TwistedFate", name: "Twisted Fate", title: "the Card Master", roles: ["MIDDLE", "TOP"], tags: ["Mage", "Marksman"] },
  { id: 29, key: "Twitch", name: "Twitch", title: "the Plague Rat", roles: ["BOTTOM", "UTILITY"], tags: ["Marksman", "Assassin"] },
  { id: 77, key: "Udyr", name: "Udyr", title: "the Spirit Walker", roles: ["JUNGLE", "TOP"], tags: ["Fighter", "Tank"] },
  { id: 6, key: "Urgot", name: "Urgot", title: "the Dreadnought", roles: ["TOP"], tags: ["Fighter", "Tank"] },
  { id: 110, key: "Varus", name: "Varus", title: "the Arrow of Retribution", roles: ["BOTTOM", "TOP"], tags: ["Marksman", "Mage"] },
  { id: 67, key: "Vayne", name: "Vayne", title: "the Night Hunter", roles: ["BOTTOM", "TOP"], tags: ["Marksman", "Assassin"] },
  { id: 45, key: "Veigar", name: "Veigar", title: "the Tiny Master of Evil", roles: ["MIDDLE", "BOTTOM", "UTILITY"], tags: ["Mage"] },
  { id: 161, key: "Velkoz", name: "Vel'Koz", title: "the Eye of the Void", roles: ["UTILITY", "MIDDLE"], tags: ["Mage", "Support"] },
  { id: 711, key: "Vex", name: "Vex", title: "the Gloomist", roles: ["MIDDLE"], tags: ["Mage"] },
  { id: 254, key: "Vi", name: "Vi", title: "the Piltover Enforcer", roles: ["JUNGLE"], tags: ["Fighter", "Assassin"] },
  { id: 234, key: "Viego", name: "Viego", title: "The Ruined King", roles: ["JUNGLE"], tags: ["Fighter", "Assassin"] },
  { id: 112, key: "Viktor", name: "Viktor", title: "the Herald of the Arcane", roles: ["MIDDLE", "TOP"], tags: ["Mage"] },
  { id: 8, key: "Vladimir", name: "Vladimir", title: "the Crimson Reaper", roles: ["MIDDLE", "TOP"], tags: ["Mage", "Fighter"] },
  { id: 106, key: "Volibear", name: "Volibear", title: "the Relentless Storm", roles: ["TOP", "JUNGLE"], tags: ["Fighter", "Tank"] },
  { id: 19, key: "Warwick", name: "Warwick", title: "the Uncaged Wrath of Zaun", roles: ["JUNGLE", "TOP"], tags: ["Fighter", "Tank"] },
  { id: 498, key: "Xayah", name: "Xayah", title: "the Rebel", roles: ["BOTTOM"], tags: ["Marksman"] },
  { id: 101, key: "Xerath", name: "Xerath", title: "the Magus Ascendant", roles: ["UTILITY", "MIDDLE"], tags: ["Mage", "Support"] },
  { id: 5, key: "XinZhao", name: "Xin Zhao", title: "the Seneschal of Demacia", roles: ["JUNGLE"], tags: ["Fighter", "Tank"] },
  { id: 157, key: "Yasuo", name: "Yasuo", title: "the Unforgiven", roles: ["MIDDLE", "TOP", "BOTTOM"], tags: ["Fighter", "Assassin"] },
  { id: 777, key: "Yone", name: "Yone", title: "the Unforgotten", roles: ["MIDDLE", "TOP"], tags: ["Fighter", "Assassin"] },
  { id: 83, key: "Yorick", name: "Yorick", title: "Shepherd of Souls", roles: ["TOP"], tags: ["Fighter", "Tank"] },
  { id: 350, key: "Yuumi", name: "Yuumi", title: "the Magical Cat", roles: ["UTILITY"], tags: ["Support", "Mage"] },
  { id: 154, key: "Zac", name: "Zac", title: "the Secret Weapon", roles: ["JUNGLE", "TOP", "UTILITY"], tags: ["Tank", "Fighter"] },
  { id: 238, key: "Zed", name: "Zed", title: "the Master of Shadows", roles: ["MIDDLE", "JUNGLE"], tags: ["Assassin"] },
  { id: 221, key: "Zeri", name: "Zeri", title: "The Spark of Zaun", roles: ["BOTTOM"], tags: ["Marksman"] },
  { id: 115, key: "Ziggs", name: "Ziggs", title: "the Hexplosives Expert", roles: ["BOTTOM", "MIDDLE"], tags: ["Mage"] },
  { id: 26, key: "Zilean", name: "Zilean", title: "the Chronokeeper", roles: ["UTILITY", "MIDDLE"], tags: ["Support", "Mage"] },
  { id: 142, key: "Zoe", name: "Zoe", title: "the Aspect of Twilight", roles: ["MIDDLE", "UTILITY"], tags: ["Mage"] },
  { id: 143, key: "Zyra", name: "Zyra", title: "Rise of the Thorns", roles: ["UTILITY", "JUNGLE"], tags: ["Mage", "Support"] },
];

/**
 * Complete baseline catalog of League of Legends Summoner Spells with exact DDragon image filenames.
 */
export const DEFAULT_SUMMONER_SPELLS: SummonerSpellMetadata[] = [
  {
    id: 1,
    key: "SummonerBoost",
    name: "Cleanse",
    description: "Removes all disables (excluding suppression and airborne) and summoner spell debuffs affecting your champion and grants Tenacity.",
    imageFile: "SummonerBoost.png",
    cooldown: 240,
    modes: ["CLASSIC", "ARAM", "URF", "ULTBOOK", "NEXUSBLITZ", "SWIFTPLAY"],
  },
  {
    id: 3,
    key: "SummonerExhaust",
    name: "Exhaust",
    description: "Exhausts target enemy champion, reducing their Move Speed and damage dealt for 3 seconds.",
    imageFile: "SummonerExhaust.png",
    cooldown: 240,
    modes: ["CLASSIC", "ARAM", "URF", "ULTBOOK", "NEXUSBLITZ", "SWIFTPLAY"],
  },
  {
    id: 4,
    key: "SummonerFlash",
    name: "Flash",
    description: "Teleports your champion a short distance toward your cursor's location.",
    imageFile: "SummonerFlash.png",
    cooldown: 300,
    modes: ["CLASSIC", "ARAM", "URF", "ULTBOOK", "NEXUSBLITZ", "SWIFTPLAY", "CHERRY"],
  },
  {
    id: 6,
    key: "SummonerHaste",
    name: "Ghost",
    description: "Your champion can move through units and gains increased Move Speed for 10 seconds.",
    imageFile: "SummonerHaste.png",
    cooldown: 240,
    modes: ["CLASSIC", "ARAM", "URF", "ULTBOOK", "NEXUSBLITZ", "SWIFTPLAY"],
  },
  {
    id: 7,
    key: "SummonerHeal",
    name: "Heal",
    description: "Restores Health and grants Move Speed to you and the most wounded nearby allied champion.",
    imageFile: "SummonerHeal.png",
    cooldown: 240,
    modes: ["CLASSIC", "ARAM", "URF", "ULTBOOK", "NEXUSBLITZ", "SWIFTPLAY"],
  },
  {
    id: 11,
    key: "SummonerSmite",
    name: "Smite",
    description: "Deals true damage to target epic, large, or medium monster or enemy minion.",
    imageFile: "SummonerSmite.png",
    cooldown: 15,
    modes: ["CLASSIC", "URF", "ULTBOOK", "NEXUSBLITZ", "SWIFTPLAY"],
  },
  {
    id: 12,
    key: "SummonerTeleport",
    name: "Teleport",
    description: "After channeling briefly, teleports your champion to an allied structure, minion, or ward.",
    imageFile: "SummonerTeleport.png",
    cooldown: 300,
    modes: ["CLASSIC", "URF", "ULTBOOK", "NEXUSBLITZ", "SWIFTPLAY"],
  },
  {
    id: 13,
    key: "SummonerMana",
    name: "Clarity",
    description: "Restores 50% of your champion's maximum Mana and 25% of nearby allies' maximum Mana.",
    imageFile: "SummonerMana.png",
    cooldown: 240,
    modes: ["ARAM"],
  },
  {
    id: 14,
    key: "SummonerDot",
    name: "Ignite",
    description: "Ignites target enemy champion, dealing true damage over 5 seconds, granting vision, and applying Grievous Wounds.",
    imageFile: "SummonerDot.png",
    cooldown: 180,
    modes: ["CLASSIC", "ARAM", "URF", "ULTBOOK", "NEXUSBLITZ", "SWIFTPLAY"],
  },
  {
    id: 21,
    key: "SummonerBarrier",
    name: "Barrier",
    description: "Shields your champion from damage for 2.5 seconds.",
    imageFile: "SummonerBarrier.png",
    cooldown: 180,
    modes: ["CLASSIC", "ARAM", "URF", "ULTBOOK", "NEXUSBLITZ", "SWIFTPLAY"],
  },
  {
    id: 32,
    key: "SummonerSnowball",
    name: "Mark",
    description: "Throw a snowball in a straight line at your enemies. If it hits an enemy, they become marked and you can recast Dash to travel to them.",
    imageFile: "SummonerSnowball.png",
    cooldown: 80,
    modes: ["ARAM"],
  },
];

/**
 * Complete offline snapshot of all 5 Riot Runes Reforged trees
 * (8000 Precision, 8100 Domination, 8200 Sorcery, 8400 Resolve, 8300 Inspiration)
 * with authentic perk IDs, names, descriptions, and Data Dragon icon paths.
 */
export const DEFAULT_RUNE_TREES: RuneTreeMetadata[] = [
  {
    id: 8000,
    key: "Precision",
    name: "Precision",
    icon: "perk-images/Styles/7201_Precision.png",
    slots: [
      {
        runes: [
          {
            id: 8005,
            key: "PressTheAttack",
            name: "Press the Attack",
            icon: "perk-images/Styles/Precision/PressTheAttack/PressTheAttack.png",
            shortDesc: "Hitting an enemy champion 3 consecutive times deals bonus adaptive damage and amps your damage until you leave combat.",
          },
          {
            id: 8008,
            key: "LethalTempo",
            name: "Lethal Tempo",
            icon: "perk-images/Styles/Precision/LethalTempo/LethalTempoTemp.png",
            shortDesc: "Attacking an enemy champion grants stacking Attack Speed; at max stacks, attacks fire a bonus adaptive bolt.",
          },
          {
            id: 8021,
            key: "FleetFootwork",
            name: "Fleet Footwork",
            icon: "perk-images/Styles/Precision/FleetFootwork/FleetFootwork.png",
            shortDesc: "Attacking and moving builds Energy stacks. At 100 stacks, your next attack heals you and grants Move Speed.",
          },
          {
            id: 8010,
            key: "Conqueror",
            name: "Conqueror",
            icon: "perk-images/Styles/Precision/Conqueror/Conqueror.png",
            shortDesc: "Gain stacks of Adaptive Force when attacking enemy champions. At 12 stacks, heal for a portion of damage dealt.",
          },
        ],
      },
      {
        runes: [
          {
            id: 9101,
            key: "AbsorbLife",
            name: "Absorb Life",
            icon: "perk-images/Styles/Precision/AbsorbLife/AbsorbLife.png",
            shortDesc: "Killing a target restores a small amount of Health.",
          },
          {
            id: 9111,
            key: "Triumph",
            name: "Triumph",
            icon: "perk-images/Styles/Precision/Triumph.png",
            shortDesc: "Takedowns restore missing Health and grant an additional 20 gold.",
          },
          {
            id: 8009,
            key: "PresenceOfMind",
            name: "Presence of Mind",
            icon: "perk-images/Styles/Precision/PresenceOfMind/PresenceOfMind.png",
            shortDesc: "Damaging an enemy champion or scoring a takedown restores Mana or Energy.",
          },
        ],
      },
      {
        runes: [
          {
            id: 9104,
            key: "LegendAlacrity",
            name: "Legend: Alacrity",
            icon: "perk-images/Styles/Precision/LegendAlacrity/LegendAlacrity.png",
            shortDesc: "Takedowns on enemies grant permanent Attack Speed.",
          },
          {
            id: 9105,
            key: "LegendHaste",
            name: "Legend: Haste",
            icon: "perk-images/Styles/Precision/LegendHaste/LegendHaste.png",
            shortDesc: "Takedowns on enemies grant permanent Basic Ability Haste.",
          },
          {
            id: 9103,
            key: "LegendBloodline",
            name: "Legend: Bloodline",
            icon: "perk-images/Styles/Precision/LegendBloodline/LegendBloodline.png",
            shortDesc: "Takedowns on enemies grant permanent Life Steal and bonus max Health at max stacks.",
          },
        ],
      },
      {
        runes: [
          {
            id: 8014,
            key: "CoupDeGrace",
            name: "Coup de Grace",
            icon: "perk-images/Styles/Precision/CoupDeGrace/CoupDeGrace.png",
            shortDesc: "Deal 8% more damage to champions who have less than 40% health.",
          },
          {
            id: 8017,
            key: "CutDown",
            name: "Cut Down",
            icon: "perk-images/Styles/Precision/CutDown/CutDown.png",
            shortDesc: "Deal 8% more damage to champions who have more than 60% health.",
          },
          {
            id: 8299,
            key: "LastStand",
            name: "Last Stand",
            icon: "perk-images/Styles/Sorcery/LastStand/LastStand.png",
            shortDesc: "Deal more damage to champions while you are low on health.",
          },
        ],
      },
    ],
  },
  {
    id: 8100,
    key: "Domination",
    name: "Domination",
    icon: "perk-images/Styles/7200_Domination.png",
    slots: [
      {
        runes: [
          {
            id: 8112,
            key: "Electrocute",
            name: "Electrocute",
            icon: "perk-images/Styles/Domination/Electrocute/Electrocute.png",
            shortDesc: "Hitting a champion with 3 separate attacks or abilities within 3s deals bonus adaptive damage.",
          },
          {
            id: 8128,
            key: "DarkHarvest",
            name: "Dark Harvest",
            icon: "perk-images/Styles/Domination/DarkHarvest/DarkHarvest.png",
            shortDesc: "Damaging a low health champion deals adaptive damage and harvests a Soul, permanently scaling future procs.",
          },
          {
            id: 9923,
            key: "HailOfBlades",
            name: "Hail of Blades",
            icon: "perk-images/Styles/Domination/HailOfBlades/HailOfBlades.png",
            shortDesc: "Gain a large amount of Attack Speed for your first 3 attacks made against enemy champions.",
          },
        ],
      },
      {
        runes: [
          {
            id: 8126,
            key: "CheapShot",
            name: "Cheap Shot",
            icon: "perk-images/Styles/Domination/CheapShot/CheapShot.png",
            shortDesc: "Deal bonus true damage to enemy champions with impaired movement or actions.",
          },
          {
            id: 8139,
            key: "TasteOfBlood",
            name: "Taste of Blood",
            icon: "perk-images/Styles/Domination/TasteOfBlood/GreenTerror_TasteOfBlood.png",
            shortDesc: "Heal when you damage an enemy champion.",
          },
          {
            id: 8143,
            key: "SuddenImpact",
            name: "Sudden Impact",
            icon: "perk-images/Styles/Domination/SuddenImpact/SuddenImpact.png",
            shortDesc: "Deal bonus true damage to an enemy champion after using a dash, leap, blink, teleport, or exiting stealth.",
          },
        ],
      },
      {
        runes: [
          {
            id: 8137,
            key: "SixthSense",
            name: "Sixth Sense",
            icon: "perk-images/Styles/Domination/SixthSense/SixthSense.png",
            shortDesc: "Automatically sense a nearby untracked enemy ward, revealing it at higher levels.",
          },
          {
            id: 8140,
            key: "GrislyMementos",
            name: "Grisly Mementos",
            icon: "perk-images/Styles/Domination/GrislyMementos/GrislyMementos.png",
            shortDesc: "Collect mementos on champion takedowns to permanently gain Trinket Haste.",
          },
          {
            id: 8141,
            key: "DeepWard",
            name: "Deep Ward",
            icon: "perk-images/Styles/Domination/DeepWard/DeepWard.png",
            shortDesc: "Your Stealth Wards placed in enemy jungle become Deep Wards with bonus health and duration.",
          },
        ],
      },
      {
        runes: [
          {
            id: 8135,
            key: "TreasureHunter",
            name: "Treasure Hunter",
            icon: "perk-images/Styles/Domination/TreasureHunter/TreasureHunter.png",
            shortDesc: "Unique champion takedowns grant bonus gold.",
          },
          {
            id: 8105,
            key: "RelentlessHunter",
            name: "Relentless Hunter",
            icon: "perk-images/Styles/Domination/RelentlessHunter/RelentlessHunter.png",
            shortDesc: "Unique takedowns grant permanent out-of-combat Move Speed.",
          },
          {
            id: 8106,
            key: "UltimateHunter",
            name: "Ultimate Hunter",
            icon: "perk-images/Styles/Domination/UltimateHunter/UltimateHunter.png",
            shortDesc: "Unique takedowns grant permanent Ultimate Ability Haste.",
          },
        ],
      },
    ],
  },
  {
    id: 8200,
    key: "Sorcery",
    name: "Sorcery",
    icon: "perk-images/Styles/7202_Sorcery.png",
    slots: [
      {
        runes: [
          {
            id: 8214,
            key: "SummonAery",
            name: "Summon Aery",
            icon: "perk-images/Styles/Sorcery/SummonAery/SummonAery.png",
            shortDesc: "Your attacks and abilities send Aery to damage enemies or shield allies.",
          },
          {
            id: 8229,
            key: "ArcaneComet",
            name: "Arcane Comet",
            icon: "perk-images/Styles/Sorcery/ArcaneComet/ArcaneComet.png",
            shortDesc: "Damaging a champion with an ability hurls a damaging comet at their location.",
          },
          {
            id: 8230,
            key: "PhaseRush",
            name: "Phase Rush",
            icon: "perk-images/Styles/Sorcery/PhaseRush/PhaseRush.png",
            shortDesc: "Hitting an enemy champion with 3 separate attacks or abilities grants a burst of Move Speed and Slow Resist.",
          },
        ],
      },
      {
        runes: [
          {
            id: 8224,
            key: "AxiomArcanist",
            name: "Axiom Arcanist",
            icon: "perk-images/Styles/Sorcery/NullifyingOrb/Pokeshield.png",
            shortDesc: "Your Ultimate deals increased damage, healing, and shielding; champion takedowns reduce its cooldown.",
          },
          {
            id: 8226,
            key: "ManaflowBand",
            name: "Manaflow Band",
            icon: "perk-images/Styles/Sorcery/ManaflowBand/ManaflowBand.png",
            shortDesc: "Hitting an enemy champion with an ability permanently increases max Mana; once capped, restores missing Mana.",
          },
          {
            id: 8275,
            key: "NimbusCloak",
            name: "Nimbus Cloak",
            icon: "perk-images/Styles/Sorcery/NimbusCloak/6361.png",
            shortDesc: "After casting a Summoner Spell, gain a short burst of Move Speed and ghosting.",
          },
        ],
      },
      {
        runes: [
          {
            id: 8210,
            key: "Transcendence",
            name: "Transcendence",
            icon: "perk-images/Styles/Sorcery/Transcendence/Transcendence.png",
            shortDesc: "Gain Ability Haste at levels 5 and 8, plus basic ability cooldown refunds on takedowns at level 11.",
          },
          {
            id: 8234,
            key: "Celerity",
            name: "Celerity",
            icon: "perk-images/Styles/Sorcery/Celerity/CelerityTemp.png",
            shortDesc: "All Move Speed bonuses are 7% more effective on you and you gain 1% Move Speed.",
          },
          {
            id: 8233,
            key: "AbsoluteFocus",
            name: "Absolute Focus",
            icon: "perk-images/Styles/Sorcery/AbsoluteFocus/AbsoluteFocus.png",
            shortDesc: "While above 70% health, gain extra Adaptive Force.",
          },
        ],
      },
      {
        runes: [
          {
            id: 8237,
            key: "Scorch",
            name: "Scorch",
            icon: "perk-images/Styles/Sorcery/Scorch/Scorch.png",
            shortDesc: "Your first damaging ability hit every 10s burns champions for bonus magic damage.",
          },
          {
            id: 8232,
            key: "Waterwalking",
            name: "Waterwalking",
            icon: "perk-images/Styles/Sorcery/Waterwalking/Waterwalking.png",
            shortDesc: "Gain Move Speed and Adaptive Force when in the river.",
          },
          {
            id: 8236,
            key: "GatheringStorm",
            name: "Gathering Storm",
            icon: "perk-images/Styles/Sorcery/GatheringStorm/GatheringStorm.png",
            shortDesc: "Gain increasing amounts of Adaptive Force every 10 minutes of game time.",
          },
        ],
      },
    ],
  },
  {
    id: 8400,
    key: "Resolve",
    name: "Resolve",
    icon: "perk-images/Styles/7204_Resolve.png",
    slots: [
      {
        runes: [
          {
            id: 8437,
            key: "GraspOfTheUndying",
            name: "Grasp of the Undying",
            icon: "perk-images/Styles/Resolve/GraspOfTheUndying/GraspOfTheUndying.png",
            shortDesc: "Every 4s in combat your next attack on a champion deals bonus magic damage, heals you, and permanently increases Health.",
          },
          {
            id: 8439,
            key: "Aftershock",
            name: "Aftershock",
            icon: "perk-images/Styles/Resolve/VeteranAftershock/VeteranAftershock.png",
            shortDesc: "After immobilizing an enemy champion gain bonus Armor and Magic Resist, then explode for magic damage.",
          },
          {
            id: 8465,
            key: "Guardian",
            name: "Guardian",
            icon: "perk-images/Styles/Resolve/Guardian/Guardian.png",
            shortDesc: "Guard allies you cast spells on and those very nearby; if either takes damage, both gain a shield.",
          },
        ],
      },
      {
        runes: [
          {
            id: 8446,
            key: "Demolish",
            name: "Demolish",
            icon: "perk-images/Styles/Resolve/Demolish/Demolish.png",
            shortDesc: "Charge up a powerful attack against a tower while near it.",
          },
          {
            id: 8463,
            key: "FontOfLife",
            name: "Font of Life",
            icon: "perk-images/Styles/Resolve/FontOfLife/FontOfLife.png",
            shortDesc: "Impairing an enemy champion's movement heals you and the lowest-health nearby allied champion.",
          },
          {
            id: 8401,
            key: "ShieldBash",
            name: "Shield Bash",
            icon: "perk-images/Styles/Resolve/MirrorShell/MirrorShell.png",
            shortDesc: "Whenever you gain a shield, your next basic attack against a champion deals bonus adaptive damage.",
          },
        ],
      },
      {
        runes: [
          {
            id: 8429,
            key: "Conditioning",
            name: "Conditioning",
            icon: "perk-images/Styles/Resolve/Conditioning/Conditioning.png",
            shortDesc: "After 12 min gain bonus Armor and Magic Resist and increase total resists by 3%.",
          },
          {
            id: 8444,
            key: "SecondWind",
            name: "Second Wind",
            icon: "perk-images/Styles/Resolve/SecondWind/SecondWind.png",
            shortDesc: "After taking damage from an enemy champion, heal back some missing health over time.",
          },
          {
            id: 8473,
            key: "BonePlating",
            name: "Bone Plating",
            icon: "perk-images/Styles/Resolve/BonePlating/BonePlating.png",
            shortDesc: "After taking damage from an enemy champion, the next 3 spells or attacks from them deal reduced damage.",
          },
        ],
      },
      {
        runes: [
          {
            id: 8451,
            key: "Overgrowth",
            name: "Overgrowth",
            icon: "perk-images/Styles/Resolve/Overgrowth/Overgrowth.png",
            shortDesc: "Gain permanent max Health when minions or monsters die near you.",
          },
          {
            id: 8453,
            key: "Revitalize",
            name: "Revitalize",
            icon: "perk-images/Styles/Resolve/Revitalize/Revitalize.png",
            shortDesc: "Heals and shields you cast or receive are 5% stronger, and 10% stronger on targets below 40% health.",
          },
          {
            id: 8242,
            key: "Unflinching",
            name: "Unflinching",
            icon: "perk-images/Styles/Sorcery/Unflinching/Unflinching.png",
            shortDesc: "Gain bonus Armor and Magic Resist while crowd controlled.",
          },
        ],
      },
    ],
  },
  {
    id: 8300,
    key: "Inspiration",
    name: "Inspiration",
    icon: "perk-images/Styles/7203_Whimsy.png",
    slots: [
      {
        runes: [
          {
            id: 8351,
            key: "GlacialAugment",
            name: "Glacial Augment",
            icon: "perk-images/Styles/Inspiration/GlacialAugment/GlacialAugment.png",
            shortDesc: "Immobilizing an enemy champion spawns glacial rays that slow enemies and reduce their damage against allies.",
          },
          {
            id: 8360,
            key: "UnsealedSpellbook",
            name: "Unsealed Spellbook",
            icon: "perk-images/Styles/Inspiration/UnsealedSpellbook/UnsealedSpellbook.png",
            shortDesc: "Swap Summoner Spells while out of combat to a new single-use Summoner Spell.",
          },
          {
            id: 8369,
            key: "FirstStrike",
            name: "First Strike",
            icon: "perk-images/Styles/Inspiration/FirstStrike/FirstStrike.png",
            shortDesc: "Striking an enemy champion first grants gold and bonus true damage for 3 seconds.",
          },
        ],
      },
      {
        runes: [
          {
            id: 8306,
            key: "HextechFlashtraption",
            name: "Hextech Flashtraption",
            icon: "perk-images/Styles/Inspiration/HextechFlashtraption/HextechFlashtraption.png",
            shortDesc: "While Flash is on cooldown it is replaced by Hexflash, allowing you to channel and blink to a new location.",
          },
          {
            id: 8304,
            key: "MagicalFootwear",
            name: "Magical Footwear",
            icon: "perk-images/Styles/Inspiration/MagicalFootwear/MagicalFootwear.png",
            shortDesc: "Receive free Slightly Magical Footwear at 12 minutes (faster with takedowns) with bonus Move Speed.",
          },
          {
            id: 8321,
            key: "CashBack",
            name: "Cash Back",
            icon: "perk-images/Styles/Inspiration/CashBack/CashBack2.png",
            shortDesc: "Receive 6% gold back whenever you purchase a Legendary item.",
          },
        ],
      },
      {
        runes: [
          {
            id: 8313,
            key: "TripleTonic",
            name: "Triple Tonic",
            icon: "perk-images/Styles/Inspiration/PerfectTiming/AlchemistCabinet.png",
            shortDesc: "Gain specialized elixirs upon reaching levels 3, 6, and 9.",
          },
          {
            id: 8352,
            key: "TimeWarpTonic",
            name: "Time Warp Tonic",
            icon: "perk-images/Styles/Inspiration/TimeWarpTonic/TimeWarpTonic.png",
            shortDesc: "Potions immediately grant a portion of their healing up front.",
          },
          {
            id: 8345,
            key: "BiscuitDelivery",
            name: "Biscuit Delivery",
            icon: "perk-images/Styles/Inspiration/BiscuitDelivery/BiscuitDelivery.png",
            shortDesc: "Gain a Biscuit of Everlasting Will at minutes 2, 4, and 6 that restores Health and permanently increases max Health.",
          },
        ],
      },
      {
        runes: [
          {
            id: 8347,
            key: "CosmicInsight",
            name: "Cosmic Insight",
            icon: "perk-images/Styles/Inspiration/CosmicInsight/CosmicInsight.png",
            shortDesc: "+18 Summoner Spell Haste and +10 Item Haste.",
          },
          {
            id: 8410,
            key: "ApproachVelocity",
            name: "Approach Velocity",
            icon: "perk-images/Styles/Resolve/ApproachVelocity/ApproachVelocity.png",
            shortDesc: "Gain bonus Move Speed toward movement-impaired enemy champions.",
          },
          {
            id: 8316,
            key: "JackOfAllTrades",
            name: "Jack of All Trades",
            icon: "perk-images/Styles/Inspiration/JackOfAllTrades/JackofAllTrades2.png",
            shortDesc: "Gain Ability Haste and Adaptive Force for each unique stat acquired from items.",
          },
        ],
      },
    ],
  },
];

/**
 * Stat shard perk metadata and exact CDragon/DDragon icon filenames.
 */
export const DEFAULT_STAT_SHARDS: Record<number, StatShardMetadata> = {
  5008: {
    id: 5008,
    key: "AdaptiveForce",
    name: "Adaptive Force",
    shortDesc: "+9 Adaptive Force",
    cdragonIconFile: "statmodsadaptiveforceicon.png",
    ddragonIconFile: "StatModsAdaptiveForceIcon.png",
  },
  5005: {
    id: 5005,
    key: "AttackSpeed",
    name: "Attack Speed",
    shortDesc: "+10% Attack Speed",
    cdragonIconFile: "statmodsattackspeedicon.png",
    ddragonIconFile: "StatModsAttackSpeedIcon.png",
  },
  5007: {
    id: 5007,
    key: "AbilityHaste",
    name: "Ability Haste",
    shortDesc: "+8 Ability Haste",
    cdragonIconFile: "statmodscdrscalingicon.png",
    ddragonIconFile: "StatModsCDRScalingIcon.png",
  },
  5010: {
    id: 5010,
    key: "MoveSpeed",
    name: "Move Speed",
    shortDesc: "+2% Move Speed",
    cdragonIconFile: "statmodsmovementspeedicon.png",
    ddragonIconFile: "StatModsMovementSpeedIcon.png",
  },
  5001: {
    id: 5001,
    key: "HealthScaling",
    name: "Health Scaling",
    shortDesc: "+10-180 Health (based on level)",
    cdragonIconFile: "statmodshealthscalingicon.png",
    ddragonIconFile: "StatModsHealthScalingIcon.png",
  },
  5011: {
    id: 5011,
    key: "Health",
    name: "Health",
    shortDesc: "+65 Health",
    cdragonIconFile: "statmodshealthplusicon.png",
    ddragonIconFile: "StatModsHealthPlusIcon.png",
  },
  5013: {
    id: 5013,
    key: "Tenacity",
    name: "Tenacity & Slow Resist",
    shortDesc: "+10% Tenacity and Slow Resist",
    cdragonIconFile: "statmodstenacityicon.png",
    ddragonIconFile: "StatModsTenacityIcon.png",
  },
  5002: {
    id: 5002,
    key: "Armor",
    name: "Armor",
    shortDesc: "+6 Armor",
    cdragonIconFile: "statmodsarmoricon.png",
    ddragonIconFile: "StatModsArmorIcon.png",
  },
  5003: {
    id: 5003,
    key: "MagicRes",
    name: "Magic Resist",
    shortDesc: "+8 Magic Resist",
    cdragonIconFile: "statmodsmagicresicon.png",
    ddragonIconFile: "StatModsMagicResIcon.png",
  },
};
