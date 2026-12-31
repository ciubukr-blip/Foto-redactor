// rawdec - small RAW decoder helper built on LibRaw.
//   rawdec thumb  <file>          -> u32 flip (+256 = Adobe RGB), smallest usable embedded JPEG (>= 300 px)
//   rawdec decode <file> [half]   -> u32 json length, json, biggest embedded JPEG, RGB half-float pixels
// Pixels: linear camera RGB, camera white balance applied, 1.0 = sensor clipping of green, sensor orientation.
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <string>
#include <vector>
#include "libraw/libraw.h"
#ifdef _WIN32
#include <fcntl.h>
#include <io.h>
#include <windows.h>
#endif

static uint16_t toHalf(float f) {
  uint32_t x; memcpy(&x, &f, 4);
  int e = int((x >> 23) & 255) - 112; uint32_t m = x & 0x7fffff;
  if (e <= 0) { if (e < -10) return 0; m |= 0x800000; return uint16_t((m >> (14 - e)) + ((m >> (13 - e)) & 1)); }
  if (e >= 31) return 0x7bff;
  return uint16_t((e << 10) | (m >> 13)) + uint16_t((m >> 12) & 1);
}
static std::string esc(const char *s, size_t max) {
  std::string o = "\"";
  for (size_t i = 0; i < max && s[i]; i++) { unsigned char c = s[i]; if (c == '"' || c == '\\') o += '\\'; if (c >= 32 && c < 127) o += char(c); }
  while (o.size() > 1 && o.back() == ' ') o.pop_back();
  return o + "\"";
}
static std::string num(double v) { if (!std::isfinite(v)) v = 0; char b[40]; snprintf(b, sizeof b, "%.8g", v); return b; }
static bool out(const void *p, size_t n) {
  const char *c = (const char *)p;
  while (n) { size_t k = fwrite(c, 1, std::min(n, size_t(1) << 20), stdout); if (!k) return false; c += k; n -= k; }
  return true;
}
static int fail(const char *m) { fprintf(stderr, "%s\n", m); return 2; }

static bool jpegThumb(LibRaw &r, bool big, std::vector<char> &dst, int &w, int &h) {
  auto &l = r.imgdata.thumbs_list; std::vector<std::pair<long, int>> c;
  for (int i = 0; i < l.thumbcount; i++) c.push_back({long(l.thumblist[i].twidth) * l.thumblist[i].theight, i});
  std::sort(c.begin(), c.end());
  if (big) std::reverse(c.begin(), c.end());
  else std::stable_partition(c.begin(), c.end(), [&](auto &p) { return std::max(l.thumblist[p.second].twidth, l.thumblist[p.second].theight) >= 300; });
  for (auto &p : c) {
    if (r.unpack_thumb_ex(p.second) != LIBRAW_SUCCESS) continue;
    auto &t = r.imgdata.thumbnail;
    if (t.tformat != LIBRAW_THUMBNAIL_JPEG || t.tlength < 100) continue;
    dst.assign(t.thumb, t.thumb + t.tlength); w = t.twidth; h = t.theight; return true;
  }
  return false;
}

