// Languages a story can be written and narrated in. Shared by the writer, the voice and the editor.
export type Language = 'en' | 'sw' | 'sheng' | 'mix';

export type LanguageInfo = {
  id: Language;
  label: string;
  /** a word or two under the label in the picker */
  blurb: string;
  /** ISO code sent to ElevenLabs to set the accent and number reading; null lets the model decide */
  speechCode: string | null;
  /** the free voice speaks English only */
  needsEleven: boolean;
  /** how Claude writes in this language */
  writer: string;
  /** words drawn on the video and in the post caption */
  ui: { nowPlaying: string; follow: string; sources: string; narration: string };
};

export const LANGUAGES: LanguageInfo[] = [
  {
    id: 'en',
    label: 'English',
    blurb: 'Clear storytelling English',
    speechCode: null,
    needsEleven: false,
    writer: 'Write in conversational English that a Kenyan / African audience enjoys.',
    ui: { nowPlaying: 'Now playing', follow: 'Follow for more history', sources: 'Sources:', narration: 'Narration: AI voice.' },
  },
  {
    id: 'sw',
    label: 'Kiswahili',
    blurb: 'Kiswahili sanifu, Kenyan style',
    speechCode: 'sw',
    needsEleven: true,
    writer: `Write in clear standard Kiswahili (Kiswahili sanifu) the way a Kenyan TV storyteller or radio presenter speaks: warm, simple, natural.
Use Kenyan word choices where they differ from Tanzanian ones. Don't translate place names or people's names. Song and company names stay as they are.
Headlines (tag, subtag), photo captions, cover text and title are in Kiswahili too.`,
    ui: { nowPlaying: 'Wimbo', follow: 'Tufuate kwa historia zaidi', sources: 'Vyanzo:', narration: 'Sauti: AI.' },
  },
  {
    id: 'sheng',
    label: 'Sheng',
    blurb: 'Nairobi street mix',
    speechCode: 'sw',
    needsEleven: true,
    writer: `Write in Sheng, the Nairobi street mix young Kenyans use on TikTok: Swahili sentence structure with English and Sheng words mixed in naturally
(e.g. msee, manze, mabeshte, mbogi, form, doh/ganji, mathree, keja, rada, poa, si unajua, ata, buda, maze).
Keep it easy to follow for any Kenyan, not only Nairobi youth: one or two Sheng words per sentence, not every word.
Keep it clean: no swearing, no insults about any tribe, religion or group. Facts, dates and names stay exact.
Headlines (tag, subtag), photo captions, cover text and title are in Sheng too, short and punchy.`,
    ui: { nowPlaying: 'Ngoma', follow: 'Follow kwa history zaidi', sources: 'Sources:', narration: 'Sauti: AI.' },
  },
  {
    id: 'mix',
    label: 'Swahili + English',
    blurb: 'Kenyan everyday mix',
    speechCode: null,
    needsEleven: true,
    writer: `Write the way Kenyans mix Kiswahili and English in everyday talk (like a Nairobi radio host): sentences switch between the two naturally,
roughly half and half, e.g. "Mwaka 1901, the railway finally ilifika Kisumu."
Keep it easy to follow; no Sheng slang beyond everyday words. Don't translate names.
Headlines (tag, subtag), photo captions, cover text and title use the same mix.`,
    ui: { nowPlaying: 'Now playing', follow: 'Follow kwa history zaidi', sources: 'Sources:', narration: 'Sauti: AI.' },
  },
];

export const languageOf = (id?: string): LanguageInfo => LANGUAGES.find((l) => l.id === id) ?? LANGUAGES[0];

/** ElevenLabs models that can speak Swahili; the others are English and European languages only. */
export const SWAHILI_MODELS = ['eleven_v4', 'eleven_v3'];
