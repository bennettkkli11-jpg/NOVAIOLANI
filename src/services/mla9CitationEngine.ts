export type MlaSourceType =
  | 'website'
  | 'journal'
  | 'book'
  | 'book_chapter'
  | 'news'
  | 'video'
  | 'podcast'
  | 'film'
  | 'ai';

export interface MlaContributor {
  id: string;
  firstName: string;
  middleName: string;
  lastName: string;
  isOrganization?: boolean;
}

export interface MlaCitationInput {
  id: string;
  sourceType: MlaSourceType;
  authors: MlaContributor[];
  title: string;
  containerTitle: string;
  secondaryContainer: string; // e.g. JSTOR, Netflix, Spotify
  contributorRole: string; // e.g. "edited by", "directed by", "uploaded by", "translated by"
  contributorName: string;
  version: string; // e.g. "2nd ed.", "GPT-4o", "Director's Cut"
  volume: string; // or season
  issue: string; // or episode
  publisher: string;
  publicationDate: string;
  pages: string;
  doi: string;
  url: string;
  accessedDate: string;
  stripUrlProtocol?: boolean;
  annotation?: string;
  createdAt: number;
  updatedAt: number;
}

export interface CitationSegment {
  text: string;
  italic?: boolean;
}

export interface FormattedMlaCitation {
  segments: CitationSegment[];
  plainText: string;
  html: string;
  sortKey: string;
  authorSortSignature: string;
  inTextParenthetical: string;
  inTextNarrative: string;
  missingCoreHints: string[];
}

export interface MlaSourceTypeMeta {
  id: MlaSourceType;
  label: string;
  shortLabel: string;
  description: string;
  titleLabel: string;
  titlePlaceholder: string;
  containerLabel: string;
  containerPlaceholder: string;
  showsSecondaryContainer?: boolean;
  secondaryContainerLabel?: string;
  secondaryContainerPlaceholder?: string;
  showsContributor?: boolean;
  defaultContributorRole?: string;
  contributorPlaceholder?: string;
  showsVersion?: boolean;
  versionLabel?: string;
  versionPlaceholder?: string;
  showsVolumeIssue?: boolean;
  volumeLabel?: string;
  issueLabel?: string;
  showsPublisher?: boolean;
  publisherLabel?: string;
  publisherPlaceholder?: string;
  showsPages?: boolean;
  showsDoi?: boolean;
  showsUrl?: boolean;
  showsAccessedDate?: boolean;
  authorLabel?: string;
}

