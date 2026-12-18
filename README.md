# StoryMaps Studio

Turns a history topic into a vertical (1080×1920) map video: satellite map with camera flights,
glowing outlines and routes, pins, year stamps, photo cards, word-by-word captions and an AI voice.

**Flow:** type a topic → Claude researches it on the web and writes the script → the app places it
on the map and finds free-licence photos → you review and edit → Render MP4.

## Parts
| Folder | What it does |
|---|---|
| `server/` | Web server and API: projects, jobs, map tiles (cached on disk), photo search, Claude script writer |
| `voice/voice.py` | AI voice (Kokoro, runs locally, no per-video cost) and word timings (Whisper) for captions |
| `remotion/` | The video template: map, overlays, captions, photo cards (React + Remotion) |
| `web/` | The editor in the browser, with a live preview |
| `examples/` | Story files you can import (the Mombasa ferry pilot) |

## Run it
Needs Node 22, Python 3.11+, ffmpeg.

```bash
npm install
python3 -m venv .venv && .venv/bin/pip install -r voice/requirements.txt
mkdir -p models && cd models && \
  curl -LO https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/kokoro-v1.0.onnx && \
  curl -LO https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/voices-v1.0.bin && cd ..
npm run build          # builds the web editor
export ANTHROPIC_API_KEY=...   # for "Write my story" (Claude). Without it you can still import story files.
npm start              # http://localhost:3000
```

Settings (environment variables):
- `ANTHROPIC_API_KEY`: lets Claude research and write scripts.
- `MAP_PROVIDER`: `esri` (default) or `mapbox` (also set `MAPBOX_TOKEN`).
- `PORT`: default 3000.
- Behind an HTTPS proxy, start Node with `NODE_USE_ENV_PROXY=1`.

## Licences to sort out before you monetise
- **Map imagery:** Esri World Imagery is fine for testing with credit. For a commercial channel, get an
  Esri or Mapbox plan that covers video use, then switch `MAP_PROVIDER`.
- **Remotion** (the video engine) is free for individuals and companies of up to 3 people; larger
  companies need a Remotion company licence.
- **Photos:** search only returns CC0, CC BY, CC BY-SA and public-domain images from Wikimedia
  Commons. Keep the credit line the app fills in.
- **Voice:** Kokoro is Apache-2.0, so it's fine for commercial use.

## Local pronunciations

The voice is American English, so it gets many Kenyan names wrong (Nyeri as
"NIGH-ree", Kibera as "KYE-bra"). Before the voice is made, the editor runs a
check (`voice/pron_check.py`) that finds words likely to sound off: words that
are rare in English and spelled like Swahili/Kenyan words, plus unusual
capitalised names. For each it suggests a reading from local sound rules
(`voice/lexicon.py`: a = ah, e = eh, i = ee, o = oh, u = oo; ny, ng', ch, dh, th;
stress on the second-to-last syllable), e.g. ki-BEH-ra.

You hear both versions and choose **Local** or **Sounds fine**. Choices are
saved in `data/pronunciations.json` (local readings are stored as phonemes) and
`data/pron-ok.json` (words that already sound right), so each word is only asked
once. Brand names (Jumia) and non-Swahili names (Kipchoge) are flagged too, but
their suggestion is a guess: listen before choosing.

## Music, sound effects and song cards

- **Music & sound** panel (next to the preview): upload a track you have the rights to. It loops,
  fades in/out, and is automatically lowered while the narrator speaks ("Under the voice").
  Use the "Licence / source" field so it appears in the post caption.
- **Sound effects** (on by default): a whoosh on long map flights, a pop when a photo or song card
  appears, a thump on year stamps. They are synthesised (`public/sfx/`), so there are no licence issues.
- **Song card** (per scene): a "Now playing"-style card with title, artist and year, and an editable
  label, e.g. "The 1993 hit" when the background track is not the song itself.
- Popular songs are copyrighted. Post without them and add the song from TikTok's sound library,
  or use your own or public-domain recordings.

## Post kit

The **Post kit** button makes `cover.jpg` (map, big title, handle) and `post.txt`: hook, closing
question, sources, photo/music credits, AI-voice note and hashtags (from the story's country plus
`hashtags`). Set `coverText` in the story to change the cover words.

## Layout

Text is kept out of the areas TikTok/Reels cover (top tabs, bottom caption, right icons): see
`SAFE` in `remotion/Story.tsx`. Year stamps move to avoid pin labels; photos wait until the camera
has landed.
