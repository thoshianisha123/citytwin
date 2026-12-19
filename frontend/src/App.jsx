import React, { useState } from "react";
import { createCityTwin } from "./api/client";
import LandingPage from "./pages/LandingPage";
import LoadingScreen from "./pages/LoadingScreen";
import Dashboard from "./pages/Dashboard";
import ComparePage from "./pages/ComparePage";
import AboutSourcesPage from "./pages/AboutSourcesPage";

export default function App() {
  const [view, setView] = useState("landing");
  const [activeCity, setActiveCity] = useState(null);

  async function handleGenerate(cityName, radiusKm) {
    const res = await createCityTwin(cityName, radiusKm);
    setActiveCity({ cityId: res.city_id, name: cityName });
    if (res.cached && res.status === "ready") {
      setView("dashboard");
    } else {
      setView("loading");
    }
  }

  function handleOpenCached(cityId) {
    setActiveCity({ cityId, name: cityId.split("_")[0] });
    setView("dashboard");
  }

  if (view === "loading" && activeCity) {
    return (
      <LoadingScreen
        cityId={activeCity.cityId}
        cityName={activeCity.name}
        onReady={() => setView("dashboard")}
        onBack={() => setView("landing")}
      />
    );
  }

  if (view === "compare" && activeCity) {
    return (
      <ComparePage
        cityId={activeCity.cityId}
        cityName={activeCity.name}
        onBack={() => setView("dashboard")}
      />
    );
  }

  if (view === "about") {
    return (
      <AboutSourcesPage
        onBack={() => setView(activeCity ? "dashboard" : "landing")}
      />
    );
  }

  if (view === "dashboard" && activeCity) {
    return (
      <Dashboard
        cityId={activeCity.cityId}
        onBack={() => setView("landing")}
        onOpenCompare={(name) => {
          setActiveCity((prev) => ({ ...prev, name }));
          setView("compare");
        }}
        onOpenAbout={() => setView("about")}
      />
    );
  }

  return (
    <LandingPage
      onGenerate={handleGenerate}
      onOpenCached={handleOpenCached}
    />
  );
}