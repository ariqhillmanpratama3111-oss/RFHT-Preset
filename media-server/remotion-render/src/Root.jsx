import React from 'react';
import {Composition} from 'remotion';
import {RFHTMotion} from './RFHTMotion.jsx';

const defaultProps = {
  title: 'RFHT MOTION',
  titleText: 'RFHT MOTION',
  narrative: '',
  style: 'Cinematic 2D',
  mood: 'Cinematic and emotional',
  width: 1920,
  height: 1080,
  fps: 30,
  durationInFrames: 450,
  scenes: [],
  audioSrc: null,
};

export const Root = () => (
  <Composition
    id="RFHTMotion"
    component={RFHTMotion}
    width={1920}
    height={1080}
    fps={30}
    durationInFrames={450}
    defaultProps={defaultProps}
    calculateMetadata={({props}) => ({
      width: Number(props.width) || 1920,
      height: Number(props.height) || 1080,
      fps: Number(props.fps) || 30,
      durationInFrames: Number(props.durationInFrames) || 450,
    })}
  />
);
