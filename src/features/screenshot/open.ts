export const PAGE_SHOT_EVENT = 'vio-page-shot';
export const openPageShot = () => window.dispatchEvent(new CustomEvent(PAGE_SHOT_EVENT));