export const MLA_SOURCE_TYPES: MlaSourceTypeMeta[] = [
  {
    id: 'website',
    label: 'Website / Webpage',
    shortLabel: 'Website',
    description: 'Online article, blog post, documentation, or webpage.',
    titleLabel: 'Page or Article Title',
    titlePlaceholder: 'e.g. How Climate Models Predict Coastal Flooding',
    containerLabel: 'Website Name',
    containerPlaceholder: 'e.g. National Geographic',
    showsPublisher: true,
    publisherLabel: 'Publisher / Sponsor (if different from website)',
    publisherPlaceholder: 'Leave blank if same as website name',
    showsUrl: true,
    showsAccessedDate: true,
    authorLabel: 'Author(s) or Organization',
  },
  {
    id: 'journal',
    label: 'Academic Journal',
    shortLabel: 'Journal',
    description: 'Peer-reviewed scholarly journal article (print or database).',
    titleLabel: 'Article Title',
    titlePlaceholder: 'e.g. Algorithmic Fairness in Clinical Triage Systems',
    containerLabel: 'Journal Title',
    containerPlaceholder: 'e.g. Journal of Medical Ethics',
    showsSecondaryContainer: true,
    secondaryContainerLabel: 'Database (optional)',
    secondaryContainerPlaceholder: 'e.g. JSTOR, PubMed, IEEE Xplore',
    showsVolumeIssue: true,
    volumeLabel: 'Volume',
    issueLabel: 'Issue (no.)',
    showsPages: true,
    showsDoi: true,
    showsUrl: true,
    showsAccessedDate: true,
    authorLabel: 'Author(s)',
  },
  {
    id: 'book',
    label: 'Book (Whole Work)',
    shortLabel: 'Book',
    description: 'Print or digital monograph, textbook, or edited volume.',
    titleLabel: 'Book Title',
    titlePlaceholder: 'e.g. The Design of Everyday Things',
    containerLabel: 'Series or Platform (optional)',
    containerPlaceholder: 'Leave blank for standard print book',
    showsContributor: true,
    defaultContributorRole: 'translated by',
    contributorPlaceholder: 'Translator or editor name (optional)',
    showsVersion: true,
    versionLabel: 'Edition',
    versionPlaceholder: 'e.g. Revised and expanded ed., 3rd ed.',
    showsPublisher: true,
    publisherLabel: 'Publisher',
    publisherPlaceholder: 'e.g. Basic Books',
    showsDoi: true,
    showsUrl: true,
    authorLabel: 'Author(s)',
  },
  {
    id: 'book_chapter',
    label: 'Book Chapter / Anthology',
    shortLabel: 'Chapter',
    description: 'Essay, chapter, or work inside an edited collection.',
    titleLabel: 'Chapter or Essay Title',
    titlePlaceholder: 'e.g. Rhetoric in the Age of Generative Media',
    containerLabel: 'Book / Anthology Title',
    containerPlaceholder: 'e.g. The Norton Anthology of Digital Culture',
    showsContributor: true,
    defaultContributorRole: 'edited by',
    contributorPlaceholder: 'e.g. Maria Gonzalez and David Chen',
    showsVersion: true,
    versionLabel: 'Edition',
    versionPlaceholder: 'e.g. 2nd ed.',
    showsPublisher: true,
    publisherLabel: 'Publisher',
    publisherPlaceholder: 'e.g. W. W. Norton',
    showsPages: true,
    showsDoi: true,
    showsUrl: true,
    authorLabel: 'Chapter Author(s)',
  },
  {
    id: 'news',
    label: 'Newspaper / Magazine',
    shortLabel: 'News',
    description: 'Print or online newspaper, magazine, or periodical article.',
    titleLabel: 'Article Headline',
    titlePlaceholder: 'e.g. Transit Agencies Test Automated Rail Signals',
    containerLabel: 'Newspaper or Magazine',
    containerPlaceholder: 'e.g. The New York Times',
    showsVersion: true,
    versionLabel: 'Edition (optional)',
    versionPlaceholder: 'e.g. Late ed., National ed.',
    showsPages: true,
    showsUrl: true,
    showsAccessedDate: true,
    authorLabel: 'Reporter / Author(s)',
  },
  {
    id: 'video',
    label: 'Online Video / YouTube',
    shortLabel: 'Video',
    description: 'YouTube, Vimeo, lecture recording, or online video clip.',
    titleLabel: 'Video Title',
    titlePlaceholder: 'e.g. Linear Algebra Visually Explained',
    containerLabel: 'Platform',
    containerPlaceholder: 'e.g. YouTube, Vimeo, TED',
    showsContributor: true,
    defaultContributorRole: 'uploaded by',
    contributorPlaceholder: 'Channel or uploader (if different from creator)',
    showsUrl: true,
    showsAccessedDate: true,
    authorLabel: 'Creator / Speaker (optional if uploader listed)',
  },
  {
    id: 'podcast',
    label: 'Podcast Episode',
    shortLabel: 'Podcast',
    description: 'Audio podcast episode or digital radio broadcast.',
    titleLabel: 'Episode Title',
    titlePlaceholder: 'e.g. How Deep-Sea Cables Power the Internet',
    containerLabel: 'Podcast Name',
    containerPlaceholder: 'e.g. 99% Invisible',
    showsContributor: true,
    defaultContributorRole: 'hosted by',
    contributorPlaceholder: 'Host name (if not listed as author)',
    showsVolumeIssue: true,
    volumeLabel: 'Season',
    issueLabel: 'Episode',
    showsPublisher: true,
    publisherLabel: 'Network / Publisher',
    publisherPlaceholder: 'e.g. PRX, NPR, Stitcher',
    showsUrl: true,
    showsAccessedDate: true,
    authorLabel: 'Host / Creator(s)',
  },
  {
    id: 'film',
    label: 'Film / TV Series',
    shortLabel: 'Film / TV',
    description: 'Motion picture, documentary, or television episode.',
    titleLabel: 'Episode Title (leave blank for standalone film)',
    titlePlaceholder: 'Blank for movie, or enter TV episode title',
    containerLabel: 'Film or Series Title',
    containerPlaceholder: 'e.g. Oppenheimer or Severance',
    showsSecondaryContainer: true,
    secondaryContainerLabel: 'Streaming Service (optional)',
    secondaryContainerPlaceholder: 'e.g. Apple TV+, Criterion Channel',
    showsContributor: true,
    defaultContributorRole: 'directed by',
    contributorPlaceholder: 'e.g. Christopher Nolan',
    showsVolumeIssue: true,
    volumeLabel: 'Season',
    issueLabel: 'Episode',
    showsPublisher: true,
    publisherLabel: 'Studio / Distributor',
    publisherPlaceholder: 'e.g. Universal Pictures',
    showsUrl: true,
    authorLabel: 'Primary Creator / Performer (optional for films)',
  },
  {
    id: 'ai',
    label: 'Generative AI Tool',
    shortLabel: 'Gen AI',
    description: 'Official MLA 9th Edition format for AI-generated content.',
    titleLabel: 'Prompt Description / Summary',
    titlePlaceholder: 'e.g. Summarize key themes in Mary Shelley’s Frankenstein',
    containerLabel: 'AI Tool Name',
    containerPlaceholder: 'e.g. ChatGPT, Gemini, Claude',
    showsVersion: true,
    versionLabel: 'Model / Version',
    versionPlaceholder: 'e.g. 4o version, 2.5 Pro',
    showsPublisher: true,
    publisherLabel: 'Developer / Company',
    publisherPlaceholder: 'e.g. OpenAI, Google, Anthropic',
    showsUrl: true,
    showsAccessedDate: true,
    authorLabel: 'Leave empty (MLA cites AI starting with prompt)',
  },
];

