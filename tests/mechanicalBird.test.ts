import { statSync } from 'node:fs';
import { chromium } from 'playwright';
import { expect, it } from 'vitest';

// Use Playwright's installed Chromium or the GitHub Ubuntu runner's system Chrome.
const executablePath = [chromium.executablePath(), '/usr/bin/google-chrome'].find((file) => {
  try {
    return statSync(file).size > 0;
  } catch {
    return false;
  }
});
const preview = new URL('../docs/research/mechanical-bird.html', import.meta.url).href;

it.skipIf(!executablePath)('renders the offline avian rig with depth, then handles a lost context', async () => {
  const browser = await chromium.launch({
    executablePath,
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 780, height: 600 }, reducedMotion: 'reduce' });
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });
    await page.goto(preview);
    expect(await page.locator('#engine').textContent(), errors.join('\n')).toBe('WEBGL 2');
    expect(await page.locator('#pause').getAttribute('aria-pressed')).toBe('true');

    // Read synchronously before the browser discards the WebGL drawing buffer.
    const silhouettes = new Set<number>();
    const samples = await page.evaluate(() => {
      const surface = document.querySelector<HTMLCanvasElement>('#surface');
      const gl = surface?.getContext('webgl2');
      if (!surface || !gl) throw Error('Missing WebGL surface');
      const { width, height } = surface;
      const pixels = new Uint8Array(width * height * 4);
      return ['glide', 'flap', 'bank', 'dive'].map((mode) => {
        const button = document.querySelector<HTMLButtonElement>(`[data-mode="${mode}"]`);
        if (!button || button.disabled) throw Error(`Missing flight control: ${mode}`);
        button.click();
        Reflect.get(window, 'render')(0.55);
        gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        let covered = 0;
        let clipped = false;
        for (let i = 0; i < width * height; i++) {
          if (pixels[i * 4 + 3] === 0) continue;
          covered++;
          const x = i % width;
          if (i < width || i >= (height - 1) * width || x === 0 || x === width - 1) clipped = true;
        }
        return { covered, clipped, error: gl.getError(), depth: gl.getContextAttributes()?.depth };
      });
    });
    for (const sample of samples) {
      expect(sample.error).toBe(0);
      expect(sample.depth).toBe(true);
      expect(sample.covered).toBeGreaterThan(100);
      expect(sample.clipped).toBe(false);
      silhouettes.add(sample.covered);
    }
    expect(silhouettes.size).toBe(4);
    await page.locator('#phase').fill('750');
    await page.waitForFunction(() => document.querySelector('#progress')?.textContent === '75%');
    await page.locator('#view').press('=');
    await page.waitForFunction(() => document.querySelector('#zoom')?.textContent !== '100%');
    await page.locator('#reset').click();
    await page.setViewportSize({ width: 390, height: 820 });
    await page.locator('[data-view="top"]').click();
    await page.locator('#surface').dispatchEvent('webglcontextlost');
    expect(await page.locator('#engine').textContent()).toContain('CANVAS 2D');
    await page.locator('#reverse').click();
    await page.locator('#launch').click();
    await page.keyboard.press('Escape');
    expect(await page.locator('#pause').isEnabled()).toBe(true);
    expect(errors).toEqual([]);
  } finally {
    await browser.close();
  }
}, 45_000);
