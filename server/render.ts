// Voice + video rendering for one project.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { bundle } from '@remotion/bundler';
import { renderMedia, renderStill, selectComposition } from '@remotion/renderer';
import type { Story, StoryProps, Timing } from '../remotion/types.js';
import { languageOf } from '../remotion/languages.js';
import { DATA, PROJECTS, ROOT, SELF_URL } from './paths.js';
import { ensureDir } from './sync.js';

export type Log = (msg: string, progress?: number) => void;

const PY = process.env.STORYMAPS_PYTHON ?? path.join(ROOT, '.venv', 'bin', 'python');
/** Software WebGL (no graphics card on the server) for the 3D map. */
const GL = { gl: (process.env.SM_GL ?? 'swangle') as 'swangle' | 'angle' | 'swiftshader' | 'egl' | 'vulkan' };
const BROWSER = process.env.REMOTION_BROWSER ?? (fs.existsSync('/opt/pw-browsers/chromium_headless_shell') ? '/opt/pw-browsers/chromium_headless_shell' : undefined);

const PRON_FILE = path.join(DATA, 'pronunciations.json');

/**
 * Shared list of how the voice should say names. A value is either a respelling
 * the voice reads as English ("Diani": "Diyani") or exact phonemes from the
 * local pronunciation rules ("Nyeri": { ipa: "ˈnjɛɾi", hint: "NYEH-ri" }).
 */
export type Pron = string | { ipa?: string; hint?: string };
export function readPronunciations(): Record<string, Pron> {
  try {
    return JSON.parse(fs.readFileSync(PRON_FILE, 'utf8'));
  } catch {
    return {};
  }
}
export function writePronunciations(p: Record<string, Pron>) {
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(PRON_FILE, JSON.stringify(p, null, 2));
}
/** Phonemes must stay within what the voice model knows; reject anything else. */
export function cleanPron(v: unknown): Pron | null {
  if (typeof v === 'string') return v.trim() ? v.trim().slice(0, 80) : null;
  // a typed respelling ("NYAN-za"): the voice works out the sounds with Swahili letter rules
  if (v && typeof v === 'object' && typeof (v as any).ipa !== 'string' && typeof (v as any).hint === 'string') {
    const hint = (v as any).hint.trim().slice(0, 60);
    return /\p{L}/u.test(hint) ? { hint } : null;
  }
  if (v && typeof v === 'object' && typeof (v as any).ipa === 'string') {
    const ipa = (v as any).ipa.trim();
    if (!ipa || ipa.length > 80 || !/^[a-zæçðøŋœɐɑɒɔɕɖəɚɛɜɟɡɣɤɥɨɪɯɰɲɳɴɸɹɻɽɾʁʂʃʈʊʋʌʎʒʔʝʣʤʥʦʧʨʰʲˈˌːβθχᵊ]+$/u.test(ipa)) return null;
    const hint = typeof (v as any).hint === 'string' ? (v as any).hint.slice(0, 60) : undefined;
    return hint ? { ipa, hint } : { ipa };
  }
  return null;
}

/** Words someone listened to and said the voice already gets right. */
const OK_FILE = path.join(DATA, 'pron-ok.json');
export function readPronOk(): string[] {
  try {
    return JSON.parse(fs.readFileSync(OK_FILE, 'utf8'));
  } catch {
    return [];
  }
}
export function addPronOk(words: string[]) {
  const set = new Set(readPronOk().map((w) => w.toLowerCase()));
  for (const w of words) if (typeof w === 'string' && w.trim()) set.add(w.trim().toLowerCase().slice(0, 60));
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(OK_FILE, JSON.stringify([...set].sort(), null, 2));
}

