import { InjectionToken } from '@angular/core';

/**
 * The tutorial videos offered in the help panel. They are hosted on YouTube as unlisted videos and
 * played from its no-cookie host, which `frame-src` in nginx.conf allows. Nothing is asked of
 * YouTube until someone presses a video.
 */
export interface HelpVideo {
  /** The number and name of its file in tutoriels-video/out, which is how the two are matched. */
  id: string;
  /** The 11 characters after `youtu.be/`. Empty until it is uploaded: the video is then not offered. */
  youtube: string;
  /** The menu entry it is about. Someone who cannot open that screen is not offered its video. */
  screen: string;
  /** The screens where it is offered first. */
  pages: RegExp;
  /** Translation key of its title. */
  title: string;
}

/** The pages under /patients that are not a patient's file. */
const PATIENT_LIST = /^\/patients(\/(register|duplicates|registrations))?$/;
const PATIENT_FILE = /^\/patients\/(?!(register|duplicates|registrations)(\/|$))[^/]+/;
const under = (...paths: string[]) => new RegExp(`^(${paths.join('|')})(/|$)`);

const video = (id: string, youtube: string, screen: string, key: string, pages: RegExp = under(screen)): HelpVideo =>
  ({ id, youtube, screen, pages, title: `HELP.VIDEO.${key}` });

export const VIDEOS: readonly HelpVideo[] = [
  video('01-vue-ensemble', 'GgGGEeEEq0M', '/', 'OVERVIEW', /^\/$/),
  video('02-patients', 'zsQbOVui58s', '/patients', 'PATIENTS', PATIENT_LIST),
  video('03-dossier-patient', 'erCZt3Ne4xo', '/patients', 'PATIENT_FILE', PATIENT_FILE),
  video('04-schema-dentaire', 'm1ehUPOnzJ8', '/patients', 'DENTAL_CHART', PATIENT_FILE),
  video('05-consultation-vocale', 'vtB60PFrU7g', '/patients', 'VOICE', PATIENT_FILE),
  video('06-agenda', 'Jwvuq8C_nMY', '/schedule', 'SCHEDULE'),
  video('07-reception', '4F7OAmqxCkU', '/front-desk', 'FRONT_DESK'),
  video('08-traitements', 'Dn_gqtwOiXY', '/treatments', 'TREATMENTS'),
  video('09-devis-factures', 'MYk7PguKTvM', '/finance', 'BILLING', under('/billing', '/finance')),
  video('10-finance', 'V4Mui6t4ocg', '/finance', 'FINANCE'),
  video('11-demandes-en-ligne', 'o3WZ0cSTa38', '/booking', 'BOOKING'),
  video('12-rappels', 'QUskvPFS-ZE', '/recalls', 'RECALLS'),
  video('13-communication', '73CUozyotUk', '/communication', 'COMMUNICATION'),
  video('14-ordonnances', '', '/prescription-templates', 'PRESCRIPTIONS'),
  video('15-feuilles-de-soins', 'ddsjynaBEVI', '/insurance-forms', 'INSURANCE_FORMS'),
  video('16-laboratoire', '', '/lab-orders', 'LAB_ORDERS'),
  video('17-sterilisation', 'g637ohICiIU', '/sterilization', 'STERILIZATION'),
  video('18-inventaire', 'U5P5WS2vG6o', '/stock', 'STOCK'),
  video('19-analytique', 'X1alAn1Ag3U', '/analytics', 'ANALYTICS'),
  video('20-retrocessions', 'rJC__TjtG4o', '/retrocessions', 'RETROCESSIONS'),
  video('21-taches-messages', 'GT6y-WIjGD8', '/messages', 'TASKS_MESSAGES', under('/tasks', '/messages')),
  video('22-satisfaction', 'YQU8UrKu9oA', '/surveys', 'SURVEYS'),
  video('23-parametres', '', '/settings', 'SETTINGS'),
  // Leave empty until customers have the assistant.
  video('24-assistant', '', '/', 'ASSISTANT', /^\/$/),
];

export const HELP_VIDEOS = new InjectionToken<readonly HelpVideo[]>('HELP_VIDEOS', { providedIn: 'root', factory: () => VIDEOS });

export const VIDEO_HOST = 'https://www.youtube-nocookie.com';
const YOUTUBE_ID = /^[\w-]{11}$/;

/** The videos that can be played by someone who may open `screens`. */
export function playableVideos(videos: readonly HelpVideo[], screens: ReadonlySet<string>): HelpVideo[] {
  return videos.filter(v => YOUTUBE_ID.test(v.youtube) && screens.has(v.screen));
}

/** Whether `video` is about the screen at `url`. */
export function isAbout(video: HelpVideo, url: string): boolean {
  return video.pages.test(url.split(/[?#]/)[0].replace(/(.)\/$/, '$1'));
}

/** The player's address: interface in the person's language, and only our own videos suggested at the end. */
export const playerUrl = (video: HelpVideo, lang: string): string =>
  `${VIDEO_HOST}/embed/${video.youtube}?autoplay=1&playsinline=1&rel=0&hl=${encodeURIComponent(lang)}`;
