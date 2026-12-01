import React from 'react';
import {
  AbsoluteFill,
  Audio,
  Sequence,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';

const clamp = {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'};
const palettes = {
  'Modern manga': {bg: '#f4efe8', fg: '#17151b', muted: '#68616a', accent: '#f04452', second: '#f2ca4b'},
  'Cinematic 2D': {bg: '#10131d', fg: '#ffffff', muted: '#c6c4d2', accent: '#f4b95f', second: '#7c8cff'},
  'Stylized 3D': {bg: '#101026', fg: '#ffffff', muted: '#c6c6e7', accent: '#9b83ff', second: '#55d6d1'},
  'Soft minimal': {bg: '#f3f0e9', fg: '#222329', muted: '#77736f', accent: '#a5bda9', second: '#d6b19d'},
  'Neon cyberpunk': {bg: '#090b18', fg: '#f8f8ff', muted: '#b4bad4', accent: '#ff4fd8', second: '#45e7ff'},
  'Photoreal-inspired 3D': {bg: '#111318', fg: '#f9f7f2', muted: '#c3c0bc', accent: '#d1a76f', second: '#8aa8c7'},
};
const layouts = ['hero', 'split', 'editorial', 'kinetic', 'quote', 'closing'];
const safeText = (value, fallback = '') => String(value ?? fallback).replace(/[\r\t]+/g, ' ').trim();
const safeColor = (value, fallback) => /^#[0-9a-fA-F]{6}$/.test(String(value || '')) ? value : fallback;

const Shape = ({kind, color, secondary, frame, width, height, layout}) => {
  const angle = frame * 0.42;
  const centered = layout === 'editorial' || layout === 'quote';
  const large = layout === 'hero' || layout === 'kinetic' || layout === 'closing';
  const size = Math.min(width, height) * (large ? 0.43 : 0.34);
  const common = {
    position: 'absolute',
    width: size,
    height: size,
    right: centered ? '12%' : '8%',
    top: layout === 'quote' ? '5%' : '15%',
    opacity: 0.78,
    transform: `translate3d(${Math.sin(frame / 27) * 24}px, ${Math.cos(frame / 34) * 20}px, 0) rotate(${angle}deg)`,
  };
  if (kind === 'cube') return <div style={{...common, border: `${Math.max(4, width * 0.004)}px solid ${color}`, borderRadius: 8, transform: `${common.transform} rotateX(54deg) rotateY(42deg)`, boxShadow: `inset 0 0 50px ${color}33, 18px 18px 0 ${secondary}44`}} />;
  if (kind === 'sphere') return <div style={{...common, borderRadius: '50%', background: `radial-gradient(circle at 32% 28%, #ffffff, ${secondary} 22%, ${color} 58%, #080912 100%)`, boxShadow: `0 35px 100px ${color}55`}} />;
  if (kind === 'knot') return <div style={{...common, border: `${Math.max(12, width * 0.026)}px solid ${color}`, borderRadius: '48%', transform: `${common.transform} rotateX(58deg)`, boxShadow: `0 0 0 ${Math.max(7, width * 0.012)}px ${secondary}55, 0 24px 70px ${color}44`}} />;
  return <div style={{...common, border: `${Math.max(12, width * 0.025)}px solid ${color}`, borderRadius: '50%', boxShadow: `0 0 0 ${Math.max(8, width * 0.014)}px ${secondary}44, 0 25px 90px ${color}55`}} />;
};

const Scene = ({scene, index, total, projectTitle, palette, width, height, styleName, narrative}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const entrance = spring({frame, fps, config: {damping: 19, stiffness: 86, mass: 0.92}});
  const exit = interpolate(frame, [Math.max(0, fps * 2.55), fps * 3], [1, 0], clamp);
  const color = safeColor(scene.color, palette.accent);
  const headline = safeText(scene.headline || scene.visual || projectTitle, projectTitle).slice(0, 100);
  const subline = safeText(scene.action || scene.camera || narrative, 'A story told through motion and rhythm.').slice(0, 220);
  const label = safeText(scene.label || `CHAPTER ${String(index + 1).padStart(2, '0')}`, `CHAPTER ${index + 1}`).slice(0, 32);
  const layout = layouts.includes(scene.layout) ? scene.layout : layouts[index % layouts.length];
  const isManga = styleName === 'Modern manga';
  const isSoft = styleName === 'Soft minimal';
  const centered = layout === 'editorial' || layout === 'quote' || layout === 'closing';
  const headlineFont = layout === 'kinetic' ? 0.105 : layout === 'quote' ? 0.066 : layout === 'closing' ? 0.084 : headline.length > 42 ? 0.052 : 0.075;
  const headlineBox = layout === 'split'
    ? {left: '8%', right: '43%', top: '25%', textAlign: 'left'}
    : layout === 'kinetic'
      ? {left: '7%', right: '7%', top: '30%', textAlign: 'left'}
      : layout === 'quote'
        ? {left: '12%', right: '12%', top: '23%', textAlign: 'center'}
        : layout === 'editorial'
          ? {left: '11%', right: '11%', top: '24%', textAlign: 'center'}
          : layout === 'closing'
            ? {left: '10%', right: '10%', top: '30%', textAlign: 'center'}
            : {left: '8%', right: '23%', top: '25%', textAlign: 'left'};
  const panel = {
    position: 'absolute', left: layout === 'quote' || layout === 'closing' ? '12%' : '8%',
    right: layout === 'quote' || layout === 'closing' ? '12%' : '8%',
    bottom: layout === 'kinetic' ? '8%' : '12%',
    padding: `${Math.round(height * 0.027)}px ${Math.round(width * 0.035)}px`,
    borderLeft: centered ? 'none' : `${Math.max(5, Math.round(width * 0.005))}px solid ${color}`,
    borderTop: layout === 'quote' ? `1px solid ${color}88` : 'none',
    background: layout === 'quote' ? 'transparent' : isManga ? 'rgba(255,253,248,.88)' : isSoft ? 'rgba(255,255,255,.70)' : 'rgba(8,10,20,.42)',
    boxShadow: isManga ? `${Math.round(width * 0.008)}px ${Math.round(width * 0.008)}px 0 #17151b` : '0 20px 70px rgba(0,0,0,.18)',
    textAlign: centered ? 'center' : 'left',
    transform: `translate3d(0, ${(1 - entrance) * 48}px, 0)`,
    opacity: exit,
  };
  const titleColor = isManga || isSoft ? palette.fg : '#fff';
  const trackWidth = interpolate(frame, [0, Math.max(1, fps * 1.1)], [0, width * (layout === 'kinetic' ? 0.42 : 0.24)], clamp);
  const rotate = (frame / fps) * 6.5;
  const transitionName = safeText(scene.transition || 'fade').toLowerCase();
  const transitionProgress = interpolate(frame, [0, Math.max(1, fps * 0.42)], [1, 0], clamp);
  const isWipe = transitionName.includes('wipe') || transitionName.includes('swipe');
  const isFlash = transitionName.includes('flash');
  const isSlide = transitionName.includes('slide') || transitionName.includes('push');
  const isCut = transitionName.includes('cut');

  return (
    <AbsoluteFill style={{background: `radial-gradient(circle at 78% 22%, ${color}38 0, transparent 34%), linear-gradient(135deg, ${palette.bg}, #11111d)`, overflow: 'hidden'}}>
      <AbsoluteFill style={{opacity: 0.14, backgroundImage: isManga ? `radial-gradient(${palette.fg} 1px, transparent 1.5px)` : `linear-gradient(120deg, transparent 0 45%, ${palette.second}18 45.2% 45.6%, transparent 45.8%)`, backgroundSize: isManga ? `${Math.max(8, width * 0.009)}px ${Math.max(8, width * 0.009)}px` : '100% 100%'}} />
      <div style={{position: 'absolute', width: width * 0.64, height: width * 0.64, border: `1px solid ${color}66`, borderRadius: '50%', right: '-20%', top: '-36%', transform: `rotate(${rotate}deg) scale(${0.96 + entrance * 0.08})`}} />
      <div style={{position: 'absolute', width: width * 0.47, height: width * 0.47, border: `1px solid ${palette.second}66`, borderRadius: '50%', right: '-9%', top: '-23%', transform: `rotate(${-rotate * 0.72}deg)`}} />
      <Shape kind={scene.shape || 'torus'} color={color} secondary={palette.second} frame={frame} width={width} height={height} layout={layout} />
      <div style={{position: 'absolute', inset: 0, opacity: 0.12, background: `linear-gradient(${110 + index * 9}deg, transparent 0 48%, ${color} 48.2% 48.4%, transparent 48.6%)`, transform: `translateX(${Math.sin(frame / 36) * 18}px)`}} />
      <div style={{position: 'absolute', top: '8%', left: '8%', right: '8%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', color: palette.muted, fontFamily: 'Arial, sans-serif', fontSize: Math.max(14, width * 0.012), fontWeight: 700, letterSpacing: '0.20em', transform: `translateY(${(1 - entrance) * -18}px)`}}>
        <span>RFHT / MOTION STUDIO</span><span>{String(index + 1).padStart(2, '0')} — {String(total).padStart(2, '0')}</span>
      </div>
      {layout === 'quote' ? <div style={{position: 'absolute', left: '9%', top: '11%', color: color, fontFamily: 'Georgia, serif', fontSize: width * 0.23, fontWeight: 900, opacity: 0.32, lineHeight: 0.8}}>“</div> : null}
      {layout === 'kinetic' ? <div style={{position: 'absolute', left: '8%', top: '21%', color: color, fontFamily: 'Arial, sans-serif', fontSize: Math.max(18, width * 0.014), fontWeight: 800, letterSpacing: '0.34em', opacity: 0.9}}>MOVE / FEEL / REMEMBER</div> : null}
      <div style={{position: 'absolute', ...headlineBox, transform: `translate3d(0, ${(1 - entrance) * 46}px, 0)`, opacity: exit}}>
        <div style={{fontFamily: 'Arial, sans-serif', fontWeight: 800, color, fontSize: Math.max(16, width * 0.015), letterSpacing: '0.28em', textTransform: 'uppercase', marginBottom: height * 0.024}}>{label}</div>
        <div style={{fontFamily: 'Arial, sans-serif', fontSize: Math.min(Math.round(width * headlineFont), height * 0.2), fontWeight: 900, lineHeight: 0.98, letterSpacing: isManga ? '-0.055em' : '-0.045em', textTransform: 'uppercase', color: titleColor, textShadow: isManga ? `${width * 0.003}px ${width * 0.003}px 0 ${palette.second}` : '0 8px 35px rgba(0,0,0,.26)', maxWidth: '100%', overflowWrap: 'anywhere'}}>{headline}</div>
        <div style={{width: trackWidth, height: Math.max(4, width * 0.004), background: color, marginTop: height * 0.035, marginLeft: centered ? 'auto' : 0, marginRight: centered ? 'auto' : 0, boxShadow: `0 0 24px ${color}88`}} />
      </div>
      <div style={panel}>
        <div style={{fontFamily: 'Arial, sans-serif', fontWeight: 900, fontSize: Math.max(15, width * 0.012), letterSpacing: '0.15em', textTransform: 'uppercase', color: isManga || isSoft ? palette.muted : palette.second, marginBottom: height * 0.016}}>{safeText(scene.camera || scene.transition || 'VISUAL SEQUENCE', 'VISUAL SEQUENCE').slice(0, 80)}</div>
        <div style={{fontFamily: 'Arial, sans-serif', color: isManga || isSoft ? palette.fg : '#f8f7ff', fontSize: Math.max(20, Math.round(width * 0.021)), fontWeight: 650, lineHeight: 1.24, maxWidth: '96%'}}>{subline}</div>
      </div>
      <div style={{position: 'absolute', left: '8%', bottom: '5%', color: palette.muted, fontFamily: 'Arial, sans-serif', fontSize: Math.max(12, width * 0.009), letterSpacing: '0.16em', textTransform: 'uppercase'}}>{safeText(projectTitle, 'RFHT MOTION').slice(0, 70)}</div>
      <div style={{position: 'absolute', right: '8%', bottom: '5%', color: palette.muted, fontFamily: 'Arial, sans-serif', fontSize: Math.max(12, width * 0.009), letterSpacing: '0.12em'}}>ORIGINAL MOTION DESIGN</div>
      {isWipe ? <div style={{position: 'absolute', inset: 0, background: color, transform: `translateX(${(1 - transitionProgress) * 110}%) skewX(-12deg)`, opacity: 0.8}} /> : null}
      {isSlide ? <div style={{position: 'absolute', inset: 0, background: palette.bg, transform: `translateX(${-(1 - transitionProgress) * 110}%)`, opacity: 0.96}} /> : null}
      {isFlash ? <AbsoluteFill style={{background: '#fff', opacity: transitionProgress * 0.88}} /> : null}
      {!isWipe && !isSlide && !isFlash && !isCut && frame < fps * 0.42 ? <AbsoluteFill style={{background: palette.bg, opacity: transitionProgress}} /> : null}
    </AbsoluteFill>
  );
};

export const RFHTMotion = ({title, titleText, narrative, style, mood, width, height, fps, durationInFrames, scenes, audioSrc}) => {
  const palette = palettes[style] || palettes['Cinematic 2D'];
  const normalized = Array.isArray(scenes) && scenes.length ? scenes.slice(0, 12) : [{duration: durationInFrames / fps, visual: titleText || title, action: narrative || mood, shape: 'torus', color: palette.accent}];
  const weights = normalized.map((item) => Math.max(0.5, Number(item.duration) || 1));
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  const totalFrames = Math.max(1, durationInFrames);
  let assigned = 0;
  const segments = weights.map((weight, index) => {
    const frames = index === weights.length - 1 ? totalFrames - assigned : Math.max(1, Math.round((weight / totalWeight) * totalFrames));
    assigned += frames;
    return frames;
  });
  let from = 0;
  const sequences = normalized.map((scene, index) => {
    const currentFrom = from;
    const duration = segments[index];
    from += duration;
    return (
      <Sequence key={`scene-${index}`} from={currentFrom} durationInFrames={duration} premountFor={Math.min(8, fps)}>
        <Scene scene={scene} index={index} total={normalized.length} projectTitle={titleText || title} palette={palette} width={width} height={height} styleName={style} narrative={narrative} />
      </Sequence>
    );
  });
  return (
    <AbsoluteFill style={{backgroundColor: palette.bg, overflow: 'hidden'}}>
      {sequences}
      {audioSrc ? <Audio src={audioSrc} volume={1} /> : null}
    </AbsoluteFill>
  );
};