static int run(int argc, std::string cmd, FILE *f, bool half) {
  if (!f) return fail("cannot open file");
  std::vector<char> buf; fseek(f, 0, SEEK_END); long n = ftell(f); fseek(f, 0, SEEK_SET);
  if (n <= 0) return fail("empty file");
  buf.resize(n); if (fread(buf.data(), 1, n, f) != size_t(n)) return fail("read error"); fclose(f);
  LibRaw *rp = new LibRaw; LibRaw &r = *rp;
  int e = r.open_buffer(buf.data(), buf.size());
  if (e) return fail(libraw_strerror(e));
  const int flip = r.imgdata.sizes.flip; // before user_flip resets it
  std::vector<char> th; int tw = 0, tht = 0;
  if (cmd == "thumb") { if (!jpegThumb(r, false, th, tw, tht)) return fail("no preview"); uint32_t fl = (r.imgdata.sizes.flip & 255) | (r.imgdata.makernotes.common.ColorSpace == 2 ? 256 : 0); return out(&fl, 4) && out(th.data(), th.size()) ? 0 : 3; }
  jpegThumb(r, true, th, tw, tht);
  auto &d = r.imgdata; auto &p = d.params;
  std::string err; int w = 0, h = 0; float gain = 1;
  if ((e = r.unpack())) err = libraw_strerror(e);
  else {
    r.adjust_to_raw_inset_crop(1, 0.55f);
    p.use_camera_wb = 1; p.use_camera_matrix = 1; p.output_color = 0; p.output_bps = 16; p.no_auto_bright = 1;
    p.gamm[0] = p.gamm[1] = 1; p.highlight = 2; p.user_flip = 0; p.half_size = half; p.user_qual = 3;
    if ((e = r.dcraw_process())) err = libraw_strerror(e);
    else {
      w = d.sizes.iwidth; h = d.sizes.iheight;
      float m = std::min(d.color.pre_mul[0], std::min(d.color.pre_mul[1], d.color.pre_mul[2])); if (m > 0) gain = 1 / m;
    }
  }
  if (!err.empty()) w = h = 0;
  auto &nk = d.makernotes.nikon; auto &o = d.other;
  std::string look = d.makernotes.nikon.PictureControlBase[0] ? esc(nk.PictureControlName, 20) : "\"\"";
  std::string j = "{\"w\":" + std::to_string(w) + ",\"h\":" + std::to_string(h) + ",\"thumbLen\":" + std::to_string(th.size()) +
    ",\"thumbW\":" + std::to_string(tw) + ",\"thumbH\":" + std::to_string(tht) + ",\"flip\":" + std::to_string(flip) +
    ",\"fullW\":" + std::to_string(d.sizes.width) + ",\"fullH\":" + std::to_string(d.sizes.height) +
    ",\"error\":" + esc(err.c_str(), 200) + ",\"make\":" + esc(d.idata.make, 64) + ",\"model\":" + esc(d.idata.model, 64) +
    ",\"cs\":" + std::to_string(d.makernotes.common.ColorSpace) + ",\"look\":" + look + ",\"lens\":" + esc(d.lens.Lens, 128) + ",\"iso\":" + num(o.iso_speed) + ",\"shutter\":" + num(o.shutter) +
    ",\"aperture\":" + num(o.aperture) + ",\"focal\":" + num(o.focal_len) + ",\"time\":" + std::to_string((long long)o.timestamp) +
    ",\"artist\":" + esc(o.artist, 64) + ",\"camMul\":[";
  for (int i = 0; i < 4; i++) j += (i ? "," : "") + num(d.color.cam_mul[i]);
  j += "],\"rgbCam\":["; for (int i = 0; i < 3; i++) for (int k = 0; k < 3; k++) j += (i + k ? "," : "") + num(d.color.rgb_cam[i][k]);
  j += "],\"camXyz\":["; for (int i = 0; i < 3; i++) for (int k = 0; k < 3; k++) j += (i + k ? "," : "") + num(d.color.cam_xyz[i][k]);
  j += "]}";
  while (j.size() % 4) j += ' ';
  uint32_t len = uint32_t(j.size());
  if (!out(&len, 4) || !out(j.data(), len) || !out(th.data(), th.size())) return 3;
  if (w) {
    std::vector<uint16_t> lut(65536); for (int i = 0; i < 65536; i++) lut[i] = toHalf(i / 65535.f * gain);
    std::vector<uint16_t> row(size_t(w) * 3 * 64);
    for (int y = 0; y < h; y += 64) {
      int rows = std::min(64, h - y); size_t k = 0;
      for (size_t i = size_t(y) * w; i < size_t(y + rows) * w; i++) { auto *q = d.image[i]; row[k++] = lut[q[0]]; row[k++] = lut[q[1]]; row[k++] = lut[q[2]]; }
      if (!out(row.data(), k * 2)) return 3;
    }
  }
  fflush(stdout); return 0;
}
#ifdef _WIN32
int main() {
  int n; wchar_t **a = CommandLineToArgvW(GetCommandLineW(), &n);
  if (n < 3) return fail("usage: rawdec thumb|decode file [half]");
  _setmode(_fileno(stdout), _O_BINARY);
  return run(n, a[1][0] == L't' ? "thumb" : "decode", _wfopen(a[2], L"rb"), n > 3);
}
#else
int main(int n, char **a) { if (n < 3) return fail("usage: rawdec thumb|decode file [half]"); return run(n, a[1], fopen(a[2], "rb"), n > 3); }
#endif
