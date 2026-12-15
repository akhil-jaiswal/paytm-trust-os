import type { AnalysisRecord, NavTab } from '../types/trust';
import { EcosystemOrbitalSection } from './dashboard/EcosystemOrbitalSection';
import { EvidencePreviewSection } from './dashboard/EvidencePreviewSection';
import { FirewallDemoSection } from './dashboard/FirewallDemoSection';
import { MultimodalShowcaseSection } from './dashboard/MultimodalShowcaseSection';
import { ParticleShieldSection } from './dashboard/ParticleShieldSection';

interface DashboardScrollSectionsProps {
  analyses: AnalysisRecord[];
  onNavigate: (tab: NavTab) => void;
}

export function DashboardScrollSections({ analyses, onNavigate }: DashboardScrollSectionsProps) {
  return (
    <>
      <ParticleShieldSection onNavigate={onNavigate} />
      <MultimodalShowcaseSection onNavigate={onNavigate} />
      <FirewallDemoSection onNavigate={onNavigate} />
      <EvidencePreviewSection analyses={analyses} onNavigate={onNavigate} />
      <EcosystemOrbitalSection onNavigate={onNavigate} />
    </>
  );
}
