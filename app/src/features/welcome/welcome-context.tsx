import { createContext, type ReactNode, useCallback, useContext, useEffect, useState } from 'react';

import { loadWelcomeSeen, saveWelcomeSeen } from '@/storage/welcome';

type Welcome = {
  /** undefined while it is read from the phone. */
  seen: boolean | undefined;
  /** Done with the welcome screens: they aren't shown again. */
  finish: () => void;
};

const WelcomeContext = createContext<Welcome | null>(null);

/** Whether the welcome screens (#369) still have to be shown, read once when the app starts. */
export function WelcomeProvider({ children }: { children: ReactNode }) {
  const [seen, setSeen] = useState<boolean>();

  useEffect(() => {
    let active = true;
    void loadWelcomeSeen().then((value) => active && setSeen(value));
    return () => {
      active = false;
    };
  }, []);

  const finish = useCallback(() => {
    setSeen(true);
    saveWelcomeSeen().catch((error: unknown) =>
      // Only means they show again next time.
      console.warn('Could not remember that the welcome was seen', error),
    );
  }, []);

  return <WelcomeContext.Provider value={{ seen, finish }}>{children}</WelcomeContext.Provider>;
}

export function useWelcome(): Welcome {
  const welcome = useContext(WelcomeContext);
  if (!welcome) throw new Error('useWelcome must be used inside WelcomeProvider');
  return welcome;
}
