import { Component, Input } from '@angular/core';

export type IconName =
  | 'arrow-up-right' | 'building' | 'keyboard' | 'armchair' | 'concierge'
  // navigation
  | 'grid' | 'users' | 'calendar' | 'activity' | 'receipt' | 'box' | 'chart' | 'settings'
  // actions
  | 'plus' | 'minus' | 'search' | 'close' | 'edit' | 'trash' | 'filter' | 'print' | 'download'
  | 'send' | 'save' | 'refresh' | 'external' | 'more'
  // state
  | 'check' | 'check-circle' | 'alert-triangle' | 'alert-circle' | 'info' | 'clock'
  // direction
  | 'chevron-left' | 'chevron-right' | 'chevron-down' | 'chevron-up' | 'chevrons-left' | 'arrow-right'
  // domain
  | 'tooth' | 'stethoscope' | 'file-text' | 'credit-card' | 'trending-up' | 'user-plus'
  | 'menu' | 'log-out' | 'mic' | 'inbox'
  // added with the practice-management screens
  | 'moon' | 'sun' | 'bell' | 'help-circle' | 'qr-code' | 'shield' | 'wallet' | 'clipboard' | 'message'
  | 'flask' | 'percent' | 'user' | 'lock' | 'link' | 'phone' | 'camera' | 'sparkle' | 'copy' | 'list'
  | 'x-circle' | 'eye' | 'arrow-left' | 'upload'
  // added when the Material icon font was retired (UX audit P2-3)
  | 'undo' | 'mic-off' | 'history' | 'wave' | 'cloud-off' | 'clipboard-check' | 'volume-x' | 'eye-off' | 'text'
  | 'stop-circle' | 'rotate-ccw' | 'rotate-cw' | 'pin' | 'play' | 'pause-circle' | 'mail' | 'pill' | 'calendar-x'
  | 'calendar-plus' | 'code' | 'columns' | 'focus' | 'zap' | 'plus-circle' | 'bank' | 'pointer' | 'hourglass'
  | 'image' | 'archive' | 'heart' | 'volume' | 'check-square' | 'square' | 'minimize' | 'maximize'
  // added with the X-ray reading room
  | 'contrast' | 'invert';

/**
 * The names the retired Material icon font used, and the icon that now stands for each, so a
 * name computed at run time (a voice state, a command) still finds its drawing.
 */
const MATERIAL_ALIAS: Readonly<Record<string, IconName>> = {
  close: 'close', add: 'plus', delete: 'trash', check_circle: 'check-circle', arrow_back: 'arrow-left',
  warning: 'alert-triangle', error: 'alert-circle', touch_app: 'pointer', hourglass_top: 'hourglass', mic_off: 'mic-off',
  graphic_eq: 'wave', cloud_off: 'cloud-off', view_in_ar: 'box', task_alt: 'check-circle', picture_as_pdf: 'file-text',
  payments: 'wallet', help_outline: 'help-circle', help: 'help-circle', forum: 'message', fact_check: 'clipboard-check',
  description: 'file-text', chevron_right: 'chevron-right', chevron_left: 'chevron-left', autorenew: 'refresh',
  assignment: 'clipboard', add_a_photo: 'camera', volume_off: 'volume-x', volume_up: 'volume', visibility: 'eye',
  visibility_off: 'eye-off', verified: 'check-circle', subject: 'text', stop: 'stop-circle', stop_circle: 'stop-circle',
  rotate_right: 'rotate-cw', rotate_left: 'rotate-ccw', restart_alt: 'rotate-ccw', remove: 'minus', remove_circle: 'x-circle',
  record_voice_over: 'mic', short_text: 'text', music_note: 'wave', receipt_long: 'receipt', push_pin: 'pin',
  play_arrow: 'play', photo_camera: 'camera', pause_circle: 'pause-circle', outgoing_mail: 'mail', email: 'mail',
  notes: 'text', medication: 'pill', medical_services: 'stethoscope', keyboard_arrow_up: 'chevron-up',
  keyboard_arrow_down: 'chevron-down', expand_more: 'chevron-down', expand_less: 'chevron-up', history_edu: 'file-text',
  health_and_safety: 'shield', healing: 'activity', grid_on: 'grid', grid_view: 'grid', dashboard: 'grid', event: 'calendar',
  event_busy: 'calendar-x', edit_note: 'edit', data_object: 'code', credit_card: 'credit-card', content_copy: 'copy',
  compare: 'columns', cloud_upload: 'upload', sync: 'refresh', schedule: 'clock', center_focus_strong: 'focus', bolt: 'zap',
  biotech: 'flask', add_circle: 'plus-circle', account_balance: 'bank', check_box: 'check-square',
  check_box_outline_blank: 'square', close_fullscreen: 'minimize', open_in_full: 'maximize', photo_library: 'image',
  person: 'user', child_care: 'user', badge: 'user', tune: 'settings', dark_mode: 'moon',
};