const MLA_MONTHS = [
  'Jan.',
  'Feb.',
  'Mar.',
  'Apr.',
  'May',
  'June',
  'July',
  'Aug.',
  'Sept.',
  'Oct.',
  'Nov.',
  'Dec.',
];

const MONTH_LOOKUP: Record<string, string> = {
  jan: 'Jan.',
  january: 'Jan.',
  feb: 'Feb.',
  february: 'Feb.',
  mar: 'Mar.',
  march: 'Mar.',
  apr: 'Apr.',
  april: 'Apr.',
  may: 'May',
  jun: 'June',
  june: 'June',
  jul: 'July',
  july: 'July',
  aug: 'Aug.',
  august: 'Aug.',
  sep: 'Sept.',
  sept: 'Sept.',
  september: 'Sept.',
  oct: 'Oct.',
  october: 'Oct.',
  nov: 'Nov.',
  november: 'Nov.',
  dec: 'Dec.',
  december: 'Dec.',
};

const LOWERCASE_TITLE_WORDS = new Set([
  'a',
  'an',
  'and',
  'as',
  'at',
  'but',
  'by',
  'for',
  'from',
  'in',
  'into',
  'nor',
  'of',
  'on',
  'onto',
  'or',
  'out',
  'over',
  'per',
  'so',
  'the',
  'to',
  'up',
  'upon',
  'via',
  'with',
  'yet',
]);

