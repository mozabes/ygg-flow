/** Opens the app in a headless Chromium that has WebGPU. The dev server has to run. */
import puppeteer, { type Page, type WebWorker } from 'puppeteer-core';

export const ADDRESS = process.env.FLOW_URL ?? 'http://localhost:5206';
export async function openApp(path = '/', width = 1600, height = 1000) {
  const browser = await puppeteer.launch({
    executablePath: process.env.CHROMIUM ?? '/usr/bin/chromium',
    headless: true,
    protocolTimeout: 600_000,
    defaultViewport: { width, height },
    args: [
      '--no-sandbox',
      '--enable-unsafe-webgpu',
      '--enable-features=Vulkan',
      '--use-angle=vulkan',
      '--autoplay-policy=no-user-gesture-required',
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      // An .mjpeg file to be the camera.
      ...(process.env.CAMERA ? [`--use-file-for-fake-video-capture=${process.env.CAMERA}`] : []),
    ],
  });
  const page = await browser.newPage();
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(`error: ${(error as Error).message}`));
  page.on('console', (it) => {
    if (['error', 'warn'].includes(it.type())) problems.push(it.text());
  });
  await page.goto(`${ADDRESS}/editor${path}`);
  await page.waitForFunction('window.flow', { timeout: 30_000 }).catch(() => problems.push('The app did not open.'));
  return { browser, page, problems };
}

/**
 * The worker that the engine runs in, where `flow` is its half of the session, with `flow.engine`. Each time the page
 * loads, it is another one.
 */
export async function engineOf(page: Page): Promise<WebWorker> {
  for (let i = 0; i < 300; i++) {
    for (const it of page.workers().filter((one) => one.url().includes('engine.worker')))
      if (await it.evaluate('!!self.flow').catch(() => false)) return it;
    await new Promise((done) => setTimeout(done, 100));
  }
  throw new Error('The engine did not start.');
}

/** There is no other tab here, so the examples' own music stands in for one, for a Tab sound node. */
export const hearMusic = (page: Page, node: number) =>
  page.evaluate(async (node) => {
    const context = new AudioContext();
    const out = context.createMediaStreamDestination();
    const buffer = await context.decodeAudioData(await (await fetch('./examples/night-loop.ogg')).arrayBuffer());
    const music = new AudioBufferSourceNode(context, { buffer, loop: true });
    music.connect(out);
    music.start();
    navigator.mediaDevices.getDisplayMedia = async () => out.stream;
    await (window as any).flow.engine.chooseTab(node);
  }, node);
