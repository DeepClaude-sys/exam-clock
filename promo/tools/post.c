/* 宣传片后期（C，gcc -O3）：逐帧读入 ffmpeg 解码的 RGB24 原始画面，输出处理后的 RGB24。
 *   1. 运动模糊：manifest 里一帧有 N 张子帧时，把它们平均成一帧（只在快速转场处有子帧）
 *   2. 色差：转场瞬间红、蓝通道沿径向轻微分离（强度来自时间轴 aberration(t)）
 *   3. 暗角：预先算好一张系数表（不变的图层只算一次）
 *   4. 胶片颗粒：每帧不同、可重复的哈希噪声，中间调最明显
 * 用法：ffmpeg ... -f rawvideo -pix_fmt rgb24 - | post W H manifest.txt [颗粒强度] [暗角强度] | ffmpeg -f rawvideo ...
 */
#include <stdio.h>
#include <stdlib.h>
#include <stdint.h>
#include <string.h>
#include <math.h>

static int readFull(uint8_t *buf, size_t n) {
  size_t got = 0;
  while (got < n) { size_t r = fread(buf + got, 1, n - got, stdin); if (r == 0) return 0; got += r; }
  return 1;
}
static inline uint32_t hash3(uint32_t x, uint32_t y, uint32_t f) {
  uint32_t h = x * 0x8da6b343u ^ y * 0xd8163841u ^ f * 0xcb1ab31fu;
  h ^= h >> 16; h *= 0x7feb352du; h ^= h >> 15; h *= 0x846ca68bu; h ^= h >> 16;
  return h;
}
static inline float sampleCh(const float *img, int W, int H, float x, float y, int c) {
  if (x < 0) x = 0; if (y < 0) y = 0; if (x > W - 1.001f) x = W - 1.001f; if (y > H - 1.001f) y = H - 1.001f;
  int x0 = (int)x, y0 = (int)y; float fx = x - x0, fy = y - y0;
  const float *p = img + ((size_t)y0 * W + x0) * 3 + c;
  float a = p[0], b = p[3], d = p[(size_t)W * 3], e = p[(size_t)W * 3 + 3];
  return (a * (1 - fx) + b * fx) * (1 - fy) + (d * (1 - fx) + e * fx) * fy;
}

int main(int argc, char **argv) {
  if (argc < 4) { fprintf(stderr, "用法: post W H manifest [grain] [vignette]\n"); return 1; }
  int W = atoi(argv[1]), H = atoi(argv[2]);
  float grain = argc > 4 ? atof(argv[4]) : 6.0f, vig = argc > 5 ? atof(argv[5]) : 0.32f;
  FILE *mf = fopen(argv[3], "r"); if (!mf) { perror("manifest"); return 1; }
  size_t npx = (size_t)W * H, nb = npx * 3;
  uint8_t *in = malloc(nb), *out = malloc(nb);
  float *acc = malloc(nb * sizeof(float));
  float *vmap = malloc(npx * sizeof(float));
  // 暗角系数表：中心 1，四角约 1-vig（平滑）
  float cx = (W - 1) / 2.0f, cy = (H - 1) / 2.0f, rmax = sqrtf(cx * cx + cy * cy);
  for (int y = 0; y < H; y++) for (int x = 0; x < W; x++) {
    float r = sqrtf((x - cx) * (x - cx) + (y - cy) * (y - cy)) / rmax;
    float k = r < 0.45f ? 0 : (r - 0.45f) / 0.55f; k = k * k * (3 - 2 * k);
    vmap[(size_t)y * W + x] = 1.0f - vig * k;
  }
  int nsub, fidx, frame = 0; float ca;
  while (fscanf(mf, "%d %f %d", &nsub, &ca, &fidx) == 3) {
    memset(acc, 0, nb * sizeof(float));
    for (int s = 0; s < nsub; s++) {
      if (!readFull(in, nb)) { fprintf(stderr, "输入提前结束（第 %d 帧）\n", frame); return 2; }
      for (size_t i = 0; i < nb; i++) acc[i] += in[i];
    }
    float inv = 1.0f / nsub;
    for (size_t i = 0; i < nb; i++) acc[i] *= inv;
    float amt = ca * 0.0045f; // 径向位移比例（最大约为到中心距离的 0.45%）
    for (int y = 0; y < H; y++) {
      for (int x = 0; x < W; x++) {
        size_t i = (size_t)y * W + x;
        float r = acc[i * 3], g = acc[i * 3 + 1], b = acc[i * 3 + 2];
        if (amt > 1e-5f) {
          float dx = x - cx, dy = y - cy;
          r = sampleCh(acc, W, H, cx + dx * (1 - amt), cy + dy * (1 - amt), 0);
          b = sampleCh(acc, W, H, cx + dx * (1 + amt), cy + dy * (1 + amt), 2);
        }
        float v = vmap[i];
        r *= v; g *= v; b *= v;
        // 颗粒：中间调最强，纯黑和高光处减弱
        float l = (0.299f * r + 0.587f * g + 0.114f * b) / 255.0f;
        float w = 0.35f + 2.6f * l * (1 - l);
        float n = ((hash3(x, y, frame) & 0xffff) / 65535.0f - 0.5f) + ((hash3(x + 7, y + 3, frame) & 0xffff) / 65535.0f - 0.5f);
        float d = n * grain * w;
        r += d; g += d; b += d;
        out[i * 3] = r < 0 ? 0 : r > 255 ? 255 : (uint8_t)(r + 0.5f);
        out[i * 3 + 1] = g < 0 ? 0 : g > 255 ? 255 : (uint8_t)(g + 0.5f);
        out[i * 3 + 2] = b < 0 ? 0 : b > 255 ? 255 : (uint8_t)(b + 0.5f);
      }
    }
    fwrite(out, 1, nb, stdout);
    frame++;
  }
  fprintf(stderr, "post: %d 帧\n", frame);
  return 0;
}
