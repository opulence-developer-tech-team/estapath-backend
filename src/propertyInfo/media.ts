import { VideoHost } from "./enum";

// The video sites an estate may link to, by exact host name (Part 1, 10
// December). Links only: nothing is embedded, so the pages stay light and
// the content security policy stays strict.
export const VIDEO_HOSTS: Record<string, VideoHost> = {
  "youtube.com": VideoHost.YouTube,
  "www.youtube.com": VideoHost.YouTube,
  "m.youtube.com": VideoHost.YouTube,
  "youtu.be": VideoHost.YouTube,
  "instagram.com": VideoHost.Instagram,
  "www.instagram.com": VideoHost.Instagram,
  "tiktok.com": VideoHost.TikTok,
  "www.tiktok.com": VideoHost.TikTok,
  "m.tiktok.com": VideoHost.TikTok,
  "vm.tiktok.com": VideoHost.TikTok,
  "vt.tiktok.com": VideoHost.TikTok,
  "facebook.com": VideoHost.Facebook,
  "www.facebook.com": VideoHost.Facebook,
  "m.facebook.com": VideoHost.Facebook,
  "web.facebook.com": VideoHost.Facebook,
  "fb.watch": VideoHost.Facebook,
  "drive.google.com": VideoHost.GoogleDrive,
};

export const VIDEO_URL_MAX = 500;

export const VIDEO_LINK_REFUSED = "Video links must start with https:// and come from YouTube, Instagram, TikTok, Facebook or Google Drive.";

/**
 * The site of a video link, or null when it isn't one we allow: https only,
 * an exact host from the list (so youtube.com.example.net is refused), no
 * user name or password, no port, nothing but printable characters.
 */
export const videoHostOf = (value: string): VideoHost | null => {
  if (value.length > VIDEO_URL_MAX || /[\s\u0000-\u001f\u007f]/.test(value)) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
  return VIDEO_HOSTS[url.hostname.toLowerCase()] ?? null;
};

// The link as stored: what the URL parser makes of it.
export const normalVideoUrl = (value: string) => new URL(value).href;
