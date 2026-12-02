export type SkinId = 'classic' | 'carbon-bronze';

export const SKIN_OPTIONS: { id: SkinId; label: string }[] = [
  { id: 'classic', label: 'Clásico' },
  { id: 'carbon-bronze', label: 'Carbono & Bronce' },
];

export const SKIN_STORAGE_KEY = 'o-grove-son-skin';

export const parseSkin = (value: unknown): SkinId =>
  value === 'classic' ? 'classic' : 'carbon-bronze';

export const loadSkin = (): SkinId => {
  if (typeof localStorage === 'undefined') return 'carbon-bronze';
  try {
    return parseSkin(localStorage.getItem(SKIN_STORAGE_KEY));
  } catch {
    return 'carbon-bronze';
  }
};

export const saveSkin = (skin: SkinId): void => {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(SKIN_STORAGE_KEY, skin);
  } catch {
    // Ignore storage errors for visual preference
  }
};

export const applySkinToDocument = (skin: SkinId): void => {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.skin = skin;
};
