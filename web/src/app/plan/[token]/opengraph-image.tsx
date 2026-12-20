import { requestLocale } from '@/i18n/server';
import { getSharedPlan } from '@/lib/api';
import { exampleNight } from '@/lib/example-night';
import { defaultCard, imageSize, planCard, shareImage } from '@/lib/share-image';

export const size = imageSize;
export const contentType = 'image/png';

type Props = { params: Promise<{ token: string }> };

// A link that isn't shared (anymore), or an API that doesn't answer, still gets the LinkUp preview.
export default async function Image({ params }: Props) {
  const plan = await getSharedPlan((await params).token).catch(() => null);
  const locale = await requestLocale();
  return shareImage(plan ? planCard(plan, locale) : defaultCard(exampleNight, locale));
}
