import { render, screen } from '@testing-library/react-native';
import { getLocales } from 'expo-localization';
import { LocalizationProvider } from '@/i18n';
import type { ReactNode } from 'react';

import TabLayout from '@/app/(tabs)/_layout';
import WebTabLayout from '@/app/(tabs)/_layout.web';

// Each tab as plain text, in the order the layout puts them: its route, then its label
jest.mock('expo-router/native-tabs', () => {
  const { Text: MockText } = jest.requireActual<typeof import('react-native')>('react-native');
  const Trigger = ({ name, children }: { name: string; children: ReactNode }) => (
    <>
      <MockText>{name}</MockText>
      {children}
    </>
  );
  Trigger.Label = function Label({ children }: { children: string }) {
    return <MockText>{children}</MockText>;
  };
  Trigger.Icon = function Icon() {
    return null;
  };
  const NativeTabs = ({ children }: { children: ReactNode }) => children;
  NativeTabs.Trigger = Trigger;
  return { NativeTabs };
});
jest.mock('expo-router', () => {
  const { Text: MockText } = jest.requireActual<typeof import('react-native')>('react-native');
  const Tabs = ({ children }: { children: ReactNode }) => children;
  Tabs.Screen = function Screen({ name, options }: { name: string; options: { title: string } }) {
    return (
      <>
        <MockText>{name}</MockText>
        <MockText>{options.title}</MockText>
      </>
    );
  };
  return { Tabs };
});

const tabs = () => screen.getAllByText(/./).map((text) => text.props.children as string);

describe('the tab bar (#408)', () => {
  it.each([
    ['es-MX', 'Mis planes', 'Plan', 'Cuenta'],
    ['ca-ES', 'Els meus plans', 'Pla', 'Compte'],
  ])('keeps route IDs stable on a %s phone', async (languageTag, saved, plan, account) => {
    jest.mocked(getLocales).mockReturnValueOnce([{ ...getLocales()[0], languageTag }]);
    await render(<TabLayout />, { wrapper: LocalizationProvider });
    expect(tabs()).toEqual(['saved', saved, 'index', plan, 'account', account]);
  });

  it.each([
    ['on Android and iOS', TabLayout],
    ['on the web', WebTabLayout],
  ])('puts My plans first %s', async (_where, Layout) => {
    await render(<Layout />);

    expect(tabs()).toEqual(['saved', 'My plans', 'index', 'Plan', 'account', 'Account']);
  });
});