export function toMlaTitleCase(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  const words = trimmed.split(/\s+/);
  return words
    .map((word, idx) => {
      const prevEndsColon = idx > 0 && /[:?!.]$/.test(words[idx - 1]);
      const isFirstOrLast = idx === 0 || idx === words.length - 1 || prevEndsColon;

      // Preserve uppercase acronyms (e.g., AI, NASA, USA, MLA)
      if (/^[A-Z0-9]{2,6}[.,:;?!]?$/.test(word)) {
        return word;
      }

      // Handle hyphenated compounds like "state-of-the-art"
      const parts = word.split('-');
      return parts
        .map((part, partIdx) => {
          const match = part.match(/^([^A-Za-z0-9]*)([A-Za-z0-9'’]+)([^A-Za-z0-9]*)$/);
          if (!match) return part;
          const [, prefix, core, suffix] = match;
          const lower = core.toLowerCase();
          if (!isFirstOrLast && partIdx === 0 && LOWERCASE_TITLE_WORDS.has(lower)) {
            return `${prefix}${lower}${suffix}`;
          }
          if (!isFirstOrLast && partIdx > 0 && LOWERCASE_TITLE_WORDS.has(lower)) {
            return `${prefix}${lower}${suffix}`;
          }
          return `${prefix}${lower.charAt(0).toUpperCase()}${lower.slice(1)}${suffix}`;
        })
        .join('-');
    })
    .join(' ');
}

export function formatMlaDate(raw: string): string {
  const val = String(raw || '').trim();
  if (!val) return '';

  // ISO YYYY-MM-DD
  const isoFull = val.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (isoFull) {
    const year = isoFull[1];
    const monthIdx = Number(isoFull[2]) - 1;
    const day = Number(isoFull[3]);
    if (monthIdx >= 0 && monthIdx < 12 && day >= 1 && day <= 31) {
      return `${day} ${MLA_MONTHS[monthIdx]} ${year}`;
    }
  }

  // ISO YYYY-MM
  const isoMonth = val.match(/^(\d{4})-(\d{1,2})$/);
  if (isoMonth) {
    const year = isoMonth[1];
    const monthIdx = Number(isoMonth[2]) - 1;
    if (monthIdx >= 0 && monthIdx < 12) {
      return `${MLA_MONTHS[monthIdx]} ${year}`;
    }
  }

  // US style MM/DD/YYYY
  const usDate = val.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (usDate) {
    const monthIdx = Number(usDate[1]) - 1;
    const day = Number(usDate[2]);
    const year = usDate[3];
    if (monthIdx >= 0 && monthIdx < 12 && day >= 1 && day <= 31) {
      return `${day} ${MLA_MONTHS[monthIdx]} ${year}`;
    }
  }

  // Month Day, Year (e.g. "March 15, 2026" or "September 5 2024")
  const mdy = val.match(/^([A-Za-z]+)\.?\s+(\d{1,2}),?\s+(\d{4})$/);
  if (mdy) {
    const m = MONTH_LOOKUP[mdy[1].toLowerCase()];
    if (m) return `${Number(mdy[2])} ${m} ${mdy[3]}`;
  }

  // Day Month Year (e.g. "15 March 2026")
  const dmy = val.match(/^(\d{1,2})\s+([A-Za-z]+)\.?,?\s+(\d{4})$/);
  if (dmy) {
    const m = MONTH_LOOKUP[dmy[2].toLowerCase()];
    if (m) return `${Number(dmy[1])} ${m} ${dmy[3]}`;
  }

  // Month Year (e.g. "September 2026")
  const my = val.match(/^([A-Za-z]+)\.?,?\s+(\d{4})$/);
  if (my) {
    const m = MONTH_LOOKUP[my[1].toLowerCase()];
    if (m) return `${m} ${my[2]}`;
  }

  return val;
}

function cleanContributors(authors: MlaContributor[]): MlaContributor[] {
  return (authors || []).filter(
    (a) =>
      a &&
      (a.lastName.trim() !== '' || a.firstName.trim() !== '' || a.middleName.trim() !== '')
  );
}

function formatSingleInverted(a: MlaContributor): string {
  const first = a.firstName.trim();
  const middle = a.middleName.trim();
  const last = a.lastName.trim();

  if (a.isOrganization) {
    return [first, middle, last].filter(Boolean).join(' ');
  }

  const given = [first, middle].filter(Boolean).join(' ');
  if (last && given) return `${last}, ${given}`;
  return last || given;
}

function formatSingleNatural(a: MlaContributor): string {
  const first = a.firstName.trim();
  const middle = a.middleName.trim();
  const last = a.lastName.trim();
  return [first, middle, last].filter(Boolean).join(' ');
}

function ensureEndsPeriod(text: string): string {
  const t = text.trim();
  if (!t) return '';
  if (/[.?!]$/.test(t)) return t;
  return `${t}.`;
}

function formatAuthorsElement(authors: MlaContributor[]): {
  textWithPeriod: string;
  authorSortSignature: string;
  inTextAuthor: string;
} {
  const list = cleanContributors(authors);
  if (list.length === 0) {
    return { textWithPeriod: '', authorSortSignature: '', inTextAuthor: '' };
  }

  if (list.length === 1) {
    const formatted = formatSingleInverted(list[0]);
    const inText =
      list[0].isOrganization
        ? formatSingleNatural(list[0])
        : list[0].lastName.trim() || list[0].firstName.trim();
    return {
      textWithPeriod: ensureEndsPeriod(formatted),
      authorSortSignature: formatted.toLowerCase(),
      inTextAuthor: inText,
    };
  }

  if (list.length === 2) {
    const firstInv = formatSingleInverted(list[0]);
    const secondNat = formatSingleNatural(list[1]);
    const sep = list[0].isOrganization || !firstInv.includes(',') ? ' and ' : ', and ';
    const combined = `${firstInv}${sep}${secondNat}`;
    const a1 = list[0].isOrganization
      ? formatSingleNatural(list[0])
      : list[0].lastName.trim() || list[0].firstName.trim();
    const a2 = list[1].isOrganization
      ? formatSingleNatural(list[1])
      : list[1].lastName.trim() || list[1].firstName.trim();
    return {
      textWithPeriod: ensureEndsPeriod(combined),
      authorSortSignature: combined.toLowerCase(),
      inTextAuthor: `${a1} and ${a2}`,
    };
  }

  // 3 or more authors -> "First, et al."
  const firstInv = formatSingleInverted(list[0]);
  const sep = firstInv.includes(',') ? ', et al.' : ' et al.';
  const combined = `${firstInv.replace(/\.$/, '')}${sep}`;
  const a1 = list[0].isOrganization
    ? formatSingleNatural(list[0])
    : list[0].lastName.trim() || list[0].firstName.trim();
  return {
    textWithPeriod: combined,
    authorSortSignature: combined.toLowerCase(),
    inTextAuthor: `${a1} et al.`,
  };
}

export function normalizeDoiUrl(raw: string): string {
  const val = String(raw || '').trim();
  if (!val) return '';
  const stripped = val
    .replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '')
    .replace(/^doi:\s*/i, '')
    .trim();
  return stripped ? `https://doi.org/${stripped}` : '';
}

export function formatMlaUrl(raw: string, stripProtocol = true): string {
  const val = String(raw || '').trim();
  if (!val) return '';
  if (!stripProtocol) return val;
  return val.replace(/^https?:\/\//i, '');
}

export function formatMlaPages(raw: string): string {
  const val = String(raw || '').trim();
  if (!val) return '';
  const cleaned = val.replace(/^pp?\.\s*/i, '').trim();
  if (!cleaned) return '';
  const isRange = /[-–—,]/.test(cleaned);
  return `${isRange ? 'pp.' : 'p.'} ${cleaned.replace(/\s*[–—]\s*/g, '-')}`;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildSortKey(raw: string): string {
  return String(raw || '')
    .replace(/^["'“‘(\[]+/, '')
    .replace(/^(?:a|an|the)\s+/i, '')
    .replace(/[^a-z0-9\s]/gi, '')
    .trim()
    .toLowerCase();
}

function shortenInTextTitle(raw: string): string {
  const cleaned = String(raw || '').trim();
  if (!cleaned) return 'Title';
  const beforeColon = cleaned.split(':')[0].trim();
  const words = beforeColon.split(/\s+/);
  if (words.length <= 4) return beforeColon;
  return words.slice(0, 4).join(' ');
}

function isWholeItalicTitleType(input: MlaCitationInput): boolean {
  if (input.sourceType === 'book') return true;
  if (input.sourceType === 'film' && !input.title.trim()) return true;
  if (input.sourceType === 'website' && !input.title.trim() && Boolean(input.containerTitle.trim())) {
    return true;
  }
  return false;
}

export function formatMla9Citation(
  input: MlaCitationInput,
  options?: { inTextPage?: string; useRepeatedAuthorDash?: boolean }
): FormattedMlaCitation {
  const segments: CitationSegment[] = [];
  const missingCoreHints: string[] = [];

  const pushText = (text: string, italic = false) => {
    if (!text) return;
    const prev = segments[segments.length - 1];
    if (prev && Boolean(prev.italic) === italic) {
      prev.text += text;
    } else {
      segments.push({ text, italic });
    }
  };

  const authorsInfo =
    input.sourceType === 'ai'
      ? { textWithPeriod: '', authorSortSignature: '', inTextAuthor: '' }
      : formatAuthorsElement(input.authors);

  const rawTitle = input.title.trim();
  const rawContainer = input.containerTitle.trim();
  const rawSecondary = input.secondaryContainer.trim();
  const rawContribName = input.contributorName.trim();
  const rawContribRole = input.contributorRole.trim() || 'edited by';
  const rawVersion = input.version.trim();
  const rawVol = input.volume.trim().replace(/^vol\.?\s*/i, '');
  const rawIssue = input.issue.trim().replace(/^no\.?\s*/i, '');
  const rawPub = input.publisher.trim();
  const formattedPubDate = formatMlaDate(input.publicationDate);
  const formattedPages = formatMlaPages(input.pages);
  const formattedDoi = normalizeDoiUrl(input.doi);
  const formattedUrl = formatMlaUrl(input.url, input.stripUrlProtocol !== false);
  const formattedAccess = formatMlaDate(input.accessedDate);

  // Determine missing core hints for live validation feedback
  if (!rawTitle && input.sourceType !== 'film' && input.sourceType !== 'website') {
    missingCoreHints.push('Source title');
  }
  if (input.sourceType === 'website' && !rawTitle && !rawContainer) {
    missingCoreHints.push('Page title or website name');
  }
  if (input.sourceType === 'journal' && !rawContainer) {
    missingCoreHints.push('Journal name');
  }
  if (input.sourceType === 'book' && !rawPub) {
    missingCoreHints.push('Publisher');
  }
  if (input.sourceType === 'ai' && !rawTitle) {
    missingCoreHints.push('Prompt summary');
  }

  // 1. Author element
  if (authorsInfo.textWithPeriod) {
    const authorDisplay = options?.useRepeatedAuthorDash ? '---.' : authorsInfo.textWithPeriod;
    pushText(authorDisplay);
  }

  const addSpaceIfNeeded = () => {
    if (segments.length > 0) {
      const last = segments[segments.length - 1].text;
      if (!/\s$/.test(last)) pushText(' ');
    }
  };

  // 2. Title of Source
  let titleWasItalic = false;
  if (input.sourceType === 'ai') {
    const promptCore = rawTitle || 'Untitled prompt';
    const cleanPrompt = promptCore.replace(/[.]+$/, '');
    addSpaceIfNeeded();
    pushText(`"${cleanPrompt}" prompt.`);
  } else if (input.sourceType === 'film' && !rawTitle && rawContainer) {
    // Film standalone uses film title as source title
    addSpaceIfNeeded();
    pushText(rawContainer, true);
    pushText('.');
    titleWasItalic = true;
  } else if (input.sourceType === 'website' && !rawTitle && rawContainer) {
    // Whole website cited directly
    addSpaceIfNeeded();
    pushText(rawContainer, true);
    pushText('.');
    titleWasItalic = true;
  } else if (rawTitle) {
    addSpaceIfNeeded();
    if (isWholeItalicTitleType(input)) {
      const clean = rawTitle.replace(/\.$/, '');
      pushText(clean, true);
      pushText(/[?!]$/.test(clean) ? '' : '.');
      titleWasItalic = true;
    } else {
      const quotedEnd = /[?!.]$/.test(rawTitle) ? rawTitle : `${rawTitle}.`;
      pushText(`"${quotedEnd}"`);
    }
  }

  // Build Container 1 trailing elements (Container Title, Contributors, Version, Number, Publisher, Date, Pages, Location)
  const containerParts: CitationSegment[][] = [];

  // Container Title (unless already used as standalone italicized title for film/whole website)
  const containerConsumedAsTitle =
    (input.sourceType === 'film' && !rawTitle && Boolean(rawContainer)) ||
    (input.sourceType === 'website' && !rawTitle && Boolean(rawContainer));

  if (rawContainer && !containerConsumedAsTitle) {
    containerParts.push([{ text: rawContainer, italic: true }]);
  }

  // Other contributors
  if (rawContribName) {
    containerParts.push([{ text: `${rawContribRole} ${rawContribName}` }]);
  }

  // Version / Edition
  if (rawVersion) {
    containerParts.push([{ text: rawVersion }]);
  }

  // Number (vol/no or season/episode)
  if (input.sourceType === 'podcast' || input.sourceType === 'film') {
    const nums: string[] = [];
    if (rawVol) nums.push(/^season\b/i.test(rawVol) ? rawVol : `season ${rawVol}`);
    if (rawIssue) nums.push(/^ep/i.test(rawIssue) ? rawIssue : `episode ${rawIssue}`);
    if (nums.length > 0) containerParts.push([{ text: nums.join(', ') }]);
  } else {
    const nums: string[] = [];
    if (rawVol) nums.push(`vol. ${rawVol}`);
    if (rawIssue) nums.push(`no. ${rawIssue}`);
    if (nums.length > 0) containerParts.push([{ text: nums.join(', ') }]);
  }

  // Publisher (MLA 9 omits publisher for journals/newspapers/magazines, and omits for websites when matching container title)
  const sameAsWebsite =
    input.sourceType === 'website' &&
    rawPub &&
    rawContainer &&
    rawPub.toLowerCase().replace(/^the\s+/i, '') ===
      rawContainer.toLowerCase().replace(/^the\s+/i, '');

  if (
    rawPub &&
    input.sourceType !== 'journal' &&
    input.sourceType !== 'news' &&
    !sameAsWebsite
  ) {
    containerParts.push([{ text: rawPub }]);
  }

  // Publication Date
  if (formattedPubDate) {
    containerParts.push([{ text: formattedPubDate }]);
  }

  // Pages stay in Container 1; Location (DOI or URL) stays in Container 1 unless Secondary Container exists
  if (formattedPages) {
    containerParts.push([{ text: formattedPages }]);
  }

  const locationValue = formattedDoi || formattedUrl;

  if (rawSecondary) {
    // Container 1 closes with a period before Container 2 begins
    if (containerParts.length > 0) {
      addSpaceIfNeeded();
      containerParts.forEach((segGroup, idx) => {
        segGroup.forEach((seg) => pushText(seg.text, seg.italic));
        pushText(idx < containerParts.length - 1 ? ', ' : '.');
      });
    }

    // Container 2 (Database or Streaming platform + Location)
    const secParts: CitationSegment[][] = [[{ text: rawSecondary, italic: true }]];
    if (locationValue) {
      secParts.push([{ text: locationValue }]);
    }
    addSpaceIfNeeded();
    secParts.forEach((segGroup, idx) => {
      segGroup.forEach((seg) => pushText(seg.text, seg.italic));
      pushText(idx < secParts.length - 1 ? ', ' : '.');
    });
  } else {
    if (locationValue) {
      containerParts.push([{ text: locationValue }]);
    }
    if (containerParts.length > 0) {
      addSpaceIfNeeded();
      containerParts.forEach((segGroup, idx) => {
        segGroup.forEach((seg) => pushText(seg.text, seg.italic));
        pushText(idx < containerParts.length - 1 ? ', ' : '.');
      });
    }
  }

  // Accessed Date (optional supplementary sentence per MLA 9)
  if (formattedAccess) {
    addSpaceIfNeeded();
    pushText(`Accessed ${formattedAccess}.`);
  }

  const plainText = segments.map((s) => s.text).join('').trim();
  const html = segments
    .map((s) => (s.italic ? `<i>${escapeHtml(s.text)}</i>` : escapeHtml(s.text)))
    .join('');

  // In-Text Parenthetical & Narrative Citations
  const pageSuffix = options?.inTextPage?.trim()
    ? ` ${options.inTextPage.trim().replace(/^pp?\.\s*/i, '')}`
    : input.pages.trim()
    ? ` ${input.pages.trim().replace(/^pp?\.\s*/i, '')}`
    : '';

  let inTextParenthetical = '';
  let inTextNarrative = '';

  if (authorsInfo.inTextAuthor) {
    inTextParenthetical = `(${authorsInfo.inTextAuthor}${pageSuffix})`;
    inTextNarrative = pageSuffix ? `${authorsInfo.inTextAuthor} (${pageSuffix.trim()})` : authorsInfo.inTextAuthor;
  } else {
    const titleForInText = rawTitle || rawContainer || 'Source';
    const short = shortenInTextTitle(titleForInText);
    if (titleWasItalic) {
      inTextParenthetical = `(${short}${pageSuffix})`;
      inTextNarrative = pageSuffix ? `${short} (${pageSuffix.trim()})` : short;
    } else {
      inTextParenthetical = `("${short}"${pageSuffix})`;
      inTextNarrative = pageSuffix ? `"${short}" (${pageSuffix.trim()})` : `"${short}"`;
    }
  }

  const primarySortRaw = authorsInfo.authorSortSignature
    ? `${authorsInfo.authorSortSignature} ${buildSortKey(rawTitle || rawContainer)}`
    : buildSortKey(rawTitle || rawContainer);

  return {
    segments,
    plainText,
    html,
    sortKey: primarySortRaw,
    authorSortSignature: authorsInfo.authorSortSignature,
    inTextParenthetical,
    inTextNarrative,
    missingCoreHints,
  };
}

export function sortMlaCitations(
  items: MlaCitationInput[]
): Array<{ item: MlaCitationInput; formatted: FormattedMlaCitation; repeatedAuthor: boolean }> {
  const formattedList = items.map((item) => ({
    item,
    formatted: formatMla9Citation(item),
  }));

  formattedList.sort((a, b) => a.formatted.sortKey.localeCompare(b.formatted.sortKey));

  let prevAuthorSig = '';
  return formattedList.map((entry) => {
    const sig = entry.formatted.authorSortSignature;
    const repeatedAuthor = Boolean(sig && prevAuthorSig && sig === prevAuthorSig);
    prevAuthorSig = sig;
    return {
      ...entry,
      repeatedAuthor,
    };
  });
}

export function buildWorksCitedHtmlDocument(
  items: MlaCitationInput[],
  options?: { useRepeatedAuthorDash?: boolean }
): string {
  const sorted = sortMlaCitations(items);
  const entryHtml = sorted
    .map(({ item, repeatedAuthor }) => {
      const f = formatMla9Citation(item, {
        useRepeatedAuthorDash: Boolean(options?.useRepeatedAuthorDash && repeatedAuthor),
      });
      return `<p style="font-family: 'Times New Roman', Times, serif; font-size: 12pt; line-height: 2; padding-left: 0.5in; text-indent: -0.5in; margin: 0 0 0 0;">${f.html}</p>`;
    })
    .join('\n');

  return `<h1 style="font-family: 'Times New Roman', Times, serif; font-size: 12pt; font-weight: normal; text-align: center; line-height: 2; margin: 0;">Works Cited</h1>\n${entryHtml}`;
}

export function parseUrlOrDoiHint(rawInput: string): Partial<{
  sourceType: MlaSourceType;
  doi: string;
  url: string;
  containerTitle: string;
  publicationDate: string;
  title: string;
}> {
  const text = rawInput.trim();
  if (!text) return {};

  // Check DOI pattern
  const doiMatch = text.match(/(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)?(10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+)/i);
  if (doiMatch) {
    return {
      sourceType: 'journal',
      doi: doiMatch[1],
    };
  }

  try {
    const normalized = /^https?:\/\//i.test(text) ? text : `https://${text}`;
    const parsed = new URL(normalized);
    const host = parsed.hostname.replace(/^www\./i, '');

    let sourceType: MlaSourceType = 'website';
    let containerTitle = host;

    if (host.includes('youtube.com') || host === 'youtu.be') {
      sourceType = 'video';
      containerTitle = 'YouTube';
    } else if (host.includes('vimeo.com')) {
      sourceType = 'video';
      containerTitle = 'Vimeo';
    } else if (host.includes('nytimes.com')) {
      sourceType = 'news';
      containerTitle = 'The New York Times';
    } else if (host.includes('washingtonpost.com')) {
      sourceType = 'news';
      containerTitle = 'The Washington Post';
    } else if (host.includes('bbc.com') || host.includes('bbc.co.uk')) {
      sourceType = 'news';
      containerTitle = 'BBC News';
    } else if (host.includes('reuters.com')) {
      sourceType = 'news';
      containerTitle = 'Reuters';
    } else if (host.includes('chatgpt.com') || host.includes('openai.com')) {
      sourceType = 'ai';
      containerTitle = 'ChatGPT';
    } else if (host.includes('gemini.google.com')) {
      sourceType = 'ai';
      containerTitle = 'Gemini';
    } else if (host.includes('claude.ai')) {
      sourceType = 'ai';
      containerTitle = 'Claude';
    } else if (host.includes('open.spotify.com')) {
      sourceType = 'podcast';
      containerTitle = 'Spotify';
    } else {
      const rootDomain = host.split('.')[0];
      if (rootDomain) {
        containerTitle = rootDomain.charAt(0).toUpperCase() + rootDomain.slice(1);
      }
    }

    // Extract YYYY/MM/DD from path if present
    const dateInPath = parsed.pathname.match(/\/(20\d{2}|19\d{2})\/(0?[1-9]|1[0-2])\/(0?[1-9]|[12]\d|3[01])\//);
    const publicationDate = dateInPath
      ? `${dateInPath[1]}-${dateInPath[2].padStart(2, '0')}-${dateInPath[3].padStart(2, '0')}`
      : '';

    // Derive slug title if last path segment looks like an article slug
    const pathParts = parsed.pathname.split('/').filter(Boolean);
    const lastSlug = pathParts[pathParts.length - 1] || '';
    const slugTitle =
      lastSlug.includes('-') && lastSlug.length > 8
        ? toMlaTitleCase(lastSlug.replace(/\.(?:html?|php|aspx)$/i, '').replace(/[-_]+/g, ' '))
        : '';

    return {
      sourceType,
      url: parsed.href,
      containerTitle,
      publicationDate,
      ...(slugTitle ? { title: slugTitle } : {}),
    };
  } catch {
    return {};
  }
}

export function createEmptyCitation(sourceType: MlaSourceType = 'website'): MlaCitationInput {
  const now = Date.now();
  const meta = MLA_SOURCE_TYPES.find((m) => m.id === sourceType) || MLA_SOURCE_TYPES[0];
  return {
    id: `cit_${now}_${Math.random().toString(36).slice(2, 7)}`,
    sourceType,
    authors: [
      {
        id: `auth_${now}_0`,
        firstName: '',
        middleName: '',
        lastName: '',
        isOrganization: false,
      },
    ],
    title: '',
    containerTitle: '',
    secondaryContainer: '',
    contributorRole: meta.defaultContributorRole || 'edited by',
    contributorName: '',
    version: '',
    volume: '',
    issue: '',
    publisher: '',
    publicationDate: '',
    pages: '',
    doi: '',
    url: '',
    accessedDate: '',
    stripUrlProtocol: true,
    annotation: '',
    createdAt: now,
    updatedAt: now,
  };
}
