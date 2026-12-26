import { Route, Routes, useLocation } from "react-router-dom";
import { motion } from "motion/react";
import Recorder from "./Recorder";
import HomePage from "./pages/HomePage";
import MeetingPage from "./pages/MeetingPage";
import { AppearanceProvider } from "./hooks/useAppearance";
import { UploadProvider } from "./hooks/useAudioUpload";
import FloatingNavigation from "./components/layout/FloatingNavigation";
import WallpaperBackground from "./components/layout/WallpaperBackground";
import {
  AudioDock,
  AudioPlayerProvider,
} from "./components/audio/AudioPlayer";
import UploadAudioDialog from "./components/upload/UploadAudioDialog";
import UploadBackgroundIndicator from "./components/upload/UploadBackgroundIndicator";
import UploadNotifications from "./components/upload/UploadNotifications";

function AppShell() {
  const location = useLocation();
  const meetingMatch = location.pathname.match(/^\/meetings\/([^/]+)$/);
  const meetingId = meetingMatch ? meetingMatch[1] : null;
  const isRecorder = location.pathname === "/record";

  return (
    <AppearanceProvider>
      <UploadProvider>
        <AudioPlayerProvider meetingId={meetingId}>
          <div
            className="vox-app-shell"
            data-has-dock={meetingId !== null}
            data-recorder={isRecorder}
          >
            <WallpaperBackground />
            <div className="vox-nav-region">
              <FloatingNavigation />
            </div>
            <motion.main
              className="vox-app-content"
              data-page={isRecorder ? "recorder" : undefined}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
            >
              <Routes>
                <Route path="/" element={<HomePage />} />
                <Route path="/record" element={<Recorder />} />
                <Route path="/meetings/:id" element={<MeetingPage />} />
              </Routes>
            </motion.main>
            {meetingId && <AudioDock />}
            {isRecorder && (
              <div
                id="vox-recording-island-region"
                className="vox-recording-island-region"
              />
            )}
            <UploadBackgroundIndicator />
          </div>
        </AudioPlayerProvider>
        <UploadAudioDialog />
        <UploadNotifications />
      </UploadProvider>
    </AppearanceProvider>
  );
}

export default function App() {
  return <AppShell />;
}