import "@/App.css";
import React from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { Show as ClerkShow, SignIn, SignUp } from "@clerk/react";
import { Toaster } from "@/components/ui/sonner";
import ClerkAuthProvider from "@/components/auth/ClerkAuthProvider";
import Layout from "@/components/navai/Layout";
import { DataProvider } from "@/context/DataContext";
import AuthPage from "@/pages/AuthPage";
import Overview from "@/pages/Overview";
import Upload from "@/pages/Upload";
import ClockPage from "@/pages/ClockPage";
import EphemerisPage from "@/pages/EphemerisPage";
import Predictions from "@/pages/Predictions";
import Evaluation from "@/pages/Evaluation";
import Reports from "@/pages/Reports";
import About from "@/pages/About";
import Compare from "@/pages/Compare";
import Ntrip from "@/pages/Ntrip";
import GnssMonitor from "@/pages/GnssMonitor";
import Learn from "@/pages/Learn";
import Demo from "@/pages/Demo";

const Show = ClerkShow as any;

function Protected() {
  return (
    <>
      <Show when="signed-in">
        <DataProvider><Layout /></DataProvider>
      </Show>
      <Show when="signed-out"><Navigate to="/sign-in" replace /></Show>
    </>
  );
}

export default function App() {
  return (
    <div className="App">
      <BrowserRouter>
        <ClerkAuthProvider>
          <Routes>
            <Route path="/sign-in/*" element={<AuthPage><SignIn routing="path" path="/sign-in" signUpUrl="/sign-up" withSignUp /></AuthPage>} />
            <Route path="/sign-up/*" element={<AuthPage><SignUp routing="path" path="/sign-up" signInUrl="/sign-in" /></AuthPage>} />
            <Route element={<Protected />}>
              <Route path="/" element={<Overview />} />
              <Route path="/upload" element={<Upload />} />
              <Route path="/clock" element={<ClockPage />} />
              <Route path="/ephemeris" element={<EphemerisPage />} />
              <Route path="/predictions" element={<Predictions />} />
              <Route path="/evaluation" element={<Evaluation />} />
              <Route path="/reports" element={<Reports />} />
              <Route path="/about" element={<About />} />
              <Route path="/compare" element={<Compare />} />
              <Route path="/ntrip" element={<Ntrip />} />
              <Route path="/gnss" element={<GnssMonitor />} />
              <Route path="/learn" element={<Learn />} />
              <Route path="/demo" element={<Demo />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          </Routes>
        </ClerkAuthProvider>
      </BrowserRouter>
      <Toaster theme="dark" position="bottom-right" richColors />
    </div>
  );
}
