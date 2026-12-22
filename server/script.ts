import fs from 'node:fs';
// Writes a story script with Claude: step 1 researches the topic on the web,
// step 2 turns the research into the structured Story format the renderer draws.
import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';
import type { Graphic, Headline, Story } from '../remotion/types.js';
import { languageOf, type Language } from '../remotion/languages.js';

// Sonnet 5.5 costs half as much per token as Opus 5.5. STORYMAPS_WRITER_MODEL=claude-opus-5-5 switches back.
const MODEL = process.env.STORYMAPS_WRITER_MODEL || 'claude-sonnet-5-5';
// $ per million tokens (input, output) and per web search, for the cost note in the log
const PRICE: Record<string, [number, number]> = { 'claude-sonnet-5-5': [2, 10], 'claude-opus-5-5': [4, 20] };
const SEARCH_PRICE = 10 / 1000;
type Usage = { input: number; output: number; searches: number };
function addUsage(u: Usage, msg: { usage: Anthropic.Beta.BetaUsage }) {
  u.input += (msg.usage.input_tokens ?? 0) + (msg.usage.cache_creation_input_tokens ?? 0) + (msg.usage.cache_read_input_tokens ?? 0);
  u.output += msg.usage.output_tokens ?? 0;
  u.searches += msg.usage.server_tool_use?.web_search_requests ?? 0;
}
function costNote(u: Usage) {
  const [pi, po] = PRICE[MODEL] ?? [0, 0];
  const usd = (u.input * pi + u.output * po) / 1e6 + u.searches * SEARCH_PRICE;
  return `${MODEL}: ${u.input} input + ${u.output} output tokens, ${u.searches} web searches ≈ $${usd.toFixed(2)}`;
}
const BETAS = ['server-side-fallback-2026-07-01'];

const client = new Anthropic();

const color = z.enum(['lime', 'orange', 'pink', 'cyan', 'white']);
const lngLat = z.array(z.number()).describe('[longitude, latitude]');

const StorySchema = z.object({
  title: z.string(),
  places: z
    .array(z.object({ id: z.string(), name: z.string(), lngLat, color }))
    .describe('Pins. Real coordinates, accurate to the actual site.'),
  shapes: z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        kind: z.enum(['area', 'route']),
        coords: z.array(lngLat).describe('Polygon ring (area) or line (route), 3-30 points, real coordinates'),
        color,
        vessel: z.boolean().describe('route only: animate a boat along it'),
        dashed: z.boolean(),
      }),
    )
    .describe('Outlines of areas and routes such as a ferry crossing, a railway, a march'),
  scenes: z.array(
    z.object({
      id: z.string(),
      narration: z.string().describe('What the voice says. 1-3 short spoken sentences. Years written as digits.'),
      camera: z.object({ center: lngLat, zoom: z.number().describe('11 city, 13 district, 15 neighbourhood, 17 street') }),
      tag: z.string().describe('Punchy headline chip, max 4 words, or empty'),
      subtag: z.string().describe('Optional smaller line, or empty'),
      tagColor: color,
      year: z.string().describe('Year stamp for this scene if it is about a date, else empty'),
      pins: z.array(z.string()).describe('place ids to show'),
      shapes: z.array(z.string()).describe('shape ids to show'),
      photoQuery: z.string().describe('Wikimedia Commons search terms for a real photo of what is described, or empty'),
      photoCaption: z.string(),
      song: z
        .object({ title: z.string(), artist: z.string(), year: z.string() })
        .describe('If this scene is about one song, its title/artist/year for a "Now playing" card; otherwise all empty strings'),
      headline: z
        .string()
        .describe(
          'A REAL published news headline from the research, as a newspaper clipping, written as: outlet | date as printed | exact headline | URL | words to highlight, comma-separated. ' +
            'Example: "Business Daily | 12 Apr 2019 | Jumia shares soar on debut | https://... | soar". Only if the research notes contain that exact headline and URL; never write or paraphrase one. Otherwise empty.',
        ),
      graphic: z
        .string()
        .describe(
          'An optional infographic, empty for most scenes. Numbers must come from the research. One of: ' +
            '"stat: $14.50 | first share price" (one striking number), "counter: 3/5" (item 3 of a list of 5), ' +
            '"bars: 2013=20, 2016=45, 2019=81 | k sellers" (2-5 values), "timer: 17 | min | stuck in traffic" (a duration).',
        ),
      videoQuery: z
        .string()
        .describe('Wikimedia Commons search terms for a real free video clip to show full screen instead of the map (e.g. "Mombasa ferry Likoni"), or empty. Use rarely: at most 2 scenes.'),
    }),
  ),
  coverText: z.string().describe('2-6 punchy words for the cover image, e.g. "HOW JUMIA STARTED"'),
  hashtags: z.array(z.string()).describe('2-4 topic hashtags without #, e.g. ["mombasa", "taarab"]'),
  sources: z.array(z.object({ title: z.string(), url: z.string() })),
});

