// The story format. Claude writes this; the editor lets you change it; the renderer draws it.

export type LngLat = [number, number]; // [longitude, latitude]

export type TagColor = 'lime' | 'orange' | 'pink' | 'cyan' | 'white';

export type Place = {
  name: string;
  lngLat: LngLat;
  color?: TagColor;
};

export type Shape = {
  name?: string;
  kind: 'area' | 'route';
  coords: LngLat[];
  color?: TagColor;
  /** route only: draw a boat travelling along it */
  vessel?: boolean;
  /** route only: draw as a dashed line */
  dashed?: boolean;
};

export type Camera = {
  center: LngLat;
  zoom: number; // web-map zoom (11 = city, 14 = neighbourhood, 16 = street)
  /** map rotation in degrees, clockwise (-45..45) */
  bearing?: number;
  /** 3D tilt in degrees: 0 = straight down, 30 = looking towards the horizon */
  tilt?: number;
};

/** What the camera does once it has arrived in a scene. */
export type CameraMove = 'push' | 'pull' | 'still' | 'pan-left' | 'pan-right' | 'orbit' | 'rise';
/** How the camera gets into a scene from the previous one. */
export type Transition = 'fly' | 'cut';

/** Look of the on-screen text. */
export type TextStyle = 'poster' | 'documentary' | 'archive' | 'street' | 'neon' | 'bold';
/** pop = one big word at a time; phrase = a few words with the spoken one highlighted;
 * explainer = short lines of small words with one big word, near the top (news-explainer look) */
export type CaptionMode = 'pop' | 'phrase' | 'explainer';

export type StyleSettings = {
  text?: TextStyle;
  captions?: CaptionMode;
  /** Real 3D landscape (hills, valleys, sky) instead of the flat satellite map. */
  map3d?: boolean;
};

export type Photo = {
  src: string; // URL or project asset path
  caption?: string;
  credit?: string;
};

/** A real news headline shown as a newspaper clipping. Only ever a headline that was actually published. */
export type Headline = {
  outlet: string; // e.g. "The Standard"
  date?: string; // as printed, e.g. "19 Dec 2026"
  text: string;
  /** words to mark with a highlighter */
  highlight?: string[];
  url?: string;
};

/** Small animated infographics. */
export type Graphic =
  | { kind: 'counter'; n: number; total?: number } // "3 of 10" list counter
  | { kind: 'bars'; items: { label: string; value: number }[]; unit?: string } // horizontal bars that grow
  | { kind: 'timer'; value: number; unit?: string; label?: string } // stopwatch running up to value
  | { kind: 'stat'; value: string; label?: string }; // one big number

/** A video clip that fills the screen for the scene (instead of the map). */
export type Clip = {
  src: string; // project file or URL
  duration?: number; // seconds, so short clips loop
  start?: number; // seconds into the clip
  credit?: string;
};

export type Song = { title: string; artist?: string; year?: string; label?: string /* default "Now playing" */ };

export type Scene = {
  id: string;
  narration: string;
  camera: Camera;
  tag?: string; // big headline chip at the top
  subtag?: string; // smaller chip under it
  tagColor?: TagColor;
  year?: string; // big year stamp
  pins?: string[]; // ids from story.places
  shapes?: string[]; // ids from story.shapes
  photo?: Photo;
  /** "Now playing" card for a song the scene talks about. */
  song?: Song;
  headline?: Headline;
  graphic?: Graphic;
  clip?: Clip;
  /** Let the music play at full volume in this scene (e.g. to hear the song). */
  musicUp?: boolean;
  /** camera move while the scene plays (default push) */
  move?: CameraMove;
  /** strength of the move: 0.5 subtle, 1 normal, 2 strong */
  moveAmount?: number;
  /** how the camera enters this scene (default fly) */
  transition?: Transition;
};

export type Brand = {
  handle: string; // e.g. @yourpage
  accent: string; // main highlight colour
  /** logo image in the project folder, shown top left */
  logo?: string;
  /** series label top right, e.g. "HISTORY" or "EXPLAINER" */
  series?: string;
};

export type Story = {
  title: string;
  country?: string;
  voice: string;
  speed: number;
  pauses?: number; // pause length multiplier (1.3 = relaxed storyteller)
  /** Narrator: the free local voice (default) or ElevenLabs. */
  /** language of the narration and on-screen text (default English) */
  language?: 'en' | 'sw' | 'sheng' | 'mix';
  engine?: 'free' | 'elevenlabs';
  elVoice?: string; // ElevenLabs voice_id
  elVoiceName?: string;
  elModel?: string; // eleven_multilingual_v2 | eleven_v4 | eleven_flash_v2_5
  elSpeed?: number; // ElevenLabs speed, 0.7-1.2
  brand: Brand;
  credits: string;
  places: Record<string, Place>;
  shapes: Record<string, Shape>;
  scenes: Scene[];
  sources?: { title: string; url: string }[];
  /** Background music, ducked automatically under the narration. */
  music?: Music;
  /** Big text for the cover image, e.g. "HOW JUMIA STARTED". Defaults to the title. */
  coverText?: string;
  /** Extra hashtags for the post caption, without '#'. */
  hashtags?: string[];
  /** Whoosh on map flights, pop on photos, thump on years. Default on. */
  sfx?: boolean;
  /** Fonts and caption style. */
  style?: StyleSettings;
};

export type Music = {
  src: string; // file in the project folder, e.g. "music.mp3"
  volume: number; // 0-1 while nobody is speaking (default 0.25)
  duck: number; // share of `volume` kept under the voice (default 0.3)
  start: number; // seconds into the track to begin
  title?: string;
  artist?: string;
  credit?: string; // licence / source line shown in the post caption
};

export type Word = { text: string; start: number; end: number };

export type Timing = {
  duration: number;
  scenes: { id: string; start: number; end: number; words: Word[] }[];
};

export type StoryProps = {
  story: Story;
  timing: Timing;
  audioSrc: string | null;
  /** tile URL template served by our own server, e.g. http://localhost:3000/tiles/{z}/{x}/{y} */
  tileUrl: string;
  /** base URL for relative photo paths */
  assetBase: string;
};
