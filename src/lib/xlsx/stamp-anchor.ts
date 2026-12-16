import { ZipArchive } from "./zip-reader";

/**
 * ============================================================================
 * 직인은 **정사각으로 박힌다** — 2026-12-16
 * ============================================================================
 *
 * ## 🔴 무엇이 찌그러졌나
 *
 * 견적서 양식의 직인은 `xl/media` 의 **149×149 정사각 PNG** 인데, 양식의 그림
 * 고정자(`xdr:twoCellAnchor`)가 **가로 504,825 · 세로 257,175 EMU** 로 잡아
 * 두어서 거의 **2배로 납작하게** 눌려 나왔다(2026-12-16 실측 — 네 양식이 전부
 * 같은 크기였다).
 *
 * 🔴 `twoCellAnchor` 는 **두 칸 사이를 채우는** 고정자라, 그 칸들의 높이·너비가
 * 바뀌면 그림도 함께 늘어나고 눌린다. 우리 코드는 부품 줄 수에 맞춰 행을
 * 늘리고 줄이므로, **문서마다 직인 모양이 달라질 수 있다.**
 *
 * ## 🔵 그래서 고정자를 바꾼다
 *
 * 정사각 이미지를 가리키는 고정자만 **`xdr:oneCellAnchor`** 로 바꾼다 — 왼쪽 위
 * 한 점에 붙고 크기는 `xdr:ext` 가 정한다. 칸이 어떻게 변하든 **크기가 안 변한다.**
 *
 * 🔴 **한 변은 지금 가로 폭 그대로**다(사용자 결정 2026-12-16). 세로를 가로에
 * 맞춰 늘리는 쪽이라 **직인이 아래로 조금 더 내려온다** — 눌려 있던 것을 되돌리는
 * 것이고, 가로 폭이 실제 도장 지름에 가깝다.
 *
 * 🔴 **왼쪽 위 자리(`xdr:from`)는 한 글자도 안 건드린다.** 사용자가 양식에서
 * 직인을 옮겨 둔 그 자리이고, 이 판의 요구가 「바꿔 놓은 위치가 그대로 적용되게」다.
 *
 * ## 🔴 어느 그림이 직인인지는 **재서** 고른다
 *
 * 이름(`Picture 6`)으로 찾지 않는다 — 사람이 양식에서 그림을 지웠다 다시 넣으면
 * 번호가 바뀌고, 그러면 **아무 말 없이 아무 일도 안 일어난다**. 대신 `r:embed`
 * 로 미디어 파일을 찾아 **픽셀이 정사각인 것**을 직인으로 본다. 로고는 296×77 이라
 * 걸리지 않는다.
 *
 * 🔵 **같은 열 안에 있는 고정자만** 손댄다. 열을 걸치면 가로 폭을 알려면 열 너비를
 * 재야 하는데, 지금 네 양식은 전부 한 열 안이다. 걸치는 양식이 들어오면 **그냥
 * 두는 쪽**을 고른다 — 모르는 채로 크기를 지어내면 그 문서만 조용히 달라진다.
 */

/** EMU 는 인치의 914,400 분의 1. 길이 셈을 글자로 적지 않으려고 둔다. */
const EMU_PER_INCH = 914_400;

type Anchor = {
  /** 통째 잘라 낸 `<xdr:twoCellAnchor …>…</xdr:twoCellAnchor>` */
  readonly whole: string;
  readonly fromCol: number;
  readonly fromColOff: number;
  readonly toCol: number;
  readonly toColOff: number;
  /** `<xdr:from>…</xdr:from>` 통째 — oneCellAnchor 로 옮길 때 그대로 쓴다. */
  readonly fromBlock: string;
  /** 그림 알맹이(`<xdr:pic>` 또는 `<xdr:sp>` 따위)와 그 뒤의 `<xdr:clientData/>`. */
  readonly body: string;
  readonly embedId: string | null;
};

const ANCHOR_RE = /<xdr:twoCellAnchor\b[^>]*>[\s\S]*?<\/xdr:twoCellAnchor>/g;

function parseAnchor(whole: string): Anchor | null {
  const fromBlock = /<xdr:from>[\s\S]*?<\/xdr:from>/.exec(whole)?.[0];
  const toBlock = /<xdr:to>[\s\S]*?<\/xdr:to>/.exec(whole)?.[0];
  if (!fromBlock || !toBlock) return null;

  const colOf = (block: string) => {
    const col = /<xdr:col>(-?\d+)<\/xdr:col>/.exec(block)?.[1];
    const off = /<xdr:colOff>(-?\d+)<\/xdr:colOff>/.exec(block)?.[1];
    return col !== undefined && off !== undefined
      ? { col: Number(col), off: Number(off) }
      : null;
  };
  const from = colOf(fromBlock);
  const to = colOf(toBlock);
  if (!from || !to) return null;

  // from 과 to 사이(그리고 to 뒤)의 알맹이. to 블록을 지우면 oneCellAnchor 몸통이 된다.
  const inner = whole
    .replace(/^<xdr:twoCellAnchor\b[^>]*>/, "")
    .replace(/<\/xdr:twoCellAnchor>$/, "")
    .replace(fromBlock, "")
    .replace(toBlock, "");

  return {
    whole,
    fromCol: from.col,
    fromColOff: from.off,
    toCol: to.col,
    toColOff: to.off,
    fromBlock,
    body: inner,
    embedId: /r:embed="([^"]+)"/.exec(whole)?.[1] ?? null,
  };
}

