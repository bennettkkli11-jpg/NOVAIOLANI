import heroBannerImg from '../../assets/images/shop_hero_tees_banner_1795049472154.jpg';
import obsidianBoxyImg from '../../assets/images/tee_obsidian_boxy_1795049473886.jpg';
import glitchGraphicImg from '../../assets/images/tee_glitch_graphic_1795049473330.jpg';
import washedCreamImg from '../../assets/images/tee_washed_cream_1795049474728.jpg';
import crimsonSignalImg from '../../assets/images/tee_crimson_signal_1795049475368.jpg';

export type ClientPresetImageKey =
  | 'obsidian_boxy'
  | 'glitch_graphic'
  | 'washed_cream'
  | 'crimson_signal';

export const SHOP_HERO_IMAGE = heroBannerImg;

export const TEE_IMAGE_ASSETS: Record<ClientPresetImageKey, string> = {
  obsidian_boxy: obsidianBoxyImg,
  glitch_graphic: glitchGraphicImg,
  washed_cream: washedCreamImg,
  crimson_signal: crimsonSignalImg,
};

export function resolveItemImage(imageKey: string, customImageUrl?: string | null): string | null {
  if (customImageUrl && customImageUrl.trim()) {
    return customImageUrl;
  }
  if (imageKey === 'studio_card') {
    return null;
  }
  return TEE_IMAGE_ASSETS[imageKey as ClientPresetImageKey] || obsidianBoxyImg;
}
