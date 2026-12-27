/** Opens the app in a headless Chromium that has WebGPU. The dev server has to run. */
import puppeteer from 'puppeteer-core';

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
