/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Atkinson dithering to N evenly spaced tones, the error-diffusion method
 * Bill Atkinson wrote for the original Macintosh. It spreads only 6/8 of the
 * error, so blacks stay black and paper stays paper. */
#include <stdint.h>
#include <stdlib.h>

void atkinson(const float *src, uint8_t *out, int w, int h, int tones) {
  float *b = malloc(sizeof(float) * w * h);
  for (int i = 0; i < w * h; i++) b[i] = src[i];
  static const int dx[6] = {1, 2, -1, 0, 1, 0}, dy[6] = {0, 0, 1, 1, 1, 2};
  const float n = (float)(tones - 1);
  for (int y = 0; y < h; y++) {
    for (int k = 0; k < w; k++) {
      int dir = (y & 1) ? -1 : 1, x = (y & 1) ? w - 1 - k : k;
      float v = b[y * w + x];
      int q = (int)(v * n + 0.5f);
      if (q < 0) q = 0;
      if (q > tones - 1) q = tones - 1;
      out[y * w + x] = (uint8_t)q;
      float e = (v - q / n) / 8.0f;
      for (int i = 0; i < 6; i++) {
        int xx = x + dir * dx[i], yy = y + dy[i];
        if (xx >= 0 && xx < w && yy < h) b[yy * w + xx] += e;
      }
    }
  }
  free(b);
}
