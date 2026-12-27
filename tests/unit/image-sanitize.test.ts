// ═══════════════════════════════════════════════════════════════
// F1 (Phase F) — اختبارات إزالة EXIF/GPS (sanitizeImageDataUrl)
// خالصة، بالمللي ثانية، بلا DB ولا شبكة. العقد المثبت:
//   • صورة JPEG تحمل كتلة APP1/Exif ببيانات كاميرا (Make/Model)
//     وإحداثيات GPS (LAT/LON RATIONAL) تفقد الحِمْل بالكامل بعد
//     المرور عبر المطهّر — الأصل لا يُخزَّن، النسخة النظيفة هي المخزَّن.
//   • الصيغة المُعلنة (data:image/jpeg) تُحفظ في المخرج.
//   • بادئة غير مدعومة أو بيانات فاسدة → رفض صادق (ok:false).
// كتلة EXIF تُبنى يدوياً (TIFF IFD0 + GPS IFD) وتُدسَّ بعد SOI —
// أسلوب قياسي قابل للتكرار بلا تبعية خارجية.
// ═══════════════════════════════════════════════════════════════
import { describe, test, expect } from "bun:test";
import sharp from "sharp";
import { sanitizeImageDataUrl } from "@/lib/kyc/upload-guard";

/** يبني كتلة APP1/Exif ب TIFF صغير: Make=TestCam، Model=GPSModel، GPS 36°30'30.5"N 3°5'90.5"E */
function buildExifApp1(): Buffer {
  const makeBytes = Buffer.concat([Buffer.from("TestCam", "ascii"), Buffer.alloc(1)]);
  const modelBytes = Buffer.concat([Buffer.from("GPSModel", "ascii"), Buffer.alloc(1)]);
  const ifd0Offset = 8;
  const ifd0Size = 2 + 3 * 12 + 4;
  const gpsIfdOffset = ifd0Offset + ifd0Size;
  const gpsIfdSize = 2 + 3 * 12 + 4;
  const makeOff = gpsIfdOffset + gpsIfdSize;
  const modelOff = makeOff + makeBytes.length;
  const latOff = modelOff + modelBytes.length;
  const lonOff = latOff + 24;
  const tiff = Buffer.alloc(lonOff + 24);

  // ترويسة TIFF: ترتيب صغير + 42 + إزاحة IFD0
  tiff.write("II", 0, "ascii");
  tiff.writeUInt16LE(42, 2);
  tiff.writeUInt32LE(ifd0Offset, 4);

  const entry = (
    at: number,
    tag: number,
    type: number,
    count: number,
    value: number | Buffer
  ) => {
    tiff.writeUInt16LE(tag, at);
    tiff.writeUInt16LE(type, at + 2);
    tiff.writeUInt32LE(count, at + 4);
    if (Buffer.isBuffer(value)) value.copy(tiff, at + 8);
    else tiff.writeUInt32LE(value, at + 8);
  };

  // IFD0: Make + Model + مؤشر GPS IFD
  tiff.writeUInt16LE(3, ifd0Offset);
  entry(ifd0Offset + 2, 0x010f, 2, makeBytes.length, makeOff);
  entry(ifd0Offset + 14, 0x0110, 2, modelBytes.length, modelOff);
  entry(ifd0Offset + 26, 0x8825, 4, 1, gpsIfdOffset);
  tiff.writeUInt32LE(0, ifd0Offset + 2 + 3 * 12);

  // GPS IFD: LatitudeRef + Latitude + Longitude
  tiff.writeUInt16LE(3, gpsIfdOffset);
  entry(gpsIfdOffset + 2, 0x0001, 2, 2, Buffer.from("N\0", "ascii"));
  entry(gpsIfdOffset + 14, 0x0002, 5, 3, latOff);
  entry(gpsIfdOffset + 26, 0x0004, 5, 3, lonOff);
  tiff.writeUInt32LE(0, gpsIfdOffset + 2 + 3 * 12);

  // منطقة البيانات: السلاسل + النسب
  makeBytes.copy(tiff, makeOff);
  modelBytes.copy(tiff, modelOff);
  ([[36, 1], [30, 1], [305, 10]] as const).forEach(([n, d], i) => {
    tiff.writeUInt32LE(n, latOff + i * 8);
    tiff.writeUInt32LE(d, latOff + i * 8 + 4);
  });
  ([[3, 1], [5, 1], [905, 10]] as const).forEach(([n, d], i) => {
    tiff.writeUInt32LE(n, lonOff + i * 8);
    tiff.writeUInt32LE(d, lonOff + i * 8 + 4);
  });

  // APP1: FFE1 + طول + "Exif\0\0" + TIFF
  const payload = Buffer.concat([Buffer.from("Exif\0\0", "binary"), tiff]);
  const seg = Buffer.alloc(4 + payload.length);
  seg[0] = 0xff;
  seg[1] = 0xe1;
  seg.writeUInt16BE(payload.length + 2, 2);
  payload.copy(seg, 4);
  return seg;
}

