import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { AppShell } from '@/components/layout/AppShell';
import { SocketProvider } from '@/components/providers/SocketProvider';
import { Dashboard } from '@/pages/Dashboard';
import { Accounts } from '@/pages/Accounts';
import { Services } from '@/pages/Services';
import { Orders } from '@/pages/Orders';
import { Worker } from '@/pages/Worker';
import { ApiManager } from '@/pages/ApiManager';
import { Logs } from '@/pages/Logs';
import { Settings } from '@/pages/Settings';

export default function App() {
  return (
    <BrowserRouter>
      <SocketProvider>
        <Routes>
          <Route element={<AppShell />}>
            <Route path="/" element={<Dashboard />} />
            <Route path="/accounts" element={<Accounts />} />
            <Route path="/services" element={<Services />} />
            <Route path="/orders" element={<Orders />} />
            <Route path="/worker" element={<Worker />} />
            <Route path="/api-manager" element={<ApiManager />} />
            <Route path="/logs" element={<Logs />} />
            <Route path="/settings" element={<Settings />} />
          </Route>
        </Routes>
      </SocketProvider>
    </BrowserRouter>
  );
}
