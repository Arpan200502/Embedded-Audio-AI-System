import { Route, Routes } from "react-router-dom";
import Recorder from "./Recorder";
import HomePage from "./pages/HomePage";
import MeetingPage from "./pages/MeetingPage";
import { AppearanceProvider } from "./hooks/useAppearance";
import FloatingNavigation from "./components/layout/FloatingNavigation";
import WallpaperBackground from "./components/layout/WallpaperBackground";

function AppShell() {
  return (
    <AppearanceProvider>
      <div className="vox-app-shell">
        <WallpaperBackground />
        <FloatingNavigation />
        <main className="vox-app-content">
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/record" element={<Recorder />} />
            <Route path="/meetings/:id" element={<MeetingPage />} />
          </Routes>
        </main>
      </div>
    </AppearanceProvider>
  );
}

export default function App() {
  return <AppShell />;
}