/** JPEG صالح (من sharp) مغروس فيه كتلة EXIF/GPS اليدوية */
async function buildExifJpeg(): Promise<Buffer> {
  const base = await sharp({
    create: { width: 16, height: 16, channels: 3, background: { r: 200, g: 100, b: 50 } },
  })
    .jpeg()
    .toBuffer();
  if (base[0] !== 0xff || base[1] !== 0xd8) throw new Error("base is not a JPEG");
  return Buffer.concat([base.subarray(0, 2), buildExifApp1(), base.subarray(2)]);
}

describe("sanitizeImageDataUrl — إزالة EXIF/GPS (F1)", () => {
  test("صورة JPEG بEXIF/GPS تفقد حِمْل الكاميرا والإحداثيات بعد التطهير", async () => {
    const withExif = await buildExifJpeg();

    // قبل: sharp يرى كتلة EXIF والسلاسل الخام حاضرة في البايتات
    const metaBefore = await sharp(withExif).metadata();
    expect(metaBefore.exif).toBeTruthy();
    expect(metaBefore.format).toBe("jpeg");
    expect(withExif.indexOf("TestCam")).toBeGreaterThan(-1);
    expect(withExif.indexOf("GPSModel")).toBeGreaterThan(-1);

    const dataUrl = `data:image/jpeg;base64,${withExif.toString("base64")}`;
    const result = await sanitizeImageDataUrl(dataUrl, ["data:image/jpeg"]);
    expect(result.ok).toBe(true);
    if (!result.ok) return; // تضييق النمط لاتحاد AGENTS.md

    // البادئة المُعلنة تُحفظ في المخرج — لا صيغة مزوَّعة من الملف
    expect(result.dataUrl.startsWith("data:image/jpeg;base64,")).toBe(true);

    const cleanBytes = Buffer.from(
      result.dataUrl.slice(result.dataUrl.indexOf(",") + 1),
      "base64"
    );
    const metaAfter = await sharp(cleanBytes).metadata();

    // بعد: بلا EXIF إطلاقاً — لا كاميرا ولا إحداثيات في المخرج
    expect(metaAfter.exif).toBeFalsy();
    expect(cleanBytes.indexOf("TestCam")).toBe(-1);
    expect(cleanBytes.indexOf("GPSModel")).toBe(-1);

    // صورة سليمة: نفس الصيغة والأبعاد — التطهير لا يفسد المحتوى
    expect(metaAfter.format).toBe("jpeg");
    expect(metaAfter.width).toBe(16);
    expect(metaAfter.height).toBe(16);
    expect(cleanBytes[0]).toBe(0xff);
    expect(cleanBytes[1]).toBe(0xd8);
  });

  test("الصيغة المُعلنة تحدد بادئة المخرج — PNG يبقى PNG", async () => {
    const png = await sharp({
      create: { width: 8, height: 8, channels: 3, background: { r: 10, g: 200, b: 30 } },
    })
      .png()
      .toBuffer();
    const dataUrl = `data:image/png;base64,${png.toString("base64")}`;
    const result = await sanitizeImageDataUrl(dataUrl, ["data:image/png"]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.dataUrl.startsWith("data:image/png;base64,")).toBe(true);
    const meta = await sharp(Buffer.from(result.dataUrl.split(",")[1], "base64")).metadata();
    expect(meta.format).toBe("png");
  });

  test("بادئة غير مدعومة (PDF مقنّع) → رفض صادق", async () => {
    const result = await sanitizeImageDataUrl("data:application/pdf;base64,aGVsbG8=", [
      "data:image/jpeg",
    ]);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason.length).toBeGreaterThan(0);
  });

  test("بيانات فاسدة داخل بادئة صحيحة → رفض صادق (لا صورة مزيفة تمر)", async () => {
    const result = await sanitizeImageDataUrl("data:image/jpeg;base64,!!!not-an-image!!!", [
      "data:image/jpeg",
    ]);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason.length).toBeGreaterThan(0);
  });
});
