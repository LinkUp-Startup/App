import { requestLocale } from '@/i18n/server';
import { exampleNight } from '@/lib/example-night';
import { defaultCard, imageSize, shareImage } from '@/lib/share-image';

export const size = imageSize;
export const contentType = 'image/png';

export default async function Image() {
  const locale = await requestLocale();
  return shareImage(defaultCard(exampleNight, locale));
}
