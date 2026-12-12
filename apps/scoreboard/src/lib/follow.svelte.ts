/**
 * "Follow my form": a spectator pins one form on their own phone. Stored ONLY in this browser's
 * localStorage (a form id like 'Y9-JPBJPJ'), never sent anywhere, so there is no personal data.
 * A shared link can preselect one with ?form=<id>. Off on the kiosk: a shared screen has no follower.
 */
import { browser } from '$app/environment';
import { isKioskDisplay } from './theme';

const KEY = 'mgs.followForm';
const clean = (v: string | null | undefined): string | null => {
  const s = (v ?? '').trim().replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40);
  return s || null;
};

export const followEnabled = browser && !isKioskDisplay();

export const follow = $state({ formId: null as string | null });

if (followEnabled) {
  try {
    const fromUrl = clean(new URLSearchParams(location.search).get('form'));
    follow.formId = fromUrl ?? clean(localStorage.getItem(KEY));
    if (fromUrl) localStorage.setItem(KEY, fromUrl);
  } catch {
    /* storage blocked: following just won't persist */
  }
}

export function setFollow(formId: string | null): void {
  follow.formId = formId;
  try {
    if (formId) localStorage.setItem(KEY, formId);
    else localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

export function toggleFollow(formId: string): void {
  setFollow(follow.formId === formId ? null : formId);
}
