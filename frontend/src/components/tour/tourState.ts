import { createContext, useContext } from 'react';
import type { NavTab } from '../../types/trust';

export type TourId = NavTab | 'trustbot';

export interface TourStep {
  id: string;
  targetSelector: string;
  fallbackSelector?: string;
  title: string;
  description: string;
  emptyStateDescription?: string;
  placement?: 'top' | 'bottom' | 'left' | 'right' | 'auto';
}

export interface TourDefinition {
  id: TourId;
  label: string;
  steps: TourStep[];
}

export interface TourInvitationState {
  tourId: TourId;
  kind: 'welcome' | 'workspace';
  title: string;
  description: string;
}

export interface ProductTourContextValue {
  invitation: TourInvitationState | null;
  activeTourId: TourId | null;
  stepIndex: number;
  currentStep: TourStep | null;
  totalSteps: number;
  tourLabel: string;
  guidedModeActive: boolean;
  hasSkippedGlobalTour: boolean;
  startTour: (tourId: TourId, index?: number) => void;
  replayTour: (tourId?: TourId) => void;
  nextStep: () => void;
  prevStep: () => void;
  closeTour: () => void;
  dismissInvitation: (skipAll?: boolean) => void;
  notifyAppReady: (currentTab: NavTab) => void;
  handleDashboardCardNavigation: (tab: NavTab) => void;
  openTrustBotTour: () => void;
}

export const ProductTourContext = createContext<ProductTourContextValue | null>(null);

export function useProductTour(): ProductTourContextValue {
  const ctx = useContext(ProductTourContext);
  if (!ctx) {
    throw new Error('useProductTour must be used inside ProductTourProvider');
  }
  return ctx;
}

export function useOptionalProductTour(): ProductTourContextValue | null {
  return useContext(ProductTourContext);
}
