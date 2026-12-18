import React from 'react';
import { Composition } from 'remotion';
import { CoverStill, OUTRO_SECONDS, StoryVideo } from './Story';
import type { StoryProps } from './types';

const FPS = 30;

const defaultProps: StoryProps = {
  story: {
    title: 'Preview',
    voice: 'am_michael',
    speed: 1,
    brand: { handle: '@yankeestories', accent: '#C8F53A' },
    credits: '',
    places: {},
    shapes: {},
    scenes: [{ id: 's1', narration: 'Hello', camera: { center: [39.66, -4.06], zoom: 12 } }],
  },
  timing: { duration: 3, scenes: [{ id: 's1', start: 0, end: 3, words: [] }] },
  audioSrc: null,
  tileUrl: 'http://localhost:3000/tiles/{z}/{x}/{y}',
  assetBase: 'http://localhost:3000/',
};

export const Root: React.FC = () => (
  <>
  <Composition
    id="Cover"
    component={CoverStill}
    width={1080}
    height={1920}
    fps={FPS}
    durationInFrames={1}
    defaultProps={defaultProps}
  />
  <Composition
    id="Story"
    component={StoryVideo}
    width={1080}
    height={1920}
    fps={FPS}
    durationInFrames={90}
    defaultProps={defaultProps}
    calculateMetadata={({ props }) => ({
      durationInFrames: Math.ceil((props.timing.duration + OUTRO_SECONDS) * FPS),
    })}
  />
  </>
);
