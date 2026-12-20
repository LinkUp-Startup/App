import { headers } from 'next/headers';
import { browserLocale } from './index';

export async function requestLocale() {
  return browserLocale((await headers()).get('accept-language'));
}
