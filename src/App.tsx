import React from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import type { UserRole } from './lib/auth';
import { can } from './lib/auth';
import { AppDataProvider, useAppData } from './contexts/AppDataContext';
import { HomePage } from './pages/HomePage';
import { NewSessionPage } from './pages/NewSessionPage';
import { SessionResultsPage } from './pages/SessionResultsPage';
import { CompareSessionsPage } from './pages/CompareSessionsPage';
import { SettingsPage } from './pages/SettingsPage';
import { MultiResultsPage } from './pages/MultiResultsPage';
import { InstructionsPage } from './pages/InstructionsPage';
import { RankingPage } from './pages/RankingPage';
import { PlayersPage } from './pages/PlayersPage';
import { PlayerFormPage } from './pages/PlayerFormPage';
import { PlayerDetailPage } from './pages/PlayerDetailPage';
import { ChallengeResultsPage } from './pages/ChallengeResultsPage';
import { ChallengePage } from './pages/ChallengePage';
import { SyncIndicator } from './components/ui/SyncIndicator';
import { KillerHomePage } from './pages/KillerHomePage';
import { KillerTestPage } from './pages/KillerTestPage';
import { KillerResultsPage } from './pages/KillerResultsPage';
import { PlayerReportPage } from './pages/PlayerReportPage';
import { TestReportPage } from './pages/TestReportPage';
import { CoachReportPage } from './pages/CoachReportPage';
import { PlanPage } from './pages/PlanPage';
import { DrillsPage } from './pages/DrillsPage';
import { ReplayPage } from './pages/ReplayPage';
import { MatchHomePage } from './pages/MatchHomePage';
import { MatchPlayPage } from './pages/MatchPlayPage';
import { MatchResultsPage } from './pages/MatchResultsPage';

interface Props {
  role: UserRole;
  onLogout: () => void;
}

const AppRoutes: React.FC<Props> = ({ role, onLogout }) => {
  const { loading } = useAppData();

  if (loading) {
    return (
      <div className="min-h-screen court-surface flex items-center justify-center">
        <div className="text-center text-white">
          <img src="./logo.png" alt="Gladiators Training" className="w-28 h-28 mx-auto mb-4 animate-pulse" />
          <p className="text-chalk/80 text-sm font-medium">Caricamento dati…</p>
        </div>
      </div>
    );
  }

  return (
    <>
    <SyncIndicator />
    <Routes>
      <Route path="/" element={<HomePage role={role} onLogout={onLogout} />} />
      <Route path="/ranking" element={<RankingPage />} />
      <Route path="/instructions" element={<InstructionsPage />} />
      <Route path="/players" element={<PlayersPage />} />
      <Route path="/players/:id" element={<PlayerDetailPage />} />
      <Route path="/players/:id/report" element={<PlayerReportPage />} />
      <Route path="/results/:id" element={<SessionResultsPage />} />
      <Route path="/results/:id/report" element={<TestReportPage />} />
      <Route path="/results/:id/coach" element={<CoachReportPage />} />
      <Route path="/plans/:id" element={<PlanPage />} />
      <Route path="/results/:id/replay" element={<ReplayPage />} />
      <Route path="/drills" element={<DrillsPage />} />
      <Route path="/multi-results" element={<MultiResultsPage />} />
      <Route path="/killer" element={<KillerHomePage />} />
      <Route path="/match" element={<MatchHomePage />} />

      {can('createTest') && (
        <>
          <Route path="/new" element={<NewSessionPage />} />
          <Route path="/killer/new" element={<KillerTestPage />} />
          <Route path="/match/new" element={<MatchPlayPage />} />
          <Route path="/challenge" element={<ChallengePage />} />
          <Route path="/challenge-results" element={<ChallengeResultsPage />} />
          <Route path="/compare/:id1/:id2" element={<CompareSessionsPage />} />
        </>
      )}
      {can('editPlayers') && (
        <>
          <Route path="/players/new" element={<PlayerFormPage />} />
          <Route path="/players/:id/edit" element={<PlayerFormPage />} />
        </>
      )}
      {can('manageAccounts') && (
        <Route path="/settings" element={<SettingsPage />} />
      )}

      <Route path="/killer/:id" element={<KillerResultsPage />} />
      <Route path="/match/:id" element={<MatchResultsPage />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    </>
  );
};

const App: React.FC<Props> = ({ role, onLogout }) => (
  <AppDataProvider>
    <AppRoutes role={role} onLogout={onLogout} />
  </AppDataProvider>
);

export default App;
