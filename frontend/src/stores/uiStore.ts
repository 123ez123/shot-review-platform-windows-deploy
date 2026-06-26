import { create } from 'zustand'

interface UiState {
  selectedShotId?: string
  setSelectedShotId: (shotId?: string) => void
}

export const useUiStore = create<UiState>((set) => ({
  selectedShotId: undefined,
  setSelectedShotId: (selectedShotId) => set({ selectedShotId }),
}))
