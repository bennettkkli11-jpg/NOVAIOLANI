/**
 * Shared username profanity & offensive-language filter used by both
 * frontend validation (cookieService, Account Setup, Admin Rename) and
 * backend enforcement (moderationServer, messagesServer, /api/identity/username).
 */

const STRONG_PROFANITY_ROOTS = [
  'fuck',
  'fuk',
  'fck',
  'fuq',
  'phuck',
  'shit',
  'bitch',
  'biatch',
  'cunt',
  'whore',
  'slut',
  'nigger',
  'nigga',
  'nigg3r',
  'faggot',
  'fagot',
  'faggit',
  'retard',
  'kike',
  'chink',
  'spic',
  'wetback',
  'tranny',
  'dyke',
  'negro',
  'coon',
  'blowjob',
  'handjob',
  'rimjob',
  'titjob',
  'footjob',
  'dildo',
  'vibrator',
  'penis',
  'vagina',
  'clitoris',
  'vulva',
  'scrotum',
  'testicle',
  'masturbat',
  'orgasm',
  'ejaculat',
  'jizz',
  'bukkake',
  'hentai',
  'pornhub',
  'xvideos',
  'onlyfans',
  'redtube',
  'youporn',
  'brazzers',
  'nazi',
  'hitler',
  'swastika',
  'pedophil',
  'paedophil',
  'molest',
  'rapist',
  'bestiality',
  'zoophilia',
  'incest',
  'motherfuck',
  'mothafuck',
  'asshole',
  'arsehole',
  'dumbass',
  'jackass',
  'badass',
  'fatass',
  'bullshit',
  'horseshit',
  'dipshit',
  'batshit',
  'apeshit',
  'shithead',
  'shitface',
  'fuckface',
  'fuckboy',
  'fuccboi',
  'fuckwit',
  'dickhead',
  'cocksuck',
  'cumsock',
  'cumshot',
  'creampie',
  'deepthroat',
  'gangbang',
  'pussy',
  'twat',
  'wanker',
  'bollocks',
  'tosser',
  'skank',
  'milf',
  'thot',
  'schlong',
  'boner',
  'horny',
  'semen',
  'sperm',
  'boobies',
  'titties',
  'titty',
  'jackoff',
  'jerkoff',
  'suckmy',
  'eatmyass',
  'kys',
];

const BOUNDARY_PROFANITY_WORDS = new Set([
  'ass',
  'asses',
  'arse',
  'arses',
  'anal',
  'anus',
  'boob',
  'boobs',
  'cock',
  'cocks',
  'crap',
  'cum',
  'cums',
  'damn',
  'dick',
  'dicks',
  'fag',
  'fags',
  'hell',
  'hoe',
  'hoes',
  'jerk',
  'jiz',
  'jizm',
  'nude',
  'nudes',
  'piss',
  'porn',
  'prick',
  'rape',
  'raped',
  'rapes',
  'raping',
  'sex',
  'sexy',
  'slut',
  'sluts',
  'smut',
  'std',
  'stfu',
  'suck',
  'tit',
  'tits',
  'turd',
  'wtf',
  'whore',
]);

function mapLeetChars(input: string): string {
  return input
    .replace(/@/g, 'a')
    .replace(/\$/g, 's')
    .replace(/!/g, 'i')
    .replace(/0/g, 'o')
    .replace(/1/g, 'i')
    .replace(/3/g, 'e')
    .replace(/4/g, 'a')
    .replace(/5/g, 's')
    .replace(/7/g, 't')
    .replace(/8/g, 'b')
    .replace(/9/g, 'g');
}

function splitTokens(raw: string): string[] {
  // Split on delimiters (., _, -) and camelCase boundaries (e.g. BigDick -> Big Dick)
  const camelSplit = raw.replace(/([a-z])([A-Z])/g, '$1 $2');
  const rawParts = camelSplit.split(/[^a-zA-Z0-9@$!]+/).filter(Boolean);
  const tokens: string[] = [];

  for (const part of rawParts) {
    const lower = part.toLowerCase();
    tokens.push(lower);
    const leet = mapLeetChars(lower);
    if (leet !== lower) {
      tokens.push(leet);
    }
    // Also split letters from digits (e.g. "dick99" -> "dick", "ass69" -> "ass")
    const letterOnlyRuns = lower.split(/[0-9]+/).filter(Boolean);
    for (const run of letterOnlyRuns) {
      if (run !== lower) tokens.push(run);
    }
  }

  return tokens;
}

export function findProhibitedUsernameWord(rawUsername?: string | null): string | null {
  const raw = String(rawUsername || '').trim();
  if (!raw) return null;

  const lower = raw.toLowerCase();
  const alnumOnly = lower.replace(/[^a-z0-9@$!]/g, '');
  const leetCollapsed = mapLeetChars(alnumOnly).replace(/[^a-z]/g, '');
  const deduped3Plus = leetCollapsed.replace(/(.)\1{2,}/g, '$1');
  const plainAlphaCollapsed = lower.replace(/[^a-z]/g, '');
  const plainDeduped3Plus = plainAlphaCollapsed.replace(/(.)\1{2,}/g, '$1');

  const candidates = Array.from(
    new Set([alnumOnly, leetCollapsed, deduped3Plus, plainAlphaCollapsed, plainDeduped3Plus])
  ).filter(Boolean);

  for (const root of STRONG_PROFANITY_ROOTS) {
    // 'kys' is short (3 chars) — check at token/exact level below unless isolated; skip substring for 'kys'
    if (root === 'kys') {
      if (alnumOnly === 'kys') return 'kys';
      continue;
    }
    for (const cand of candidates) {
      if (cand.includes(root)) {
        return root;
      }
    }
  }

  const tokens = splitTokens(raw);
  for (const token of tokens) {
    const cleanToken = token.replace(/[^a-z]/g, '');
    const cleanTokenDeduped = cleanToken.replace(/(.)\1{2,}/g, '$1');
    if (BOUNDARY_PROFANITY_WORDS.has(token) || BOUNDARY_PROFANITY_WORDS.has(cleanToken)) {
      return cleanToken || token;
    }
    if (BOUNDARY_PROFANITY_WORDS.has(cleanTokenDeduped)) {
      return cleanTokenDeduped;
    }
    if (token === 'kys' || cleanToken === 'kys') {
      return 'kys';
    }
  }

  return null;
}

export function containsProhibitedUsernameWord(rawUsername?: string | null): boolean {
  return findProhibitedUsernameWord(rawUsername) !== null;
}
