import { createContext, useContext, useState } from 'react';
import { Outlet } from 'react-router-dom';
import { Sidebar } from './Sidebar';

interface AppShellContextValue {
  openMobileNav: () => void;
}

const AppShellContext = createContext<AppShellContextValue>({
  openMobileNav: () => {},
});

export function useAppShell() {
  return useContext(AppShellContext);
}

export function AppShell() {
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  return (
    <AppShellContext.Provider value={{ openMobileNav: () => setMobileNavOpen(true) }}>
      <div className="flex min-h-screen lg:h-screen lg:overflow-hidden bg-bg text-ink">
        <Sidebar mobileOpen={mobileNavOpen} onClose={() => setMobileNavOpen(false)} />
        <div className="flex-1 flex flex-col min-w-0 lg:overflow-hidden">
          <Outlet />
        </div>
      </div>
    </AppShellContext.Provider>
  );
}
