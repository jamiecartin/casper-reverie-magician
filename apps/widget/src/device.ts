/**
 * A tiny user-agent reader: enough to tell agents "Chrome 142 on Android 16, phone".
 * Only sent when the customer ticks the consent box. Written here rather than pulling in a
 * parser library because the common ones are AGPL-licensed.
 */
export interface CapturedDevice {
  type: "PHONE" | "TABLET" | "DESKTOP";
  osName?: string;
  osVersion?: string;
  browser?: string;
}

export function captureDevice(ua = navigator.userAgent): CapturedDevice {
  const m = (re: RegExp) => ua.match(re);
  let osName: string | undefined;
  let osVersion: string | undefined;
  let r: RegExpMatchArray | null;

  if ((r = m(/(iPhone|iPad|iPod).*? OS (\d+[_\d]*)/))) {
    osName = r[1] === "iPad" ? "iPadOS" : "iOS";
    osVersion = r[2].replace(/_/g, ".");
  } else if ((r = m(/Android (\d+(?:\.\d+)*)/))) {
    osName = "Android";
    osVersion = r[1];
  } else if ((r = m(/Windows NT (\d+\.\d+)/))) {
    osName = "Windows";
    osVersion = ({ "10.0": "10/11", "6.3": "8.1", "6.2": "8", "6.1": "7" } as Record<string, string>)[r[1]] ?? r[1];
  } else if ((r = m(/Mac OS X (\d+[_.\d]*)/))) {
    osName = "macOS";
    osVersion = r[1].replace(/_/g, ".");
    // Browsers freeze this at 10.15.7 for privacy, so it says nothing about the real version.
    if (osVersion === "10.15.7") osVersion = undefined;
  } else if (/CrOS/.test(ua)) {
    osName = "ChromeOS";
  } else if (/Linux/.test(ua)) {
    osName = "Linux";
  }

  let browser: string | undefined;
  if ((r = m(/Edg(?:e|A|iOS)?\/(\d+)/))) browser = `Edge ${r[1]}`;
  else if ((r = m(/OPR\/(\d+)/))) browser = `Opera ${r[1]}`;
  else if ((r = m(/SamsungBrowser\/(\d+)/))) browser = `Samsung Internet ${r[1]}`;
  else if ((r = m(/(?:Firefox|FxiOS)\/(\d+)/))) browser = `Firefox ${r[1]}`;
  else if ((r = m(/(?:Chrome|CriOS)\/(\d+)/))) browser = `Chrome ${r[1]}`;
  else if ((r = m(/Version\/(\d+(?:\.\d+)?).*Safari/))) browser = `Safari ${r[1]}`;

  // iPadOS 13+ reports itself as a Mac; touch support gives it away.
  const iPadAsMac = osName === "macOS" && navigator.maxTouchPoints > 1;
  if (iPadAsMac) osName = "iPadOS";
  const type: CapturedDevice["type"] =
    iPadAsMac || /iPad|Tablet/.test(ua) || (/Android/.test(ua) && !/Mobile/.test(ua))
      ? "TABLET"
      : /Mobi|iPhone|iPod|Android/.test(ua)
        ? "PHONE"
        : "DESKTOP";

  return { type, osName, osVersion, browser };
}

export const describeDevice = (d: CapturedDevice) =>
  [d.browser, d.osName && `${d.osName}${d.osVersion ? ` ${d.osVersion}` : ""}`].filter(Boolean).join(" on ") || "this device";
