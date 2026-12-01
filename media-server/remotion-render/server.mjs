import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {bundle} from '@remotion/bundler';
import {makeCancelSignal, renderMedia, selectComposition} from '@remotion/renderer';

const app = express();
const PORT = Number(process.env.PORT || 3001);
const API_TOKEN = String(process.env.RFHT_MEDIA_API_TOKEN || '');
const DATA_DIR = path.resolve(process.env.RFHT_MEDIA_DATA || '/data');
const JOBS_DIR = path.join(DATA_DIR, 'jobs');
const BUNDLE_DIR = '/tmp/rfht-remotion-bundle';
const CONCURRENCY = Math.max(1, Math.min(2, Number(process.env.REMOTION_CONCURRENCY || 1)));
const MAX_DURATION = Math.max(5, Math.min(60, Number(process.env.REMOTION_MAX_DURATION || 60)));
const jobs = new Map();
const terminalStatuses = new Set(['succeeded', 'failed', 'cancelled']);
let serveUrl = null;
let activeRenders = 0;

app.disable('x-powered-by');
app.use(express.json({limit: '256kb', strict: true}));

function authorized(req, res, next) {
  const supplied = String(req.headers.authorization || '');
  if (!API_TOKEN || supplied !== `Bearer ${API_TOKEN}`) return res.status(401).json({error: 'Unauthorized.'});
  next();
}

function isJobId(id) { return /^[a-f0-9]{32}$/.test(String(id || '')); }
function allowedResolution(width, height) {
  return Number.isInteger(width) && Number.isInteger(height) && width >= 320 && height >= 320 && width <= 3840 && height <= 3840 && width * height <= 8294400;
}
function normalizePayload(payload) {
  const project = payload?.project;
  const id = String(payload?.job_id || '');
  if (!isJobId(id) || !project || typeof project !== 'object' || Array.isArray(project)) throw new Error('Invalid render payload.');
  const width = Number(project.width);
  const height = Number(project.height);
  const fps = Number(project.fps);
  const durationInFrames = Number(project.durationInFrames);
  if (!allowedResolution(width, height) || ![24, 30].includes(fps) || !Number.isInteger(durationInFrames) || durationInFrames < fps * 5 || durationInFrames > fps * MAX_DURATION) throw new Error('Render dimensions or duration are outside server limits.');
  if (JSON.stringify(project).length > 80_000) throw new Error('Storyboard payload is too large.');
  const scenes = Array.isArray(project.scenes) ? project.scenes.slice(0, 12) : [];
  if (!scenes.length) throw new Error('At least one storyboard scene is required.');
  return {
    id,
    project: {
      title: String(project.title || 'RFHT Motion').slice(0, 90),
      titleText: String(project.titleText || project.title || 'RFHT Motion').slice(0, 90),
      narrative: String(project.narrative || '').slice(0, 2000),
      style: String(project.style || 'Cinematic 2D').slice(0, 40),
      mood: String(project.mood || '').slice(0, 80),
      width, height, fps, durationInFrames,
      scenes: scenes.map((scene) => ({
        duration: Math.max(0.5, Math.min(MAX_DURATION, Number(scene?.duration) || 1)),
        headline: String(scene?.headline || '').slice(0, 100),
        label: String(scene?.label || '').slice(0, 32),
        visual: String(scene?.visual || '').slice(0, 220),
        action: String(scene?.action || '').slice(0, 220),
        camera: String(scene?.camera || '').slice(0, 80),
        transition: String(scene?.transition || '').slice(0, 80),
        layout: ['hero', 'split', 'editorial', 'kinetic', 'quote', 'closing'].includes(scene?.layout) ? scene.layout : '',
        shape: ['cube', 'sphere', 'torus', 'knot'].includes(scene?.shape) ? scene.shape : 'torus',
        color: /^#[0-9a-fA-F]{6}$/.test(String(scene?.color || '')) ? scene.color : '#9b83ff',
      })),
      audioSrc: payload?.audio_src || null,
    },
  };
}

function getAudioFile(jobId) {
  const dir = path.resolve(JOBS_DIR, jobId);
  if (!dir.startsWith(`${JOBS_DIR}${path.sep}`)) return null;
  for (const ext of ['mp3', 'wav', 'm4a', 'ogg', 'aac', 'webm']) {
    const candidate = path.join(dir, `audio.${ext}`);
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
  }
  return null;
}

app.get('/health', (_req, res) => res.json({status: 'ok', service: 'rfht-remotion-renderer', ready: Boolean(serveUrl), active: activeRenders, concurrency: CONCURRENCY}));
app.get('/assets/:id', (req, res) => {
  const id = String(req.params.id || '');
  if (!isJobId(id)) return res.status(404).end();
  const file = getAudioFile(id);
  if (!file) return res.status(404).end();
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'no-store');
  return res.sendFile(file);
});

