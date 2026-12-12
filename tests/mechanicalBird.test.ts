import { statSync } from 'node:fs';
import { chromium } from 'playwright';
import { expect, it } from 'vitest';

// Global bindings of the standalone classic script, accessed only inside page.evaluate.
type Point = [number, number, number];
type Mesh = { faces: { points: Point[]; center: Point }[] };
declare const wings: { arm: Mesh; hand: Mesh; primaries: { model: Mesh; length: number }[] };
declare const levelFlight: Record<string, number>;
declare function wingStroke(phase: number): unknown;
declare function drawWing(
  submit: (model: Mesh, place: (point: Point) => Point) => void,
  position: (point: Point) => Point,
  normal: (point: Point) => Point,
  stroke: unknown,
  flight: Record<string, number>,
  side: number,
): void;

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
    // Follow the real outer feather end cap in body space, including twist and bend.
    const track = await page.evaluate(() => {
      const primary = wings.primaries[0];
      const cap = primary.model.faces.find((face) =>
        face.points.length === 8 && face.center[0] > 0.95 * primary.length,
      );
      if (!cap) throw Error('Missing outer primary tip');
      const flight = { ...levelFlight, flap: 1, tailOpen: 0.57 };
      const identity = (p: Point) => p;
      const sample = (phase: number, side: number) => {
        let elbow = Number.NaN;
        let wrist = Number.NaN;
        let tip: Point = [Number.NaN, Number.NaN, Number.NaN];
        drawWing((mesh, place) => {
          if (mesh === wings.arm) elbow = place([0, 0, 0])[1];
          if (mesh === wings.hand) wrist = place([0, 0, 0])[1];
          if (mesh === primary.model) tip = place(cap.center);
        }, identity, identity, wingStroke(phase), flight, side);
        return [elbow, wrist, tip[1], side * tip[0], tip[2]];
      };
      return Array.from({ length: 101 }, (_, i) => [sample(i / 100, 1), sample(i / 100, -1)]);
    });
    for (const [right, left] of track) {
      expect(right.every(Number.isFinite)).toBe(true);
      expect(right).toEqual(left);
    }
    expect(track[0]).toEqual(track[100]);
    const peak = (channel: number) => {
      const heights = track.map(([right]) => right[channel]);
      return heights.indexOf(Math.max(...heights));
    };
    expect(peak(1)).toBeGreaterThan(peak(0));
    expect(peak(2) - peak(0)).toBeGreaterThanOrEqual(5);
    expect(peak(2) - peak(0)).toBeLessThanOrEqual(15);
    // At comparable vertical positions the returning wing folds and trails aft.
    const down = track[32][0];
    const up = track[78][0];
    expect(Math.abs(down[2] - up[2])).toBeLessThan(0.2);
    expect(up[3]).toBeLessThan(0.75 * down[3]);
    expect(up[4]).toBeLessThan(down[4]);

    await page.locator('[data-mode="flap"]').click();
    await page.locator('#phase').fill('750');
    await page.waitForFunction(() => document.querySelector('#progress')?.textContent === '75%');
    expect(await page.locator('#mode-label').textContent()).toBe('收翼上拍');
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