const STYLE = `You write scripts for short vertical history videos told over a satellite map (TikTok / Reels / Shorts, 60-120 seconds).
Style:
- Open with a hook in the first scene: a question or a surprising claim. No "welcome back", no "in this video".
- Local names spelled correctly.
- 8-14 scenes; each scene moves the camera to a real place and says one idea.
- Every fact must come from the research notes. Where sources disagree, say so in the narration ("some records say..."). Never invent dates, names or numbers.
- Figures that only the company or organisation itself reports are said as such ("the company says...").
- Never claim something "trended" or "went viral" unless the research shows it; say "a hit across the coast in its day" instead.
- Write years as digits; write money with a currency symbol ($14.50, KSh 200).
- Open with a bold statement or surprising fact, not a question: the first line must stop the scroll.
- At most two numbers per scene; keep the rest for the caption. Listeners can't re-read.
- Tell it as a story: a person, a moment, a detail people can picture (a carriage on a museum lawn, a lion's claws).
- End with a question that invites comments, e.g. "Which crossing do you use?"
Visual extras (use them to keep the eye busy, but never more than one per scene):
- headline: when the research found a real news headline about the topic, show it once, early (scene 1 or 2). Copy it exactly with its outlet, date and URL. Never invent one.
- graphic: a counter when the script walks through a numbered list ("reason 3 of 5"); bars to compare 2-5 numbers; a timer for a duration that matters (hours stuck, minutes to cross); a stat for one striking number. 2-4 graphics in a whole video.
- videoQuery: a real clip of the place or thing, only where moving footage adds something the map can't (a ferry crossing, a train, a market). At most 2.`;

/** The style rules plus how to write in the chosen language. */
function styleFor(language?: string) {
  const lang = languageOf(language);
  let st = STYLE + `\n\nLanguage: ${lang.label}.\n${lang.writer}`;
  if (lang.id !== 'en') st = st.replace('("some records say...")', '(in the chosen language)').replace('e.g. "Which crossing do you use?"', 'in the chosen language');
  return st;
}