export type PronIssue = { word: string; count: number; now: string; suggest: string; hint: string; local: boolean; source: string; url: string };
/** Words in the story the voice will probably say wrong and nobody has reviewed yet. */
export async function checkPronunciations(story: Story): Promise<PronIssue[]> {
  // the list and respellings are for the English voice; the Swahili voice reads local names itself
  if (languageOf(story.language).id !== 'en') return [];
  const known = [...Object.keys(readPronunciations()), ...readPronOk()];
  const input = path.join(DATA, `pron-check-${process.pid}-${Date.now()}.json`);
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(input, JSON.stringify({ texts: story.scenes.map((s) => s.narration), known, cache: path.join(DATA, 'pron-online.json') }));
  try {
    const out = await new Promise<string>((resolve, reject) => {
      const p = spawn(PY, [path.join(ROOT, 'voice', 'pron_check.py'), input], { stdio: ['ignore', 'pipe', 'pipe'] });
      let o = '';
      let err = '';
      p.stdout.on('data', (d) => (o += d));
      p.stderr.on('data', (d) => (err += d));
      p.on('close', (code) => (code === 0 ? resolve(o) : reject(new Error('Pronunciation check failed: ' + err.slice(-400)))));
    });
    return JSON.parse(out);
  } finally {
    fs.rmSync(input, { force: true });
  }
}

/** The narration, voice settings and pronunciations that the current audio was made from. */
const useEleven = (s: Story) => s.engine === 'elevenlabs' && !!s.elVoice;
const voiceKey = (s: Story, say: Record<string, Pron>) =>
  JSON.stringify({
    v: s.voice, sp: s.speed, ps: s.pauses ?? 1.3, say, n: s.scenes.map((x) => [x.id, x.narration]),
    ...(useEleven(s) ? { el: [s.elVoice, s.elModel ?? '', s.elSpeed ?? 0.95] } : {}),
    ...(s.language && s.language !== 'en' ? { lang: s.language } : {}),
  });