app.post('/internal/renders', authorized, (req, res) => {
  let normalized;
  try { normalized = normalizePayload(req.body); }
  catch (error) { return res.status(400).json({error: error.message}); }
  if (!serveUrl) return res.status(503).json({error: 'Remotion bundle is not ready.'});
  if (jobs.has(normalized.id)) return res.status(409).json({error: 'Render job already exists.'});
  const audioPath = getAudioFile(normalized.id);
  if (audioPath) normalized.project.audioSrc = `http://127.0.0.1:${PORT}/assets/${normalized.id}`;
  else normalized.project.audioSrc = null;
  const job = {id: normalized.id, status: 'queued', progress: 0, message: 'Menunggu Remotion renderer…', error: '', createdAt: Date.now(), cancel: null};
  jobs.set(normalized.id, job);
  res.status(202).json({id: job.id, status: job.status});
  void runRender(job, normalized.project);
});

app.get('/internal/renders/:id', authorized, (req, res) => {
  const id = String(req.params.id || '');
  if (!isJobId(id)) return res.status(400).json({error: 'Invalid job ID.'});
  const job = jobs.get(id);
  if (!job) return res.status(404).json({error: 'Render job not found.'});
  const {cancel, ...publicJob} = job;
  return res.json(publicJob);
});

app.post('/internal/renders/:id/cancel', authorized, (req, res) => {
  const id = String(req.params.id || '');
  const job = jobs.get(id);
  if (!job) return res.status(404).json({error: 'Render job not found.'});
  if (job.status === 'running' && job.cancel) {
    job.cancel();
    job.message = 'Render dihentikan pengguna.';
  } else if (job.status === 'queued') {
    job.status = 'cancelled';
    job.message = 'Render dibatalkan sebelum dimulai.';
  }
  return res.json({ok: true, status: job.status});
});

async function runRender(job, project) {
  while (activeRenders >= CONCURRENCY && job.status !== 'cancelled') await new Promise((resolve) => setTimeout(resolve, 500));
  if (job.status === 'cancelled') return;
  activeRenders += 1;
  job.status = 'running';
  job.progress = 1;
  job.message = 'Menyiapkan komposisi Remotion…';
  const outputDir = path.resolve(JOBS_DIR, job.id);
  const outputLocation = path.join(outputDir, 'output.mp4');
  const cancelControl = makeCancelSignal();
  job.cancel = cancelControl.cancel;
  try {
    fs.mkdirSync(outputDir, {recursive: true});
    const composition = await selectComposition({serveUrl, id: 'RFHTMotion', inputProps: project});
    job.message = 'Remotion merender frame dan audio…';
    await renderMedia({
      composition,
      serveUrl,
      codec: 'h264',
      audioCodec: 'aac',
      outputLocation,
      inputProps: project,
      concurrency: CONCURRENCY,
      crf: 19,
      logLevel: 'error',
      pixelFormat: 'yuv420p',
      hardwareAcceleration: 'disable',
      cancelSignal: cancelControl.cancelSignal,
      onProgress: ({progress}) => {
        job.progress = Math.max(1, Math.min(99, Math.round(Number(progress || 0) * 100)));
        job.message = `Remotion rendering · ${job.progress}%`;
      },
    });
    const stat = fs.statSync(outputLocation);
    if (stat.size < 1024) throw new Error('Remotion produced an empty or invalid MP4.');
    job.status = 'succeeded';
    job.progress = 100;
    job.message = 'Motion video MP4 selesai dirender.';
  } catch (error) {
    if (String(error?.message || '').toLowerCase().includes('cancel')) {
      job.status = 'cancelled';
      job.message = 'Render dibatalkan.';
    } else {
      job.status = 'failed';
      job.error = String(error?.message || error).slice(0, 1800);
      job.message = 'Remotion render gagal.';
    }
    try { fs.rmSync(outputLocation, {force: true}); } catch {}
  } finally {
    job.cancel = null;
    activeRenders = Math.max(0, activeRenders - 1);
  }
}

setInterval(() => {
  const cutoff = Date.now() - 24 * 60 * 60 * 1000;
  for (const [id, job] of jobs.entries()) {
    if (terminalStatuses.has(job.status) && job.createdAt < cutoff) jobs.delete(id);
  }
}, 60 * 60 * 1000).unref();

async function start() {
  fs.mkdirSync(JOBS_DIR, {recursive: true});
  fs.mkdirSync(path.resolve('/app/public'), {recursive: true});
  serveUrl = await bundle({
    entryPoint: path.resolve('/app/src/index.jsx'),
    outDir: BUNDLE_DIR,
    publicDir: path.resolve('/app/public'),
    onProgress: (progress) => process.stdout.write(`Remotion bundle ${Math.round(progress * 100)}%\n`),
  });
  app.listen(PORT, '0.0.0.0', () => process.stdout.write(`RFHT Remotion renderer ready on ${PORT}; CPUs=${os.cpus().length}; concurrency=${CONCURRENCY}\n`));
}

start().catch((error) => {
  process.stderr.write(`Remotion renderer startup failed: ${error?.stack || error}\n`);
  process.exit(1);
});
