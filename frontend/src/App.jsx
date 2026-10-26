import { BrowserRouter, Routes, Route, Outlet } from "react-router-dom";

import { AuthProvider } from "./context/AuthContext";
import { ThemeProvider } from "./context/ThemeContext";
import { AIAnalysisProvider } from "./context/AIAnalysisContext";
import Layout from "./components/Layout";
import Welcome from "./pages/Welcome";
import Login from "./pages/Login";
import Signup from "./pages/Signup";
import ForgotPassword from "./pages/ForgotPassword";
import ResetPassword from "./pages/ResetPassword";
import VerifyEmail from "./pages/VerifyEmail";
import Onboarding from "./pages/Onboarding";
import Dashboard from "./pages/Dashboard";
import Expenses from "./pages/Expenses";
import Budgets from "./pages/Budgets";
import SavingsGoals from "./pages/SavingsGoals";
import CheckIn from "./pages/CheckIn";
import AIAnalysis from "./pages/AIAnalysis";
import Recommendations from "./pages/Recommendations";
import FinancialHistory from "./pages/FinancialHistory";
import FinancialHistoryDetail from "./pages/FinancialHistoryDetail";
import Settings from "./pages/Settings";
import QuickAnalysis from "./pages/QuickAnalysis";
import QuickAnalysisE from "./pages/QuickAnalysisE";
import HowItWorks from "./pages/HowItWorks";


function App() {

  return (

    <ThemeProvider>

      <AuthProvider>

        <BrowserRouter>

          <Routes>

            <Route path="/" element={<Welcome />} />
            <Route path="/login" element={<Login />} />
            <Route path="/signup" element={<Signup />} />
            <Route path="/forgot-password" element={<ForgotPassword />} />
            <Route path="/reset-password" element={<ResetPassword />} />
            <Route path="/verify-email" element={<VerifyEmail />} />
            <Route path="/onboarding" element={<Onboarding />} />

            <Route element={<Layout />}>
              <Route path="/dashboard" element={<Dashboard />} />
              <Route path="/expenses" element={<Expenses />} />
              <Route path="/budgets" element={<Budgets />} />
              <Route path="/savings-goals" element={<SavingsGoals />} />
              <Route path="/check-in" element={<CheckIn />} />
              <Route path="/financial-history" element={<FinancialHistory />} />
              <Route path="/financial-history/:predictionId" element={<FinancialHistoryDetail />} />
              <Route path="/settings" element={<Settings />} />
              <Route path="/quick-analysis" element={<QuickAnalysis />} />
              <Route path="/quick-analysis-e" element={<QuickAnalysisE />} />
              <Route path="/how-it-works" element={<HowItWorks />} />

              <Route element={<AIAnalysisProvider><Outlet /></AIAnalysisProvider>}>
                <Route path="/ai-analysis" element={<AIAnalysis />} />
                <Route path="/recommendations" element={<Recommendations />} />
              </Route>
            </Route>

          </Routes>

        </BrowserRouter>

      </AuthProvider>

    </ThemeProvider>

  );

}

export default App;
