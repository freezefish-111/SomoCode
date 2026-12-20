import { useEffect } from 'react';
import { useAppStore } from '@/store/useAppStore';
import { TitleBar } from '@/components/TitleBar';
import { Sidebar } from '@/components/Sidebar';
import { ToastHost } from '@/components/ToastHost';
import { Onboarding } from '@/components/Onboarding';
import { ChatView } from '@/components/ChatView';
import { ModelsPage } from '@/pages/ModelsPage';
import { SkillsPage } from '@/pages/SkillsPage';
import { SettingsPage } from '@/pages/SettingsPage';
import { Spinner } from '@/components/ui';

export default function App() {
  const init = useAppStore((s) => s.init);
  const settings = useAppStore((s) => s.settings);
  const view = useAppStore((s) => s.view);

  useEffect(() => {
    void init();
  }, [init]);

  if (!settings) {
    return (
      <div className="app app-booting">
        <TitleBar />
        <div className="boot-splash">
          <Spinner size={20} />
          <span>SomoCode</span>
        </div>
      </div>
    );
  }

  return (
    <div className="app">
      <TitleBar />
      <div className="app-body">
        <Sidebar />
        <main className="app-main">
          {view === 'chat' && <ChatView />}
          {view === 'models' && <ModelsPage />}
          {view === 'skills' && <SkillsPage />}
          {view === 'settings' && <SettingsPage />}
        </main>
      </div>
      <ToastHost />
      <Onboarding />
    </div>
  );
}
