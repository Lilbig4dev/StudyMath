/**
 * Stealth and Tab Cloak Manager for StudyMath.
 * Handles dynamic tab title, favicon manipulation, emergency panic key, and about:blank cloaking.
 */

export interface CloakPreset {
  id: string;
  name: string;
  title: string;
  faviconUrl: string;
  urlPreview: string;
}

export const CLOAK_PRESETS: CloakPreset[] = [
  {
    id: 'default',
    name: 'StudyMath (Default)',
    title: 'StudyMath - Interactive Games, Tools & Soundboard',
    faviconUrl: "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='%236366f1'><path d='M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5'/></svg>",
    urlPreview: 'studymath.edu',
  },
  {
    id: 'classroom',
    name: 'Google Classroom',
    title: 'Classes',
    faviconUrl: 'https://ssl.gstatic.com/classroom/favicon.png',
    urlPreview: 'classroom.google.com',
  },
  {
    id: 'drive',
    name: 'Google Drive',
    title: 'My Drive - Google Drive',
    faviconUrl: 'https://ssl.gstatic.com/images/branding/product/1x/drive_2020q4_32dp.png',
    urlPreview: 'drive.google.com/drive/my-drive',
  },
  {
    id: 'docs',
    name: 'Google Docs',
    title: 'Untitled document - Google Docs',
    faviconUrl: 'https://ssl.gstatic.com/docs/documents/images/kix-favicon7.ico',
    urlPreview: 'docs.google.com/document',
  },
  {
    id: 'desmos',
    name: 'Desmos Graphing Calculator',
    title: 'Desmos | Graphing Calculator',
    faviconUrl: 'https://www.desmos.com/favicon.ico',
    urlPreview: 'desmos.com/calculator',
  },
  {
    id: 'khan',
    name: 'Khan Academy',
    title: 'Khan Academy | Free Online Courses, Lessons & Practice',
    faviconUrl: 'https://www.khanacademy.org/favicon.ico',
    urlPreview: 'khanacademy.org/math',
  },
  {
    id: 'wikipedia',
    name: 'Wikipedia (Mathematics)',
    title: 'Mathematics - Wikipedia',
    faviconUrl: 'https://en.wikipedia.org/static/favicon/wikipedia.ico',
    urlPreview: 'en.wikipedia.org/wiki/Mathematics',
  },
  {
    id: 'canvas',
    name: 'Canvas LMS',
    title: 'Dashboard - Canvas',
    faviconUrl: 'https://du11hjcvx0uqb.cloudfront.net/dist/images/favicon-e10d657a73.ico',
    urlPreview: 'canvas.instructure.com',
  },
];

export function getCloakPresetById(id: string): CloakPreset {
  const found = CLOAK_PRESETS.find((p) => p.id === id);
  return found || CLOAK_PRESETS[0];
}

export function applyTabCloak(presetId: string): void {
  if (typeof document === 'undefined') return;
  const preset = getCloakPresetById(presetId);
  document.title = preset.title;

  let faviconEl = document.getElementById('favicon') as HTMLLinkElement | null;
  if (!faviconEl) {
    faviconEl = document.querySelector("link[rel*='icon']") as HTMLLinkElement | null;
  }

  if (faviconEl) {
    faviconEl.href = preset.faviconUrl;
  } else {
    const newLink = document.createElement('link');
    newLink.id = 'favicon';
    newLink.rel = 'icon';
    newLink.href = preset.faviconUrl;
    document.head.appendChild(newLink);
  }
}

export function openAboutBlankCloak(targetUrl?: string, title: string = 'Classes'): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const newWin = window.open('about:blank', '_blank');
    if (!newWin) return false;

    const doc = newWin.document;
    doc.title = title; // Cloak inside about:blank

    const iframe = doc.createElement('iframe');
    iframe.src = targetUrl || window.location.href;
    iframe.style.position = 'fixed';
    iframe.style.top = '0';
    iframe.style.left = '0';
    iframe.style.width = '100vw';
    iframe.style.height = '100vh';
    iframe.style.border = 'none';
    iframe.style.margin = '0';
    iframe.style.padding = '0';
    iframe.style.overflow = 'hidden';

    doc.body.style.margin = '0';
    doc.body.style.overflow = 'hidden';
    doc.body.appendChild(iframe);
    return true;
  } catch (e) {
    console.error('About:blank popup prevented by browser', e);
    return false;
  }
}