/** Run a voice script, passing its {"log"} lines on. Resolves with the exit code. */
function runVoice(script: string, args: string[], log: Log): Promise<number> {
  return new Promise((resolve, reject) => {
    const p = spawn(PY, [path.join(ROOT, 'voice', script), ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
    let err = '';
    p.stdout.on('data', (d) =>
      String(d)
        .split('\n')
        .filter(Boolean)
        .forEach((line) => {
          try {
            log(JSON.parse(line).log);
          } catch {
            /* ignore */
          }
        }),
    );
    p.stderr.on('data', (d) => (err += d));
    p.on('close', (code) => (code === 0 || code === 3 ? resolve(code) : reject(new Error('Voice failed: ' + err.slice(-800)))));
  });
}

/** Characters ElevenLabs will bill for this story (about one credit each on the standard models). */
export function elevenCharacters(story: Story) {
  return story.scenes.reduce((n, s) => n + s.narration.trim().length, 0);
}

export async function makeVoice(id: string, story: Story, log: Log): Promise<Timing> {
  await ensureDir(`projects/${id}`);
  const dir = path.join(PROJECTS, id);
  const keyFile = path.join(dir, 'voice.key');
  const timingFile = path.join(dir, 'timing.json');
  const say = readPronunciations();
  if (fs.existsSync(keyFile) && fs.readFileSync(keyFile, 'utf8') === voiceKey(story, say) && fs.existsSync(timingFile)) {
    log('Narration unchanged, reusing voice');
    return JSON.parse(fs.readFileSync(timingFile, 'utf8'));
  }
  const input = path.join(dir, 'voice-input.json');
  fs.writeFileSync(
    input,
    JSON.stringify({
      voice: story.voice, speed: story.speed, pauses: story.pauses ?? 1.3, pronunciations: say,
      elVoice: story.elVoice, elModel: story.elModel, elSpeed: story.elSpeed,
      language: languageOf(story.language).id, speechCode: languageOf(story.language).speechCode,
      scenes: story.scenes.map((s) => ({ id: s.id, text: s.narration })),
    }),
  );
  let used = story;
  const lang = languageOf(story.language);
  if (lang.needsEleven && !useEleven(story)) {
    throw new Error(`${lang.label} needs an ElevenLabs voice (the free voice speaks English only). Open Style & sound → Voice, choose ElevenLabs and pick a voice.`);
  }
  if (useEleven(story)) {
    log('Voicing with ElevenLabs' + (story.elVoiceName ? ` (${story.elVoiceName})` : ''));
    const code = await runVoice('eleven.py', [input, dir], log);
    if (code === 3 && lang.needsEleven) {
      throw new Error(`ElevenLabs credits are used up, and the free voice can't speak ${lang.label}. Top up ElevenLabs or wait for the monthly reset.`);
    }
    if (code === 3) {
      // out of credits: make the video anyway with the free voice
      log('ElevenLabs credits are used up, so this video uses the free voice instead');
      used = { ...story, engine: 'free' };
      await runVoice('voice.py', [input, dir], log);
    }
  } else {
    await runVoice('voice.py', [input, dir], log);
  }
  fs.writeFileSync(keyFile, voiceKey(used, say));
  return JSON.parse(fs.readFileSync(timingFile, 'utf8'));
}

let bundled: Promise<string> | null = null;
const getBundle = () =>
  (bundled ??= bundle({
    entryPoint: path.join(ROOT, 'remotion', 'index.ts'),
    publicDir: path.join(ROOT, 'public'),
    webpackOverride: (c) => c,
  }));

export function storyProps(id: string, story: Story, timing: Timing, withAudio: boolean): StoryProps {
  return {
    story,
    timing,
    audioSrc: withAudio ? `${SELF_URL}/files/${id}/narration.wav?k=${Date.now()}` : null,
    tileUrl: `${SELF_URL}/tiles/{z}/{x}/{y}`,
    assetBase: `${SELF_URL}/files/${id}/`,
  };
}

export async function renderVideo(id: string, story: Story, log: Log, opts: { scale?: number; frameRange?: [number, number]; out?: string } = {}): Promise<string> {
  await ensureDir(`projects/${id}`);
  const timing = await makeVoice(id, story, log);
  log('Preparing video engine');
  const serveUrl = await getBundle();
  const inputProps = storyProps(id, story, timing, true);
  const composition = await selectComposition({ serveUrl, id: 'Story', inputProps, browserExecutable: BROWSER, chromiumOptions: GL });
  const out = opts.out ?? path.join(PROJECTS, id, 'video.mp4');
  const tmp = out + '.part.mp4';
  log('Rendering video', 0);
  await renderMedia({
    serveUrl,
    composition,
    inputProps,
    codec: 'h264',
    crf: 23,
    x264Preset: 'medium',
    // cap the bitrate: busy satellite imagery otherwise makes 150MB+ files
    encodingMaxRate: '6M',
    encodingBufferSize: '12M',
    outputLocation: tmp,
    scale: opts.scale ?? 1,
    frameRange: opts.frameRange ?? null,
    concurrency: story.style?.map3d ? Math.max(1, Math.min(4, os.cpus().length)) : Math.max(1, Math.min(8, os.cpus().length)),
    browserExecutable: BROWSER,
    chromiumOptions: GL,
    timeoutInMilliseconds: 120000,
    onProgress: ({ progress }) => log('Rendering video', progress),
  });
  fs.renameSync(tmp, out);
  log('Done', 1);
  return out;
}

/** Render single frames (seconds) to JPGs; used for the cover image and layout checks. */
export async function renderStills(id: string, story: Story, timing: Timing, seconds: number[], outDir: string, compositionId = 'Story'): Promise<string[]> {
  const serveUrl = await getBundle();
  const inputProps = storyProps(id, story, timing, false);
  const composition = await selectComposition({ serveUrl, id: compositionId, inputProps, browserExecutable: BROWSER, chromiumOptions: GL });
  fs.mkdirSync(outDir, { recursive: true });
  const outs: string[] = [];
  for (const sec of seconds) {
    const frame = Math.max(0, Math.min(composition.durationInFrames - 1, Math.round(sec * composition.fps)));
    const output = path.join(outDir, `still-${String(sec).replace('.', '_')}.jpg`);
    await renderStill({ serveUrl, composition, inputProps, frame, output, imageFormat: 'jpeg', jpegQuality: 85, browserExecutable: BROWSER, chromiumOptions: GL, timeoutInMilliseconds: 120000 });
    outs.push(output);
  }
  return outs;
}

/**
 * Speak a short test line. `use` overrides entries of the shared list for this
 * test only; `raw` ignores the list (to hear how the voice says a word today).
 */
export async function sayTest(
  text: string, voice: string, use: Record<string, Pron> = {}, raw = false,
  eleven?: { elVoice: string; elModel?: string; elSpeed?: number },
  language?: string,
): Promise<string> {
  const say = raw ? {} : { ...readPronunciations(), ...use };
  const out = path.join(DATA, 'say-test.wav');
  const input = path.join(DATA, 'say-test.json');
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(input, JSON.stringify({ text, voice, speed: 0.85, pauses: 1.3, pronunciations: say, ...(eleven ?? {}),
    language: languageOf(language).id, speechCode: languageOf(language).speechCode }));
  if (eleven?.elVoice) {
    const code = await runVoice('eleven.py', ['--say', input, out], () => undefined);
    if (code === 3) throw new Error('ElevenLabs credits are used up.');
    return out;
  }
  await new Promise<void>((resolve, reject) => {
    const p = spawn(PY, [path.join(ROOT, 'voice', 'say.py'), input, out], { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    p.stderr.on('data', (d) => (err += d));
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error('Voice test failed: ' + err.slice(-400)))));
  });
  return out;
}

const BASE_TAGS: Record<string, string[]> = {
  Kenya: ['kenya', 'kenyanhistory', 'kenyantiktok', 'eastafrica', 'history', 'historytok'],
  Tanzania: ['tanzania', 'tanzaniahistory', 'eastafrica', 'history', 'historytok'],
  Uganda: ['uganda', 'ugandahistory', 'eastafrica', 'history', 'historytok'],
};

/** Caption text for the post: hook, question, sources, credits, hashtags. */
export function postCaption(story: Story): string {
  const first = story.scenes[0]?.narration.match(/[^.!?]+[.!?]/)?.[0]?.trim() ?? story.title;
  const lastText = story.scenes[story.scenes.length - 1]?.narration ?? '';
  const question = lastText.match(/[^.!?]*\?/g)?.pop()?.trim();
  const photoCredits = [...new Set(story.scenes.map((s) => s.photo?.src && s.photo.credit).filter(Boolean) as string[])];
  const tags = [...new Set([...(BASE_TAGS[story.country ?? ''] ?? ['history', 'historytok', 'africa']), ...(story.hashtags ?? []), ...({ sw: ['kiswahili'], sheng: ['sheng'], mix: [] } as Record<string, string[]>)[story.language ?? ''] ?? []])]
    .map((t) => '#' + t.replace(/^#/, '').replace(/\s+/g, ''))
    .slice(0, 8);
  const lines = [first, question && question !== first ? question + ' 👇' : '', ''];
  const ui = languageOf(story.language).ui;
  const heads = story.scenes.flatMap((s) => (s.headline?.url ? [{ title: `${s.headline.outlet}: ${s.headline.text}`, url: s.headline.url }] : []));
  const srcs = [...(story.sources ?? []), ...heads.filter((h) => !story.sources?.some((x) => x.url === h.url))];
  if (srcs.length) lines.push(ui.sources, ...srcs.map((x) => `• ${x.title} ${x.url}`), '');
  lines.push(story.credits);
  if (photoCredits.length) lines.push(...photoCredits);
  const clipCredits = [...new Set(story.scenes.map((s) => s.clip?.src && s.clip.credit).filter(Boolean) as string[])];
  if (clipCredits.length) lines.push(...clipCredits.map((c) => `Video: ${c}`));
  if (story.music?.src) lines.push(`Music: ${[story.music.title, story.music.artist].filter(Boolean).join(' – ')}${story.music.credit ? ` (${story.music.credit})` : ''}`);
  lines.push(ui.narration, '', tags.join(' '));
  return lines.filter((l, i, a) => !(l === '' && a[i - 1] === '')).join('\n').trim();
}

/** Cover image + caption, saved in the project folder. */
export async function postKit(id: string, story: Story): Promise<{ caption: string; cover: string }> {
  await ensureDir(`projects/${id}`);
  const dir = path.join(PROJECTS, id);
  const timingFile = path.join(dir, 'timing.json');
  const timing: Timing = fs.existsSync(timingFile)
    ? JSON.parse(fs.readFileSync(timingFile, 'utf8'))
    : { duration: 3, scenes: story.scenes.map((s) => ({ id: s.id, start: 0, end: 3, words: [] })) };
  const tmp = path.join(dir, '.cover');
  const [still] = await renderStills(id, story, timing, [0], tmp, 'Cover');
  fs.renameSync(still, path.join(dir, 'cover.jpg'));
  fs.rmSync(tmp, { recursive: true, force: true });
  const caption = postCaption(story);
  fs.writeFileSync(path.join(dir, 'post.txt'), caption);
  return { caption, cover: 'cover.jpg' };
}
