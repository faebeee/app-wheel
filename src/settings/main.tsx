import { MotionConfig, preloadFeatures } from "motion/react";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Settings } from "./Settings";
import "./settings.css";

preloadFeatures();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <MotionConfig reducedMotion="user">
      <Settings />
    </MotionConfig>
  </StrictMode>,
);