/** The drawing for a name: one of ours, or a Material name mapped onto one. */
export function iconFor(name: string): IconName {
  return (MATERIAL_ALIAS[name] ?? name) as IconName;
}

/* One icon set, one stroke weight, one optical size.
 *
 * The product previously ran two icon systems side by side — inline
 * Feather-style SVG in the shell, dashboard, stock and treatments; Material
 * Icons ligatures in patients, billing, schedule and the 3D canvas — with
 * different stroke weights and metrics touching each other on the same
 * screen. This component is the replacement.
 *
 * Icons are drawn on a 24px grid at 1.75 stroke, which holds up at the
 * 16–20px sizes the UI actually renders them at. `strokeWidth` is exposed
 * because a 14px icon needs a slightly heavier stroke to stay visible.
 *
 * Decorative by default (`aria-hidden`). Pass a `label` only when the icon
 * is the sole carrier of meaning — an icon inside a button that already has
 * an accessible name must stay hidden, or a screen reader announces it
 * twice.
 */
@Component({
  selector: 'app-icon',
  standalone: true,
  template: `
    <svg
      xmlns="http://www.w3.org/2000/svg"
      [attr.width]="size"
      [attr.height]="size"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      [attr.stroke-width]="strokeWidth"
      stroke-linecap="round"
      stroke-linejoin="round"
      [attr.aria-hidden]="label ? null : 'true'"
      [attr.role]="label ? 'img' : null"
      [attr.aria-label]="label || null"
      class="shrink-0"
    >
      @switch (icon) {
        @case ('grid') {
          <rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" />
          <rect x="14" y="14" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" />
        }
        @case ('users') {
          <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" />
          <path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
        }
        @case ('calendar') {
          <rect x="3" y="4" width="18" height="18" rx="2" /><path d="M16 2v4M8 2v4M3 10h18" />
        }
        @case ('activity') { <path d="M22 12h-4l-3 9L9 3l-3 9H2" /> }
        @case ('receipt') {
          <path d="M4 2v20l2.5-1.5L9 22l2.5-1.5L14 22l2.5-1.5L19 22V2l-2.5 1.5L14 2l-2.5 1.5L9 2 6.5 3.5z" />
          <path d="M8 8h7M8 12h5" />
        }
        @case ('box') {
          <path d="M21 8v8a2 2 0 0 1-1 1.73l-7 4a2 2 0 0 1-2 0l-7-4A2 2 0 0 1 3 16V8a2 2 0 0 1 1-1.73l7-4a2 2 0 0 1 2 0l7 4A2 2 0 0 1 21 8z" />
          <path d="m3.3 7 8.7 5 8.7-5M12 22V12" />
        }
        @case ('chart') { <path d="M18 20V10M12 20V4M6 20v-6" /> }
        @case ('settings') {
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
        }

        @case ('plus') { <path d="M12 5v14M5 12h14" /> }
        @case ('minus') { <path d="M5 12h14" /> }
        @case ('search') { <circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /> }
        @case ('close') { <path d="M18 6 6 18M6 6l12 12" /> }
        @case ('edit') { <path d="M17 3a2.85 2.85 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5z" /><path d="m15 5 4 4" /> }
        @case ('trash') { <path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2m3 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" /><path d="M10 11v6M14 11v6" /> }
        @case ('filter') { <path d="M3 5h18M6 12h12M10 19h4" /> }
        @case ('print') { <path d="M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" /><rect x="6" y="14" width="12" height="8" rx="1" /> }
        @case ('download') { <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3" /> }
        @case ('send') { <path d="M22 2 11 13M22 2l-7 20-4-9-9-4z" /> }
        @case ('save') { <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" /><path d="M17 21v-8H7v8M7 3v5h8" /> }
        @case ('refresh') { <path d="M21 12a9 9 0 1 1-2.64-6.36M21 3v6h-6" /> }
        @case ('external') { <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6M15 3h6v6M10 14 21 3" /> }
        @case ('more') { <circle cx="12" cy="5" r="1.5" /><circle cx="12" cy="12" r="1.5" /><circle cx="12" cy="19" r="1.5" /> }

        @case ('check') { <path d="m20 6-11 11-5-5" /> }
        @case ('check-circle') { <circle cx="12" cy="12" r="9" /><path d="m8.5 12 2.5 2.5 4.5-5" /> }
        @case ('alert-triangle') { <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" /><path d="M12 9v4" /><circle cx="12" cy="17" r=".5" fill="currentColor" /> }
        @case ('alert-circle') { <circle cx="12" cy="12" r="9" /><path d="M12 7v5" /><circle cx="12" cy="16" r=".5" fill="currentColor" /> }
        @case ('info') { <circle cx="12" cy="12" r="9" /><path d="M12 16v-5" /><circle cx="12" cy="8" r=".5" fill="currentColor" /> }
        @case ('clock') { <circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /> }

        @case ('chevron-left') { <path d="m15 18-6-6 6-6" /> }
        @case ('chevron-right') { <path d="m9 18 6-6-6-6" /> }
        @case ('chevron-down') { <path d="m6 9 6 6 6-6" /> }
        @case ('chevron-up') { <path d="m18 15-6-6-6 6" /> }
        @case ('chevrons-left') { <path d="m11 17-5-5 5-5M18 17l-5-5 5-5" /> }
        @case ('arrow-right') { <path d="M5 12h14M13 6l6 6-6 6" /> }

        @case ('tooth') { <path d="M12 5.5c1.6-1.4 3-2 4.4-2C19 3.5 21 5.6 21 8.8c0 2.2-.7 3.6-1.3 6-.5 1.9-.6 5.7-2.4 5.7-1.6 0-1.7-2.6-2.2-4.6-.4-1.5-.8-2.4-3.1-2.4s-2.7.9-3.1 2.4c-.5 2-.6 4.6-2.2 4.6-1.8 0-1.9-3.8-2.4-5.7C3.7 12.4 3 11 3 8.8 3 5.6 5 3.5 7.6 3.5c1.4 0 2.8.6 4.4 2z" /> }
        @case ('stethoscope') { <path d="M5 3v6a4 4 0 0 0 8 0V3M5 3H3.5M13 3h1.5M9 13v2a5 5 0 0 0 10 0v-1" /><circle cx="19" cy="12" r="2" /> }
        @case ('file-text') { <path d="M14 2H7a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7z" /><path d="M14 2v5h5M9 13h6M9 17h4" /> }
        @case ('credit-card') { <rect x="2" y="5" width="20" height="14" rx="2" /><path d="M2 10h20M6 15h3" /> }
        @case ('trending-up') { <path d="m3 17 6-6 4 4 8-8" /><path d="M15 7h6v6" /> }
        @case ('user-plus') { <path d="M15 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="8.5" cy="7" r="4" /><path d="M19 8v6M22 11h-6" /> }
        @case ('menu') { <path d="M3 6h18M3 12h18M3 18h18" /> }
        @case ('log-out') { <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" /> }
        @case ('mic') { <rect x="9" y="2" width="6" height="12" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v4" /> }
        @case ('inbox') { <path d="M22 12h-6l-2 3h-4l-2-3H2" /><path d="M5.5 5.1 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.5-6.9A2 2 0 0 0 16.7 4H7.3a2 2 0 0 0-1.8 1.1z" /> }
        @case ('moon') { <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" /> }
        @case ('sun') {
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
        }
        @case ('bell') { <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9M13.73 21a2 2 0 0 1-3.46 0" /> }
        @case ('help-circle') { <circle cx="12" cy="12" r="9" /><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3" /><circle cx="12" cy="17" r=".5" fill="currentColor" /> }
        @case ('qr-code') {
          <rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" />
          <path d="M14 14h3v3M21 14v.01M14 21h3M21 17v4" />
        }
        @case ('shield') { <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /> }
        @case ('wallet') {
          <path d="M20 12V8a2 2 0 0 0-2-2H5a2 2 0 0 1 0-4h12v4" /><path d="M3 5v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-4" /><path d="M18 12a2 2 0 0 0 0 4h4v-4z" />
        }
        @case ('clipboard') {
          <rect x="8" y="2" width="8" height="4" rx="1" />
          <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2M9 12h6M9 16h4" />
        }
        @case ('message') { <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /> }
        @case ('flask') { <path d="M9 3h6M10 3v6.5L4.5 19a1.5 1.5 0 0 0 1.3 2.2h12.4a1.5 1.5 0 0 0 1.3-2.2L14 9.5V3" /><path d="M7.5 14h9" /> }
        @case ('percent') { <path d="M19 5 5 19" /><circle cx="6.5" cy="6.5" r="2.5" /><circle cx="17.5" cy="17.5" r="2.5" /> }
        @case ('user') { <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" /> }
        @case ('lock') { <rect x="3" y="11" width="18" height="11" rx="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /> }
        @case ('link') {
          <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" /><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
        }
        @case ('phone') {
          <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z" />
        }
        @case ('camera') { <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" /><circle cx="12" cy="13" r="4" /> }
        @case ('sparkle') { <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z" /><path d="M19 3v4M17 5h4" /> }
        @case ('copy') { <rect x="9" y="9" width="13" height="13" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /> }
        @case ('list') { <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" /> }
        @case ('x-circle') { <circle cx="12" cy="12" r="9" /><path d="m15 9-6 6M9 9l6 6" /> }
        @case ('eye') { <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" /><circle cx="12" cy="12" r="3" /> }
        @case ('arrow-left') { <path d="M19 12H5M11 18l-6-6 6-6" /> }
        @case ('upload') { <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12" /> }

        @case ('undo') { <path d="M3 7v6h6" /><path d="M21 17a9 9 0 0 0-15-6.7L3 13" /> }
        @case ('mic-off') { <path d="m2 2 20 20" /><path d="M9 9v3a3 3 0 0 0 5.12 2.12M15 9.34V5a3 3 0 0 0-5.94-.6" /><path d="M17 16.95A7 7 0 0 1 5 12v-1M19 11v1a7 7 0 0 1-.11 1.23M12 19v3" /> }
        @case ('history') { <path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5M12 7v5l4 2" /> }
        @case ('wave') { <path d="M2 12h2M6 8v8M10 5v14M14 9v6M18 7v10M22 12h-2" /> }
        @case ('cloud-off') { <path d="m2 2 20 20" /><path d="M5.8 5.8A7 7 0 0 0 7 19h11a4.5 4.5 0 0 0 1.5-.26M22 15.5A4.5 4.5 0 0 0 17.5 11h-1.79A7 7 0 0 0 9.5 5.2" /> }
        @case ('clipboard-check') { <rect x="8" y="2" width="8" height="4" rx="1" /><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" /><path d="m9 14 2 2 4-4" /> }
        @case ('volume-x') { <path d="M11 5 6 9H2v6h4l5 4z" /><path d="m23 9-6 6M17 9l6 6" /> }
        @case ('eye-off') { <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19M14.12 14.12a3 3 0 1 1-4.24-4.24" /><path d="m1 1 22 22" /> }
        @case ('text') { <path d="M17 10H3M21 6H3M21 14H3M17 18H3" /> }
        @case ('stop-circle') { <circle cx="12" cy="12" r="9" /><rect x="9" y="9" width="6" height="6" rx="1" /> }
        @case ('rotate-ccw') { <path d="M1 4v6h6" /><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" /> }
        @case ('rotate-cw') { <path d="M23 4v6h-6" /><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" /> }
        @case ('pin') { <path d="M12 17v5M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z" /> }
        @case ('play') { <path d="M6 3l14 9-14 9z" /> }
        @case ('pause-circle') { <circle cx="12" cy="12" r="9" /><path d="M10 15V9M14 15V9" /> }
        @case ('mail') { <rect x="2" y="4" width="20" height="16" rx="2" /><path d="m22 7-10 6L2 7" /> }
        @case ('pill') { <path d="m10.5 20.5 10-10a4.95 4.95 0 1 0-7-7l-10 10a4.95 4.95 0 1 0 7 7z" /><path d="m8.5 8.5 7 7" /> }
        @case ('calendar-x') { <rect x="3" y="4" width="18" height="18" rx="2" /><path d="M16 2v4M8 2v4M3 10h18M10 14l4 4M14 14l-4 4" /> }
        @case ('calendar-plus') { <rect x="3" y="4" width="18" height="18" rx="2" /><path d="M16 2v4M8 2v4M3 10h18M12 14v4M10 16h4" /> }
        @case ('code') { <path d="m16 18 6-6-6-6M8 6l-6 6 6 6" /> }
        @case ('contrast') { <circle cx="12" cy="12" r="9" /><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor" /> }
        @case ('invert') { <path d="M12 2.7 6.3 8.4a8 8 0 1 0 11.4 0z" /><path d="M12 2.7v18.6" /> }
        @case ('columns') { <rect x="3" y="3" width="18" height="18" rx="2" /><path d="M12 3v18" /> }
        @case ('focus') { <circle cx="12" cy="12" r="3" /><path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2" /> }
        @case ('zap') { <path d="M13 2 3 14h9l-1 8 10-12h-9z" /> }
        @case ('plus-circle') { <circle cx="12" cy="12" r="9" /><path d="M12 8v8M8 12h8" /> }
        @case ('bank') { <path d="M3 21h18M3 10h18M5 6l7-3 7 3M4 10v11M20 10v11M8 14v3M12 14v3M16 14v3" /> }
        @case ('pointer') { <path d="M9 11V5a2 2 0 1 1 4 0v6" /><path d="M13 10.5V9a2 2 0 1 1 4 0v3" /><path d="M17 11a2 2 0 1 1 4 0v3a8 8 0 0 1-8 8h-1.5a6 6 0 0 1-4.6-2.15L3.5 16a2 2 0 0 1 3-2.6L9 16" /> }
        @case ('hourglass') { <path d="M5 22h14M5 2h14M17 22v-4.17a2 2 0 0 0-.59-1.42L12 12l-4.41 4.41A2 2 0 0 0 7 17.83V22M7 2v4.17a2 2 0 0 0 .59 1.42L12 12l4.41-4.41A2 2 0 0 0 17 6.17V2" /> }
        @case ('image') { <rect x="3" y="3" width="18" height="18" rx="2" /><circle cx="9" cy="9" r="2" /><path d="m21 15-3.09-3.09a2 2 0 0 0-2.82 0L6 21" /> }
        @case ('archive') { <rect x="2" y="3" width="20" height="5" rx="1" /><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8M10 12h4" /> }
        @case ('volume') { <path d="M11 5 6 9H2v6h4l5 4z" /><path d="M15.54 8.46a5 5 0 0 1 0 7.07M19.07 4.93a10 10 0 0 1 0 14.14" /> }
        @case ('check-square') { <rect x="3" y="3" width="18" height="18" rx="2" /><path d="m8.5 12 2.5 2.5 4.5-5" /> }
        @case ('square') { <rect x="3" y="3" width="18" height="18" rx="2" /> }
        @case ('minimize') { <path d="M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7" /> }
        @case ('maximize') { <path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" /> }
        @case ('concierge') { <path d="M3 20a1 1 0 0 1-1-1v-1a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v1a1 1 0 0 1-1 1Z" /><path d="M20 16a8 8 0 1 0-16 0M12 4v4M10 4h4" /> }
        @case ('arrow-up-right') { <path d="M7 17 17 7M8 7h9v9" /> }
        @case ('building') { <rect x="5" y="3" width="14" height="18" rx="2" /><path d="M9 7h1M14 7h1M9 11h1M14 11h1M9 15h1M14 15h1M10 21v-3h4v3" /> }
        @case ('keyboard') { <rect x="2" y="6" width="20" height="12" rx="2" /><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10" /> }
        @case ('armchair') { <path d="M19 9V6a2 2 0 0 0-2-2H7a2 2 0 0 0-2 2v3" /><path d="M3 11v5a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-5a2 2 0 0 0-4 0v2H7v-2a2 2 0 0 0-4 0ZM5 18v2M19 18v2" /> }
        @case ('heart') { <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78L12 21.23l8.84-8.84a5.5 5.5 0 0 0 0-7.78z" /> }
      }
    </svg>
  `,
  /* `size="1em"` follows the font size around it, which is how the icons that replaced the
     Material font keep the sizes their screens give them. */
  styles: [':host { display: inline-flex; line-height: 1; }'],
})
export class IconComponent {
  protected icon: IconName = 'info';
  /** One of ours, or a retired Material name, which is mapped (see MATERIAL_ALIAS). */
  @Input({ required: true }) set name(value: IconName | string) {
    this.icon = iconFor(value);
  }
  @Input() size: number | string = 18;
  @Input() strokeWidth: number | string = 1.5;
  /** Set only when the icon carries meaning no adjacent text provides. */
  @Input() label = '';
}
