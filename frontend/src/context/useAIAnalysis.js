import { useContext } from "react";

import { AIAnalysisContext } from "./aiAnalysisContextValue";

export function useAIAnalysis() {
  return useContext(AIAnalysisContext);
}