/** "outlet | date | headline | url | highlight, words" -> Headline (only with a real link). */
export function toHeadline(raw?: string): Headline | undefined {
  const [outlet, date, text, url, hl] = (raw ?? '').split('|').map((x) => x.trim());
  if (!outlet || !text || !/^https?:\/\//.test(url ?? '')) return undefined;
  return { outlet, date: date || undefined, text, url, highlight: (hl ?? '').split(',').map((x) => x.trim()).filter((x) => x && text.includes(x)) };
}

/** The writer's one-line graphic ("stat: $14.50 | first share price") -> Graphic, or nothing. */
export function toGraphic(raw?: string): Graphic | undefined {
  const m = /^\s*(stat|counter|bars|timer)\s*:\s*(.+)$/i.exec(raw ?? '');
  if (!m) return undefined;
  const kind = m[1].toLowerCase();
  const parts = m[2].split('|').map((x) => x.trim());
  if (kind === 'stat') return parts[0] ? { kind: 'stat', value: parts[0], label: parts[1] || undefined } : undefined;
  if (kind === 'counter') {
    const c = /(\d+)\s*(?:\/\s*(\d+))?/.exec(parts[0]);
    return c ? { kind: 'counter', n: Number(c[1]), total: c[2] ? Number(c[2]) : undefined } : undefined;
  }
  if (kind === 'timer') {
    const v = Number.parseFloat(parts[0]);
    return v > 0 ? { kind: 'timer', value: v, unit: parts[1] || undefined, label: parts[2] || undefined } : undefined;
  }
  const items = parts[0]
    .split(',')
    .map((x) => x.split('='))
    .filter((x) => x.length === 2 && x[0].trim() && Number.isFinite(Number.parseFloat(x[1])))
    .map(([label, v]) => ({ label: label.trim(), value: Number.parseFloat(v) }))
    .slice(0, 5);
  return items.length >= 2 ? { kind: 'bars', items, unit: parts[1] || undefined } : undefined;
}

export type Progress = (msg: string) => void;

async function research(topic: string, country: string, notes: string, log: Progress, usage: Usage): Promise<string> {
  log('Researching sources on the web');
  const messages: Anthropic.Beta.BetaMessageParam[] = [
    {
      role: 'user',
      content: `Research this history topic for a short video: "${topic}" (${country}).
${notes ? `Notes from the creator: ${notes}\n` : ''}
Find dates, names, places (with precise coordinates where you can), numbers, and what the places look like today.
Note where sources disagree. If you find news articles about it, copy 1-3 headlines exactly as published, each with the outlet, the date and the URL.
Return compact research notes with a list of source URLs at the end.`,
    },
  ];
  // web search can pause a long turn; send it back to continue
  for (let i = 0; i < 4; i++) {
    const msg = await client.beta.messages
      .stream({
        model: MODEL,
        max_tokens: 32000,
        betas: BETAS,
        fallbacks: 'default',
        output_config: { effort: 'high' },
        tools: [{ type: 'web_search_20260318', name: 'web_search', max_uses: 8 }],
        messages,
      })
      .finalMessage();
    addUsage(usage, msg);
    if (msg.stop_reason === 'refusal') throw new Error('Claude declined to research this topic.');
    if (msg.stop_reason === 'pause_turn') {
      messages.push({ role: 'assistant', content: msg.content });
      continue;
    }
    return msg.content
      .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text')
      .map((b) => b.text)
      .join('');
  }
  throw new Error('Research did not finish.');
}

export async function writeStory(
  opts: { topic: string; country: string; notes: string; handle: string; language?: Language; researchFile?: string },
  log: Progress,
): Promise<Story & { _photoQueries: Record<string, string>; _videoQueries: Record<string, string> }> {
  const usage: Usage = { input: 0, output: 0, searches: 0 };
  // research is the costly step: keep it, so a failed or repeated write of the same story reuses it
  let notes = '';
  if (opts.researchFile && fs.existsSync(opts.researchFile)) {
    notes = fs.readFileSync(opts.researchFile, 'utf8');
    log('Reusing the research from the last attempt');
  } else {
    notes = await research(opts.topic, opts.country, opts.notes, log, usage);
    if (opts.researchFile) fs.writeFileSync(opts.researchFile, notes);
  }
  log('Writing the script');
  const res = await client.beta.messages.parse({
    model: MODEL,
    max_tokens: 16000,
    betas: BETAS,
    fallbacks: 'default',
    output_config: { effort: 'high', format: betaZodOutputFormat(StorySchema) },
    system: styleFor(opts.language),
    messages: [
      {
        role: 'user',
        content: `Topic: ${opts.topic} (${opts.country})\n\nResearch notes:\n${notes}\n\nWrite the video script in ${languageOf(opts.language).label}.`,
      },
    ],
  });
  addUsage(usage, res);
  console.log('[writer] ' + costNote(usage));
  log('Script written (' + costNote(usage) + ')');
  if (res.stop_reason === 'refusal') throw new Error('Claude declined to write this script.');
  const out = res.parsed_output;
  if (!out) throw new Error('The script came back in the wrong shape. Try again.');

  const ll = (a: number[]) => [a[0], a[1]] as [number, number];
  const photoQueries: Record<string, string> = {};
  const videoQueries: Record<string, string> = {};
  const story: Story & { _photoQueries: Record<string, string>; _videoQueries: Record<string, string> } = {
    title: out.title,
    country: opts.country,
    language: opts.language && opts.language !== 'en' ? opts.language : undefined,
    // the free voice speaks English only
    ...(languageOf(opts.language).needsEleven ? { engine: 'elevenlabs' as const } : {}),
    voice: 'am_michael',
    speed: 0.85,
    pauses: 1.3,
    brand: { handle: opts.handle, accent: '#C8F53A', series: 'History' },
    style: { captions: 'explainer' },
    credits: 'Imagery © Esri, Maxar, Earthstar Geographics · Map data © OpenStreetMap contributors',
    places: Object.fromEntries(out.places.map((p) => [p.id, { name: p.name, lngLat: ll(p.lngLat), color: p.color }])),
    shapes: Object.fromEntries(
      out.shapes.map((s) => [
        s.id,
        { name: s.name, kind: s.kind, coords: s.coords.map(ll), color: s.color, vessel: s.vessel, dashed: s.dashed },
      ]),
    ),
    scenes: out.scenes.map((s) => {
      if (s.photoQuery) photoQueries[s.id] = s.photoQuery;
      if (s.videoQuery) videoQueries[s.id] = s.videoQuery;
      return {
        id: s.id,
        narration: s.narration,
        camera: { center: ll(s.camera.center), zoom: s.camera.zoom },
        tag: s.tag || undefined,
        subtag: s.subtag || undefined,
        tagColor: s.tagColor,
        year: s.year || undefined,
        pins: s.pins,
        shapes: s.shapes,
        photo: s.photoQuery ? { src: '', caption: s.photoCaption } : undefined,
        song: s.song?.title ? { title: s.song.title, artist: s.song.artist || undefined, year: s.song.year || undefined } : undefined,
        headline: toHeadline(s.headline),
        graphic: toGraphic(s.graphic),
      };
    }),
    coverText: out.coverText || undefined,
    hashtags: out.hashtags?.map((h) => h.replace(/^#/, '')).filter(Boolean),
    sources: out.sources,
    _photoQueries: photoQueries,
    _videoQueries: videoQueries,
  };
  return story;
}


const TranslationSchema = z.object({
  title: z.string(),
  coverText: z.string(),
  scenes: z.array(
    z.object({
      id: z.string(),
      narration: z.string(),
      tag: z.string(),
      subtag: z.string(),
      photoCaption: z.string(),
      graphicLabel: z.string(),
    }),
  ),
});

/**
 * The same story in another language: narration, headlines, captions, title and cover.
 * Map, photos and timing choices stay as they are. No web search, so it costs a few cents.
 */
export async function translateStory(story: Story, language: Language, log: Progress): Promise<Story> {
  const lang = languageOf(language);
  const usage: Usage = { input: 0, output: 0, searches: 0 };
  log(`Rewriting the script in ${lang.label}`);
  const source = {
    title: story.title,
    coverText: story.coverText ?? '',
    scenes: story.scenes.map((s) => ({ id: s.id, narration: s.narration, tag: s.tag ?? '', subtag: s.subtag ?? '', photoCaption: s.photo?.caption ?? '', graphicLabel: s.graphic && 'label' in s.graphic ? (s.graphic.label ?? '') : '' })),
  };
  const res = await client.beta.messages.parse({
    model: MODEL,
    max_tokens: 16000,
    betas: BETAS,
    fallbacks: 'default',
    output_config: { effort: 'medium', format: betaZodOutputFormat(TranslationSchema) },
    system: styleFor(language),
    messages: [
      {
        role: 'user',
        content: `Here is a finished video script as JSON. Rewrite it in ${lang.label} so it sounds written in that language from the start, not translated.
Keep every scene, its id and its order. Keep every fact, date, number and name exactly. Each scene says the same thing in about the same length, so the map moves still fit.
Empty fields stay empty. Headlines (tag) stay short (max 4 words).

${JSON.stringify(source, null, 1)}`,
      },
    ],
  });
  addUsage(usage, res);
  if (res.stop_reason === 'refusal') throw new Error('Claude declined to rewrite this script.');
  const out = res.parsed_output;
  if (!out) throw new Error('The rewrite came back in the wrong shape. Try again.');
  log(`Script rewritten (${costNote(usage)})`);
  const byId = new Map(out.scenes.map((s) => [s.id, s]));
  const copy: Story = JSON.parse(JSON.stringify(story));
  copy.title = out.title || story.title;
  copy.coverText = out.coverText || story.coverText;
  copy.language = language === 'en' ? undefined : language;
  if (lang.needsEleven) copy.engine = 'elevenlabs';
  for (const sc of copy.scenes) {
    const t = byId.get(sc.id);
    if (!t) throw new Error(`The rewrite skipped scene ${sc.id}. Try again.`);
    sc.narration = t.narration;
    sc.tag = t.tag || undefined;
    sc.subtag = t.subtag || undefined;
    if (sc.photo) sc.photo.caption = t.photoCaption;
    if (sc.graphic && 'label' in sc.graphic && t.graphicLabel) sc.graphic.label = t.graphicLabel;
  }
  return copy;
}