/** PNG 머리에서 가로·세로를 읽는다. IHDR 은 언제나 맨 앞 고정 자리다. */
function pngSize(bytes: Buffer): { width: number; height: number } | null {
  if (bytes.length < 24) return null;
  if (bytes.readUInt32BE(0) !== 0x89504e47) return null;
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

/** JPEG 의 SOF 표식에서 가로·세로를 읽는다. */
function jpegSize(bytes: Buffer): { width: number; height: number } | null {
  if (bytes.length < 4 || bytes.readUInt16BE(0) !== 0xffd8) return null;
  let at = 2;
  while (at + 9 < bytes.length) {
    if (bytes[at] !== 0xff) {
      at += 1;
      continue;
    }
    const marker = bytes[at + 1];
    // SOF0~SOF15 — 다만 DHT(c4) · JPG(c8) · DAC(cc) 는 크기를 안 담는다.
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: bytes.readUInt16BE(at + 5), width: bytes.readUInt16BE(at + 7) };
    }
    const length = bytes.readUInt16BE(at + 2);
    if (length < 2) return null;
    at += 2 + length;
  }
  return null;
}

function imageSize(bytes: Buffer): { width: number; height: number } | null {
  return pngSize(bytes) ?? jpegSize(bytes);
}

/**
 * 그 그림 파트가 쓰는 `r:embed` → 미디어 파트 경로.
 *
 * 🔵 `Target` 은 `../media/image1.png` 처럼 **그림 파트에서 본 상대 경로**다.
 * 압축파일 안의 자리로 되돌리려면 `xl/drawings/` 기준으로 풀어야 한다.
 */
function mediaByEmbedId(archive: ZipArchive, drawingPart: string): Map<string, string> {
  const relsPart = drawingPart.replace(/([^/]+)$/, "_rels/$1.rels");
  const found = new Map<string, string>();
  if (!archive.has(relsPart)) return found;
  const rels = archive.readText(relsPart);
  for (const match of rels.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = /Id="([^"]+)"/.exec(match[0])?.[1];
    const target = /Target="([^"]+)"/.exec(match[0])?.[1];
    if (!id || !target) continue;
    const base = drawingPart.replace(/[^/]+$/, "");
    const resolved = new URL(target, `file:///${base}`).pathname.replace(/^\//, "");
    found.set(id, decodeURIComponent(resolved));
  }
  return found;
}

/**
 * 그 고정자가 **정사각 그림**을 담고 있는가.
 *
 * 🔵 픽셀이 딱 떨어지지 않을 수 있어 **1% 안쪽**이면 정사각으로 본다 — 직인은
 * 149×149 이고 로고는 296×77(약 3.8배)이라, 이 틈으로 로고가 들어올 길은 없다.
 */
function holdsSquareImage(archive: ZipArchive, anchor: Anchor, media: Map<string, string>): boolean {
  if (!anchor.embedId) return false;
  const part = media.get(anchor.embedId);
  if (!part || !archive.has(part)) return false;
  const size = imageSize(archive.readEntry(part) ?? Buffer.alloc(0));
  if (!size || size.width <= 0 || size.height <= 0) return false;
  return Math.abs(size.width - size.height) / Math.max(size.width, size.height) <= 0.01;
}

/**
 * 직인 고정자를 **정사각 `oneCellAnchor`** 로 바꾼 그림 XML 을 돌려준다.
 * 바꿀 것이 없으면 **받은 글자를 그대로** 돌려준다(부르는 쪽이 가를 필요가 없다).
 */
export function squareStampAnchors(archive: ZipArchive, drawingPart: string): string {
  const xml = archive.readText(drawingPart);
  const media = mediaByEmbedId(archive, drawingPart);

  let result = xml;
  for (const match of xml.matchAll(ANCHOR_RE)) {
    const anchor = parseAnchor(match[0]);
    if (!anchor) continue;
    if (!holdsSquareImage(archive, anchor, media)) continue;
    // 🔵 열을 걸치면 가로 폭을 열 너비 없이 알 수 없다 — 그냥 둔다(머리말).
    if (anchor.fromCol !== anchor.toCol) continue;

    const side = anchor.toColOff - anchor.fromColOff;
    if (side <= 0) continue;

    result = result.replace(
      anchor.whole,
      `<xdr:oneCellAnchor>${anchor.fromBlock}<xdr:ext cx="${side}" cy="${side}"/>${anchor.body}</xdr:oneCellAnchor>`
    );
  }
  return result;
}

/** 재기 좋으라고 내보낸다 — 시험이 「몇 인치인가」를 사람 눈금으로 적는다. */
export function emuToInches(emu: number): number {
  return emu / EMU_PER_INCH;
}
